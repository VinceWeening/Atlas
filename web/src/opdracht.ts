// De opdrachtbalk: typ of zeg wat Atlas moet doen, of stel een vraag. De server begrijpt de zin en voert hem uit, of laat
// een AI antwoorden; hier zit alleen het venster, de microfoon, het antwoord en het lopende gesprek. Spraak gebruikt de spraakherkenning van de browser als die er is (Chrome, Edge,
// Safari op iPhone); anders typ je.

type Antwoord = {
  tekst: string;
  gedaan: boolean;
  scherm?: 'thuis' | 'overzicht' | 'apparaten' | 'cameras';
  begrepen?: string;
  ai?: boolean;
  bron?: 'lokaal' | 'claude';
  bronnen?: { titel: string; url: string }[];
};
type Beurt = { vraag: string; antwoord: string };
/** Een beurt in het lopende gesprek. Ook vaste opdrachten ("lampen uit") staan erin, zodat "en de keuken?" daarna klopt. */
type GesprekBeurt = Beurt & { soort: 'ai' | 'opdracht'; gedaan?: boolean; bron?: Antwoord['bron']; bronnen?: Antwoord['bronnen']; bezig?: boolean; status?: string; onderbroken?: boolean };
// Zoveel beurten gaan mee naar de server; die kiest zelf hoeveel hij gebruikt.
const MEE_NAAR_SERVER = 10;
// Na tien minuten stilte begint een nieuw gesprek; dan gaat een losse vraag niet meer over het vorige onderwerp.
const GESPREK_DUUR = 10 * 60_000;
type Opties = {
  /** Of de opdrachtbalk aan staat in het tandwiel. */
  aan: () => boolean;
  naarScherm: (scherm: NonNullable<Antwoord['scherm']>) => void;
  /** Na een opdracht die iets veranderde: het huis opnieuw ophalen. */
  ververs: () => void;
  /** Voorbeeldzinnen met de echte namen uit het huis. */
  tips: () => string[];
  /** Of een antwoord hardop mag als je iets zei (tandwiel › Spraak en AI). */
  hardop: () => boolean;
  /** Na een gesproken antwoord (uitgesproken of alleen getoond): Atlas mag nog even verder luisteren. */
  naAntwoord?: (antwoord: string) => void;
};

type Herkenning = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
// In de Windows-app (WebView2) bestaat de spraakherkenning van de browser wel, maar hij werkt er niet: hij weigert altijd,
// alsof de microfoon niet mag. Daar dus alleen spraak via de eigen Whisper-server.
const inWindowsApp = '__TAURI_INTERNALS__' in window;
const HerkenningKlasse = inWindowsApp
  ? undefined
  : (((window as unknown as Record<string, unknown>).SpeechRecognition ??
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Herkenning) | undefined);
const kanOpnemen = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
/** Of spreken kan: met de spraakherkenning van de browser, of met een opname voor de eigen Whisper-server. */
export const kanSpraak = !!HerkenningKlasse || kanOpnemen;

import { zonderWekwoord } from './wekwoord-logica';
import { isAfsluiter, isEchteZin, regelLezer, zinnenSplitser } from './gesprek-logica';

