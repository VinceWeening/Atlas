// "Hey Atlas": dit apparaat luistert zelf of je Atlas aanspreekt. Dat gebeurt helemaal hier, met een klein Nederlands
// spraakmodel (Vosk, ongeveer 40 MB) dat de server één keer meegeeft. Het model kent alleen "Atlas" en een paar
// aanspreekwoorden; al het andere gooit het meteen weg. Pas na "Hey Atlas" gaat er een korte opname naar je eigen
// Whisper-server. Staat de schakelaar uit (standaard), dan gebeurt er niets en wordt het model niet eens geladen.

import { GRAMMATICA, isWekwoord, isWekwoordSnel, luidheid, maakWav, naar16k } from './wekwoord-logica';
import { isOnderbreking, ONDERBREEK } from './gesprek-logica';

const SLEUTEL = 'atlas.heyatlas';
const DOORPRATEN = 'atlas.doorpraten';
const MODEL = '/spraak/vosk-nl.tar.gz';
// Een seconde of twee van vóór het wekwoord gaat mee naar Whisper, zodat "Hey Atlas, lampen uit" in één adem ook werkt.
const VOORAF = 4.0;
// Lang genoeg voor een echte vraag of een idee; na een korte stilte stopt hij toch al.
const MAX_OPNAME = 20000;
const WACHT_OP_SPRAAK = 5000;
const STILTE = 1100;
const SPRAAK_DREMPEL = 0.035;
// Bij verder luisteren zonder wekwoord iets strenger, zodat de tv of de afzuigkap niet meteen als vraag telt.
const VERDER_DREMPEL = 0.05;

export type HeyStaat = 'uit' | 'laden' | 'klaar' | 'luistert' | 'denkt' | 'fout';

export const heyAtlasAan = () => localStorage.getItem(SLEUTEL) === '1';
/** Doorpraten: na een antwoord even verder luisteren zonder "Hey Atlas", en "stop" of "hey Atlas" onderbreekt hem. Standaard aan. */
export const doorpratenAan = () => localStorage.getItem(DOORPRATEN) !== '0';
export const zetDoorpraten = (aan: boolean) => localStorage.setItem(DOORPRATEN, aan ? '1' : '0');
export const kanHeyAtlas = !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined' && typeof Worker !== 'undefined';

type Opties = {
  /** Na het wekwoord: de opname als wav. De opdrachtbalk maakt er tekst van en voert hem uit. verder: zonder wekwoord, in een lopend gesprek. */
  opname: (wav: Blob, o: { verder: boolean }) => Promise<void>;
  /** Je zei "stop" of "hey Atlas" terwijl Atlas praatte of nadacht: hij moet meteen stil zijn. */
  onderbreek?: () => void;
  /** Verder luisteren na een antwoord leverde niets op: het gesprek is voorbij. */
  stilVoorbij?: () => void;
  /** Een melding van wat er gebeurt, voor de status in het tandwiel. */
  staat?: (staat: HeyStaat, tekst: string) => void;
  /** Of Atlas zelf aan het praten is; dan niet luisteren, anders wekt hij zichzelf. */
  praat: () => boolean;
};

type Herkenner = InstanceType<Awaited<ReturnType<typeof import('vosk-browser').createModel>>['KaldiRecognizer']>;

