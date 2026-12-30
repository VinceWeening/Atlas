// Tegels zoals in een home-app. Tik = aan/uit (of een scène starten). Vegen over een dimbare lamp = helderheid.
// Lang drukken of rechtsklikken = details. Met het toetsenbord: Enter of spatie schakelt, pijl links/rechts dimt.

export type TegelApparaat = {
  id: string;
  naam: string;
  soort: string;
  tekst: string;
  aan: boolean | null;
  bediening: 'schakel' | 'start' | null;
  bereikbaar: boolean;
  lamp?: { rgb?:boolean; helderheid: number | null; dimbaar: boolean; kleurtemp: { min: number; max: number; nu: number | null } | null } | null;
};

export type TegelOpties = {
  /** Ruimte onder de naam, zoals Woonkeuken. */
  plek?: string;
  /** Er is een opdracht onderweg. */
  bezig?: boolean;
  /** Een scène is net gestart; even laten zien. */
  gestart?: boolean;
  /** Tik: schakelen of starten. */
  schakel: () => void;
  /**
   * Nieuwe helderheid in procent; 0 is uit. Alleen bij dimbare lampen. `sinds` is wanneer het gebaar begon
   * (performance.now): kwam daarna al een andere opdracht, dan is deze achterhaald.
   */
  dim?: (helderheid: number, sinds?: number) => void;
  /** Details openen: helderheid, kleur, eigen naam en vastzetten. */
  details?: () => void;
  /** Bewerkstand op Vandaag: verplaatsen en losmaken. */
  bewerk?: { eerder: (() => void) | null; later: (() => void) | null; weg: () => void };
};

// Na een veeg of lang indrukken kan de browser de klik richten op een ander element
// (bijvoorbeeld de knop in het net geopende venster). Een volgende aanraking begint altijd schoon.
let slikKlik = false;
let bewogen = false;
let beginTik: PointerEvent | undefined;

// Een klik bestaat uit indrukken en loslaten op dezelfde knop. Wordt een tegel daartussen vervangen (nieuwe stand,
// dimopdracht die net vertrekt), dan stuurt de browser de klik nergens heen en is je tik weg. Zolang een knop is
// ingedrukt, tekenen de schermen daarom niet; wat ze oversloegen halen ze direct na het loslaten in.
let ingedrukt = false;
let overgeslagen = false;
let losStraks: ReturnType<typeof setTimeout> | undefined;
function drukIn(doel: EventTarget | null) {
  clearTimeout(losStraks);
  if (doel instanceof Element && doel.closest('.g-app button')) ingedrukt = true;
}
function laatLos() {
  clearTimeout(losStraks);
  ingedrukt = false;
  if (!overgeslagen) return;
  overgeslagen = false;
  setTimeout(() => document.dispatchEvent(new Event('atlas-losgelaten')));
}
document.addEventListener('keydown', (e) => { if (e.key === ' ') drukIn(e.target); }, true);
document.addEventListener('keyup', (e) => { if (e.key === ' ' && ingedrukt) losStraks = setTimeout(laatLos); }, true);
window.addEventListener('blur', laatLos);

