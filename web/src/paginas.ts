// De schermen Apparaten (alles wat gekoppeld is, per ruimte) en Camera's (alle camera's tegelijk).
import { cameraInstelling } from './huis-ui';
import { isLed } from './ledpaneel';
import { meldFout, post, toonActie, toonBevestiging, wisBevestiging, wisFout } from './melding';
import { maakVloeiendbeeld, vloeiendAan, zetVloeiend } from './livebeeld';
import { alleenLadend, legUitRond, vervangMetFocus } from './dom';

type Apparaat = {
  id: string;
  naam: string;
  soort: string;
  tekst: string;
  aan: boolean | null;
  bediening: 'schakel' | 'start' | null;
  bereikbaar: boolean;
};
type Ruimte<A> = { id: string; naam: string; verdieping: string | null; apparaten: A[] };
type Camera = { id: string; naam: string };
type CameraOptie = {
  id: string;
  naam: string;
  soort: 'switch' | 'light' | 'siren' | 'select' | 'number' | 'button';
  aan: boolean | null;
  waarde: string | number | null;
  keuzes?: string[];
  min?: number;
  max?: number;
  stap?: number;
  eenheid?: string;
  bereikbaar: boolean;
};

function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}

const FILTERS: [string, string, string[] | null][] = [
  ['alles', 'Alles', null],
  ['lampen', 'Lampen', ['light']],
  ['schakelaars', 'Schakelaars', ['switch', 'fan', 'input_boolean', 'cover']],
  ['sensoren', 'Sensoren', ['sensor', 'binary_sensor', 'climate', 'weather', 'lock']],
  ['media', 'Media', ['media_player', 'vacuum']],
  ['scenes', 'Scènes', ['scene', 'script']],
  ['personen', 'Personen', ['person']],
];

const staat = { filter: 'alles', zoek: '', bewerkt: null as string | null };

type Huis<A> = {
  data: () => { ruimtes: Ruimte<A>[]; overig: A[] } | null;
  /** Wat een tegel kan veranderen buiten de gegevens van de apparaten zelf. */
  sleutel: () => string;
  /** Uitleg als het huis niet bereikbaar is, anders leeg. */
  storing: () => string;
  opnieuw: () => Promise<unknown>;
  /** Dezelfde tegels als op Ruimtes: tik schakelt, vegen dimt, ••• opent het venster. */
  tegels: (apparaten: A[]) => HTMLElement[];
  hernoem: (id: string, naam: string) => Promise<boolean>;
  /** De naam die je zelf gaf, of leeg als het apparaat zijn oorspronkelijke naam heeft. */
  eigenNaam: (id: string) => string;
};

const svg = (pad: string, vul = false) =>
  `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="${vul ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${pad}</svg>`;