/** Hoe het gaat na "Hey Atlas", voor de luisterbol over het scherm als Atlas zelf niet vooraan staat. */
export type BolStaat = 'luistert' | 'denkt' | 'antwoord' | 'fout' | 'weg';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function startOpdracht(opties: Opties) {
  const venster = $<HTMLDialogElement>('opdracht');
  const veld = $<HTMLInputElement>('opdracht-veld');
  const antwoord = $('opdracht-antwoord');
  const tips = $('opdracht-tips');
  const mic = $<HTMLButtonElement>('opdracht-mic');
  const log = $('opdracht-gesprek');
  const stopKnop = $<HTMLButtonElement>('opdracht-stop');
  const gesprek: GesprekBeurt[] = [];
  /** De vraag die nu loopt: afbreken als je Atlas onderbreekt of al iets nieuws vraagt. */
  let lopend: AbortController | null = null;
  let laatsteVraag = 0;
  const geschiedenis: string[] = [];
  let terug = -1;
  let luistert: Herkenning | null = null;
  let bezig = false;

  // Staat er een eigen Whisper-server klaar, dan gaat spraak daarheen: dat blijft thuis en werkt ook in de Windows-app.
  let serverSpraak = false;
  // Beantwoordt een AI vrije vragen, dan staan er ook vragen tussen de voorbeelden.
  let vragen = false;
  let opname: { stop: () => void } | null = null;
  mic.hidden = !HerkenningKlasse;
  fetch('/api/spraak')
    .then((a) => (a.ok ? a.json() : { aan: false }))
    .then((d: { aan: boolean; vragen?: boolean }) => {
      serverSpraak = d.aan && kanOpnemen;
      vragen = !!d.vragen;
      mic.hidden = !HerkenningKlasse && !serverSpraak;
    })
    .catch(() => {});

  const zeg = (tekst: string, soort: 'gewoon' | 'gedaan' | 'fout' | 'luistert' | 'denkt' = 'gewoon') => {
    antwoord.textContent = tekst;
    antwoord.dataset.soort = soort;
    // Opnieuw afspelen: het nieuwe antwoord komt zacht binnen, ook als het vorige er nog stond.
    antwoord.classList.remove('nieuw');
    void antwoord.offsetWidth;
    antwoord.classList.add('nieuw');
  };

  /** Het gesprek met de AI: elke vraag klein, het antwoord eronder, met waar het vandaan komt. */
  const tekenGesprek = () => {
    log.replaceChildren();
    // Tijdens een gesprek geen voorbeelden eronder; die zijn er weer bij een nieuw gesprek.
    tips.hidden = gesprek.length > 0;
    if (!gesprek.length) return;
    const kop = document.createElement('div');
    kop.className = 'opdracht-gesprek-kop';
    const nieuw = document.createElement('button');
    nieuw.type = 'button';
    nieuw.className = 'opdracht-nieuw';
    nieuw.textContent = 'Nieuw gesprek';
    nieuw.addEventListener('click', () => {
      gesprek.length = 0;
      tekenGesprek();
      veld.focus();
    });
    kop.append(nieuw);
    log.append(kop);
    for (const b of gesprek) {
      const vraag = document.createElement('p');
      vraag.className = 'opdracht-vraag';
      vraag.textContent = b.vraag;
      const tekst = document.createElement('p');
      tekst.className = b.soort === 'opdracht' ? 'opdracht-ai opdracht-ai-kort' : 'opdracht-ai';
      if (b.soort === 'opdracht' && b.gedaan) tekst.dataset.gedaan = '';
      if (b.bezig) tekst.dataset.bezig = '';
      tekst.textContent = b.antwoord || (b.bezig ? (b.status ?? 'Even nadenken…') : '');
      if (b.onderbroken) {
        const o = document.createElement('span');
        o.className = 'opdracht-onderbroken';
        o.textContent = ' · onderbroken';
        tekst.append(o);
      }
      log.append(vraag, tekst);
      if (b.soort === 'opdracht' || b.bezig || !b.antwoord) continue;
      const onder = document.createElement('p');
      onder.className = 'opdracht-bron';
      // Klein eronder: dit kwam van een AI, niet uit Home Assistant, en welke pagina's Claude erbij zocht.
      onder.append(b.bron === 'claude' ? 'Claude' : 'lokale AI');
      for (const link of b.bronnen ?? []) {
        const a = document.createElement('a');
        a.href = link.url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = new URL(link.url).hostname.replace(/^www\./, '');
        a.title = link.titel;
        onder.append(' · ', a);
      }
      log.append(onder);
    }
    log.lastElementChild?.scrollIntoView({ block: 'nearest' });
  };

  const tekenTips = () => {
    tips.replaceChildren(
      ...[...opties.tips(), ...(vragen ? ['Wat staat er vandaag nog?', 'Hoe lang moet een ei koken?'] : [])].map((tip) => {
        const knop = document.createElement('button');
        knop.type = 'button';
        knop.className = 'opdracht-tip';
        knop.textContent = tip;
        knop.addEventListener('click', () => {
          veld.value = tip;
          void verstuur(tip, false);
        });
        return knop;
      }),
    );
  };

  function open(spreken = false) {
    if (!opties.aan()) return;
    if (!venster.open) {
      zeg('');
      veld.value = '';
      if (gesprek.length && Date.now() - laatsteVraag > GESPREK_DUUR) gesprek.length = 0;
      tekenGesprek();
      tekenTips();
      venster.showModal();
    }
    veld.focus();
    if (spreken) luister();
  }

  function sluit() {
    luistert?.stop();
    opname?.stop();
    if (venster.open) venster.close();
  }

  /** Atlas meteen stil: het antwoord afbreken en niet verder voorlezen. Wat er al stond blijft staan. */
  function onderbreek() {
    const was = !!lopend || spreker.praat();
    lopend?.abort();
    lopend = null;
    spreker.stop();
    const laatste = gesprek[gesprek.length - 1];
    if (was && laatste && (laatste.bezig || spraakNaAntwoord)) {
      laatste.onderbroken = true;
      laatste.bezig = false;
      tekenGesprek();
    }
    spraakNaAntwoord = false;
    toonStop();
    return was;
  }
  stopKnop.addEventListener('click', () => {
    onderbreek();
    veld.focus();
  });
  /** De stopknop staat er alleen als Atlas nadenkt of praat. */
  function toonStop() {
    stopKnop.hidden = !lopend && !spreker.praat();
  }
  document.getElementById('opdracht-sluit')!.addEventListener('click', sluit);

  /**
   * Hardop voorlezen, zin voor zin, zodat Atlas al praat terwijl de rest van het antwoord nog binnenkomt. Losse zinnen
   * houden ook Chrome en Edge stabiel, die lange zinnen soms halverwege afkappen. klaar() roept terug als alles gezegd is.
   */
  const spreker = (() => {
    const kan = 'speechSynthesis' in window;
    let wachtrij = 0;
    let bijKlaar: (() => void) | null = null;
    let ronde = 0;
    const stem = () => speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('nl'));
    const af = (r: number) => {
      if (r !== ronde) return;
      wachtrij = Math.max(0, wachtrij - 1);
      if (!wachtrij && bijKlaar) {
        const k = bijKlaar;
        bijKlaar = null;
        k();
      }
      toonStop();
    };
    return {
      zeg(tekst: string) {
        if (!kan || !tekst.trim()) return;
        const r = ronde;
        const zin = new SpeechSynthesisUtterance(tekst);
        zin.lang = 'nl-NL';
        const s = stem();
        if (s) zin.voice = s;
        zin.rate = 1.05;
        zin.onend = () => af(r);
        zin.onerror = () => af(r);
        wachtrij += 1;
        speechSynthesis.speak(zin);
        toonStop();
      },
      /** Roept terug zodra alles is uitgesproken, of meteen als er niets te zeggen is. */
      klaar(k: () => void) {
        if (!wachtrij) k();
        else bijKlaar = k;
      },
      stop() {
        ronde += 1;
        wachtrij = 0;
        bijKlaar = null;
        if (kan) speechSynthesis.cancel();
      },
      praat: () => wachtrij > 0 || (kan && speechSynthesis.speaking),
    };
  })();
  // Of het laatste antwoord nog wordt voorgelezen; dan markeert onderbreken het als onderbroken.
  let spraakNaAntwoord = false;

  /**
   * Een vraag of opdracht naar de server. Vraagt om een gestreamd antwoord (één JSON-regel per stukje, zie
   * docs/spoor-b-gesprek.md); een server die dat nog niet kent stuurt gewoon één JSON-antwoord, en dat werkt ook.
   * Loopt er nog een vraag, dan wordt die afgebroken: de nieuwe gaat voor.
   */
  async function verstuur(tekst: string, gesproken: boolean): Promise<(Antwoord & { mislukt?: boolean; afgebroken?: boolean }) | null> {
    tekst = tekst.trim();
    if (!tekst) return null;
    onderbreek();
    const regie = new AbortController();
    lopend = regie;
    bezig = true;
    venster.setAttribute('aria-busy', 'true');
    toonStop();
    geschiedenis.unshift(tekst);
    geschiedenis.splice(10);
    terug = -1;
    if (gesprek.length && Date.now() - laatsteVraag > GESPREK_DUUR) gesprek.length = 0;
    laatsteVraag = Date.now();
    const vorige = gesprek.filter((b) => !b.bezig && b.antwoord).slice(-MEE_NAAR_SERVER).map(({ vraag, antwoord }) => ({ vraag, antwoord }));

    // Je zegt "dankjewel" of "dat was het": dan sluit Atlas het gesprek zelf af, zonder server.
    if (gesproken && isAfsluiter(tekst)) {
      lopend = null;
      bezig = false;
      venster.removeAttribute('aria-busy');
      toonStop();
      const groet = /stop|laat maar|niks|niets/i.test(tekst) ? 'Oké.' : 'Graag gedaan.';
      zeg(groet, 'gedaan');
      veld.value = '';
      if (opties.hardop()) spreker.zeg(groet);
      return { tekst: groet, gedaan: false, afgebroken: true };
    }

    // De vraag staat meteen in het gesprek; het antwoord groeit eronder terwijl het binnenkomt.
    const beurt: GesprekBeurt = { vraag: tekst, antwoord: '', soort: 'ai', bezig: true };
    let getoond = false;
    const toonBeurt = () => {
      if (!getoond) {
        gesprek.push(beurt);
        getoond = true;
      }
      zeg('');
      tekenGesprek();
    };
    // Een vaste opdracht is meestal binnen een fractie van een seconde klaar; pas daarna "nadenken" laten zien.
    const denkt = setTimeout(toonBeurt, 700);
    const zinnen = zinnenSplitser();
    const voorlezen = gesproken && opties.hardop();
    let gestreamd = false;
    try {
      const a = await fetch('/api/opdracht', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/x-ndjson, application/json' },
        body: JSON.stringify({ tekst, gesproken, stroom: true, gesprek: vorige }),
        signal: regie.signal,
      });
      let data: Antwoord & { fout?: string };
      if (a.ok && a.body && (a.headers.get('content-type') ?? '').includes('ndjson')) {
        gestreamd = true;
        data = await leesStroom(a.body, (stuk) => {
          clearTimeout(denkt);
          beurt.antwoord += stuk;
          toonBeurt();
          if (voorlezen) zinnen.voeg(stuk).forEach((z) => spreker.zeg(z));
        }, (status) => {
          clearTimeout(denkt);
          beurt.status = status;
          toonBeurt();
        });
      } else {
        data = (await a.json()) as Antwoord & { fout?: string };
        if (!a.ok) throw new Error(data.fout ?? `Server gaf ${a.status}`);
      }
      clearTimeout(denkt);
      if (regie.signal.aborted) return { tekst: beurt.antwoord, gedaan: false, afgebroken: true };
      beurt.antwoord = data.tekst;
      beurt.bezig = false;
      beurt.bron = data.bron;
      beurt.bronnen = data.bronnen;
      beurt.gedaan = data.gedaan;
      // Een vaste opdracht kort in het gesprek; herschreef de AI de zin, dan zie je wat Atlas ervan maakte.
      if (!data.ai) {
        beurt.soort = 'opdracht';
        if (data.begrepen) beurt.antwoord = `${data.tekst} (begrepen als “${data.begrepen}”)`;
      }
      if (!getoond) gesprek.push(beurt);
      getoond = true;
      gesprek.splice(0, Math.max(0, gesprek.length - 12));
      zeg('');
      tekenGesprek();
      if (voorlezen) {
        // Wat nog niet gezegd is: het staartje van de stroom, of het hele antwoord als er niet gestreamd werd.
        if (gestreamd) spreker.zeg(zinnen.rest());
        else spreker.zeg(data.tekst);
      }
      if (gesproken) {
        spraakNaAntwoord = voorlezen;
        spreker.klaar(() => {
          spraakNaAntwoord = false;
          // Liet het antwoord je naar een ander scherm gaan, of vroeg je intussen al iets nieuws, dan niet verder luisteren.
          if (!data.scherm && !lopend && !regie.signal.aborted) opties.naAntwoord?.(data.tekst);
        });
      }
      if (data.gedaan) {
        opties.ververs();
        // De voorbeelden volgen het huis: was de woonkamer net uitgezet, dan staat er nu "woonkamer aan".
        setTimeout(tekenTips, 900);
      }
      veld.value = '';
      if (data.scherm) {
        opties.naarScherm(data.scherm);
        setTimeout(sluit, 350);
      }
      return data;
    } catch (fout) {
      clearTimeout(denkt);
      if (regie.signal.aborted) return { tekst: beurt.antwoord, gedaan: false, afgebroken: true };
      const uitleg = fout instanceof Error ? fout.message : 'Dat lukte niet';
      if (getoond) gesprek.splice(gesprek.indexOf(beurt), 1);
      tekenGesprek();
      zeg(uitleg, 'fout');
      return { tekst: uitleg, gedaan: false, mislukt: true };
    } finally {
      if (lopend === regie) lopend = null;
      bezig = !!lopend;
      if (!bezig) venster.removeAttribute('aria-busy');
      toonStop();
    }
  }

  /** Leest een gestreamd antwoord: stukjes tekst, eventueel een status ("Agenda bekijken…"), en aan het eind het hele antwoord. */
  async function leesStroom(body: ReadableStream<Uint8Array>, opStuk: (t: string) => void, opStatus: (t: string) => void) {
    const lezer = body.getReader();
    const ontcijfer = new TextDecoder();
    const lees = regelLezer();
    let eind: (Antwoord & { fout?: string }) | null = null;
    let tekst = '';
    for (;;) {
      const { value, done } = await lezer.read();
      for (const r of lees(value ? ontcijfer.decode(value, { stream: !done }) : '', done)) {
        if (r.soort === 'stuk') {
          tekst += r.tekst;
          opStuk(r.tekst);
        } else if (r.soort === 'status') opStatus(r.tekst);
        else if (r.soort === 'fout') throw new Error(r.fout);
        else if (r.soort === 'klaar') eind = r.antwoord as Antwoord;
      }
      if (done) break;
    }
    return eind ?? { tekst, gedaan: false, ai: true };
  }

  function luisterAan(aan: boolean) {
    mic.setAttribute('aria-pressed', String(aan));
    venster.classList.toggle('luistert', aan);
  }

  /** Opnemen tot je even stil bent (of hooguit twintig seconden), dan naar de Whisper-server. */
  async function neemOp() {
    if (opname) {
      opname.stop();
      return;
    }
    let stroom: MediaStream;
    try {
      stroom = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      zeg('Atlas mag de microfoon niet gebruiken.', 'fout');
      return;
    }
    const rec = new MediaRecorder(stroom);
    const delen: Blob[] = [];
    rec.ondataavailable = (e) => delen.push(e.data);
    const ctx = new AudioContext();
    const meter = ctx.createAnalyser();
    meter.fftSize = 512;
    ctx.createMediaStreamSource(stroom).connect(meter);
    const golf = new Uint8Array(meter.fftSize);
    const begin = performance.now();
    let gesproken = false;
    let stilSinds = begin;
    const meet = () => {
      if (rec.state !== 'recording') return;
      meter.getByteTimeDomainData(golf);
      let som = 0;
      for (const w of golf) som += ((w - 128) / 128) ** 2;
      const nu = performance.now();
      if (Math.sqrt(som / golf.length) > 0.04) {
        gesproken = true;
        stilSinds = nu;
      }
      if ((gesproken && nu - stilSinds > 1200) || nu - begin > 20000 || (!gesproken && nu - begin > 5000)) rec.stop();
      else requestAnimationFrame(meet);
    };
    rec.onstop = async () => {
      stroom.getTracks().forEach((t) => t.stop());
      void ctx.close();
      opname = null;
      luisterAan(false);
      if (!gesproken) {
        zeg('Ik hoorde niets.', 'fout');
        return;
      }
      zeg('Even luisteren…', 'luistert');
      const blob = new Blob(delen, { type: rec.mimeType || 'audio/webm' });
      try {
        const a = await fetch('/api/spraak', { method: 'POST', headers: { 'content-type': blob.type.split(';')[0] }, body: blob });
        const d = (await a.json()) as { tekst?: string; fout?: string };
        if (!a.ok) throw new Error(d.fout ?? 'Spraak lukte niet');
        if (!d.tekst) {
          zeg('Ik verstond het niet.', 'fout');
          return;
        }
        veld.value = d.tekst;
        void verstuur(d.tekst, true);
      } catch (fout) {
        zeg(fout instanceof Error ? fout.message : 'Spraak lukte niet', 'fout');
      }
    };
    rec.start();
    opname = { stop: () => rec.state === 'recording' && rec.stop() };
    luisterAan(true);
    zeg('Ik luister…', 'luistert');
    requestAnimationFrame(meet);
  }

  function luister() {
    if (serverSpraak) {
      void neemOp();
      return;
    }
    if (!HerkenningKlasse) {
      zeg(inWindowsApp ? 'Spraak in de Windows-app gaat via je eigen spraakserver (Whisper). Die staat nog niet aan.' : 'Spraak werkt in deze app nog niet. Typ je opdracht.', 'gewoon');
      return;
    }
    if (luistert) {
      luistert.stop();
      return;
    }
    const r = new HerkenningKlasse();
    r.lang = 'nl-NL';
    r.interimResults = true;
    r.continuous = false;
    let klaar = '';
    r.onresult = (e) => {
      const laatste = e.results[e.results.length - 1];
      veld.value = laatste[0].transcript;
      if (laatste.isFinal) klaar = laatste[0].transcript;
    };
    r.onerror = (e) => {
      zeg(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Atlas mag de microfoon niet gebruiken.' : e.error === 'no-speech' ? 'Ik hoorde niets.' : 'Spraak lukte niet. Typ je opdracht.', 'fout');
    };
    r.onend = () => {
      luistert = null;
      luisterAan(false);
      if (klaar) void verstuur(klaar, true);
    };
    luistert = r;
    luisterAan(true);
    zeg('Ik luister…', 'luistert');
    r.start();
  }

  $('opdracht-vorm').addEventListener('submit', (e) => {
    e.preventDefault();
    void verstuur(veld.value, false);
  });
  veld.addEventListener('keydown', (e) => {
    // Pijl omhoog haalt de vorige opdracht terug, zoals in een terminal.
    if (e.key === 'ArrowUp' && geschiedenis.length) {
      terug = Math.min(geschiedenis.length - 1, terug + 1);
      veld.value = geschiedenis[terug];
      e.preventDefault();
    } else if (e.key === 'ArrowDown' && terug >= 0) {
      terug -= 1;
      veld.value = terug >= 0 ? geschiedenis[terug] : '';
      e.preventDefault();
    }
  });
  mic.addEventListener('click', luister);
  // Klik naast het venster sluit het.
  venster.addEventListener('click', (e) => {
    if (e.target === venster) sluit();
  });
  venster.addEventListener('close', () => {
    luistert?.stop();
    opname?.stop();
    // Venster dicht is ook: stil zijn.
    onderbreek();
  });

  document.addEventListener('keydown', (e) => {
    const doel = e.target as HTMLElement;
    const inVeld = !!doel.closest('input, select, textarea, [contenteditable]');
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) {
      if (venster.open) sluit();
      else open();
      e.preventDefault();
    } else if (e.code === 'Space' && e.ctrlKey && !e.altKey && !e.metaKey) {
      // Ctrl+Spatie: meteen spreken, ook als het venster nog dicht is. Nog een keer stopt het luisteren.
      open(true);
      e.preventDefault();
    } else if (e.key === '/' && !inVeld && !document.querySelector('dialog[open]')) {
      open();
      e.preventDefault();
    }
  });

  /** Na "Hey Atlas": de opname naar Whisper, de zin uitvoeren en laten zien, in het venster of in de luisterbol. */
  async function naWekwoord(wav: Blob, bol: (staat: BolStaat, tekst?: string, vraag?: string) => void, o: { verder?: boolean } = {}) {
    const vooraan = document.visibilityState === 'visible' && document.hasFocus();
    if (!serverSpraak) {
      // Zonder eigen Whisper-server alleen met de spraakherkenning van de browser, en dan alleen als Atlas vooraan staat.
      if (vooraan && HerkenningKlasse) open(true);
      else bol('fout', 'Voor Hey Atlas is de spraakserver (Whisper) nodig.');
      return;
    }
    if (vooraan) {
      open();
      zeg('Even luisteren…', 'luistert');
    } else bol('denkt', 'Even luisteren…');
    let tekst = '';
    try {
      const a = await fetch('/api/spraak', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav });
      const d = (await a.json()) as { tekst?: string; fout?: string };
      if (!a.ok) throw new Error(d.fout ?? 'Spraak lukte niet');
      // In een lopend gesprek zei je geen wekwoord; dan niets weghalen ("hoeveel XP heb ik in Atlas Seasons?").
      tekst = o.verder ? (d.tekst ?? '').trim() : zonderWekwoord(d.tekst ?? '');
      // Verder luisteren zonder wekwoord: wat Whisper van achtergrondgeluid maakt is geen vraag.
      if (o.verder && !isEchteZin(tekst)) {
        if (vooraan) zeg('');
        else bol('weg');
        return;
      }
    } catch (fout) {
      const uitleg = fout instanceof Error ? fout.message : 'Spraak lukte niet';
      if (vooraan) zeg(uitleg, 'fout');
      else bol('fout', uitleg);
      return;
    }
    if (!tekst) {
      if (vooraan) zeg('Ik verstond het niet.', 'fout');
      else bol('fout', 'Ik verstond het niet.');
      return;
    }
    if (vooraan) veld.value = tekst;
    else bol('denkt', 'Even nadenken…', tekst);
    const data = await verstuur(tekst, true);
    if (vooraan) return;
    if (data?.afgebroken && !data.tekst) bol('weg');
    else bol(data?.mislukt ? 'fout' : 'antwoord', data?.tekst || 'Dat lukte niet.', tekst);
  }

  /** Atlas staat vooraan en hoorde "Hey Atlas": het venster open, luisterend. */
  function toonLuisteren() {
    open();
    luisterAan(true);
    zeg('Ik luister…', 'luistert');
  }

  /** Hey Atlas luistert na een antwoord nog even: dat laten zien. */
  function toonVerderLuisteren() {
    if (!venster.open) return;
    luisterAan(true);
    zeg('Ik luister nog even… zeg “dankjewel” als je klaar bent.', 'luistert');
  }
  function verderVoorbij() {
    luisterAan(false);
    if (antwoord.dataset.soort === 'luistert') zeg('');
  }

  return { open, naWekwoord, toonLuisteren, toonVerderLuisteren, verderVoorbij, onderbreek, stopLuisteren: () => luisterAan(false), praat: spreker.praat };
}