document.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  if (e.button === 0) drukIn(e.target);
  slikKlik = bewogen = false;
  beginTik = e.target instanceof Element && e.target.closest('.g-app[data-scherm="huis"] button') ? e : undefined;
}, true);
function controleerVeeg(e: PointerEvent) {
  if (beginTik?.pointerId !== e.pointerId) return;
  if (Math.hypot(e.clientX - beginTik.clientX, e.clientY - beginTik.clientY) >= 10) slikKlik = bewogen = true;
  if (e.type === 'pointerup' && e.pointerType !== 'mouse' && e.timeStamp - beginTik.timeStamp >= 550) slikKlik = true;
  if (e.type !== 'pointermove') beginTik = undefined;
}
document.addEventListener('pointermove', controleerVeeg, true);
document.addEventListener('pointerup', controleerVeeg, true);
document.addEventListener('pointercancel', controleerVeeg, true);
// De klik volgt op een telefoon pas even na het loslaten. Na vegen of vasthouden komt er geen klik meer.
document.addEventListener('pointerup', () => {
  if (!ingedrukt) return;
  if (slikKlik) laatLos();
  else losStraks = setTimeout(laatLos, 120);
}, true);
document.addEventListener('pointercancel', laatLos, true);
// Een range-input reageert al op de synthetische mousedown, vóór de klik.
document.addEventListener('touchend', (e) => {
  if (slikKlik && e.cancelable) e.preventDefault();
}, { capture: true, passive: false });
document.addEventListener('mousedown', (e) => {
  if (!slikKlik) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
document.addEventListener('click', (e) => {
  laatLos();
  if (!slikKlik || !e.detail) return;
  slikKlik = false;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

let dimmen = 0;
/** Of iemand nu een knop indrukt of over een tegel veegt. Schermen tekenen dan niet opnieuw: zie `ingedrukt`. */
export function dimtNu() {
  if (ingedrukt) overgeslagen = true;
  return ingedrukt || dimmen > 0;
}

/** Voor wie na een antwoord een hele lijst vervangt: wacht tot de knop die nu is ingedrukt is losgelaten. */
export function naLoslaten(): Promise<void> {
  if (!ingedrukt) return Promise.resolve();
  overgeslagen = true;
  return new Promise((klaar) => document.addEventListener('atlas-losgelaten', () => klaar(), { once: true }));
}

export type Soort = 'lamp' | 'tv' | 'scene' | 'schakel';
export const soortVan = (a: Pick<TegelApparaat, 'soort'>): Soort =>
  a.soort === 'light' ? 'lamp' : a.soort === 'media_player' ? 'tv' : a.soort === 'scene' || a.soort === 'script' ? 'scene' : 'schakel';

/** Wat er onder de naam staat. */
export function staatTekst(a: TegelApparaat, gestart = false) {
  if (!a.bereikbaar) return 'Niet bereikbaar';
  if (a.soort === 'ledpaneel') return gestart ? 'Verstuurd' : a.tekst;
  if (a.bediening === 'start') return gestart ? 'Gestart' : a.soort === 'script' ? 'Script' : 'Scène';
  if (a.soort === 'light') return a.aan ? (a.lamp?.helderheid != null ? `Aan · ${a.lamp.helderheid}%` : 'Aan') : 'Uit';
  if (a.soort === 'media_player') return a.tekst || (a.aan ? 'Aan' : 'Uit');
  return a.aan ? 'Aan' : 'Uit';
}

const PAD: Record<string, string> = {
  lamp: '<path d="M9 18h6"/><path d="M10 21.5h4"/><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A4.7 4.7 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.8 1.2 1.5 1.4 2.5"/>',
  spots: '<path d="M12 2v5"/><path d="M6 7h12l4 9H2l4-9Z"/><path d="M9.17 16a3 3 0 1 0 5.66 0"/>',
  bureau: '<path d="m14 5-3 3 2 7 8-8-7-2Z"/><path d="m14 5-3 3-3-3 3-3 3 3Z"/><path d="M9.5 6.5 4 12l3 6"/><path d="M3 22v-2c0-1.1.9-2 2-2h4a2 2 0 0 1 2 2v2H3Z"/>',
  hanglamp: '<path d="M12 2.5v6"/><path d="M4.5 15.5a7.5 7.5 0 0 1 15 0z"/><path d="M9.8 18.5a2.2 2.2 0 0 0 4.4 0"/>',
  buiten: '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2.5"/><path d="m16.5 2.5-4.5 4.5-4.5-4.5"/>',
  speaker: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><circle cx="12" cy="14" r="3.5"/><path d="M12 6.5h.01"/>',
  schakel: '<path d="M12 2.5v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>',
  scene: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
  film: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  maan: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  zoek: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  speel: '<path d="M8 5.5v13l10.5-6.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  klok: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
  huis: '<path d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-5.6H9.2v5.6H5A1.5 1.5 0 0 1 3.5 19z"/>',
  koffer: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 12.5h18"/>',
  bestek: '<path d="M6 2.5v7a2.5 2.5 0 0 0 5 0v-7"/><path d="M8.5 2.5v19"/><path d="M18 2.5c-2 1.4-3 3.6-3 6.5v3h3v9.5"/>',
  rolluik: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 8h18M3 12h18M3 16h18"/>',
  paneel: '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 10.5h.01M9 10.5h.01M12 10.5h.01M15 10.5h.01M18 10.5h.01M6 13.5h.01M9 13.5h.01M12 13.5h.01M15 13.5h.01M18 13.5h.01"/>',
  tekst: '<path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/>',
  voetbal: '<circle cx="12" cy="12" r="9"/><path d="m12 7.5 4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3v4.5M16 10.4l4.3-1.4M14.5 15.1l2.7 3.7M9.5 15.1l-2.7 3.7M8 10.4 3.7 9"/>',
  darts: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/><path d="m13 11 7-7M17 4h3v3"/>',
  score: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14"/><path d="M7 10v4M16 10h2v2h-2v2h2"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  bericht: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12Z"/>',
  ventilator: '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7 2 0 3 2 2 4l-4 3"/><path d="M14 12c4 0 7 1 7 4 0 2-2 3-4 2l-3-4"/><path d="M12 14c0 4-1 7-4 7-2 0-3-2-2-4l4-3"/><path d="M10 12c-4 0-7-1-7-4 0-2 2-3 4-2l3 4"/>',
};

/** Een passend icoon bij naam en soort: een bureaulamp, spots, buitenlamp, tv, speaker, of een scène voor de nacht. */
export function icoonVoor(a: Pick<TegelApparaat, 'id' | 'naam' | 'soort'>) {
  const t = `${a.id} ${a.naam}`.toLowerCase();
  if (a.soort === 'ledpaneel') {
    const deel = a.id.split('.')[1] ?? '';
    return deel.startsWith('bericht_') ? 'bericht' : ({ aan: 'paneel', tekst: 'tekst', voetbal: 'voetbal', darts: 'darts', score: 'score', stop: 'stop' } as Record<string, string>)[deel] ?? 'paneel';
  }
  if (a.soort === 'scene' || a.soort === 'script') {
    if (/nacht|slaap|slapen|bed/.test(t)) return 'maan';
    if (/tv|film|kijken/.test(t)) return 'film';
    if (/dinner|diner|eten/.test(t)) return 'bestek';
    if (/afwezig|reizen|vakantie|weg\b/.test(t)) return 'koffer';
    if (/thuis/.test(t)) return 'huis';
    return 'scene';
  }
  if (a.soort === 'media_player') return /tv|beamer|televisie/.test(t) ? 'tv' : 'speaker';
  if (a.soort === 'cover') return 'rolluik';
  if (a.soort === 'fan') return 'ventilator';
  if (a.soort === 'light') {
    if (/bureau/.test(t)) return 'bureau';
    if (/tuin|terras|gevel|buiten|uitbouw|voordeur|wand/.test(t)) return 'buiten';
    if (/eettafel|hang/.test(t)) return 'hanglamp';
    if (/spot/.test(t)) return 'spots';
    if (/ambilight|tv/.test(t)) return 'tv';
    return 'lamp';
  }
  return 'schakel';
}

/** Een los icoon als SVG, in de kleur van de tekst eromheen. */
export function icoon(naam: string, maat = 22) {
  const span = document.createElement('span');
  span.className = 'g-icoon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${maat}" height="${maat}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PAD[naam] ?? PAD.schakel}</svg>`;
  return span;
}

function knopje(tekst: string, label: string, klik: () => void) {
  const k = document.createElement('button');
  k.type = 'button';
  k.className = 'g-tegel-actie';
  k.textContent = tekst;
  k.setAttribute('aria-label', label);
  k.addEventListener('click', (e) => {
    e.stopPropagation();
    klik();
  });
  return k;
}

/** Eén verborgen uitleg voor alle dimbare tegels; aria-describedby werkt in elke schermlezer. */
function dimUitleg() {
  const id = 'dim-uitleg';
  if (!document.getElementById(id)) {
    const uitleg = document.createElement('span');
    uitleg.id = id;
    uitleg.hidden = true;
    uitleg.textContent = 'Veeg opzij of gebruik pijl links en rechts om te dimmen.';
    document.body.append(uitleg);
  }
  return id;
}

export function maakTegel(a: TegelApparaat, o: TegelOpties) {
  const soort = soortVan(a);
  const dimbaar = a.soort === 'light' && !!a.lamp?.dimbaar && !!o.dim && a.bereikbaar && !o.bewerk;
  const plek = o.plek ? `${o.plek} · ` : '';
  const vak = document.createElement('div');
  vak.className = 'g-tegel-vak';
  vak.dataset.soort = soort;
  if (soort === 'scene' && a.naam.length > 23) vak.classList.add('g-scene-lange-naam');
  vak.dataset.aan = String(!!a.aan || !!o.gestart);

  const knop = document.createElement('button');
  knop.type = 'button';
  knop.className = 'g-tegel';
  knop.dataset.focus = a.id;
  knop.disabled = !a.bereikbaar || a.bediening == null;
  if (a.bediening === 'schakel') knop.setAttribute('aria-pressed', String(!!a.aan));
  knop.setAttribute('aria-busy', String(!!o.bezig));
  const staat = staatTekst(a, o.gestart);
  if (dimbaar) knop.setAttribute('aria-describedby', dimUitleg());

  const tekst = document.createElement('span');
  tekst.className = 'g-tegel-tekst';
  const naam = document.createElement('span');
  naam.className = 'g-tegel-naam';
  naam.textContent = a.naam;
  // De hele naam als muishint, alleen als hij is afgekapt; anders leest een schermlezer hem dubbel.
  knop.addEventListener('pointerenter', () => {
    if (naam.scrollHeight > naam.clientHeight + 1 || naam.scrollWidth > naam.clientWidth + 1) knop.title = a.naam;
    else knop.removeAttribute('title');
  });
  const staatEl = document.createElement('span');
  staatEl.className = 'g-tegel-staat';
  staatEl.textContent = `${plek}${staat}`;
  if (a.bediening === 'start' && (o.gestart || o.bezig)) {
    staatEl.textContent = o.bezig ? 'Starten…' : 'Gestart';
  }
  tekst.append(naam, staatEl);
  const niveau = document.createElement('span');
  niveau.className = 'g-tegel-niveau';
  niveau.setAttribute('aria-hidden', 'true');
  const helder = a.aan ? (a.lamp?.helderheid ?? 100) : 0;
  if (a.soort === 'light' && a.lamp?.dimbaar && a.aan && a.lamp.helderheid != null) niveau.style.setProperty('--niveau', `${helder}%`);
  else niveau.hidden = true;
  const bol = icoon(icoonVoor(a));
  bol.classList.add('g-tegel-icoon');
  knop.append(bol, tekst, niveau);
  vak.append(knop);

  // Na vegen of lang drukken geen klik meer laten volgen.
  knop.addEventListener('click', () => {
    // Een lamp mag je ook tikken terwijl hij nog dimt: de nieuwste wens wint. Een scène start je maar één keer.
    if (o.bewerk || (o.bezig && a.bediening === 'start')) return;
    bevestigDimstand?.();
    o.schakel();
  });

  let lang: ReturnType<typeof setTimeout> | undefined;
  /** Past de getoonde dimstand toe voordat de knop die stand omschakelt. */
  let bevestigDimstand: (() => void) | undefined;
  let langGedrukt = false;
  if (o.details && !o.bewerk) {
    knop.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (e instanceof PointerEvent && e.pointerType === 'touch') return;
      clearTimeout(lang);
      if (!slikKlik) o.details!();
    });
    knop.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || e.pointerType === 'mouse') return;
      langGedrukt = false;
      lang = setTimeout(() => { langGedrukt = !slikKlik; }, 550);
    });
    knop.addEventListener('pointerup', (e) => {
      if (!e.isPrimary || !langGedrukt) return;
      langGedrukt = false;
      if (bewogen) return;
      slikKlik = true;
      o.details!();
    });
    for (const soortEvent of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      knop.addEventListener(soortEvent, () => { clearTimeout(lang); langGedrukt = false; });
    }
  }

  if (dimbaar) {
    let start: { x: number; y: number; breedte: number; niveau: number; id: number; tijd: number } | null = null;
    let actief = false;
    let nu = helder;
    let toetsKlaar: ReturnType<typeof setTimeout> | undefined;
    let toetsSinds: number | undefined;
    bevestigDimstand = () => {
      if (toetsKlaar === undefined) return;
      clearTimeout(toetsKlaar);
      toetsKlaar = undefined;
      const sinds = toetsSinds;
      toetsSinds = undefined;
      o.dim!(nu, sinds);
    };
    const toon = (n: number) => {
      vak.dataset.aan = String(n > 0);
      niveau.hidden = n === 0;
      niveau.style.setProperty('--niveau', `${n}%`);
      staatEl.textContent = `${plek}${n > 0 ? `Aan · ${n}%` : 'Uit'}`;
    };
    knop.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const breedte = knop.getBoundingClientRect().width || 1;
      start = { x: e.clientX, y: e.clientY, breedte, niveau: nu, id: e.pointerId, tijd: performance.now() };
      actief = false;
    });
    const dimstand = (begin: NonNullable<typeof start>, x: number) =>
      Math.round(Math.max(0, Math.min(100, begin.niveau + ((x - begin.x) / begin.breedte) * 100)));
    knop.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!actief) {
        // Verticaal of schuin bewegen is scrollen. Pas bij een duidelijke beweging opzij (minstens twee keer zo ver
        // opzij als omhoog of omlaag) wordt het dimmen.
        const opzij = Math.abs(dx) >= 10 && Math.abs(dx) >= 2 * Math.abs(dy);
        if (!opzij && Math.abs(dy) > 12) { start = null; clearTimeout(lang); return; }
        if (!opzij) return;
        actief = true;
        slikKlik = true;
        dimmen++;
        clearTimeout(lang);
        knop.setPointerCapture(e.pointerId);
        vak.classList.add('dimt');
      }
      nu = dimstand(start, e.clientX);
      toon(nu);
    });
    const klaar = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const begin = start;
      start = null;
      if (!actief) return;
      actief = false;
      dimmen = Math.max(0, dimmen - 1);
      vak.classList.remove('dimt');
      nu = e.type === 'pointerup' ? dimstand(begin, e.clientX) : begin.niveau;
      toon(nu);
      if (e.type !== 'pointerup') return;
      o.dim!(nu, begin.tijd);
      document.dispatchEvent(new Event('atlas-gedimd'));
    };
    knop.addEventListener('pointerup', klaar);
    knop.addEventListener('pointercancel', klaar);
    knop.addEventListener('lostpointercapture', (e) => {
      // De tekst of het pictogram kan eerst impliciete touch-capture hebben gehad.
      if (e.target === knop) klaar(e);
    });
    knop.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      nu = Math.max(0, Math.min(100, nu + (e.key === 'ArrowRight' ? 10 : -10)));
      toon(nu);
      clearTimeout(toetsKlaar);
      toetsSinds ??= performance.now();
      toetsKlaar = setTimeout(() => {
        const sinds = toetsSinds;
        toetsKlaar = undefined;
        toetsSinds = undefined;
        o.dim!(nu, sinds);
      }, 450);
    });
  }

  if (o.bewerk) {
    vak.classList.add('bewerk');
    knop.setAttribute('aria-disabled', 'true');
    knop.tabIndex = -1;
    const acties = document.createElement('div');
    acties.className = 'g-tegel-acties';
    if (o.bewerk.eerder) acties.append(knopje('‹', `${a.naam} eerder zetten`, o.bewerk.eerder));
    acties.append(knopje('−', `${a.naam} losmaken van Vandaag`, o.bewerk.weg));
    if (o.bewerk.later) acties.append(knopje('›', `${a.naam} later zetten`, o.bewerk.later));
    vak.append(acties);
  }
  return vak;
}