// Kleine lijn-iconen per soort apparaat, zodat lange lijsten niet allemaal op elkaar lijken.
const ICONEN: Record<string, string> = {
  light: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
  switch: '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/>',
  input_boolean: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="16" cy="12" r="2"/>',
  fan: '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7s2 5-2 7M14 12c4 0 7 1 7 4s-5 2-7-2M12 14c0 4-1 7-4 7s-2-5 2-7M10 12c-4 0-7-1-7-4s5-2 7 2"/>',
  cover: '<path d="M4 4h16M5 4v16h14V4M5 9h14M5 14h14"/>',
  sensor: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z"/>',
  binary_sensor: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  climate: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 11v6"/>',
  weather: '<path d="M7 18a4 4 0 1 1 .5-8A5.5 5.5 0 0 1 18 11a3.5 3.5 0 0 1 0 7z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  media_player: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>',
  vacuum: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>',
  scene: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  script: '<path d="m8 6-5 6 5 6M16 6l5 6-5 6"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
const icoon = (soort: string) => {
  const span = maak('span', 'soort-icoon');
  span.innerHTML = svg(ICONEN[soort] ?? '<circle cx="12" cy="12" r="4"/>');
  return span;
};

// Apparaten zonder ruimte, in groepen in plaats van één grote bak.
const GROEPEN: [string, string[]][] = [
  ['Scènes en scripts', ['scene', 'script']],
  ['Lampen en schakelaars', ['light', 'switch', 'fan', 'input_boolean', 'cover']],
  ['Media', ['media_player', 'vacuum']],
  ['Sensoren', ['sensor', 'binary_sensor', 'climate', 'weather', 'lock']],
  ['Personen', ['person']],
];

/** Breedte van een kaart op een groot scherm, in delen: één tegel is 1, twee of vier tegels 2, anders 3. */
export const deelBreedte = (tegels: number) =>
  String(tegels === 1 ? 1 : tegels === 3 || tegels > 4 ? 3 : 2);
/** Een raster van drie kolommen houdt soms één smalle kaart over op de laatste rij. Die vult dan de hele rij. */
export function vulLaatsteRij(kaarten: HTMLElement[]) {
  let rij: HTMLElement[] = [], vol = 0;
  for (const kaart of kaarten) {
    const deel = Number(kaart.dataset.breedte ?? 2);
    if (vol + deel > 3) { rij = []; vol = 0; }
    rij.push(kaart);
    vol += deel;
  }
  const alleen = kaarten.length > 1 && rij.length === 1 && vol < 3 ? rij[0] : undefined;
  for (const kaart of kaarten) kaart.toggleAttribute('data-alleen', kaart === alleen);
}

export function maakApparaten<A extends Apparaat>(huis: Huis<A>) {
  const pagina = document.getElementById('pagina-apparaten')!;
  const zoek = pagina.querySelector<HTMLInputElement>('#apparaten-zoek')!;
  const filters = pagina.querySelector<HTMLElement>('#apparaten-filters')!;
  const lijst = pagina.querySelector<HTMLElement>('#apparaten-lijst')!;
  const storing = maak('div', 'huis-storing');
  const storingTekst = maak('p');
  storingTekst.setAttribute('role', 'status');
  const opnieuw = maak('button', 'g-pil g-mat', 'Opnieuw proberen');
  opnieuw.type = 'button';
  opnieuw.addEventListener('click', async () => {
    // Niet uitzetten: dan raakt de knop de focus kwijt terwijl Atlas het probeert.
    if (opnieuw.getAttribute('aria-busy') === 'true') return;
    opnieuw.setAttribute('aria-busy', 'true');
    const vanHier = document.activeElement === opnieuw;
    opnieuw.textContent = 'Verbinden…';
    await huis.opnieuw();
    opnieuw.textContent = 'Opnieuw proberen';
    opnieuw.removeAttribute('aria-busy');
    // Is de storing voorbij, dan verder bij wat er terug is.
    if (vanHier && storing.hidden) lijst.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  });
  storing.append(storingTekst, opnieuw);
  storing.hidden = true;
  lijst.before(storing);

  let vorige = '';
  // Open of dicht per ruimte blijft bewaard. Op een groot scherm staan ze standaard open, op een telefoon dicht.
  const STAND_SLEUTEL = 'atlas-apparaten-open';
  const kamerStand = new Map<string, boolean>(Object.entries((() => {
    try { return JSON.parse(localStorage.getItem(STAND_SLEUTEL) ?? '{}') as Record<string, boolean>; } catch { return {}; }
  })()).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'));
  const breed = matchMedia('(min-width: 700px)');
  /** Op een telefoon staat één ruimte al open, zodat je meteen apparaten ziet. Welke, ligt vast tot je herlaadt. */
  let eersteOpen: string | undefined;
  const bewaarStand = () => {
    try { localStorage.setItem(STAND_SLEUTEL, JSON.stringify(Object.fromEntries(kamerStand))); } catch { /* privémodus */ }
  };
  const soort = maak('select', 'inst-veld huis-soort');
  soort.setAttribute('aria-label', 'Soort apparaat');
  soort.addEventListener('change', () => {
    staat.filter = soort.value;
    teken();
  });
  const kamer = maak('select', 'inst-veld huis-kamer');
  kamer.setAttribute('aria-label', 'Ruimte');
  // Ook tijdens het laden staat er al wat je kiest; de ruimtes komen erbij zodra ze er zijn.
  kamer.append(new Option('Alle ruimtes', ''));
  kamer.addEventListener('change', () => teken());
  let opties = '';
  filters.before(kamer);
  filters.after(soort);
  for (const [id, naam] of FILTERS) {
    const knop = maak('button', undefined, naam);
    knop.type = 'button';
    knop.dataset.filter = id;
    knop.addEventListener('click', () => {
      staat.filter = id;
      teken();
    });
    filters.append(knop);
  }
  zoek.addEventListener('input', () => {
    staat.zoek = zoek.value.trim().toLowerCase();
    teken();
  });

  /**
   * Zet de naam om in een tekstvak met opslaan en annuleren ernaast. Enter slaat op, Escape laat het zoals het was, leeg
   * zet de oorspronkelijke naam terug. Buiten het veld tikken slaat nooit stil iets op.
   */
  let sluitOpen: (() => boolean) | null = null;
  function bewerkNaam(a: A, plek: HTMLElement) {
    if (sluitOpen && !sluitOpen()) return;
    staat.bewerkt = a.id;
    const oud = huis.eigenNaam(a.id);
    const regel = plek.closest<HTMLElement>('.apparaat');
    const vindNaamKnop = () => lijst.querySelector<HTMLElement>(`[data-focus="${CSS.escape(a.id + ':naam')}"]`);
    if (regel) regel.dataset.bewerkt = '';
    const veld = maak('input', 'inst-veld naam-veld');
    veld.value = a.naam;
    veld.maxLength = 60;
    veld.setAttribute('aria-label', `Nieuwe naam voor ${a.naam}, leeg laten voor de oorspronkelijke naam`);
    let klaar = false;
    const sleutelFout = 'naam:' + a.id;
    const gewijzigd = () => veld.value.trim() !== a.naam;
    /** Terug naar de gewone regel zonder de lijst opnieuw op te bouwen: een tik op iets anders gaat dan niet verloren. */
    const herstel = (focus: boolean) => {
      if (klaar) return;
      klaar = true;
      wisFout(sleutelFout);
      sluitOpen = null;
      staat.bewerkt = null;
      vorige = '';
      plek.textContent = a.naam;
      if (regel) delete regel.dataset.bewerkt;
      if (focus) vindNaamKnop()?.focus({ preventScroll: true });
    };
    const slaOp = async () => {
      if (klaar || veld.readOnly) return;
      if (!gewijzigd()) return herstel(true);
      wisFout(sleutelFout);
      wisBevestiging();
      veld.removeAttribute('aria-invalid');
      veld.readOnly = nee.disabled = true;
      ja.setAttribute('aria-busy', 'true');
      const gelukt = await huis.hernoem(a.id, veld.value.trim());
      veld.readOnly = nee.disabled = false;
      ja.removeAttribute('aria-busy');
      if (!gelukt) {
        veld.setAttribute('aria-invalid', 'true');
        veld.focus();
        meldFout(`${a.naam} · Naam niet opgeslagen`, sleutelFout, () => void slaOp());
        return;
      }
      klaar = true;
      sluitOpen = null;
      staat.bewerkt = null;
      vorige = '';
      teken();
      vindNaamKnop()?.focus({ preventScroll: true });
      const zetTerug = async () => {
        wisFout(sleutelFout);
        if (await huis.hernoem(a.id, oud)) toonBevestiging('Naam teruggezet');
        else meldFout(`${veld.value.trim() || a.naam} · Oude naam niet teruggezet`, sleutelFout, () => void zetTerug());
        vindNaamKnop()?.focus({ preventScroll: true });
      };
      toonActie('Naam opgeslagen', 'Ongedaan maken', () => void zetTerug(), { terug: vindNaamKnop });
    };
    const naamKnop = (pad: string, label: string, klik: () => void) => {
      const k = maak('button', 'icoon-knop');
      k.type = 'button';
      k.setAttribute('aria-label', label);
      k.title = label;
      k.innerHTML = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${pad}"/></svg>`;
      k.addEventListener('click', klik);
      return k;
    };
    const ja = naamKnop('m5 12.5 4.5 4.5L19 7.5', 'Naam opslaan', () => void slaOp());
    ja.classList.add('naam-ja');
    const nee = naamKnop('m6 6 12 12M18 6 6 18', 'Annuleren', () => herstel(true));
    const vak = maak('span', 'naam-bewerk');
    vak.append(veld, ja, nee);
    veld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void slaOp();
      if (e.key === 'Escape') {
        e.preventDefault();
        herstel(true);
      }
    });
    // Niets veranderd en je tikt ergens anders: het veld gaat dicht. Met een nieuwe naam blijft het open tot je kiest.
    vak.addEventListener('focusout', (e) => {
      if (!vak.contains(e.relatedTarget as Node | null) && !gewijzigd() && !veld.readOnly && document.hasFocus()) herstel(false);
    });
    sluitOpen = () => {
      if (gewijzigd() && veld.isConnected) {
        veld.focus();
        return false;
      }
      herstel(false);
      return true;
    };
    plek.replaceChildren(vak);
    veld.focus();
    veld.select();
  }

  /** Sensoren, personen en andere apparaten zonder bediening: één regel met naam, waarde en een knop om te hernoemen. */
  function rij(a: A) {
    const r = maak('div', 'lamp apparaat' + (a.bereikbaar ? '' : ' weg'));
    const info = maak('div', 'lamp-info');
    const naam = maak('span', 'huis-rij-naam', a.naam);
    naam.title = a.naam;
    const tekst = maak('span', 'huis-rij-tekst');
    tekst.append(naam, maak('span', 'huis-rij-waarde', a.tekst));
    info.append(icoon(a.soort), tekst);
    const naamKnop = maak('button', 'icoon-knop');
    naamKnop.type = 'button';
    naamKnop.dataset.focus = `${a.id}:naam`;
    const potlood = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    potlood.setAttribute('viewBox', '0 0 24 24');
    potlood.setAttribute('aria-hidden', 'true');
    potlood.innerHTML = '<path d="m4 16 11-11 4 4L8 20H4zM13 7l4 4"/>';
    naamKnop.append(potlood);
    naamKnop.setAttribute('aria-label', `Naam wijzigen · ${a.naam}`);
    naamKnop.title = 'Naam wijzigen';
    naamKnop.addEventListener('click', () => bewerkNaam(a, naam));
    r.append(info, naamKnop);
    return r;
  }
  const metTegel = (a: A) => !!a.bediening || a.soort === 'media_player';

  function past(a: A, ruimte: string) {
    if (cameraInstelling(a)) return false;
    const soorten = FILTERS.find(([id]) => id === staat.filter)?.[2];
    if (soorten && !soorten.includes(a.soort)) return false;
    return !staat.zoek || `${a.naam} ${ruimte} ${a.id}${isLed(a.id) ? ' ledpaneel' : ''}`.toLowerCase().includes(staat.zoek);
  }

  function teken() {
    const melding = huis.storing();
    storing.hidden = !melding;
    if (storingTekst.textContent !== melding) storingTekst.textContent = melding;
    // Niet opnieuw tekenen terwijl iemand een naam aan het typen is.
    if (staat.bewerkt) return;
    const data = huis.data();
    // Zonder stand valt er niets te zoeken of te filteren: dan staat alleen de storing er.
    pagina.querySelector('.pagina-kop')!.classList.toggle('huis-geen-stand', !data && !!melding);
    const soorten = new Set(data && [...data.overig, ...data.ruimtes.flatMap(r => r.apparaten)]
      .filter(a => !cameraInstelling(a)).map(a => a.soort));
    const keuzes = FILTERS.filter(([, , lijst]) => !lijst || lijst.some(s => soorten.has(s)));
    if (!keuzes.some(([id]) => id === staat.filter)) staat.filter = 'alles';
    if ([...soort.options].map(o => o.value).join() !== keuzes.map(([id]) => id).join())
      soort.replaceChildren(...keuzes.map(([id, naam]) => new Option(id === 'alles' ? 'Alle soorten' : naam, id)));
    soort.value = staat.filter;
    filters.querySelectorAll<HTMLButtonElement>('button').forEach(k => {
      k.hidden = !keuzes.some(([id]) => id === k.dataset.filter);
      k.setAttribute('aria-pressed', String(k.dataset.filter === staat.filter));
    });
    const sleutel = JSON.stringify([data, melding, huis.sleutel(), staat.filter, zoek.value.trim(), kamer.value]);
    if (sleutel === vorige) return;
    vorige = sleutel;
    if (!data) {
      if (!melding && alleenLadend(lijst)) return;
      lijst.replaceChildren(...(melding ? [] : [4, 2, 4].map((n) => {
        const kaart = maak('section', 'gl ruimte-kaart huis-laden');
        kaart.setAttribute('aria-hidden', 'true');
        const tegels = maak('div', 'g-tegels');
        tegels.append(...Array.from({ length: n }, () => maak('div', 'g-tegel-vak g-laden')));
        kaart.append(maak('span', 'huis-laden-kop'), tegels);
        return kaart;
      })));
      return;
    }
    const overig = data.overig;
    const losse = GROEPEN.map(([naam, soorten]) => ({ id: `__${naam}`, naam, verdieping: 'Zonder ruimte', apparaten: overig.filter((a) => soorten.includes(a.soort)) }));
    const rest = overig.filter((a) => !GROEPEN.some(([, soorten]) => soorten.includes(a.soort)));
    const groepen = [...data.ruimtes, ...losse, ...(rest.length ? [{ id: '__rest', naam: 'Overig', verdieping: 'Zonder ruimte', apparaten: rest }] : [])];
    const ruimtes = data.ruimtes.filter(r => r.apparaten.some(a => !cameraInstelling(a)));
    const nieuw = JSON.stringify([ruimtes.map(r => [r.id, r.naam]), !!overig.length]);
    if (nieuw !== opties) {
      opties = nieuw;
      const huidig = kamer.value;
      kamer.replaceChildren(new Option('Alle ruimtes', ''),
        ...ruimtes.map(r => new Option(r.naam, r.id)),
        ...(overig.length ? [new Option('Zonder ruimte', '__los')] : []));
      if ([...kamer.options].some(o => o.value === huidig)) kamer.value = huidig;
    }
    if (!groepen.some((g) => g.id === eersteOpen)) {
      // Een ruimte met veel apparaten zou de andere ruimtes wegduwen; neem de eerste korte.
      const bruikbaar = data.ruimtes.map((r) => ({ id: r.id, tegels: r.apparaten.filter((a) => a.soort !== 'scene' && a.soort !== 'script' && !cameraInstelling(a) && metTegel(a)).length }))
        .filter((r) => r.tegels);
      eersteOpen = (bruikbaar.find((r) => r.tegels <= 4) ?? bruikbaar[0])?.id;
    }
    const kaarten = groepen
      .filter(g => !kamer.value || (kamer.value === '__los' ? g.id.startsWith('__') : g.id === kamer.value))
      .map((g) => ({ ...g, apparaten: g.apparaten.filter((a) => past(a, g.naam)) }))
      .filter((g) => g.apparaten.length)
      .map((g, _index, resultaten) => {
        const kaart = maak('section', 'gl ruimte-kaart');
        const binnen = maak('div', 'gl-in paneel');
        const kop = maak('div', 'kop');
        const lijst = maak('div', 'huis-inhoud');
        const tegels = huis.tegels(g.apparaten.filter(metTegel).sort((a, b) => {
          const scene = (item: A) => item.soort === 'scene' || item.soort === 'script';
          return scene(a) && scene(b) ? a.naam.localeCompare(b.naam, 'nl') : Number(scene(a)) - Number(scene(b));
        }));
        const regels = g.apparaten.filter((a) => !metTegel(a)).map(rij);
        if (tegels.length) {
          const vak = maak('div', 'g-tegels');
          vak.append(...tegels);
          lijst.append(vak);
        }
        if (regels.length) {
          const vak = maak('div', 'lijst');
          vak.append(...regels);
          lijst.append(vak);
        }
        // Zo breed als de inhoud: één losse tegel hoeft geen dubbele breedte.
        kaart.dataset.breedte = deelBreedte(Math.max(1, tegels.length));
        const titel = maak('h2', 'kamer-naam', g.naam);
        titel.title = g.naam;
        const inklapbaar = resultaten.length > 1 && !staat.zoek && !kamer.value && staat.filter === 'alles';
        if (inklapbaar) {
          const wissel = maak('button', 'huis-groep');
          wissel.type = 'button';
          wissel.dataset.focus = 'ruimte:' + g.id;
          const aantal = tegels.length + regels.length;
          const offline = g.apparaten.filter(a => !a.bereikbaar).length;
          const schakelbaar = g.apparaten.filter(a => a.aan != null && a.bediening !== 'start' && metTegel(a));
          const aan = schakelbaar.filter(a => a.aan).length;
          // Bij een losse groep staat er al "Zonder ruimte"; "alles uit" past daar in een smalle kaart niet meer bij.
          const status = offline ? offline + ' offline' : aan ? aan + ' aan' : schakelbaar.length && !g.id.startsWith('__') ? 'alles uit' : '';
          const alleenScenes = g.apparaten.every(a => a.soort === 'scene' || a.soort === 'script');
          // Bij de groepen per soort staat dezelfde aanduiding als boven de kaart op Ruimtes: Zonder ruimte · 1 apparaat.
          const telling = alleenScenes
            ? (aantal === 1 ? '1 scène' : aantal + ' scènes')
            : (aantal === 1 ? '1 apparaat' : aantal + ' apparaten');
          const klein = maak('small', '', '');
          if (g.id.startsWith('__') && !alleenScenes) klein.append('Zonder ruimte', maak('span', 'huis-scheiding', '\u00a0· '));
          klein.append(maak('span', 'huis-telling', telling));
          // De vaste spatie houdt de punt aan het aantal: een volgende regel begint nooit met een punt.
          if (status && !alleenScenes) klein.append(maak('span', 'huis-scheiding', '\u00a0· '), maak('span', 'huis-stand-kort', status));
          wissel.append(maak('span', '', g.naam), klein);
          const toon = (open: boolean) => {
            wissel.setAttribute('aria-expanded', String(open));
            lijst.hidden = !open;
            // Anders ligt de volgende kaart één beeld lang over de net geopende ruimte.
            legUitRond(kaart);
          };
          toon(kamerStand.get(g.id) ?? (breed.matches || g.id === eersteOpen));
          wissel.addEventListener('click', () => {
            kamerStand.set(g.id, lijst.hidden);
            bewaarStand();
            toon(lijst.hidden);
          });
          titel.replaceChildren(wissel);
          kop.append(titel);
        } else {
          kop.append(titel, maak('span', 'lbl', g.verdieping ?? ''));
        }
        binnen.append(kop, lijst);
        kaart.append(binnen);
        return kaart;
      });
    vulLaatsteRij(kaarten);
    if (kaarten.length) return vervangMetFocus(lijst, ...kaarten);
    const leeg = maak('div', 'huis-leeg');
    const gefilterd = kamer.value || staat.zoek || staat.filter !== 'alles';
    const term = zoek.value.trim();
    const erbij = kamer.value || staat.filter !== 'alles' ? ' met deze filters' : '';
    const uitleg = maak('p', 'muted', !gefilterd ? 'Geen apparaten gekoppeld.'
      : `Geen apparaten gevonden${term ? ` voor “${term}”` : ''}${erbij}.`);
    uitleg.setAttribute('role', 'status');
    leeg.append(uitleg);
    if (gefilterd) {
      const herstel = maak('button', 'g-pil g-mat', 'Alle apparaten tonen');
      herstel.addEventListener('click', () => {
        kamer.value = '';
        staat.filter = 'alles';
        staat.zoek = zoek.value = '';
        teken();
        zoek.focus();
      });
      leeg.append(herstel);
    }
    vervangMetFocus(lijst, leeg);
  }

  breed.addEventListener('change', () => {
    vorige = '';
    if (!pagina.hidden) teken();
  });
  return { teken };
}

