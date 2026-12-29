import { maakCamerabeeld } from './camerabeeld';

type Camera = { id: string; naam: string };

const SLEUTEL = 'atlas-camera-vloeiend';
/** Per apparaat aan of uit, standaard aan: op mobiele data wil je het soms niet. */
export const vloeiendAan = () => {
  try { return localStorage.getItem(SLEUTEL) !== 'uit'; } catch { return true; }
};
export const zetVloeiend = (aan: boolean) => {
  try { localStorage.setItem(SLEUTEL, aan ? 'aan' : 'uit'); } catch { /* Optioneel. */ }
};

const CODECS = ['avc1.640029', 'avc1.64002a', 'avc1.640033', 'hvc1.1.6.L153.B0', 'mp4a.40.2', 'mp4a.40.5', 'flac', 'opus'];

/** De MSE-variant van go2rtc: wij noemen wat de browser kan, go2rtc antwoordt met het type en stuurt daarna stukjes MP4. */
function speelVideo(id: string, video: HTMLVideoElement, speelt: () => void, kapot: () => void) {
  const bron = new MediaSource();
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/camera/${encodeURIComponent(id)}/video`);
  ws.binaryType = 'arraybuffer';
  const rij: ArrayBuffer[] = [];
  let buffer: SourceBuffer | null = null;
  let weg = false;
  let waakhond: ReturnType<typeof setTimeout>;
  const fout = () => { if (!weg) { sluit(); kapot(); } };
  const wacht = () => { clearTimeout(waakhond); waakhond = setTimeout(fout, 8000); };
  function sluit() {
    weg = true;
    clearTimeout(waakhond);
    ws.close();
    video.onplaying = video.onerror = null;
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
  }
  function vul() {
    if (!buffer || buffer.updating || weg) return;
    try {
      const b = buffer.buffered;
      if (b.length) {
        const eind = b.end(b.length - 1);
        // Bij het echte nu blijven en oud beeld weggooien, anders loopt de vertraging op.
        if (eind - video.currentTime > 2) video.currentTime = eind - 0.5;
        if (eind - b.start(0) > 20) return buffer.remove(b.start(0), eind - 10);
      }
      const stuk = rij.shift();
      if (stuk) buffer.appendBuffer(stuk);
    } catch { fout(); }
  }
  const open = Promise.all([
    new Promise((klaar) => bron.addEventListener('sourceopen', klaar, { once: true })),
    new Promise((klaar) => ws.addEventListener('open', klaar, { once: true })),
  ]);
  void open.then(() => {
    if (!weg) ws.send(JSON.stringify({ type: 'mse', value: CODECS.filter((c) => MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`)).join() }));
  });
  ws.onmessage = (bericht) => {
    if (weg) return;
    if (typeof bericht.data !== 'string') {
      wacht();
      rij.push(bericht.data as ArrayBuffer);
      return vul();
    }
    const antwoord = JSON.parse(bericht.data) as { type: string; value: string };
    if (antwoord.type === 'error') return fout();
    if (antwoord.type !== 'mse' || buffer) return;
    try {
      buffer = bron.addSourceBuffer(antwoord.value);
      buffer.mode = 'segments';
      buffer.addEventListener('updateend', vul);
      vul();
    } catch { fout(); }
  };
  ws.onerror = ws.onclose = fout;
  video.onplaying = speelt;
  video.onerror = fout;
  video.src = URL.createObjectURL(bron);
  void video.play().catch(() => {});
  wacht();
  return sluit;
}

/**
 * Een momentopname die vloeiend wordt: eerst staat er meteen een foto, daarna neemt de video (of MJPEG) het over.
 * Lukt dat niet, dan blijven de foto's komen en probeert Atlas het later opnieuw.
 */
export function maakVloeiendbeeld(beeld: HTMLImageElement, status: HTMLElement, leeg?: HTMLElement, { mjpeg = true } = {}) {
  const foto = maakCamerabeeld(beeld, status, leeg);
  let camera: Camera | null = null;
  let live: HTMLElement | null = null;
  let sluit: (() => void) | null = null;
  let loopt = false;
  let mislukt = 0;
  let generatie = 0;

  function uit() {
    generatie++;
    sluit?.();
    sluit = null;
    live?.remove();
    live = null;
    if (loopt) beeld.hidden = false;
    loopt = false;
  }
  function klaar(element: HTMLElement, tekst: string) {
    if (element !== live) return;
    loopt = true;
    beeld.hidden = true;
    element.hidden = false;
    if (leeg) leeg.hidden = true;
    status.textContent = tekst;
    status.dataset.status = 'klaar';
  }
  function plaats<T extends HTMLElement>(element: T) {
    element.className = 'camera-live-beeld';
    element.hidden = true;
    beeld.after(element);
    live = element;
    return element;
  }
  async function start() {
    if (!camera || sluit || !vloeiendAan()) return;
    const { id, naam } = camera;
    const nu = ++generatie;
    const mis = () => {
      if (nu !== generatie) return;
      uit();
      mislukt = Date.now();
      foto.ververs();
    };
    // Meteen bezet houden, zodat een tweede ververs niet dubbel begint.
    sluit = () => {};
    let kan: { video: boolean; mjpeg: boolean };
    try {
      kan = await (await fetch(`/api/camera/${encodeURIComponent(id)}/live-info`)).json();
    } catch {
      return mis();
    }
    if (nu !== generatie) return;

    function alsMjpeg() {
      if (!mjpeg || !kan.mjpeg) return mis();
      const img = plaats(document.createElement('img'));
      img.alt = `Live beeld ${naam}`;
      img.onload = () => klaar(img, 'Live');
      img.onerror = mis;
      img.src = `/api/camera/${encodeURIComponent(id)}/mjpeg?t=${Date.now()}`;
      sluit = () => { img.onload = img.onerror = null; img.removeAttribute('src'); };
    }
    if (kan.video && 'MediaSource' in window) {
      const video = plaats(document.createElement('video'));
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('aria-label', `Live beeld ${naam}`);
      sluit = speelVideo(id, video, () => klaar(video, 'Live · video'), () => {
        if (nu !== generatie) return;
        video.remove();
        live = null;
        sluit = () => {};
        if (loopt) { loopt = false; beeld.hidden = false; }
        alsMjpeg();
      });
    } else alsMjpeg();
  }

  function zet(nieuw: Camera | null) {
    const zelfde = nieuw?.id === camera?.id;
    if (!zelfde) { uit(); mislukt = 0; }
    camera = nieuw;
    foto.zet(nieuw);
    if (!zelfde) void start();
  }
  function ververs() {
    if (!vloeiendAan()) { uit(); foto.ververs(); return; }
    if (loopt) return;
    if (!sluit && Date.now() - mislukt > 30_000) void start();
    foto.ververs();
  }
  function stop() {
    uit();
    foto.stop();
  }
  return { zet, ververs, stop, pauze: uit };
}
