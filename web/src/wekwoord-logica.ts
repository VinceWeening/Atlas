// De rekenkant van "Hey Atlas", los van microfoon en browser zodat hij te testen is: wanneer een herkend stukje het
// wekwoord is, het wekwoord uit de verstane zin halen, en geluid omzetten naar een wav-bestand voor Whisper.

/** De woorden die het kleine spraakmodel mag horen. Al het andere wordt [unk], zo blijft het licht en vergist het zich minder. */
export const GRAMMATICA = ['hey atlas', 'he atlas', 'hallo atlas', 'oké atlas', 'atlas', '[unk]'];

type Woord = { word: string; conf: number };

/**
 * Of een volledig herkend stukje het wekwoord is. "Atlas" moet zeker zijn en vooraan staan (eventueel na hey, he, hallo
 * of oké); een "atlas" midden in een gesprek of uit een film telt zo minder snel.
 */
export function isWekwoord(woorden: Woord[], drempel = 0.9) {
  const i = woorden.findIndex((w) => w.word === 'atlas');
  if (i < 0 || woorden[i].conf < drempel) return false;
  // Vooraan, of direct na een aanspreekwoord. Ging er ander gepraat aan vooraf, dan sprak niemand Atlas aan.
  const vorige = woorden[i - 1];
  return !vorige || AANSPREEK.has(vorige.word);
}
const AANSPREEK = new Set(['hey', 'he', 'hallo', 'oké']);

/** Of een tussentijds stukje al duidelijk "hey atlas" is; dan hoeft Atlas niet op de pauze te wachten. */
export function isWekwoordSnel(gedeeltelijk: string) {
  return /^(?:\[unk\] )?(?:hey|he|hallo|oké) atlas\b/.test(gedeeltelijk.trim());
}

/** Haalt "Hé Atlas," en dergelijke van het begin van wat Whisper verstond. */
export function zonderWekwoord(tekst: string) {
  // De opname begint een paar seconden vóór het wekwoord; wat daarvoor nog gezegd werd (of uit de tv kwam) hoort er niet bij.
  const wek = /(?:(?:hey|hee|hé|he|hej|hai|hi|hallo|oké|okay|ok)[\s,.!]*)?\b(?:atlas|at las|adlas|atles)\b[\s,.!?:;-]*/i.exec(tekst);
  return (wek ? tekst.slice(wek.index + wek[0].length) : tekst).trim();
}

/** Zet geluid om naar 16 kHz mono, zoals Whisper het het liefst krijgt. */
export function naar16k(invoer: Float32Array, rate: number): Int16Array {
  const stap = rate / 16000;
  const lengte = Math.floor(invoer.length / stap);
  const uit = new Int16Array(lengte);
  for (let i = 0; i < lengte; i++) {
    // Middelen over het stuk dat in één nieuw monster valt: eenvoudig en goed genoeg tegen ruis bij het omlaag zetten.
    const van = Math.floor(i * stap);
    const tot = Math.max(van + 1, Math.floor((i + 1) * stap));
    let som = 0;
    for (let j = van; j < tot && j < invoer.length; j++) som += invoer[j];
    const w = Math.max(-1, Math.min(1, som / (tot - van)));
    uit[i] = w < 0 ? w * 0x8000 : w * 0x7fff;
  }
  return uit;
}

/** Een wav-bestand (16-bit, mono) van losse stukken geluid. */
export function maakWav(stukken: Int16Array[], rate = 16000): ArrayBuffer {
  const monsters = stukken.reduce((n, s) => n + s.length, 0);
  const buf = new ArrayBuffer(44 + monsters * 2);
  const v = new DataView(buf);
  const tekst = (plek: number, s: string) => [...s].forEach((c, i) => v.setUint8(plek + i, c.charCodeAt(0)));
  tekst(0, 'RIFF');
  v.setUint32(4, 36 + monsters * 2, true);
  tekst(8, 'WAVE');
  tekst(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tekst(36, 'data');
  v.setUint32(40, monsters * 2, true);
  let plek = 44;
  for (const s of stukken) {
    for (let i = 0; i < s.length; i++, plek += 2) v.setInt16(plek, s[i], true);
  }
  return buf;
}

/** Hoe hard een stuk geluid is (0 tot 1). */
export function luidheid(stuk: Float32Array) {
  let som = 0;
  for (let i = 0; i < stuk.length; i++) som += stuk[i] * stuk[i];
  return Math.sqrt(som / Math.max(1, stuk.length));
}