type Opname = { id: string; camera: string; titel: string; tijd: string; duur: number | null; beeld: string; video: string };

const wanneer = (iso: string) => {
  const d = new Date(iso);
  const tijd = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `vandaag ${tijd}`;
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return `gisteren ${tijd}`;
  return `${d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })} ${tijd}`;
};

export function maakCameras() {
  const lijst = document.getElementById('cameras-lijst')!;
  const groot = document.getElementById('camera-groot') as HTMLDialogElement;
  const grootBeeld = document.getElementById('camera-groot-beeld') as HTMLImageElement;
  const grootNaam = document.getElementById('camera-groot-naam')!;
  let cameras: Camera[] = [];
  let gekozen: string | null = null;
  let open: Camera | null = null;
  const breed = matchMedia('(min-width: 761px)');
  const liveKnop = document.querySelector<HTMLButtonElement>('#camera-live')!;
  const archiefKnop = document.querySelector<HTMLButtonElement>('#camera-terugkijken')!;
  const eenKnop = document.querySelector<HTMLButtonElement>('#camera-een')!;
  const alleKnop = document.querySelector<HTMLButtonElement>('#camera-alle')!;
  const indeling = document.getElementById('camera-indeling')!;
  const archief = document.getElementById('camera-archief')!;
  const filter = document.querySelector<HTMLSelectElement>('#camera-filter')!;
  let terugkijken = false;
  let alle = false;
  try { alle = localStorage.getItem('atlas-camera-indeling') === 'alle'; } catch { /* Optioneel. */ }
  const raster = maak('div', 'camera-multiview');
  let laden: { camera: Camera; beeld: ReturnType<typeof maakVloeiendbeeld> }[] = [];
  const consoleVak = maak('div', 'camera-console');
  const hoofd = maak('section', 'gl camera-hoofd');
  const kop = maak('div', 'kop');
  const titel = maak('h2', 'kamer-naam', 'Camera');
  const vergroten = maak('button', 'knop zacht', 'Vergroten');
  vergroten.type = 'button';
  kop.append(titel, vergroten);
  const grootKnop = maak('button', 'camera-hoofd-beeld');
  grootKnop.type = 'button';
  const hoofdBeeld = maak('img');
  const leeg = maak('span', 'camera-hoofd-leeg muted klein');
  grootKnop.append(hoofdBeeld, leeg);
  const status = maak('p', 'camera-beeld-status');
  hoofd.append(kop, grootKnop, status);
  const keuzes = maak('nav', 'camera-keuzes');
  keuzes.setAttribute('aria-label', 'Kies een camera');
  consoleVak.append(hoofd, keuzes);
  const hoofdLader = maakVloeiendbeeld(hoofdBeeld, status, leeg);
  const grootStatus = maak('p', 'camera-beeld-status');
  const beeldVak = maak('div', 'camera-groot-vak');
  grootBeeld.replaceWith(beeldVak);
  beeldVak.append(grootBeeld, grootStatus);
  const grootLader = maakVloeiendbeeld(grootBeeld, grootStatus);

  function kies(id: string) {
    const camera = cameras.find((c) => c.id === id);
    if (!camera) return;
    gekozen = id;
    titel.textContent = camera.naam;
    grootKnop.setAttribute('aria-label', `${camera.naam} vergroten`);
    if (!terugkijken && !(breed.matches && alle && cameras.length > 1)) hoofdLader.zet(camera);
    for (const knop of keuzes.querySelectorAll<HTMLElement>('[data-camera]')) {
      knop.setAttribute('aria-pressed', String(knop.dataset.camera === id));
    }
  }
  function openGroot(id: string | null = gekozen) {
    const camera = cameras.find((c) => c.id === id);
    if (!camera) return;
    open = camera;
    grootNaam.textContent = camera.naam;
    // Achter het grote venster hoeft niets door te lopen.
    pauzeer();
    grootLader.zet(camera);
    optiesVak.replaceChildren(maak('p', 'muted klein', 'Instellingen laden…'));
    groot.showModal();
    laadOpties(camera);
  }
  grootKnop.addEventListener('click', () => openGroot());
  vergroten.addEventListener('click', () => openGroot());
  groot.addEventListener('close', () => { grootLader.zet(null); ververs(); });

  function pauzeer() {
    hoofdLader.pauze();
    laden.forEach(({ beeld }) => beeld.pauze());
  }
  // Een lopende stream stopt zodra niemand kijkt: ander scherm of venster weg.
  setInterval(() => {
    const zichtbaar = document.visibilityState === 'visible';
    if (!zichtbaar || document.getElementById('pagina-cameras')!.hidden) pauzeer();
    if (!zichtbaar) grootLader.pauze();
  }, 1000);
  const vloeiendKnop = document.querySelector<HTMLButtonElement>('#camera-vloeiend')!;
  vloeiendKnop.setAttribute('aria-pressed', String(vloeiendAan()));
  vloeiendKnop.addEventListener('click', () => {
    zetVloeiend(!vloeiendAan());
    vloeiendKnop.setAttribute('aria-pressed', String(vloeiendAan()));
    ververs();
  });

  function zet(cameraLijst: Camera[]) {
    if (JSON.stringify(cameraLijst.map(({id,naam}) => [id,naam])) === JSON.stringify(cameras.map(({id,naam}) => [id,naam])) && lijst.childElementCount) return;
    cameras = cameraLijst;
    if (open) {
      const huidig = cameras.find((c) => c.id === open!.id);
      if (!huidig) groot.close();
      else { open = huidig; grootNaam.textContent = huidig.naam; grootLader.zet(huidig); }
    }
    laden.forEach(({ beeld }) => beeld.zet(null));
    raster.replaceChildren();
    laden = cameras.map((camera) => {
      const kaart = maak('button', 'gl camera-overzicht-tegel');
      kaart.type = 'button';
      kaart.setAttribute('aria-label', `${camera.naam} vergroten`);
      const foto = maak('img');
      const beeldVak = maak('span', 'camera-tegel-beeld');
      beeldVak.append(foto);
      const melding = maak('span', 'camera-beeld-status');
      kaart.append(maak('strong', undefined, camera.naam), beeldVak, melding);
      kaart.addEventListener('click', () => { kies(camera.id); openGroot(camera.id); });
      raster.append(kaart);
      return { camera, beeld: maakVloeiendbeeld(foto, melding, undefined, { mjpeg: false }) };
    });
    const vorigeFilter = filter.value;
    filter.replaceChildren(new Option('Alle camera’s', ''), ...cameras.map((camera) => new Option(camera.naam, camera.id)));
    filter.value = cameras.some((camera) => camera.id === vorigeFilter) ? vorigeFilter : '';
    if (!cameras.length) {
      toonWeergave();
      hoofdLader.zet(null);
      lijst.replaceChildren(maak('p', 'muted', 'Geen camera’s gevonden in Home Assistant.'));
      return;
    }
    if (!lijst.contains(consoleVak)) lijst.replaceChildren(consoleVak, raster);
    vervangMetFocus(keuzes, ...cameras.map((camera) => {
      const knop = maak('button', 'camera-keuze');
      knop.type = 'button';
      knop.dataset.camera = camera.id;
      knop.dataset.focus = camera.id;
      knop.append(maak('strong', undefined, camera.naam));
      knop.addEventListener('click', () => kies(camera.id));
      return knop;
    }));
    kies(cameras.some((c) => c.id === gekozen) ? gekozen! : cameras[0].id);
    toonWeergave();
  }

  function ververs() {
    if (document.visibilityState !== 'visible' || document.getElementById('pagina-cameras')!.hidden) return;
    if (terugkijken || groot.open) return;
    if (breed.matches && alle && cameras.length > 1) laden.forEach(({ beeld }) => beeld.ververs());
    else hoofdLader.ververs();
  }

  function toonWeergave() {
    const meerdere = breed.matches && alle && cameras.length > 1;
    liveKnop.setAttribute('aria-pressed', String(!terugkijken));
    archiefKnop.setAttribute('aria-pressed', String(terugkijken));
    eenKnop.setAttribute('aria-pressed', String(!meerdere));
    alleKnop.setAttribute('aria-pressed', String(meerdere));
    indeling.hidden = terugkijken || !breed.matches || cameras.length < 2;
    lijst.hidden = terugkijken;
    archief.hidden = !terugkijken;
    consoleVak.hidden = meerdere;
    raster.hidden = !meerdere;
    const geselecteerd = cameras.find(({ id }) => id === gekozen) ?? null;
    hoofdLader.zet(!terugkijken && !meerdere ? geselecteerd : null);
    laden.forEach(({ camera, beeld }) => beeld.zet(!terugkijken && meerdere ? camera : null));
  }

  function kiesIndeling(meerdere: boolean) {
    alle = meerdere;
    try { localStorage.setItem('atlas-camera-indeling', alle ? 'alle' : 'een'); } catch { /* Optioneel. */ }
    toonWeergave();
  }
  eenKnop.addEventListener('click', () => kiesIndeling(false));
  alleKnop.addEventListener('click', () => kiesIndeling(true));
  breed.addEventListener('change', toonWeergave);
  setInterval(() => {
    if (open && groot.open && document.visibilityState === 'visible') grootLader.ververs();
  }, 2000);

  // Instellingen van de camera zelf naast het grote beeld: IR-licht, nachtzicht, sirene, Frigate-detectie en zo.
  const optiesVak = document.getElementById('camera-groot-opties')!;
  let optiesBezig = false;
  let optieVast = false;
  optiesVak.addEventListener('pointerdown', () => (optieVast = true));
  window.addEventListener('pointerup', () => (optieVast = false));

  async function laadOpties(c: Camera) {
    try {
      const antwoord = await fetch(`/api/camera/${encodeURIComponent(c.id)}/opties`);
      if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
      const { opties } = (await antwoord.json()) as { opties: CameraOptie[] };
      if (open?.id === c.id && !optiesBezig && !optieVast && optiesVak.querySelector('select:focus') == null) tekenOpties(c, opties);
    } catch {
      if (open?.id === c.id) optiesVak.replaceChildren(maak('p', 'muted klein', 'Instellingen van de camera niet bereikbaar.'));
    }
  }

  async function zetOptie(c: Camera, o: CameraOptie, waarde: boolean | string | number | null) {
    optiesBezig = true;
    try {
      await post(`/api/camera/${encodeURIComponent(c.id)}/opties/${encodeURIComponent(o.id)}`, { waarde });
    } catch (fout) {
      console.error('Camera-instelling mislukt', fout);
      meldFout(`${o.naam} lukte niet`);
    }
    optiesBezig = false;
    setTimeout(() => open?.id === c.id && laadOpties(c), 700);
  }

  function tekenOpties(c: Camera, opties: CameraOptie[]) {
    if (!opties.length) {
      optiesVak.replaceChildren(
        maak('h3', 'lbl', 'INSTELLINGEN'),
        maak('p', 'muted klein', 'Home Assistant heeft geen schakelaars of standen bij deze camera. Zit de camera-integratie (bijvoorbeeld Reolink, Tapo of ONVIF) er wel in, dan verschijnen IR-licht en nachtzicht hier vanzelf.'),
      );
      return;
    }
    const rijen = opties.map((o) => {
      const r = maak('div', 'lamp apparaat' + (o.bereikbaar ? '' : ' weg'));
      const info = maak('div', 'lamp-info');
      const namen = maak('span');
      namen.append(o.naam);
      info.append(namen);
      r.append(info);
      if (o.soort === 'select' && o.keuzes) {
        const keuze = maak('select', 'kamer-keuze keuze');
        keuze.setAttribute('aria-label', o.naam);
        keuze.disabled = !o.bereikbaar;
        keuze.append(...o.keuzes.map((k) => Object.assign(maak('option', undefined, k), { value: k })));
        keuze.value = String(o.waarde ?? '');
        keuze.addEventListener('change', () => zetOptie(c, o, keuze.value));
        r.append(keuze);
      } else if (o.soort === 'number') {
        const vak = maak('label', 'schuif');
        const invoer = maak('input');
        invoer.type = 'range';
        invoer.min = String(o.min ?? 0);
        invoer.max = String(o.max ?? 100);
        invoer.step = String(o.stap ?? 1);
        invoer.value = String(o.waarde ?? o.min ?? 0);
        invoer.disabled = !o.bereikbaar;
        invoer.setAttribute('aria-label', o.naam);
        const tekst = (w: string) => `${Number(w).toLocaleString('nl-NL')}${o.eenheid ? ` ${o.eenheid}` : ''}`;
        const waarde = maak('span', 'schuif-waarde', tekst(invoer.value));
        const vul = () => invoer.style.setProperty('--vul', `${((Number(invoer.value) - Number(invoer.min)) / (Number(invoer.max) - Number(invoer.min) || 1)) * 100}%`);
        vul();
        invoer.addEventListener('input', () => {
          waarde.textContent = tekst(invoer.value);
          vul();
        });
        invoer.addEventListener('change', () => zetOptie(c, o, Number(invoer.value)));
        vak.append(invoer, waarde);
        r.append(vak);
      } else if (o.soort === 'button') {
        const k = maak('button', 'knop zacht', 'Uitvoeren');
        k.type = 'button';
        k.disabled = !o.bereikbaar;
        k.setAttribute('aria-label', `${o.naam} uitvoeren`);
        k.addEventListener('click', () => zetOptie(c, o, null));
        r.append(k);
      } else {
        const s = maak('button', 'schakelaar');
        s.type = 'button';
        s.setAttribute('role', 'switch');
        s.setAttribute('aria-checked', String(!!o.aan));
        s.setAttribute('aria-label', `${o.naam} ${o.aan ? 'uitzetten' : 'aanzetten'}`);
        s.disabled = !o.bereikbaar;
        s.addEventListener('click', () => {
          // Een sirene gaat niet per ongeluk af.
          if (o.soort === 'siren' && !o.aan && !confirm(`${o.naam} aanzetten? Dat maakt veel lawaai.`)) return;
          s.setAttribute('aria-checked', String(!o.aan));
          zetOptie(c, o, !o.aan);
        });
        r.append(s);
      }
      return r;
    });
    optiesVak.replaceChildren(maak('h3', 'lbl', 'INSTELLINGEN'), ...rijen);
  }

  setInterval(() => {
    if (open && groot.open) laadOpties(open);
  }, 10_000);

  // Terugkijken: de laatste opnames van Frigate, met een eigen videovenster.
  const opnamesLijst = document.getElementById('opnames-lijst')!;
  const videoVenster = document.getElementById('opname') as HTMLDialogElement;
  const video = document.getElementById('opname-video') as HTMLVideoElement;
  let opnamesSleutel = '';
  let opnames: Opname[] | null = null;
  let archiefLaden = false;
  async function laadOpnames() {
    if (!terugkijken || archiefLaden) return;
    archiefLaden = true;
    try {
      const antwoord = await fetch('/api/opnames');
      if (antwoord.ok) opnames = await antwoord.json();
      else opnames = null;
    } catch {
      opnames = null;
    } finally {
      archiefLaden = false;
    }
    tekenOpnames();
  }
  function tekenOpnames() {
    const camera = cameras.find(({ id }) => id === filter.value);
    const normaliseer = (naam: string) => naam.toLowerCase().replace(/[\W_]+/g, '');
    const zichtbaar = camera ? opnames?.filter((o) =>
      [camera.naam, camera.id.replace(/^camera\./, '')].some((naam) => normaliseer(naam) === normaliseer(o.camera)),
    ) : opnames;
    const tijdlijn = document.getElementById('tijdlijn-pagina')!;
    tijdlijn.hidden = !!camera;
    const sleutel = JSON.stringify([filter.value, zichtbaar?.map((o) => o.id) ?? null]);
    if (sleutel === opnamesSleutel) return;
    opnamesSleutel = sleutel;
    if (!zichtbaar) {
      opnamesLijst.replaceChildren(maak('p', 'muted klein', 'Frigate is niet gevonden of reageert niet.'));
      return;
    }
    if (!zichtbaar.length) {
      opnamesLijst.replaceChildren(maak('p', 'muted klein', camera ? `Geen opnames voor ${camera.naam}.` : 'Nog geen opnames beschikbaar.'));
      return;
    }
    opnamesLijst.replaceChildren(
      ...zichtbaar.map((o) => {
        const kaart = maak('button', 'gl opname-kaart');
        kaart.type = 'button';
        kaart.setAttribute('aria-label', `Opname ${o.titel} bij ${o.camera}, ${wanneer(o.tijd)} afspelen`);
        const beeld = maak('img');
        beeld.alt = '';
        beeld.loading = 'lazy';
        beeld.src = o.beeld;
        const speel = maak('span', 'opname-speel');
        speel.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
        const tekst = maak('span', 'opname-tekst');
        tekst.append(maak('strong', undefined, `${o.titel} · ${o.camera}`), maak('span', 'muted klein', `${wanneer(o.tijd)}${o.duur ? ` · ${o.duur} s` : ''}`));
        kaart.append(beeld, speel, tekst);
        kaart.addEventListener('click', () => {
          document.getElementById('opname-titel')!.textContent = `${o.titel} bij ${o.camera} · ${wanneer(o.tijd)}`;
          video.src = o.video;
          videoVenster.showModal();
          video.play().catch(() => {});
        });
        return kaart;
      }),
    );
  }
  filter.addEventListener('change', tekenOpnames);
  liveKnop.addEventListener('click', () => { terugkijken = false; toonWeergave(); });
  archiefKnop.addEventListener('click', () => {
    if (terugkijken) return;
    terugkijken = true;
    filter.value = breed.matches && alle ? '' : gekozen ?? '';
    toonWeergave();
    if (opnamesSleutel) tekenOpnames();
    else opnamesLijst.replaceChildren(maak('p', 'muted', 'Opnames laden…'));
    void laadOpnames();
  });
  toonWeergave();
  document.getElementById('opname-sluit')!.addEventListener('click', () => videoVenster.close());
  videoVenster.addEventListener('click', (e) => e.target === videoVenster && videoVenster.close());
  videoVenster.addEventListener('close', () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
  });
  document.getElementById('camera-groot-sluit')!.addEventListener('click', () => groot.close());
  groot.addEventListener('click', (e) => e.target === groot && groot.close());
  groot.addEventListener('close', () => (open = null));

  return { zet, ververs, laadOpnames, openGroot };
}
