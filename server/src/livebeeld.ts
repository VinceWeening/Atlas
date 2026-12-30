// Vloeiend camerabeeld. Liefst de videostream van go2rtc (zit in Frigate): die stuurt de H.264 van de camera door zonder
// opnieuw te coderen, dus kost de server bijna niets. Anders bewegende JPEG's (MJPEG) van Frigate of Home Assistant.
import { request as httpVraag, type IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import type { Duplex } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { FastifyInstance } from 'fastify';

/** De naam in Frigate die bij een camera uit Home Assistant hoort: camera.voordeur_fluent → voordeur, camera.cam_1_mainstream → camera_1. */
export function frigateNaam(entiteit: string, namen: string[]): string | null {
  const gewoon = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  // "cam" en "camera" betekenen hetzelfde; de Reolink-koppeling en Frigate kiezen elk hun eigen.
  const voluit = (n: string) => n.replace(/^cam(?=_|\d)/, 'camera');
  const slug = entiteit.replace(/^camera\./, '');
  // Alleen de achtervoegsels van een beeldkwaliteit; "tuin_achter" is een andere camera dan "tuin".
  const kaal = slug.replace(/_(fluent|clear|sub|substream|main|mainstream|hd|sd)$/, '');
  return (
    namen.find((n) => gewoon(n) === slug) ??
    namen.find((n) => gewoon(n) === kaal) ??
    namen.find((n) => voluit(gewoon(n)) === voluit(kaal)) ??
    null
  );
}

type Bron = {
  frigate: () => string | null;
  frigateCameras: () => Promise<string[]>;
  /** De MJPEG-stream van Home Assistant, of null zonder Home Assistant. */
  haStream: ((entiteit: string, signaal: AbortSignal) => Promise<Response>) | null;
};

const camera = (id: string) => (/^camera\.[a-z0-9_]+$/.test(id) ? id : null);

export function liveBeeld(app: FastifyInstance, bron: Bron) {
  async function zoek(id: string) {
    const adres = bron.frigate();
    const naam = adres ? frigateNaam(id, await bron.frigateCameras().catch(() => [])) : null;
    return { adres, naam };
  }

  async function go2rtcStream(id: string) {
    const { adres } = await zoek(id);
    if (!adres) return null;
    const antwoord = await fetch(`${adres}/api/go2rtc/streams`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!antwoord?.ok) return null;
    const streams = Object.keys(((await antwoord.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return frigateNaam(id, streams);
  }

  app.get<{ Params: { id: string } }>('/api/camera/:id/live-info', async (request, reply) => {
    const id = camera(request.params.id);
    if (!id) return reply.code(404).send({ fout: 'Camera niet gevonden' });
    const { naam } = await zoek(id);
    return { video: !!(await go2rtcStream(id)), mjpeg: !!naam || !!bron.haStream };
  });

  app.get<{ Params: { id: string } }>('/api/camera/:id/mjpeg', async (request, reply) => {
    const id = camera(request.params.id);
    if (!id) return reply.code(404).send({ fout: 'Camera niet gevonden' });
    const stop = new AbortController();
    reply.raw.on('close', () => stop.abort());
    const { adres, naam } = await zoek(id);
    const antwoord = await (
      adres && naam
        ? fetch(`${adres}/api/${encodeURIComponent(naam)}?fps=8&h=480`, { signal: stop.signal })
        : bron.haStream?.(id, stop.signal)
    )?.catch(() => null);
    if (!antwoord?.ok || !antwoord.body) return reply.code(502).send({ fout: 'Geen live beeld' });
    const stroom = Readable.fromWeb(antwoord.body as ReadableStream);
    stroom.on('error', () => {}); // De kijker is weg; dan breekt de bron bewust af.
    return reply
      .header('cache-control', 'no-store')
      .header('x-accel-buffering', 'no')
      .type(antwoord.headers.get('content-type') ?? 'multipart/x-mixed-replace; boundary=frame')
      .send(stroom);
  });

  // De video van go2rtc komt over een websocket. Atlas geeft die byte voor byte door, zodat de browser Frigate niet hoeft te bereiken.
  const open = new Set<Duplex>();
  app.server.on('upgrade', (vraag: IncomingMessage, socket: Duplex, kop: Buffer) => {
    const id = camera(/^\/api\/camera\/([^/?]+)\/video$/.exec(vraag.url ?? '')?.[1] ?? '');
    const weiger = () => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.on('error', () => socket.destroy());
    // Alleen Atlas zelf: een andere website in dezelfde browser mag niet meekijken.
    const herkomst = vraag.headers.origin;
    if (!id || (herkomst && URL.parse(herkomst)?.host !== vraag.headers.host)) return void weiger();
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    void (async () => {
      const stream = await go2rtcStream(id);
      const adres = bron.frigate();
      if (!stream || !adres) return weiger();
      const koppen: Record<string, string> = { connection: 'Upgrade', upgrade: 'websocket' };
      for (const naam of ['sec-websocket-key', 'sec-websocket-version']) {
        const waarde = vraag.headers[naam];
        if (typeof waarde === 'string') koppen[naam] = waarde;
      }
      const doel = httpVraag(`${adres}/live/mse/api/ws?src=${encodeURIComponent(stream)}`, { headers: koppen });
      socket.on('close', () => doel.destroy());
      doel.on('error', weiger);
      doel.on('response', weiger);
      doel.on('upgrade', (antwoord, boven, eerste) => {
        const regels = ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${antwoord.headers['sec-websocket-accept']}`];
        socket.write(`${regels.join('\r\n')}\r\n\r\n`);
        if (eerste.length) socket.write(eerste);
        if (kop.length) boven.write(kop);
        boven.on('error', () => socket.destroy());
        boven.on('close', () => socket.destroy());
        socket.on('close', () => boven.destroy());
        boven.pipe(socket).pipe(boven);
      });
      doel.end();
    })().catch(weiger);
  });
  app.addHook('preClose', async () => open.forEach((s) => s.destroy()));
}
