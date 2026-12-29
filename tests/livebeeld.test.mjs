import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { frigateNaam, liveBeeld } from '../server/dist/livebeeld.js';

const Fastify = createRequire(new URL('../server/package.json', import.meta.url))('fastify');

test('vindt de Frigate-camera bij een camera uit Home Assistant', () => {
  assert.equal(frigateNaam('camera.voordeur', ['voordeur']), 'voordeur');
  assert.equal(frigateNaam('camera.voordeur_fluent', ['voordeur']), 'voordeur');
  assert.equal(frigateNaam('camera.cam_2', ['Cam-2']), 'Cam-2');
  assert.equal(frigateNaam('camera.tuin_achter', ['tuin']), null);
  // Zo heten de camera's thuis: Reolink in Home Assistant, camera_1 t/m camera_3 in Frigate.
  assert.equal(frigateNaam('camera.cam_1_mainstream', ['camera_1', 'camera_2']), 'camera_1');
  assert.equal(frigateNaam('camera.cam_3_substream', ['camera_1', 'camera_2']), null);
});

test('geeft de websocket en de MJPEG van Frigate door, en weigert een andere herkomst', async (t) => {
  const frigate = http.createServer((q, a) => {
    if (q.url === '/api/go2rtc/streams') return a.end('{"voordeur":{}}');
    if (q.url.startsWith('/api/voordeur?')) { a.setHeader('content-type', 'multipart/x-mixed-replace; boundary=frame'); return a.end('--frame'); }
    a.statusCode = 404; a.end();
  });
  frigate.on('upgrade', (q, s) => {
    assert.equal(q.url, '/live/mse/api/ws?src=voordeur');
    const accept = createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    s.end(Buffer.from([0x81, 2, 104, 105]));
  });
  await new Promise((r) => frigate.listen(0, '127.0.0.1', r));
  const app = Fastify();
  liveBeeld(app, { frigate: () => `http://127.0.0.1:${frigate.address().port}`, frigateCameras: async () => ['voordeur'], haStream: null });
  const basis = await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => { await app.close(); frigate.close(); });

  assert.deepEqual(await (await fetch(`${basis}/api/camera/camera.voordeur/live-info`)).json(), { video: true, mjpeg: true });
  assert.deepEqual(await (await fetch(`${basis}/api/camera/camera.zolder/live-info`)).json(), { video: false, mjpeg: false });
  assert.equal(await (await fetch(`${basis}/api/camera/camera.voordeur/mjpeg`)).text(), '--frame');

  const ws = new WebSocket(`${basis.replace('http', 'ws')}/api/camera/camera.voordeur/video`);
  const bericht = await new Promise((goed, fout) => { ws.onmessage = (e) => goed(e.data); ws.onerror = fout; });
  assert.equal(bericht, 'hi');

  const status = await new Promise((r) => {
    const vraag = http.request(`${basis}/api/camera/camera.voordeur/video`, { headers: { connection: 'Upgrade', upgrade: 'websocket', origin: 'https://elders.example', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } });
    vraag.on('response', (a) => r(a.statusCode));
    vraag.on('upgrade', () => r(101));
    vraag.end();
  });
  assert.equal(status, 404);
});
