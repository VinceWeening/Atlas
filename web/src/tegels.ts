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
  /** Nieuwe helderheid in procent; 0 is uit. Alleen bij dimbare lampen. */
  dim?: (helderheid: number) => void;
  /** Details openen: helderheid, kleur, eigen naam en vastzetten. */
  details?: () => void;
  /** Bewerkstand op Vandaag: verplaatsen en losmaken. */
  bewerk?: { eerder: (() => void) | null; later: (() => void) | null; weg: () => void };
};

let dimmen = 0;
/** Of iemand nu over een tegel veegt. Schermen tekenen dan niet opnieuw, anders verspringt de tegel onder je vinger. */
export const dimtNu = () => dimmen > 0;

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

export function maakTegel(a: TegelApparaat, o: TegelOpties) {
  const soort = soortVan(a);
  const dimbaar = a.soort === 'light' && !!a.lamp?.dimbaar && !!o.dim && a.bereikbaar && !o.bewerk;
  const plek = o.plek ? `${o.plek} · ` : '';
  const vak = document.createElement('div');
  vak.className = 'g-tegel-vak';
  vak.dataset.soort = soort;
  vak.dataset.aan = String(!!a.aan || !!o.gestart);

  const knop = document.createElement('button');
  knop.type = 'button';
  knop.className = 'g-tegel';
  knop.dataset.focus = a.id;
  knop.disabled = !a.bereikbaar || a.bediening == null;
  if (a.bediening === 'schakel') knop.setAttribute('aria-pressed', String(!!a.aan));
  knop.setAttribute('aria-busy', String(!!o.bezig));
  const staat = staatTekst(a, o.gestart);
  knop.setAttribute('aria-label', `${a.naam}, ${plek}${staat}${dimbaar ? '. Pijl links of rechts dimt' : ''}`);

  const tekst = document.createElement('span');
  tekst.className = 'g-tegel-tekst';
  const naam = document.createElement('span');
  naam.className = 'g-tegel-naam';
  naam.textContent = a.naam;
  const staatEl = document.createElement('span');
  staatEl.className = 'g-tegel-staat';
  staatEl.textContent = `${plek}${staat}`;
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
  let geenKlik = false;
  knop.addEventListener('click', () => {
    if (geenKlik) { geenKlik = false; return; }
    if (o.bewerk || o.bezig) return;
    o.schakel();
  });

  let lang: ReturnType<typeof setTimeout> | undefined;
  if (o.details && !o.bewerk) {
    knop.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      o.details!();
    });
    knop.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      lang = setTimeout(() => {
        geenKlik = true;
        o.details!();
      }, 550);
    });
    for (const soortEvent of ['pointerup', 'pointercancel', 'pointerleave'] as const) knop.addEventListener(soortEvent, () => clearTimeout(lang));
  }

  if (dimbaar) {
    let start: { x: number; y: number; niveau: number; id: number } | null = null;
    let actief = false;
    let nu = helder;
    let toetsKlaar: ReturnType<typeof setTimeout> | undefined;
    const toon = (n: number) => {
      vak.dataset.aan = String(n > 0);
      niveau.hidden = n === 0;
      niveau.style.setProperty('--niveau', `${n}%`);
      staatEl.textContent = `${plek}${n > 0 ? `Aan · ${n}%` : 'Uit'}`;
    };
    knop.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, niveau: nu, id: e.pointerId };
      actief = false;
    });
    knop.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!actief) {
        // Verticaal bewegen is scrollen; pas bij een duidelijke beweging opzij wordt het dimmen.
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; clearTimeout(lang); return; }
        if (Math.abs(dx) < 10) return;
        actief = true;
        geenKlik = true;
        dimmen++;
        clearTimeout(lang);
        knop.setPointerCapture(e.pointerId);
        vak.classList.add('dimt');
      }
      const breedte = knop.getBoundingClientRect().width || 1;
      nu = Math.round(Math.max(0, Math.min(100, start.niveau + (dx / breedte) * 100)));
      toon(nu);
    });
    const klaar = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (!actief) return;
      actief = false;
      dimmen = Math.max(0, dimmen - 1);
      vak.classList.remove('dimt');
      o.dim!(nu);
    };
    knop.addEventListener('pointerup', klaar);
    knop.addEventListener('pointercancel', klaar);
    knop.addEventListener('lostpointercapture', klaar);
    knop.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      nu = Math.max(0, Math.min(100, nu + (e.key === 'ArrowRight' ? 10 : -10)));
      toon(nu);
      clearTimeout(toetsKlaar);
      toetsKlaar = setTimeout(() => o.dim!(nu), 450);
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