export function startHeyAtlas(opties: Opties) {
  let draait: { stop: () => void } | null = null;
  let verderLuisteren: ((ms: number) => boolean) | null = null;
  let staat: HeyStaat = 'uit';
  let staatTekst = '';
  const luisteraars = new Set<(staat: HeyStaat, tekst: string) => void>();
  const meld = (nieuw: HeyStaat, tekst: string) => {
    staat = nieuw;
    staatTekst = tekst;
    opties.staat?.(nieuw, tekst);
    luisteraars.forEach((l) => l(nieuw, tekst));
  };

  async function start() {
    if (draait || !kanHeyAtlas) return;
    meld('laden', 'Spraakmodel laden…');
    let stroom: MediaStream;
    try {
      stroom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      meld('fout', 'Atlas mag de microfoon niet gebruiken.');
      return;
    }
    let gestopt = false;
    const ctx = new AudioContext();
    const bron = ctx.createMediaStreamSource(stroom);
    // ScriptProcessor is oud, maar blijft ook lopen als het venster in het systeemvak staat, en heeft geen los bestand nodig.
    const verwerker = ctx.createScriptProcessor(4096, 1, 1);
    const stil = ctx.createGain();
    stil.gain.value = 0;
    bron.connect(verwerker);
    verwerker.connect(stil);
    stil.connect(ctx.destination);
    draait = {
      stop: () => {
        gestopt = true;
        verwerker.disconnect();
        bron.disconnect();
        stroom.getTracks().forEach((t) => t.stop());
        void ctx.close();
        herkenner?.remove();
        model?.terminate();
      },
    };

    let model: Awaited<ReturnType<typeof import('vosk-browser').createModel>> | null = null;
    let herkenner: Herkenner | null = null;
    try {
      const { createModel } = await import('vosk-browser');
      model = await createModel(new URL(MODEL, location.href).href, -1);
    } catch {
      if (!gestopt) {
        draait.stop();
        draait = null;
        meld('fout', 'Het spraakmodel ontbreekt op de server. Werk de Atlas-server bij.');
      }
      return;
    }
    if (gestopt) {
      model.terminate();
      return;
    }

    // Wat er de laatste seconden binnenkwam, op 16 kHz, voor de opname na het wekwoord.
    const vooraf: Int16Array[] = [];
    let voorafLengte = 0;
    let opname: { stukken: Int16Array[]; begin: number; gesproken: boolean; stilSinds: number; direct: boolean; verder: boolean; wacht: number } | null = null;
    let rustTot = 0;

    const maakHerkenner = () => {
      const h = new model!.KaldiRecognizer(ctx.sampleRate, JSON.stringify([...GRAMMATICA, ...ONDERBREEK]));
      h.setWords(true);
      h.on('result', (m) => {
        if (m.event !== 'result') return;
        const woorden = m.result.result ?? [];
        // Terwijl Atlas praat telt alleen een duidelijke onderbreking: dan is hij meteen stil en luistert hij naar jou.
        if (opties.praat()) {
          if (opties.onderbreek && doorpratenAan() && isOnderbreking(woorden)) {
            opties.onderbreek();
            gewekt(false, true);
          }
          return;
        }
        // Zei je alles in één adem ("Hey Atlas, lampen uit"), dan staat de opdracht al in wat er net binnenkwam.
        if (isWekwoord(woorden)) gewekt(woorden.slice(woorden.findIndex((w) => w.word === 'atlas') + 1).some((w) => w.word === '[unk]'));
      });
      h.on('partialresult', (m) => {
        if (m.event === 'partialresult' && !opties.praat() && isWekwoordSnel(m.result.partial)) gewekt();
      });
      return h;
    };
    herkenner = maakHerkenner();

    function gewekt(direct = false, onderbroken = false) {
      const nu = performance.now();
      if (opname || (!onderbroken && (nu < rustTot || opties.praat()))) return;
      // Na een onderbreking niet het stuk van vóór "stop" meesturen: dat was Atlas zelf.
      opname = { stukken: onderbroken ? [] : [...vooraf], begin: nu, gesproken: false, stilSinds: nu, direct, verder: onderbroken, wacht: WACHT_OP_SPRAAK };
      // Opnieuw beginnen, zodat het halve wekwoord niet nog een keer telt.
      herkenner?.remove();
      herkenner = maakHerkenner();
      toon();
      meld('luistert', 'Ik luister…');
      if (direct) void klaar();
    }

    async function klaar() {
      const o = opname!;
      opname = null;
      rustTot = performance.now() + (o.verder ? 400 : 1500);
      // Alleen "Hey Atlas" en daarna niets: stil terug naar luisteren.
      if (!o.gesproken && !o.direct) {
        meld('klaar', 'Luistert naar “Hey Atlas”');
        if (o.verder) opties.stilVoorbij?.();
        return;
      }
      meld('denkt', 'Even luisteren…');
      try {
        await opties.opname(new Blob([maakWav(o.stukken)], { type: 'audio/wav' }), { verder: o.verder });
      } finally {
        rustTot = performance.now() + 1500;
        if (draait) meld('klaar', 'Luistert naar “Hey Atlas”');
      }
    }

    verwerker.onaudioprocess = (e) => {
      if (gestopt) return;
      const stuk = e.inputBuffer.getChannelData(0);
      const klein = naar16k(stuk, ctx.sampleRate);
      const nu = performance.now();
      if (opname) {
        opname.stukken.push(klein);
        if (luidheid(stuk) > (opname.verder && !opname.gesproken ? VERDER_DREMPEL : SPRAAK_DREMPEL)) {
          opname.gesproken = true;
          opname.stilSinds = nu;
        }
        const duur = nu - opname.begin;
        if ((opname.gesproken && nu - opname.stilSinds > STILTE) || duur > MAX_OPNAME || (!opname.gesproken && duur > opname.wacht)) void klaar();
        return;
      }
      vooraf.push(klein);
      voorafLengte += klein.length;
      while (voorafLengte - vooraf[0].length > VOORAF * 16000) voorafLengte -= vooraf.shift()!.length;
      // Terwijl Atlas zelf praat alleen luisteren naar een onderbreking (als doorpraten aan staat), en net daarna even niets.
      if (opties.praat() ? !(opties.onderbreek && doorpratenAan()) : nu < rustTot) return;
      herkenner?.acceptWaveformFloat(stuk, ctx.sampleRate);
    };
    verderLuisteren = (ms: number) => {
      if (gestopt || opname) return false;
      const nu = performance.now();
      // Een klein stukje van net ervoor, voor als je al begon terwijl Atlas zijn laatste woord zei.
      const kort: Int16Array[] = [];
      let n = 0;
      for (let i = vooraf.length - 1; i >= 0 && n < 0.3 * 16000; i--) {
        kort.unshift(vooraf[i]);
        n += vooraf[i].length;
      }
      opname = { stukken: kort, begin: nu, gesproken: false, stilSinds: nu, direct: false, verder: true, wacht: ms };
      herkenner?.remove();
      herkenner = maakHerkenner();
      meld('luistert', 'Ik luister nog even…');
      return true;
    };
    meld('klaar', 'Luistert naar “Hey Atlas”');
    // Zonder eigen Whisper-server hoort hij je wel, maar kan hij je opdracht niet verstaan. Dat meteen zeggen.
    fetch('/api/spraak')
      .then((a) => (a.ok ? a.json() : { aan: false }))
      .then((d: { aan?: boolean }) => {
        if (!d.aan && draait && staat === 'klaar') meld('klaar', 'Luistert, maar zet ook je spraakserver (Whisper) aan om opdrachten te verstaan.');
      })
      .catch(() => {});
  }

  function stop() {
    draait?.stop();
    draait = null;
    verderLuisteren = null;
    meld('uit', 'Uit');
  }

  /** Een kort, zacht toontje: Atlas hoorde je. */
  function toon() {
    try {
      const ctx = new AudioContext();
      const t = ctx.currentTime;
      for (const [freq, na] of [
        [880, 0],
        [1318.5, 0.09],
      ]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0, t + na);
        g.gain.linearRampToValueAtTime(0.08, t + na + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + na + 0.35);
        osc.connect(g).connect(ctx.destination);
        osc.start(t + na);
        osc.stop(t + na + 0.4);
      }
      setTimeout(() => void ctx.close(), 800);
    } catch {
      /* geen geluid, dan alleen de bol */
    }
  }

  const zet = (aan: boolean) => {
    localStorage.setItem(SLEUTEL, aan ? '1' : '0');
    if (aan) void start();
    else stop();
  };
  if (heyAtlasAan()) void start();

  return (bediening = {
    zet,
    staat: () => ({ staat, tekst: staatTekst }),
    volg: (l: (staat: HeyStaat, tekst: string) => void) => {
      luisteraars.add(l);
      return () => luisteraars.delete(l);
    },
    /** Na een antwoord: nog even luisteren zonder wekwoord. false als Hey Atlas uit staat of al opneemt. */
    luisterVerder: (ms: number) => (doorpratenAan() && verderLuisteren ? verderLuisteren(ms) : false),
  });
}

type Bediening = {
  zet: (aan: boolean) => void;
  staat: () => { staat: HeyStaat; tekst: string };
  volg: (l: (staat: HeyStaat, tekst: string) => void) => () => boolean;
  luisterVerder: (ms: number) => boolean;
};
let bediening: Bediening | null = null;
/** Voor het tandwiel: aan- en uitzetten en zien wat hij doet. */
export const heyAtlasBediening = () => bediening;
