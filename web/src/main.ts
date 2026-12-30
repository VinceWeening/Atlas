import './styles.css';
import './overhaul.css';
import './woning.css';
import './glas.css';
import './huis.css';
import { maakHuisbord } from './huisbord';
import './bediening.css';
import './huis-ux.css';
import './huis-details.css';
import './huis-navigatie.css';
import './huis-systeem.css';
import { bijElkaar, isTv, cameraInstelling, hoofdApparaten } from './huis-ui';
import { laadVooruit, openNaLaden } from './vensterladen';
import './uiterlijk';
import './focusterug';
import './schuifbalk';
import { alleenLadend, legUitRond, vervangMetFocus } from './dom';
import type { Instellingen } from './instellingen';
import { lampSchuiven, onthoudStanden, schuiftNu } from './lamp';
import { deelBreedte, maakApparaten, maakCameras, vulLaatsteRij } from './paginas';
import { bewaakHuisMeldingen, meldFout, wisFout, post, toast, toonActie, toonBevestiging } from './melding';
import { begroeting } from './glans';
import { tekenLucht } from './lucht';
import { garminKaart, haalGarmin, meting, type Garmin } from './garmin';
import { startOpdracht } from './opdracht';
import { startHeyAtlas } from './heyatlas';
import { maakMediaBlok, mediaBediening, mediaBezig } from './media';
import { maakFilmZoeken } from './films';

import { maakBriefing, briefingTekst } from './briefing';
import { dimtNu, icoon, icoonVoor, maakTegel, soortVan, staatTekst, type TegelApparaat } from './tegels';
import { metVerwachting, verwacht, type Verwachting } from './verwacht';
import { isLed, maakLedpaneel } from './ledpaneel';
import { bewaakMelding, wijsOpMeer } from './vensterhulp';
import { adresInBehandeling, naVensters, volgVenster } from './venstergeschiedenis';
import { vulKolommen } from './kolommen';
import { bewaarHuis, laatsteHuis } from './huisgeheugen';

// Atlas in de Glas-vormgeving: vier tabbladen (Vandaag, Huis, Camera's, Media), een briefing in gewone taal en tegels
// zoals in een home-app. De lucht achter alles is de lucht van nu.

let afstand: ReturnType<typeof import('./tv').maakTvBediening> | undefined;
function openTv(id?: string) {
  void openNaLaden('Afstandsbediening', () => import('./tv'), module => {
    afstand ??= module.maakTvBediening();
    void afstand(id);
  });
}
document.getElementById('tv-open')!.addEventListener('click', () => openTv());
type HuisKeuze='ruimtes'|'apparaten'|'regels';
/** Een oude link of knop naar 'bord' (Mijn huis stond vroeger op Huis) wordt Ruimtes. */
const huisKeuze=(w?:string):HuisKeuze|undefined=>w==='apparaten'||w==='regels'||w==='ruimtes'?w:w?'ruimtes':undefined;

type Scherm = 'vandaag' | 'huis' | 'cameras' | 'media';
const SCHERMEN: Scherm[] = ['vandaag', 'huis', 'cameras', 'media'];
const TITELS: Record<Scherm, string> = { vandaag: 'Vandaag', huis: 'Huis', cameras: 'Camera’s', media: 'Media' };
const isScherm = (w: unknown): w is Scherm => SCHERMEN.includes(w as Scherm);

type Overzicht = {
  voorbeeld: boolean;
  weer: { omschrijving: string; temperatuur: number | null };
  agenda: { tijd: string; titel: string; detail: string; kleur?: string | null }[];
  morgen: string;
  mail: { van: string; onderwerp: string; stukje?: string; tijd?: string | null; link?: string }[];
  mailAantal?: number;
  agendaFout?: boolean;
  mailFout?: boolean;
  google?: { ingesteld: boolean; gekoppeld: boolean };
};
type Apparaat = TegelApparaat;
type Ruimte = { id: string; naam: string; verdieping: string | null; apparaten: Apparaat[] };
type Huis = {
  bron: 'home-assistant' | 'voorbeeld';
  cameras: { id: string; naam: string; kamer: string | null; beweging: string | null }[];
  scenes: { id: string; naam: string }[];
  weer: { omschrijving: string; temperatuur: number | null } | null;
};
type Vertrek = { titel: string; plek: string | null; begin: string; om: string; reistijd: number };
type Regen = { tekst: string; nu: boolean; komt: boolean };
type Afval = { id: string; naam: string; datum: string };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}
const tekst = (el: HTMLElement, waarde: string) => {
  if (el.textContent !== waarde) el.textContent = waarde;
};
const uur = (iso: string) => new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const app = document.querySelector<HTMLElement>('.app')!;
const rustig = () => staat.inst?.weergave.beweging === false || matchMedia('(prefers-reduced-motion: reduce)').matches;

const staat = {
  scherm: 'vandaag' as Scherm,
  huisWeergave: 'ruimtes' as HuisKeuze,
  inst: null as Instellingen | null,
  huis: null as Huis | null,
  huisFout: false,
  huisBijgewerkt: 0,
  ruimtes: null as Ruimte[] | null,
  overig: [] as Apparaat[],
  apparatenFout: false,
  apparatenBijgewerkt: 0,
  overzicht: null as Overzicht | null,
  overzichtFout: false,
  garmin: null as Garmin | null,
  vertrek: null as Vertrek | null,
  regen: null as Regen | null,
  afval: [] as Afval[],
  /** Apparaten waarvan een opdracht onderweg is. */
  bezig: new Set<string>(),
  /** Scènes die net gestart zijn; die lichten even op. */
  gestart: new Set<string>(),
  /** Wat net bediend is en nog niet door Home Assistant bevestigd. */
  verwacht: new Map<string, Verwachting>(),
};

// ---------------------------------------------------------------------------------------------------------------
// Schermen

bewaakHuisMeldingen();
const huisPosities = new Map<HuisKeuze, number>();
function bewaarPositie() {
  if (staat.scherm === 'huis') huisPosities.set(staat.huisWeergave, window.scrollY);
}
function herstelPositie() {
  if (staat.scherm === 'huis') {
    const eerste = document.querySelector('#scherm-huis [role=tabpanel]:not([hidden]) :is(#ruimtes, #apparaten-lijst) > *');
    if (eerste) legUitRond(eerste);
  }
  window.scrollTo({ top: staat.scherm === 'huis' ? huisPosities.get(staat.huisWeergave) ?? 0 : 0, behavior: 'instant' });
}

function leesAdres() {
  const [scherm, deel] = location.hash.slice(1).split('/');
  if (scherm === 'huis') staat.huisWeergave = huisKeuze(deel) ?? 'ruimtes';
  return scherm;
}

function kiesScherm(scherm: Scherm, opties: { weergave?: HuisKeuze } = {}) {
  bewaarPositie();
  const vorig = staat.scherm;
  const vorigeTab = staat.huisWeergave;
  const ander = scherm !== vorig;
  staat.scherm = scherm;
  const weergave = huisKeuze(opties.weergave);
  if (weergave) staat.huisWeergave = weergave;
  naVensters(() => {
    const adres = staat.scherm === 'huis' && staat.huisWeergave !== 'ruimtes' ? `#huis/${staat.huisWeergave}` : `#${staat.scherm}`;
    try {
      if (location.hash !== adres) {
        // Wisselen tussen de tabbladen van Huis vervangt de stap: Terug verlaat Huis en sluit anders alleen vensters.
        if (vorig === 'huis' && staat.scherm === 'huis') history.replaceState(null, '', adres);
        else {
          if (!location.hash) history.replaceState(null, '', `#${vorig}`);
          history.pushState(null, '', adres);
        }
      }
    } catch { /* Geen geschiedenis, geen probleem. */ }
  });
  pasToe();
  if (ander || vorigeTab !== staat.huisWeergave) herstelPositie();
  else if (scherm === 'huis' && !weergave) window.scrollTo({ top: 0, behavior: 'instant' });
  if (ander) {
    if (!rustig()) {
      const main = $('inhoud');
      main.classList.remove('g-wissel');
      void main.offsetWidth;
      main.classList.add('g-wissel');
    }
  }
}

function pasToe() {
  const blokken = staat.inst?.blokken ?? {};
  for (const s of SCHERMEN) $(`scherm-${s}`).hidden = s !== staat.scherm;
  delete document.documentElement.dataset.start;
  app.dataset.scherm = staat.scherm;
  // Op Huis kondigt iedere melding zichzelf aan.
  if (staat.scherm === 'huis') $('toasts').removeAttribute('aria-live');
  else $('toasts').setAttribute('aria-live', 'polite');
  app.classList.toggle('zonder-beweging', rustig());
  document.querySelectorAll<HTMLButtonElement>('.g-tab').forEach((k) => {
    if (k.dataset.scherm === staat.scherm) k.setAttribute('aria-current', 'page');
    else k.removeAttribute('aria-current');
  });
  document.title = `Atlas · ${TITELS[staat.scherm]}`;
  // Blokken die in het tandwiel uit staan, verdwijnen.
  document.querySelectorAll<HTMLElement>('[data-blok]').forEach((el) => (el.hidden = blokken[el.dataset.blok!] === false));
  $('tv-open').hidden = blokken.tv === false;
  const apparatenOpen = staat.scherm === 'huis' && staat.huisWeergave === 'apparaten';
  $('pagina-apparaten').hidden = !apparatenOpen;
  $('huis-ruimtes').hidden = staat.huisWeergave !== 'ruimtes';
  $('huis-regels').hidden = staat.huisWeergave !== 'regels';
  if(staat.scherm==='huis'&&staat.huisWeergave==='regels')void toonRegels();
  if(staat.scherm==='vandaag'||staat.scherm==='huis')void huisbord.laad();
  if (dimtipGezien) sluitDimtips();
  huisTabs.forEach((knop) => {
    const actief = knop.dataset.huis === staat.huisWeergave;
    knop.setAttribute('aria-selected', String(actief));
    knop.tabIndex = actief ? 0 : -1;
  });
  $('pagina-cameras').hidden = staat.scherm !== 'cameras';
  if (staat.scherm === 'cameras') {
    cameraScherm.zet(staat.huis?.cameras ?? []);
    cameraScherm.ververs();
    cameraScherm.laadOpnames();
    void laadTijdlijn();
  }
  if (staat.scherm === 'media') {
    if (blokken.media !== false) void mediaBlok.laad();
    void laadApps();
  }
  tekenVandaag();
  tekenHuis();
  vandaagGegevens();
}

// Overzicht (agenda en weer), vertrek, afval en Garmin staan alleen op Vandaag. Op Huis, Camera's en Media hoeven ze
// niet mee te laden; ze komen zodra je Vandaag opent, of al als je naar die tab wijst, en daarna op hun eigen tempo.
const opgehaald = { overzicht: 0, vertrek: 0, garmin: 0 };
function vandaagGegevens(vooruit = false) {
  if (document.visibilityState !== 'visible' || (!vooruit && staat.scherm !== 'vandaag')) return;
  const nu = Date.now();
  if (nu - opgehaald.overzicht >= 60_000) { opgehaald.overzicht = nu; void laadOverzicht(); }
  if (nu - opgehaald.vertrek >= 120_000) { opgehaald.vertrek = nu; void laadVertrek(); }
  if (nu - opgehaald.garmin >= 60_000) { opgehaald.garmin = nu; void laadGarmin(); }
}
for (const soort of ['pointerenter', 'focus', 'touchstart'] as const)
  document.querySelector('.g-tab[data-scherm="vandaag"]')?.addEventListener(soort, () => vandaagGegevens(true), { passive: true });

document.querySelectorAll<HTMLButtonElement>('.g-tab').forEach((k) => k.addEventListener('click', () => kiesScherm(k.dataset.scherm as Scherm)));
const huisTabs = [...document.querySelectorAll<HTMLButtonElement>('[data-huis]')];
huisTabs.forEach((knop, index) => {
  knop.addEventListener('click', () => kiesScherm('huis', { weergave: huisKeuze(knop.dataset.huis) }));
  knop.addEventListener('keydown', (event) => {
    const laatste = huisTabs.length - 1;
    const doel = { ArrowLeft: (index + laatste) % huisTabs.length, ArrowRight: (index + 1) % huisTabs.length, Home: 0, End: laatste }[event.key];
    if (doel === undefined) return;
    event.preventDefault();
    huisTabs[doel].click();
    huisTabs[doel].focus({ preventScroll: true });
  });
});
const dimtips = document.querySelectorAll<HTMLElement>('.huis-dimtip');
const sluitDimtips = () => dimtips.forEach(tip => { tip.hidden = true; });
let dimtipGezien = false;
try { dimtipGezien = !!localStorage.getItem('atlas-dimtip-gezien'); } catch { /* Optioneel. */ }
const onthoudDimtip = () => {
  dimtipGezien = true;
  try { localStorage.setItem('atlas-dimtip-gezien', '1'); } catch { /* Optioneel. */ }
};
if (dimtipGezien) sluitDimtips();
// Wie al een lamp dimde, kent de veeg. De tip gaat pas weg bij het wisselen van tab, zodat er onder je vinger niets verspringt.
document.addEventListener('atlas-gedimd', onthoudDimtip);
document.addEventListener('atlas-losgelaten', () => tekenTegels());
dimtips.forEach(tip => tip.querySelector('button')!.addEventListener('click', () => {
  onthoudDimtip();
  sluitDimtips();
  const lampen = tip.closest('[role=tabpanel]')?.querySelectorAll<HTMLElement>('.g-tegel[aria-describedby="dim-uitleg"]:not([disabled])');
  const volgende = [...(lampen ?? [])].find(lamp => lamp.getClientRects().length)
    ?? huisTabs.find(tab => tab.getAttribute('aria-selected') === 'true');
  volgende?.focus({ preventScroll: true });
}));
$('merk').addEventListener('click', (e) => {
  e.preventDefault();
  kiesScherm('vandaag');
});
document.addEventListener('atlas-nieuw-adres', (event) => {
  const [doel, deel] = (event as CustomEvent<string>).detail.slice(1).split('/');
  if (!isScherm(doel)) return;
  kiesScherm(doel, { weergave: doel === 'huis' ? huisKeuze(deel) ?? 'ruimtes' : undefined });
  const tab = doel === 'huis'
    ? huisTabs.find((knop) => knop.getAttribute('aria-selected') === 'true')
    : document.querySelector<HTMLElement>('.g-tab[aria-current="page"]');
  tab?.focus({ preventScroll: true });
});
window.addEventListener('hashchange', (event) => {
  if (adresInBehandeling() || new URL(event.newURL).hash !== location.hash) return;
  bewaarPositie();
  const was = staat.scherm + '/' + staat.huisWeergave;
  const doel = leesAdres();
  if (isScherm(doel)) {
    staat.scherm = doel;
    pasToe();
    if (staat.scherm === 'huis' && was !== 'huis/' + staat.huisWeergave) herstelPositie();
    // Terug of vooruit in de browser naar een ander tabblad: stond de focus in wat nu verborgen is, dan naar het actieve tabblad.
    const nu = document.activeElement as HTMLElement | null;
    if (was !== staat.scherm + '/' + staat.huisWeergave && !document.querySelector('dialog[open]')
      && (!nu || nu === document.body || !nu.getClientRects().length || nu.matches('[data-huis], .g-tab'))) {
      const tab = staat.scherm === 'huis'
        ? document.querySelector<HTMLElement>('[data-huis][aria-selected="true"]')
        : document.querySelector<HTMLElement>('.g-tab[aria-current="page"]');
      tab?.focus({ preventScroll: true });
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Apparaten: één bron voor de tegels op Vandaag en Huis

// Het ledpaneel doet mee als gewone tegels, zodat je ze ook kunt vastzetten op Vandaag.
const led = maakLedpaneel({
  berichten: () => staat.inst?.ledpaneel?.berichten ?? [],
  bewaarBerichten: (berichten) => bewaarInst({ ledpaneel: { berichten } }, false),
  opVerandering: () => tekenTegels(),
  kiesBericht: () => naVensters(() => {
    kiesScherm('vandaag');
    huisbord.kiesLedtegel();
  }),
});
const ledAan = () => staat.inst?.blokken.ledpaneel !== false;
const ledTegels = () => (ledAan() ? led.tegels() : []);
/** Zolang de eerste gegevens er niet zijn, toont Huis de laatst bekende stand van dit apparaat. */
const bewaard = laatsteHuis<Ruimte, Apparaat>();
const uitGeheugen = () => !staat.ruimtes && staat.scherm === 'huis' && !!bewaard;
const ruimtesNu = () => staat.ruimtes ?? (uitGeheugen() ? bewaard!.ruimtes : null);
const overigNu = () => (uitGeheugen() ? bewaard!.overig : staat.overig);
const alleApparaten = () => [...(ruimtesNu() ?? []).flatMap((r) => r.apparaten), ...overigNu(), ...ledTegels()];
const vind = (id: string) => alleApparaten().find((a) => a.id === id);
const isLedSchakelaar = (id: string) => /^switch\.led_ble_/.test(id);
/** De kamer waar het ledpaneel in Home Assistant hangt; daar staan zijn tegels op Huis. */
const ledKamer = () => ruimtesNu()?.find((r) => r.apparaten.some((a) => isLedSchakelaar(a.id)));
const plekVan = (id: string): string | undefined =>
  isLed(id) ? (ledKamer()?.naam ?? (id === 'ledpaneel.aan' ? undefined : 'Ledpaneel')) : ruimtesNu()?.find((r) => r.apparaten.some((a) => a.id === id))?.naam;
/** Technische bediening hoort bij het apparaat. */
const INSTELKNOP = /autofocus|ir[_ -]?lamp|crossfade|loudness|autoplay|ungroup|groep opheffen|schermstatus|_detect$|_recordings$|_snapshots$|_motion$|_audio$|improve_contrast|review_/i;
function hoortInHuis(a: Apparaat) {
  if (!a.bediening || a.bediening === 'start') return false;
  // De schakelaar van het ledpaneel staat al in het blok Ledpaneel.
  if (isLedSchakelaar(a.id) && ledAan() && led.stand()?.bron) return false;
  if (['light', 'media_player', 'cover', 'fan'].includes(a.soort)) return true;
  return !INSTELKNOP.test(`${a.id} ${a.naam}`);
}
const isScene = (a: Apparaat) => a.soort === 'scene' || a.soort === 'script';

function tekenTegels() {
  tekenVandaag();
  tekenHuis();
  detailsBij?.();
}

async function schakelLed(a: Apparaat) {
  // Tekst en score openen het venster; de rest gaat meteen naar het paneel.
  if (a.id === 'ledpaneel.tekst' || a.id === 'ledpaneel.score') return void led.schakel(a.id);
  const start = a.bediening === 'start';
  if (!start) a.aan = !a.aan;
  staat.bezig.add(a.id);
  tekenTegels();
  await led.schakel(a.id);
  staat.bezig.delete(a.id);
  if (start) {
    staat.gestart.add(a.id);
    setTimeout(() => { staat.gestart.delete(a.id); tekenTegels(); }, 1600);
  }
  tekenTegels();
}

const startTimers = new Map<string, ReturnType<typeof setTimeout>>();
async function schakel(a: Apparaat) {
  if (!a.bereikbaar || !a.bediening) return;
  if (isLed(a.id)) return staat.bezig.has(a.id) ? undefined : schakelLed(a);
  if (a.bediening !== 'start') return void bedien(a, { aan: !a.aan });
  await startScene(a);
}

async function startScene(a: Pick<Apparaat, 'id' | 'naam'>) {
  if (staat.bezig.has(a.id)) return false;
  // Een scène of script: starten, niet wisselen. Twee keer tikken start hem niet twee keer.
  wisFout(a.id);
  staat.gestart.delete(a.id);
  const huis = staat.scherm === 'huis';
  const lichtstand = () => alleApparaten().filter((lamp) => lamp.soort === 'light' && lamp.bereikbaar && lamp.aan);
  const voor = huis ? lichtstand().map((lamp) => lamp.id).sort().join(',') : '';
  const gestartOm = performance.now();
  let sceneMelding: HTMLElement | null = null;
  const bericht = a.naam + ' gestart';
  staat.bezig.add(a.id);
  tekenTegels();
  try {
    await post(`/api/apparaat/${encodeURIComponent(a.id)}`, { aan: true });
    staat.gestart.add(a.id);
    if (huis && staat.scherm === 'huis') {
      sceneMelding = document.querySelector<HTMLElement>('dialog[open] [data-meldplek]');
      if (sceneMelding && !sceneMelding.querySelector('.g-venster-fout')) tekst(sceneMelding, bericht);
      else if (!sceneMelding) {
        const bevestiging = toonBevestiging(bericht);
        bevestiging.vak.dataset.doorlaat = '';
        const aanvulling = maak('span');
        bevestiging.vak.querySelector('.g-toast-tekst')?.append(aanvulling);
        sceneMelding = aanvulling;
      }
    }
    clearTimeout(startTimers.get(a.id));
    startTimers.set(a.id, setTimeout(() => {
      startTimers.delete(a.id);
      staat.gestart.delete(a.id);
      tekenTegels();
    }, 1600));
  } catch (fout) {
    console.error('Starten mislukt', fout);
    meldFout(`${a.naam} reageert niet`, a.id, () => void startScene(a));
    staat.gestart.delete(a.id);
  }
  staat.bezig.delete(a.id);
  tekenTegels();
  herlaadNaBedienen(sceneMelding ? () => {
    if (!sceneMelding?.isConnected || staat.scherm !== 'huis') return;
    if ([...laatstGevraagd].some(([id, tijd]) => id.startsWith('light.') && tijd > gestartOm)) return;
    const nu = lichtstand();
    if (nu.map((lamp) => lamp.id).sort().join(',') === voor) return;
    const stand = !nu.length ? 'alle lampen uit' : nu.length === 1 ? '1 lamp aan' : nu.length + ' lampen aan';
    if (sceneMelding.textContent === bericht) tekst(sceneMelding, bericht + ' \u00b7 ' + stand);
    else if (!sceneMelding.textContent) tekst(sceneMelding, ' \u00b7 ' + stand);
  } : undefined);
  return staat.gestart.has(a.id);
}

/** Home Assistant meldt een nieuwe stand vaak pas na een seconde of twee: kort daarna nog eens kijken. */
function herlaadNaBedienen(na?: () => void) {
  setTimeout(() => {
    void laadApparaten().then((gelukt) => { if (gelukt) na?.(); });
    void laadHuis();
  }, 700);
  setTimeout(() => void laadApparaten(), 2_500);
}

// Opdrachten per apparaat. Alleen je laatste wens telt: tik je uit terwijl een dimopdracht nog onderweg is of nog moet
// vertrekken, dan wacht uit tot de vorige klaar is en wordt een oudere opdracht die nog niet weg was overgeslagen.
// Zo kan een oude helderheid een lamp die je net uitzette nooit weer aanzetten: niet bij vegen, de pijltjes, de
// snelstanden of Alle lampen uit.
type Wens = { aan: boolean; helderheid?: number };
/** Lampen die bij Alle lampen uit of bij Ongedaan maken niet reageerden. Lukt het later los, dan is die fout voorbij. */
const nogTeDoen = { 'alles-uit': new Set<string>(), herstel: new Set<string>() };
function alsnogGelukt(id: string, aan: boolean) {
  const sleutel = aan ? 'herstel' : 'alles-uit';
  if (nogTeDoen[sleutel].delete(id) && !nogTeDoen[sleutel].size) wisFout(sleutel);
}
type Rij = { laatste: number; open: number; keten: Promise<unknown>; bevestigd: { aan: boolean | null; helderheid: number | null } };
const rijen = new Map<string, Rij>();
/** Wanneer er per apparaat voor het laatst iets gevraagd is; blijft staan als de rij leeg is. */
const laatstGevraagd = new Map<string, number>();
let volgnummer = 0;

/**
 * Stuur één wens naar een lamp of schakelaar. `sinds` is wanneer het gebaar begon (vegen of pijltjes): kwam daarna al
 * een andere opdracht voor dit apparaat, dan is dit gebaar achterhaald en gebeurt er niets.
 * Geeft true (gelukt), false (mislukt) of null (ingehaald door een nieuwere opdracht).
 */
function bedien(a: Apparaat, wens: Wens, o: { sinds?: number; stil?: boolean } = {}): Promise<boolean | null> {
  const id = a.id;
  if (o.sinds != null && (laatstGevraagd.get(id) ?? -Infinity) > o.sinds) {
    // Een nieuwere opdracht (bijv. Alle lampen uit) kwam na het begin van dit gebaar: niet sturen, wel de tegel
    // terugzetten naar wat er nu gevraagd is.
    tekenTegels();
    return Promise.resolve(null);
  }
  wisFout(id);
  laatstGevraagd.set(id, performance.now());
  let rij = rijen.get(id);
  if (!rij) {
    rij = { laatste: 0, open: 0, keten: Promise.resolve(), bevestigd: { aan: a.aan, helderheid: a.lamp?.helderheid ?? null } };
    rijen.set(id, rij);
  }
  const r = rij;
  const mijn = ++volgnummer;
  r.laatste = mijn;
  r.open++;
  // Meteen tonen; de volgende ronde van Home Assistant bevestigt het.
  a.aan = wens.aan;
  if (a.lamp && wens.aan && wens.helderheid != null) a.lamp.helderheid = wens.helderheid;
  staat.bezig.add(id);
  tekenTegels();
  const klaar = r.keten.then(async (): Promise<boolean | null> => {
    if (r.laatste !== mijn) return null;
    try {
      if (wens.helderheid != null) await post(`/api/lamp/${encodeURIComponent(id)}`, wens.aan ? { helderheid: wens.helderheid } : { aan: false });
      else await post(`/api/apparaat/${encodeURIComponent(id)}`, { aan: wens.aan });
      r.bevestigd = { aan: wens.aan, helderheid: wens.aan && wens.helderheid != null ? wens.helderheid : r.bevestigd.helderheid };
      verwacht(staat.verwacht, id, wens.aan, wens.aan ? wens.helderheid ?? null : null);
      alsnogGelukt(id, wens.aan);
      return true;
    } catch (fout) {
      console.error('Bedienen mislukt', fout);
      if (!o.stil && r.laatste === mijn) meldFout(`${a.naam} reageert niet`, id, () => void bedien(vind(id) ?? a, wens));
      if (r.laatste === mijn) {
        // Terug naar wat het apparaat echt doet, maar alleen als je intussen niets nieuws vroeg.
        const d = vind(id) ?? a;
        d.aan = r.bevestigd.aan;
        if (d.lamp) d.lamp.helderheid = r.bevestigd.helderheid;
      }
      return false;
    }
  });
  r.keten = klaar.finally(() => {
    if (--r.open > 0) return;
    rijen.delete(id);
    staat.bezig.delete(id);
    tekenTegels();
    herlaadNaBedienen();
  });
  return klaar;
}

function dim(a: Apparaat, helderheid: number, sinds?: number) {
  return bedien(a, { aan: helderheid > 0, helderheid }, { sinds });
}

function tegel(a: Apparaat, extra: { plek?: string; bewerk?: Parameters<typeof maakTegel>[1]['bewerk'] } = {}) {
  // Elke 5 seconden komen er nieuwe apparaten binnen, maar een tegel wordt alleen opnieuw getekend als er iets veranderd
  // is. Pak daarom bij tikken of vegen het apparaat van nu; anders gaat de wijziging naar een oude kopie en springt de
  // tegel terug naar uit, terwijl de lamp al brandt.
  const nu = () => vind(a.id) ?? a;
  return maakTegel(a, {
    plek: extra.plek,
    bezig: staat.bezig.has(a.id),
    gestart: staat.gestart.has(a.id),
    schakel: () => void schakel(nu()),
    dim: a.soort === 'light' ? (n, sinds) => void dim(nu(), n, sinds) : undefined,
    details: () => (isLed(a.id) ? led.open() : openDetails(nu())),
    bewerk: extra.bewerk,
  });
}

/** Grijze tegels terwijl het huis nog laadt, zodat er niets verspringt. */
const ladend = (n: number) => Array.from({ length: n }, () => {
  const t = maak('div', 'g-tegel-vak g-laden');
  t.setAttribute('aria-hidden', 'true');
  return t;
});

// ---------------------------------------------------------------------------------------------------------------
// Vandaag

const datumFormaat = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
const middag = (iso: string) => new Date(`${iso}T12:00:00`).getTime();
const dagenTot = (iso: string) => Math.round((middag(iso) - middag(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }))) / 86_400_000);

function tekenKop() {
  const datum = datumFormaat.format(new Date());
  tekst($('datum'), datum.charAt(0).toUpperCase() + datum.slice(1));
  const naam = staat.inst?.profiel?.naam?.trim() ?? '';
  tekst($('groet'), naam ? `${begroeting()}, ${naam}` : begroeting());
  tekst($('profiel-letter'), naam ? naam[0].toUpperCase() : '');
}

function tekenBriefing() {
  const b = staat.inst?.blokken ?? {};
  const o = staat.overzicht;
  // Echte Google-gegevens, of de voorbeeldweergave als het hele huis een demo is.
  const google = !!o && (o.voorbeeld || !!o.google?.gekoppeld);
  const zinnen = maakBriefing({
    nu: new Date(),
    aan: {
      weer: b.weer !== false,
      agenda: b.vandaag !== false,
      mail: b.mail !== false,
      garmin: b.garmin !== false,
      belangrijk: b.belangrijk !== false,
      afval: b.afval !== false,
      vertrek: b.vertrek !== false,
    },
    weer: staat.huis?.weer ?? (o?.weer.omschrijving || o?.weer.temperatuur != null ? o!.weer : null),
    regen: staat.regen,
    agenda: o && google && !o.agendaFout ? { vandaag: o.agenda.map((a) => ({ tijd: a.tijd, titel: a.titel })), morgen: o.morgen } : null,
    mail: o && google && !o.mailFout ? o.mailAantal ?? o.mail.length : null,
    vertrek: staat.vertrek,
    bodyBattery: staat.garmin?.gekoppeld ? meting(staat.garmin, 'body_battery') : null,
    belangrijk: (staat.inst?.belangrijk ?? []).filter((d) => !d.van).map((d) => ({ titel: d.titel, dagen: dagenTot(d.datum) })),
    afval: staat.afval.map((a) => ({ naam: a.naam, dagen: dagenTot(a.datum) })),
  });
  const vak = $('briefing');
  const sleutel = briefingTekst(zinnen);
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;
  const delen: Node[] = [];
  zinnen.forEach((zin, i) => {
    if (i) delen.push(document.createTextNode(' '));
    for (const d of zin) delen.push(typeof d === 'string' ? document.createTextNode(d) : maak('strong', undefined, d.nadruk));
  });
  vak.replaceChildren(...delen);
}

function tekenGarmin() {
  const vak = $('garmin');
  const g = staat.garmin;
  vak.hidden = staat.inst?.blokken.garmin === false || !g?.gekoppeld;
  if (vak.hidden || !g) return;
  const sleutel = JSON.stringify(g);
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;
  vak.replaceChildren(...garminKaart(g));
}

function tekenVerbinding() {
  const regel = $('verbinding');
  const demo = staat.huis?.bron === 'voorbeeld';
  const fout = staat.huisFout || staat.apparatenFout;
  regel.hidden = !fout && !demo;
  regel.dataset.staat = fout ? 'fout' : 'demo';
  if (fout) tekst(regel, `Home Assistant is even niet bereikbaar${staat.huisBijgewerkt ? ` · bijgewerkt om ${uur(new Date(staat.huisBijgewerkt).toISOString())}` : ''}`);
  else if (demo) tekst(regel, 'Voorbeeldhuis: stel Home Assistant in bij Koppelingen om je eigen huis te zien.');
}

function tekenVandaag() {
  if (staat.scherm !== 'vandaag') return;
  tekenKop();
  tekenBriefing();
  tekenGarmin();
  tekenVerbinding();
  if (staat.scherm === 'vandaag') huisbord.teken();
}

$('briefing-aanpassen').addEventListener('click', () => openInstellingen('onderdelen'));

// ---------------------------------------------------------------------------------------------------------------
// Huis

/** Tijd van de laatst bekende stand, met de dag erbij als dat niet vandaag was. */
function laatstBekend() {
  const om = staat.apparatenBijgewerkt || (uitGeheugen() ? bewaard!.tijd : 0);
  if (!om) return '';
  const d = new Date(om);
  const vandaag = d.toDateString() === new Date().toDateString();
  return `${vandaag ? '' : `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' })} `}${uur(d.toISOString())}`;
}
const storingTekst = () => {
  const om = laatstBekend();
  // Twee regels: eerst wat er aan de hand is, daaronder van wanneer de stand is.
  return `Je huis is even niet bereikbaar.\n${om ? `Stand van ${om}. ` : ''}Atlas blijft het proberen.`;
};

/** Een tv die onder twee namen gekoppeld is, krijgt één tegel. */
function eenmalig() {
  const getoond: Apparaat[] = [];
  return (a: Apparaat) => {
    if (!isTv(a)) return true;
    if (getoond.some((b) => bijElkaar(a, b))) return false;
    getoond.push(a);
    return true;
  };
}

/** Eén tegel zoals op Ruimtes: tik schakelt, vegen dimt en ••• opent het venster. Ook Apparaten gebruikt deze. */
function kamerTegel(a: Apparaat) {
  if (isTv(a)) return huisbord.kamerTv(a);
  if (isLed(a.id)) return led.kaart();
  const vak = tegel(a);
  const meer = maak('button', 'huis-details', '•••');
  meer.type = 'button';
  meer.dataset.focus = 'details:' + a.id;
  meer.setAttribute('aria-haspopup', 'dialog');
  meer.setAttribute('aria-label', 'Details van ' + a.naam);
  meer.title = a.lamp?.dimbaar ? 'Helderheid en instellingen' : 'Details en instellingen';
  meer.addEventListener('click', () => openDetails(vind(a.id) ?? a));
  vak.append(meer);
  return vak;
}

/** Wat een tegel kan veranderen buiten de apparaten zelf. */
const tegelSleutel = () => JSON.stringify([[...staat.bezig], [...staat.gestart], led.stand(), ledTegels(), huisbord.tvSleutel()]);

/** Lege kaarten op de plek waar straks de ruimtes staan. */
const ladendeRuimtes = () => [2, 1, 2, 1].map((n) => {
  const sectie = maak('div', 'g-sectie g-ruimte huis-laden');
  sectie.setAttribute('aria-hidden', 'true');
  sectie.dataset.breedte = deelBreedte(n);
  const tegels = maak('div', 'g-tegels');
  tegels.append(...ladend(n));
  sectie.append(maak('span', 'huis-laden-kop'), tegels);
  return sectie;
});

/** De ruimtekaarten die er nu staan. Een kaart waarvan niets veranderde, blijft staan; zo reageert een tik meteen. */
const ZONDER_RUIMTE = -1;
const ruimteKaarten = new Map<number, { sleutel: string; kaart: HTMLElement }>();
/** Alles wat aan de kaart van deze ruimte te zien is. */
function ruimteSleutel(naam: string, dingen: Apparaat[]) {
  const tvs = dingen.filter(isTv);
  return JSON.stringify([
    naam, dingen,
    dingen.map((d) => [staat.bezig.has(d.id), staat.gestart.has(d.id)]),
    dingen.some((d) => isLed(d.id)) ? [led.stand(), ledTegels(), [...staat.bezig].filter(isLed), [...staat.gestart].filter(isLed)] : 0,
    tvs.length ? [huisbord.tvSleutel(), alleApparaten().filter((b) => tvs.some((a) => bijElkaar(a, b)))] : 0,
  ]);
}
function maakRuimte(plek: number, naam: string, dingen: Apparaat[]) {
  const sectie = maak('section', 'g-sectie g-ruimte');
  sectie.setAttribute('aria-label', naam);
  const kop = maak('div', 'g-sectie-kop');
  const lampenHier = dingen.filter((d) => d.soort === 'light');
  const aanHier = lampenHier.filter((d) => d.aan && d.bereikbaar).length;
  if (plek !== ZONDER_RUIMTE) sectie.dataset.aan = String(aanHier > 0);
  const uitval = lampenHier.filter((d) => !d.bereikbaar).length;
  const label = [aanHier ? `${aanHier} ${aanHier === 1 ? 'lamp' : 'lampen'} aan` : '', uitval ? `${uitval} niet bereikbaar` : ''].filter(Boolean).join(' · ');
  const titel = maak('h2', undefined, naam);
  titel.title = naam;
  // De stand staat al op de tegels; in de kop alleen wat eruit springt.
  const tekstInKop = plek === ZONDER_RUIMTE ? (dingen.length === 1 ? '1 apparaat' : dingen.length + ' apparaten') : label;
  kop.append(titel, ...(tekstInKop ? [maak('span', 'g-klein', tekstInKop)] : []));
  const tegels = maak('div', 'g-tegels');
  tegels.append(...dingen.map(kamerTegel));
  sectie.dataset.breedte = deelBreedte(dingen.length);
  sectie.append(kop, tegels);
  return sectie;
}
function ruimteKaart(plek: number, naam: string, dingen: Apparaat[]) {
  const sleutel = ruimteSleutel(naam, dingen);
  const oud = ruimteKaarten.get(plek);
  if (oud?.sleutel === sleutel) return oud.kaart;
  const kaart = maakRuimte(plek, naam, dingen);
  ruimteKaarten.set(plek, { sleutel, kaart });
  return kaart;
}

function tekenHuis() {
  if(staat.scherm==='huis')huisbord.haalAfstand();
  huisbord.werkTvBij();
  if (dimtNu() || schuiftNu()) return;
  if (staat.scherm === 'huis' && staat.huisWeergave === 'apparaten') apparaten.teken();
  const ruimtes = ruimtesNu();
  const fout = staat.apparatenFout;
  $('scherm-huis').dataset.storing = String(fout);
  const lampen = alleApparaten().filter((a) => a.soort === 'light');
  const aan = lampen.filter((l) => l.aan && l.bereikbaar);
  const offline = lampen.filter((l) => !l.bereikbaar).length;
  $('huis-herstel').hidden = !fout;
  $('huis-herstel').parentElement!.classList.toggle('huis-storing', fout);
  const plekken = [...new Set(aan.map((l) => plekVan(l.id)).filter((p): p is string => !!p))];
  const locaties = plekken.length > 2 ? `${plekken.length} ruimtes` : plekken.join(' en ');
  const lampenAan = aan.length === 0 ? 'Alle lampen zijn uit' : `${aan.length} ${aan.length === 1 ? 'lamp' : 'lampen'} aan`;
  tekst(
    $('lampen-aan'),
    fout ? storingTekst()
      : !ruimtes ? 'Huis laden…'
      : uitGeheugen() ? 'Huis bijwerken…'
      : !lampen.length ? 'Geen lampen gekoppeld.'
      : offline ? `${lampenAan} · ${offline} ${offline === 1 ? 'lamp' : 'lampen'} niet bereikbaar`
      : `${lampenAan}.`,
  );
  const plaats = $('lampen-plekken');
  tekst(plaats, aan.length && locaties && !fout && !uitGeheugen() ? locaties : '');
  $('alles-uit').hidden = aan.length === 0 || fout;

  tekenLed();
  const ledHier = ledKamer();
  const ledLijst = ledHier ? ledTegels().filter(a=>a.id==='ledpaneel.aan') : [];
  const sleutel = JSON.stringify([ruimtes, fout, overigNu(), ledLijst, tegelSleutel()]);
  const vak = $('ruimtes');
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;

  const scenes = alleApparaten().filter(isScene).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  const laden = !ruimtes && !fout;
  $('scenes-sectie').hidden = scenes.length === 0 && !laden;
  const sceneVak = $('scenes');
  const sceneSleutel = laden ? 'laden' : JSON.stringify(scenes.map((s) => [s, staat.bezig.has(s.id), staat.gestart.has(s.id)]));
  if (sceneVak.dataset.sleutel !== sceneSleutel) {
    sceneVak.dataset.sleutel = sceneSleutel;
    if (!laden || !alleenLadend(sceneVak)) vervangMetFocus(sceneVak, ...(laden ? ladend(3) : scenes.map((s) => tegel(s))));
  }

  if (!ruimtes) {
    if (!laden || !alleenLadend(vak)) vak.replaceChildren(...(laden ? ladendeRuimtes() : []));
    return;
  }
  const secties: HTMLElement[] = [];
  const uniek = eenmalig();
  for (const [i, r] of ruimtes.entries()) {
    // Huis is alles per kamer: het ledpaneel staat in de kamer waar het in Home Assistant hangt.
    const dingen = [...hoofdApparaten(r.apparaten.filter(hoortInHuis)).filter(uniek), ...(r === ledHier ? ledLijst : [])];
    if (!dingen.length) continue;
    secties.push(ruimteKaart(i, r.naam, dingen));
  }
  const overig = hoofdApparaten(overigNu().filter(hoortInHuis)).filter(uniek);
  if (overig.length) {
    secties.push(ruimteKaart(ZONDER_RUIMTE, 'Zonder ruimte', overig));
  }
  vulLaatsteRij(secties);
  if (!secties.length && !ledTegels().length) {
    secties.push(maak('p', 'g-klein', 'Geen apparaten in ruimtes. Bekijk Apparaten voor alles wat gekoppeld is.'));
  }
  vervangMetFocus(vak, ...secties);
}

function tekenLed() {
  // Hangt het paneel in een kamer, dan staan de tegels daar; dit losse blok is alleen voor een paneel zonder kamer.
  // Zonder ruimtes is die kamer nog niet bekend: dan wacht het blok, zodat het niet los in beeld springt.
  const tegels = ledKamer() || !ruimtesNu() ? [] : ledTegels();
  const sectie = $('led-sectie');
  sectie.hidden = !tegels.length;
  if (!tegels.length) return;
  const stand = led.stand();
  const vak = $('led-tegels');
  const sleutel = JSON.stringify([stand,tegels, [...staat.bezig].filter(isLed), [...staat.gestart].filter(isLed)]);
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;
  vervangMetFocus(vak, led.kaart());
}


$('huis-herstel').addEventListener('click', async () => {
  const knop = $<HTMLButtonElement>('huis-herstel');
  // Niet uitzetten: dan raakt de knop de focus kwijt terwijl Atlas het probeert.
  if (knop.getAttribute('aria-busy') === 'true') return;
  knop.setAttribute('aria-busy', 'true');
  const vanHier = document.activeElement === knop;
  tekst(knop, 'Verbinden…');
  await laadApparaten();
  tekst(knop, 'Opnieuw proberen');
  knop.removeAttribute('aria-busy');
  if (vanHier && knop.hidden) lichtstand().focus({ preventScroll: true });
});

/** Waar de focus heen gaat als de knop waar je op drukte verdwijnt: de regel met hoeveel lampen er aan zijn. */
function lichtstand() {
  const doel = $('lampen-aan');
  doel.tabIndex = -1;
  return doel;
}

/** "Woonkamer", "Woonkamer en Bureau", "Woonkamer, Bureau en 2 andere". */
function lampNamen(lampen: Pick<Apparaat, 'naam'>[]) {
  const namen = lampen.map((l) => l.naam);
  if (namen.length <= 2) return namen.join(' en ');
  if (namen.length === 3) return `${namen[0]}, ${namen[1]} en ${namen[2]}`;
  return `${namen[0]}, ${namen[1]} en ${namen.length - 2} andere`;
}

$('alles-uit').addEventListener('click', () => void allesUit());

/** Zet alle lampen uit, of bij Opnieuw alleen de lampen die de vorige keer niet reageerden. */
async function allesUit(alleen?: string[]) {
  // Ook lampen die nog aan het dimmen zijn: uit is de nieuwste wens en wint van een dimopdracht die nog loopt.
  const aan = alleApparaten().filter((a) => a.soort === 'light' && a.aan && a.bereikbaar && (!alleen || alleen.includes(a.id)));
  if (!aan.length) return;
  wisFout('alles-uit');
  wisFout('herstel');
  const knop = $('alles-uit');
  const hadFocus = document.activeElement === knop;
  // De knop verdwijnt zo meteen; zet de focus eerst op de regel erboven, anders valt hij naar het begin van de pagina.
  if (hadFocus) lichtstand().focus({ preventScroll: true });
  const uitkomst = await Promise.all(aan.map((l) => bedien(l, { aan: false }, { stil: true })));
  const mislukt = aan.filter((_, i) => uitkomst[i] === false);
  const gelukt = aan.filter((_, i) => uitkomst[i] === true);
  if (mislukt.length) {
    const ids = mislukt.map((l) => l.id);
    nogTeDoen['alles-uit'] = new Set(ids);
    meldFout(`${lampNamen(mislukt)} ${mislukt.length === 1 ? 'reageerde' : 'reageerden'} niet`, 'alles-uit', () => void allesUit(ids));
  }
  // Niets gelukt: de knop staat er nog, dus daar hoort de focus weer.
  if (hadFocus && !gelukt.length && !knop.hidden && (document.activeElement === $('lampen-aan') || document.activeElement === document.body)) knop.focus({ preventScroll: true });
  if (gelukt.length) {
    const nogDaar = document.activeElement === $('lampen-aan') || document.activeElement === document.body;
    async function herstelLampen(lampen: Apparaat[]) {
      wisFout('herstel');
      wisFout('alles-uit');
      const herstel = await Promise.all(lampen.map((l) => bedien(vind(l.id) ?? l, { aan: true }, { stil: true })));
      const fouten = lampen.filter((_, i) => herstel[i] === false);
      nogTeDoen.herstel = new Set(fouten.map((l) => l.id));
      if (fouten.length) meldFout(`Herstellen mislukt bij ${lampNamen(fouten)}`, 'herstel', () => void herstelLampen(fouten));
    }
    toonActie(`${gelukt.length} ${gelukt.length === 1 ? 'lamp' : 'lampen'} uit`, 'Ongedaan maken', () => void herstelLampen(gelukt), { focus: hadFocus && nogDaar, terug: () => (knop.hidden ? lichtstand() : knop) });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Details van een tegel: helderheid, eigen naam en vastzetten

const detailsVenster = $<HTMLDialogElement>('tegel-venster');
/** Werkt de bediening in het open venster bij als de stand verandert. */
let detailsBij: (() => void) | null = null;

/** Een schakelaar over de hele rij, zodat je overal op de rij kunt tikken. */
function schakelRij(label: string, wissel: (aan: boolean) => void, warm = false) {
  const rij = maak('button', 'huis-schakelrij' + (warm ? ' warm' : ''));
  rij.type = 'button';
  rij.setAttribute('role', 'switch');
  const waarde = maak('span', 'huis-schakelrij-waarde');
  waarde.setAttribute('aria-hidden', 'true');
  const spoor = maak('span', 'huis-spoor');
  spoor.setAttribute('aria-hidden', 'true');
  rij.append(maak('span', 'huis-schakelrij-label', label), waarde, spoor);
  const zet = (aan: boolean, bezig = false) => {
    rij.setAttribute('aria-checked', String(aan));
    rij.setAttribute('aria-busy', String(bezig));
    tekst(waarde, aan ? 'Aan' : 'Uit');
  };
  rij.addEventListener('click', () => {
    if (rij.getAttribute('aria-busy') !== 'true') wissel(rij.getAttribute('aria-checked') !== 'true');
  });
  return { rij, zet };
}
const SOORTNAAM: Record<string, string> = { light: 'Lamp', media_player: 'Speaker', cover: 'Rolluik', fan: 'Ventilator' };

/** Aan/uit, snelstanden en schuiven voor één apparaat. Tekent alleen opnieuw als er iets veranderd is. */
function maakBediening(a: Apparaat, na: (nu: Apparaat) => void) {
  const vak = maak('div', 'huis-bediening');
  const nu = () => vind(a.id) ?? a;
  let vorige = '';
  let schakelaar: ReturnType<typeof schakelRij> | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  function teken() {
    const d: Apparaat & { media?: Parameters<typeof mediaBediening>[0]['media'] } = nu();
    na(d);
    const bezig = staat.bezig.has(d.id);
    schakelaar?.zet(!!d.aan, bezig);
    if (schakelaar) schakelaar.rij.disabled = !d.bereikbaar;
    const sleutel = JSON.stringify([d.aan, d.bereikbaar, d.lamp, d.media, staat.bezig.has(d.id)]);
    if (sleutel === vorige) return;
    if (schuiftNu() || mediaBezig() || vak.querySelector(':is(button, input):active, select:focus')) {
      // Niet onder je vinger wisselen; straks nog eens.
      clearTimeout(later);
      later = setTimeout(() => detailsVenster.open && vak.isConnected && teken(), 400);
      return;
    }
    vorige = sleutel;
    const delen: HTMLElement[] = [];
    if (d.bediening === 'start') {
      const start = maak('button', 'knop', bezig ? 'Starten…' : 'Nu starten');
      start.type = 'button';
      start.dataset.focus = 'start';
      start.disabled = !d.bereikbaar;
      start.addEventListener('click', () => void schakel(nu()));
      delen.push(start);
    } else if (d.bediening) {
      // Warm betekent in Atlas altijd: hier brandt licht.
      schakelaar ??= schakelRij(SOORTNAAM[d.soort] ?? 'Schakelaar', () => void schakel(nu()), d.soort === 'light');
      const { rij, zet } = schakelaar;
      rij.dataset.focus = 'schakel';
      rij.disabled = !d.bereikbaar;
      zet(!!d.aan, bezig);
      delen.push(rij);
    }
    if (d.soort === 'light') {
      const schuiven = lampSchuiven(d, (w) => dim(nu(), w), herlaadNaBedienen);
      if (schuiven) {
        const snel = maak('div', 'huis-snel');
        snel.setAttribute('role', 'group');
        snel.setAttribute('aria-label', 'Helderheid kiezen');
        for (const n of [25, 50, 100]) {
          const k = maak('button', undefined, `${n}%`);
          k.type = 'button';
          k.dataset.focus = `snel:${n}`;
          k.setAttribute('aria-pressed', String(!!d.aan && d.lamp?.helderheid === n));
          k.addEventListener('click', () => void dim(nu(), n));
          snel.append(k);
        }
        schuiven.firstElementChild!.after(snel);
        delen.push(schuiven);
      }
    }
    if (d.media) {
      const media = mediaBediening({ ...d, media: d.media }, () => void laadApparaten(), false);
      if (media) delen.push(media);
    }
    vervangMetFocus(vak, ...delen);
  }
  return { vak, teken };
}

function openDetails(a: Apparaat) {
  tekst($('tegel-titel'), a.naam);
  const plek = plekVan(a.id);
  const melding = maak('p', 'g-klein huis-terugkoppeling');
  melding.setAttribute('role', 'status');
  melding.dataset.meldplek = '';
  const inhoud: HTMLElement[] = [];
  const kop = maak('div', 'g-details-kop');
  const bol = icoon(icoonVoor(a), 28);
  bol.classList.add('g-details-icoon');
  kop.dataset.soort = soortVan(a);
  const stand = maak('p', 'g-klein');
  kop.append(bol, stand);
  const bediening = maakBediening(a, (nu) => {
    kop.dataset.aan = String(!!nu.aan);
    tekst($('tegel-titel'), staat.inst?.namen[a.id] || nu.naam);
    tekst(stand, `${plek ? `${plek} · ` : ''}${staatTekst(nu)}`);
  });
  bediening.teken();
  detailsBij = bediening.teken;
  const huis = staat.scherm === 'huis';
  if (!huis) inhoud.push(kop);
  if (!isTv(a)) inhoud.push(bediening.vak);
  if (a.soort === 'media_player') {
    const naarMedia = maak('button', 'knop zacht', 'Bedienen bij Media ›');
    naarMedia.type = 'button';
    naarMedia.addEventListener('click', () => {
      detailsVenster.close();
      kiesScherm('media');
    });
    inhoud.push(naarMedia);
  }
  const pin = schakelRij('Vastzetten op Vandaag', async (aan) => {
    const sleutel = 'vast:' + a.id;
    wisFout(sleutel);
    pin.zet(aan, true);
    try {
      await huisbord.zetVast(a.id, aan);
      if (huisbord.vast(a.id) !== aan) throw new Error('Indeling niet opgeslagen');
      if (melding.isConnected && !melding.children.length) tekst(melding, aan ? 'Toegevoegd aan Vandaag.' : 'Verwijderd van Vandaag.');
    } catch {
      meldFout(a.naam + (aan ? ' · Vastzetten' : ' · Losmaken') + ' mislukt', sleutel, () => pin.rij.click());
    } finally {
      pin.zet(huisbord.vast(a.id));
    }
  });
  pin.zet(huisbord.vast(a.id));
  inhoud.push(pin.rij);

  const naamRij = maak('form', 'g-naam-rij');
  const veld = maak('input', 'inst-veld');
  veld.value = staat.inst?.namen[a.id] ?? '';
  veld.placeholder = a.naam;
  veld.maxLength = 60;
  const label = maak('label', 'g-klein', 'Eigen naam');
  label.htmlFor = veld.id = 'tegel-naam';
  const opslaan = maak('button', 'knop', 'Opslaan');
  opslaan.type = 'submit';
  const naamMelding = maak('p', 'g-klein huis-naam-melding');
  naamMelding.setAttribute('role', 'status');
  let beginNaam = veld.value;
  let bewaart = false;
  const controleerNaam = () => { opslaan.disabled = bewaart || veld.value.trim() === beginNaam; };
  controleerNaam();
  veld.addEventListener('input', () => {
    tekst(naamMelding, '');
    controleerNaam();
  });
  naamRij.append(label, veld, opslaan);
  if (huis) {
    veld.setAttribute('aria-describedby', naamMelding.id = 'tegel-naam-melding');
    naamRij.append(naamMelding);
  }
  naamRij.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (opslaan.disabled) return;
    wisFout('naam:' + a.id);
    const hadFocus = naamRij.contains(document.activeElement);
    bewaart = opslaan.disabled = true;
    opslaan.setAttribute('aria-busy', 'true');
    opslaan.textContent = 'Opslaan…';
    const naam = veld.value.trim();
    veld.readOnly = true;
    const gelukt = await bewaarInst({ namen: { [a.id]: naam } }, false);
    veld.readOnly = false;
    opslaan.removeAttribute('aria-busy');
    opslaan.textContent = 'Opslaan';
    bewaart = false;
    controleerNaam();
    if (!gelukt) {
      meldFout(`${a.naam} · Naam niet opgeslagen`, 'naam:' + a.id, () => naamRij.requestSubmit());
      veld.focus();
      return;
    }
    beginNaam = veld.value = naam;
    controleerNaam();
    if (huis && naamRij.isConnected && detailsVenster.open) {
      if (naam) tekst($('tegel-titel'), naam);
      tekst(naamMelding, naam ? '✓ Naam opgeslagen' : '✓ Oorspronkelijke naam hersteld');
      if (hadFocus && (document.activeElement === document.body || document.activeElement === opslaan)) veld.focus({ preventScroll: true });
    } else if (!huis && naamRij.isConnected && detailsVenster.open) detailsVenster.close();
    void laadApparaten();
    void laadHuis();
  });
  inhoud.push(naamRij, maak('p', 'g-klein', 'Alleen in Atlas. Leeg laten voor de originele naam.'));

  $('tegel-inhoud').replaceChildren(...inhoud);
  detailsVenster.querySelector('.huis-stand, .huis-terugkoppeling')?.remove();
  if (huis) {
    const rij = maak('div', 'huis-stand');
    rij.append(kop, melding);
    $('tegel-inhoud').before(rij);
  } else $('tegel-inhoud').after(melding);
  bewaakMelding(detailsVenster, melding, () => $('tegel-sluit'));
  if (!detailsVenster.open) detailsVenster.showModal();
  volgVenster(detailsVenster);
}
wijsOpMeer($('tegel-inhoud'));
detailsVenster.addEventListener('close', () => (detailsBij = null));
$('tegel-sluit').addEventListener('click', () => detailsVenster.close());
detailsVenster.addEventListener('click', (e) => e.target === detailsVenster && detailsVenster.close());

// ---------------------------------------------------------------------------------------------------------------
// Instellingen

async function bewaarInst(deel: Partial<Instellingen>, meldGlobaal = true) {
  try {
    const antwoord = await fetch('/api/instellingen', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(deel),
    });
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    zetInst(await antwoord.json());
  } catch (fout) {
    console.error('Bewaren mislukt', fout);
    if (meldGlobaal) meldFout('Opslaan lukte niet. Probeer opnieuw.');
    return false;
  }
  return true;
}

function zetInst(inst: Instellingen, eerste = false) {
  staat.inst = inst;
  if (eerste) {
    const uitAdres = leesAdres();
    const voorkeur = inst.start?.[matchMedia('(max-width: 760px)').matches ? 'smal' : 'breed'];
    staat.scherm = isScherm(uitAdres) ? uitAdres : isScherm(voorkeur) ? voorkeur : 'vandaag';
  }
  tekenLucht(app, inst.blokken.lucht !== false);
  pasToe();
  void laadStatus();
}

async function laadInstellingen() {
  try {
    const antwoord = await fetch('/api/instellingen');
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    zetInst(await antwoord.json(), true);
  } catch (fout) {
    console.error('Instellingen laden mislukt', fout);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Gegevens ophalen

let huisGehaald = 0;
async function laadHuis() {
  huisGehaald = Date.now();
  try {
    const antwoord = await fetch('/api/huis', { signal: AbortSignal.timeout(12_000) });
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    staat.huis = await antwoord.json();
    staat.huisFout = false;
    staat.huisBijgewerkt = Date.now();
  } catch (fout) {
    console.error('Huis laden mislukt', fout);
    staat.huisFout = true;
  }
  tekenVandaag();
  if (staat.scherm === 'cameras') cameraScherm.zet(staat.huis?.cameras ?? []);
}

async function laadApparaten() {
  const verzoek = ++apparatenVerzoek;
  const vroeg = huisStart.atlasApparaten;
  delete huisStart.atlasApparaten;
  try {
    const antwoord = vroeg ? await vroeg : await fetch('/api/apparaten', { signal: AbortSignal.timeout(12_000) });
    if (verzoek !== apparatenVerzoek) return;
    if (!antwoord) throw new Error('Geen verbinding');
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    const data = (await antwoord.json()) as { ruimtes: Ruimte[]; overig: Apparaat[] };
    if (verzoek !== apparatenVerzoek) return;
    // Wat net bediend wordt, houdt zijn nieuwe stand tot Home Assistant die bevestigt; anders springt een tegel terug.
    const bezig = new Map(alleApparaten().filter((a) => staat.bezig.has(a.id)).map((a) => [a.id, a]));
    const pas = (a: Apparaat) => bezig.get(a.id) ?? metVerwachting(a, staat.verwacht);
    staat.ruimtes = data.ruimtes.map((r) => ({ ...r, apparaten: r.apparaten.map(pas) }));
    staat.overig = data.overig.map(pas);
    staat.apparatenFout = false;
    staat.apparatenBijgewerkt = Date.now();
    onthoudStanden([...staat.ruimtes.flatMap((r) => r.apparaten), ...staat.overig]);
    bewaarHuis(staat.ruimtes, staat.overig);
  } catch (fout) {
    if (verzoek !== apparatenVerzoek) return;
    console.error('Apparaten laden mislukt', fout);
    staat.apparatenFout = true;
  }
  editor?.apparatenBijgewerkt(staat.apparatenFout ? storingTekst() : '');
  tekenTegels();
  return !staat.apparatenFout;
}

async function laadOverzicht() {
  try {
    const antwoord = await fetch('/api/overzicht', { signal: AbortSignal.timeout(12_000) });
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    staat.overzicht = await antwoord.json();
    staat.overzichtFout = false;
  } catch (fout) {
    console.error('Overzicht laden mislukt', fout);
    staat.overzichtFout = true;
  }
  tekenBriefing();
}

async function laadVertrek() {
  try {
    const [v, a] = await Promise.all([
      fetch('/api/vertrek').then((x) => (x.ok ? x.json() : null)),
      fetch('/api/afval').then((x) => (x.ok ? x.json() : null)),
    ]);
    if (v) {
      staat.vertrek = v.vertrek;
      staat.regen = v.regen;
    }
    if (a) staat.afval = a.lijst;
  } catch {
    // De laatste waarden blijven staan.
  }
  tekenBriefing();
}

async function laadGarmin() {
  if (staat.inst?.blokken.garmin === false) return;
  try {
    const g = await haalGarmin();
    if (g) staat.garmin = g;
  } catch {
    // Laatste meting blijft staan; de kaart zegt zelf hoe oud die is.
  }
  tekenGarmin();
  tekenBriefing();
}

/** Vraag Atlas verschijnt pas als er een AI is: lokaal (Ollama) of Claude via internet. */
async function laadStatus() {
  try {
    const s = (await (await fetch('/api/status')).json()) as { lijst: { naam: string; staat: string }[] };
    const ai = s.lijst.some((r) => /Ollama|Claude/.test(r.naam) && r.staat === 'goed');
    $('vraag-atlas').hidden = !ai || staat.inst?.blokken.opdracht === false;
  } catch {
    $('vraag-atlas').hidden = true;
  }
}

async function kijkVersie() {
  try {
    const v = (await (await fetch('/api/versie')).json()) as { nieuw: boolean };
    $('tandwiel').classList.toggle('nieuw', v.nieuw);
    $('tandwiel').setAttribute('aria-label', v.nieuw ? 'Profiel en instellingen, nieuwe versie beschikbaar' : 'Profiel en instellingen');
  } catch {
    // Later opnieuw.
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Camera’s

type Gezien = { id: string; camera: string; titel: string; tijd: string; beeld: string; gemeld: boolean };
function tekenTijdlijn(lijst: Gezien[] | null) {
  tekst($('tijdlijn-pagina-aantal'), lijst?.length ? `${lijst.length}×` : '');
  $('tijdlijn-pagina').classList.toggle('leeg', !lijst);
  $('tijdlijn-pagina-lijst').replaceChildren(
    ...(lijst?.length
      ? lijst.slice(0, 30).map((g) => {
          const li = maak('li', 'gezien');
          const beeld = maak('img', 'gezien-beeld');
          beeld.alt = '';
          beeld.loading = 'lazy';
          beeld.src = g.beeld;
          beeld.addEventListener('error', () => (beeld.style.visibility = 'hidden'));
          const deel = maak('div', 'gezien-tekst');
          deel.append(maak('strong', undefined, g.titel), maak('span', 'g-klein', `${g.camera}${g.gemeld ? '' : ' · niet gemeld'}`));
          li.append(maak('span', 'gezien-tijd', uur(g.tijd)), beeld, deel);
          return li;
        })
      : [maak('p', 'g-klein', lijst ? 'Vandaag nog niets gezien.' : 'Frigate is niet gevonden.')]),
  );
}
async function laadTijdlijn() {
  try {
    const antwoord = await fetch('/api/meldingen/vandaag');
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    const data = (await antwoord.json()) as { frigate: boolean; lijst: Gezien[] };
    tekenTijdlijn(data.frigate ? data.lijst : null);
  } catch {
    tekenTijdlijn(null);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Media: speelt nu en de apps op de server

type AppBasis = { gevonden: boolean; poort?: number; sleutel?: boolean; bereikbaar?: boolean };
type MediaItem = { id: string; titel: string; sub: string; voortgang: number | null; beeld: string };
type Apps = {
  jellyfin: (AppBasis & { verder?: MediaItem[]; nieuw?: MediaItem[] }) | null;
  seerr: (AppBasis & { wachtend?: number; bezig?: number; beschikbaar?: number }) | null;
  downloads: (AppBasis & { apps: { naam: string; poort: number; sleutel: boolean }[]; items?: { app: string; titel: string; voortgang: number; resterend: string | null; status: string }[] }) | null;
};
const appAdres = (poort: number) => `${location.protocol}//${location.hostname}:${poort}`;
function balk(procent: number) {
  const b = maak('div', 'balk');
  const vul = maak('span');
  vul.style.width = `${Math.max(0, Math.min(100, procent))}%`;
  b.append(vul);
  return b;
}
function plaatje(src: string, klasse: string, alt = '') {
  const img = maak('img', klasse);
  img.alt = alt;
  img.loading = 'lazy';
  img.src = src;
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  return img;
}
function zetLink(id: string, poort: number | undefined) {
  const link = document.querySelector<HTMLAnchorElement>(`[data-app-link="${id}"]`);
  if (!link) return;
  link.hidden = !poort;
  link.closest('section')?.classList.toggle('leeg', !poort);
  if (poort) link.href = appAdres(poort);
}
function tekenApps(a: Apps) {
  const melding = (t: string) => [maak('p', 'g-klein', t)];
  if (a.jellyfin) {
    const j = a.jellyfin;
    zetLink('jellyfin', j.gevonden ? j.poort : undefined);
    let inhoud: HTMLElement[];
    if (!j.gevonden) inhoud = melding('Jellyfin niet gevonden.');
    else if (!j.sleutel) inhoud = melding('Jellyfin draait. Vul JELLYFIN_KEY in bij Atlas in ZimaOS om te zien wat je kijkt.');
    else if (!j.bereikbaar) inhoud = melding('Jellyfin reageert niet. Klopt JELLYFIN_KEY?');
    else {
      inhoud = (j.verder ?? []).map((m) => {
        const rij = maak('div', 'media-rij');
        const deel = maak('div');
        deel.append(maak('strong', undefined, m.titel), maak('span', 'g-klein', m.sub));
        if (m.voortgang != null) deel.append(balk(m.voortgang));
        rij.append(plaatje(m.beeld, 'poster'), deel);
        return rij;
      });
      if (!inhoud.length && j.nieuw?.length) {
        const rij = maak('div', 'posters');
        for (const m of j.nieuw.slice(0, 5)) rij.append(plaatje(m.beeld, 'poster', m.titel));
        inhoud = [maak('p', 'g-klein', 'Nieuw binnen'), rij];
      }
      if (!inhoud.length) inhoud = melding('Niets om verder te kijken.');
    }
    $('app-jellyfin').replaceChildren(...inhoud);
  }
  if (a.seerr) {
    const z = a.seerr;
    zetLink('seerr', z.gevonden ? z.poort : undefined);
    let inhoud: HTMLElement[];
    if (!z.gevonden) inhoud = melding('Seerr niet gevonden.');
    else if (!z.sleutel) inhoud = melding('Seerr draait. Vul SEERR_KEY in bij Atlas in ZimaOS om je aanvragen te zien.');
    else if (!z.bereikbaar) inhoud = melding('Seerr reageert niet. Klopt SEERR_KEY?');
    else {
      const tellers = maak('div', 'tellers');
      for (const [n, naam] of [[z.wachtend ?? 0, 'wachten'], [z.bezig ?? 0, 'bezig'], [z.beschikbaar ?? 0, 'beschikbaar']] as const) {
        const t = maak('span', 'teller');
        t.append(maak('strong', undefined, String(n)), ` ${naam}`);
        tellers.append(t);
      }
      inhoud = [tellers];
    }
    $('app-seerr').replaceChildren(...inhoud);
  }
  if (a.downloads) {
    const d = a.downloads;
    zetLink('downloads', d.apps[0]?.poort);
    let inhoud: HTMLElement[];
    if (!d.gevonden) inhoud = melding('Sonarr en Radarr niet gevonden.');
    else if (!d.apps.some((x) => x.sleutel)) inhoud = melding(`${d.apps.map((x) => x.naam).join(' en ')} draait. Vul SONARR_KEY of RADARR_KEY in bij Atlas in ZimaOS.`);
    else if (!d.items?.length) inhoud = melding('Niets aan het downloaden.');
    else
      inhoud = d.items.map((i) => {
        const rij = maak('div', 'download');
        const kop = maak('div', 'kop');
        kop.append(maak('span', 'download-titel', i.titel), maak('span', 'g-klein', i.resterend ?? `${i.voortgang}%`));
        rij.append(kop, balk(i.voortgang));
        return rij;
      });
    $('app-downloads').replaceChildren(...inhoud);
  }
}
async function laadApps() {
  try {
    const antwoord = await fetch('/api/apps');
    if (antwoord.ok) tekenApps(await antwoord.json());
  } catch {
    // Volgende ronde opnieuw.
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Meldingen in beeld en korte bevestigingen met Ongedaan maken

type Melding = { volg: number; titel: string; tekst: string; beeld: string | null; pc: boolean; popup?: boolean; test?: boolean };
let laatsteMelding: number | null = null;

function toonMelding(m: Melding, aantal = 1) {
  if (staat.inst?.meldingen.popup === false || (!m.test && (staat.inst?.meldingen.pauzeTot ?? 0) > Date.now())) return;
  const delen: HTMLElement[] = [];
  if (m.beeld) {
    const beeld = maak('img', 'toast-beeld');
    beeld.alt = '';
    beeld.src = m.beeld;
    beeld.addEventListener('error', () => beeld.remove());
    delen.push(beeld);
  }
  const deel = maak('div', 'toast-tekst');
  deel.append(maak('strong', undefined, m.titel), maak('span', 'g-klein', aantal > 1 ? `${m.tekst} · ${aantal} nieuwe gebeurtenissen` : m.tekst));
  const open = maak('button', 'melding-open', 'Bekijk camera’s');
  open.type = 'button';
  deel.append(open);
  const sluiten = maak('button', 'icoon-knop melding-sluiten', '×');
  sluiten.type = 'button';
  sluiten.setAttribute('aria-label', 'Melding sluiten');
  delen.push(deel, sluiten);
  const t = toast(delen, (staat.inst?.meldingen.duur ?? 8) * 1000);
  open.addEventListener('click', () => {
    t.weg();
    kiesScherm('cameras');
  });
  sluiten.addEventListener('click', t.weg);
}

async function laadMeldingen() {
  try {
    const antwoord = await fetch(`/api/meldingen${laatsteMelding == null ? '' : `?na=${laatsteMelding}`}`);
    if (!antwoord.ok) return;
    const data = (await antwoord.json()) as { laatste: number; meldingen: Melding[] };
    // De eerste keer alleen onthouden waar we zijn, anders komen oude meldingen opnieuw voorbij.
    if (laatsteMelding != null && data.laatste >= laatsteMelding && document.visibilityState === 'visible') {
      const nieuw = data.meldingen.filter((m) => m.popup ?? m.pc);
      if (nieuw.length) toonMelding(nieuw[nieuw.length - 1], nieuw.length);
    }
    laatsteMelding = data.laatste;
  } catch {
    // De server is even weg; de volgende ronde probeert het opnieuw.
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Modules en sneltoetsen

vulKolommen($('ruimtes'));
vulKolommen($('apparaten-lijst'));
const apparaten = maakApparaten({
  data: () => {
    const ruimtes = ruimtesNu();
    return ruimtes && { ruimtes, overig: overigNu() };
  },
  sleutel: tegelSleutel,
  storing: () => (staat.apparatenFout ? storingTekst() : ''),
  opnieuw: laadApparaten,
  tegels: (alle) => {
    const uniek = eenmalig();
    // Het ledpaneel heeft meerdere schakelaars, maar één tegel.
    let paneel = false;
    const heeftLed = ledAan() && !!led.stand()?.bron;
    return alle
      .filter((a) => {
        if (!heeftLed || !isLedSchakelaar(a.id)) return uniek(a);
        const eerste = !paneel;
        paneel = true;
        return eerste;
      })
      // Technische schakelaars achteraan, na de apparaten die je dagelijks gebruikt.
      .sort((a, b) => Number(INSTELKNOP.test(`${a.id} ${a.naam}`)) - Number(INSTELKNOP.test(`${b.id} ${b.naam}`)))
      .map((a) => (heeftLed && isLedSchakelaar(a.id) ? led.kaart() : isScene(a) ? tegel(a) : kamerTegel(a)));
  },
  hernoem: async (id, naam) => {
    const gelukt = await bewaarInst({ namen: { [id]: naam } }, false);
    if (gelukt) void laadApparaten();
    return gelukt;
  },
  eigenNaam: (id) => staat.inst?.namen[id] ?? '',
});
const cameraScherm = maakCameras();
const inventaris=()=>alleApparaten().map(a=>({...a,plek:plekVan(a.id)}));
let editor: ReturnType<typeof import('./regeleditor').maakRegels> | undefined;
async function toonRegels() {
  const vak = $('huis-regels');
  if (!editor) {
    try {
      const { maakRegels } = await import('./regeleditor');
      editor ??= maakRegels(vak, inventaris, herlaadNaBedienen, startScene, laadApparaten);
    } catch {
      // Hetzelfde storingsvak als bij een onbereikbaar huis. Een mislukte download komt pas na vernieuwen opnieuw.
      const opnieuw = maak('button', 'g-pil g-mat', 'Opnieuw proberen');
      opnieuw.type = 'button';
      opnieuw.onclick = () => location.reload();
      const fout = maak('div', 'huis-storing');
      const zin = maak('p', '', 'Regels laden is mislukt.\nControleer de verbinding en probeer opnieuw.');
      zin.setAttribute('role', 'status');
      fout.append(zin, opnieuw);
      vak.replaceChildren(fout);
      return;
    }
  }
  const laden = editor.toon();
  editor.apparatenBijgewerkt(staat.apparatenFout ? storingTekst() : '');
  await laden;
}
const huisbord=maakHuisbord($('huis-bord'),{
  ledKaart:led.kaart, ledStand:led.stand,
  apparaten:inventaris, huis:()=>staat.huis, garmin:()=>staat.inst?.blokken.garmin===false?null:staat.garmin,
  storing:()=>staat.apparatenFout, details:a=>isLed(a.id)?led.open():openDetails(vind(a.id)??a),
  schakel:a=>schakel(vind(a.id)??a), dim:(a,n,sinds)=>dim(vind(a.id)??a,n,sinds),
  bezig:staat.bezig, gestart:staat.gestart, kamerUpdate:tekenHuis, openTv, ververs:herlaadNaBedienen,
  regels:()=>kiesScherm('huis',{weergave:'regels'}),
  favorieten:()=>staat.inst?.favorieten??[],
  camera:id=>{cameraScherm.zet(staat.huis?.cameras??[]);cameraScherm.openGroot(id);},
});
const mediaBlok = maakMediaBlok($('media-blok'), $('media-lijst'));
maakFilmZoeken($<HTMLFormElement>('films-zoek'), $('films-melding'), $('films-raster'));

const opdracht = startOpdracht({
  aan: () => staat.inst?.blokken.opdracht !== false,
  naarScherm: (scherm) => {
    if (scherm === 'cameras') kiesScherm('cameras');
    else if (scherm === 'apparaten') kiesScherm('huis', { weergave: 'apparaten' });
    else if (scherm === 'thuis') kiesScherm('huis', { weergave: 'ruimtes' });
    else kiesScherm('vandaag');
  },
  ververs: () => { void laadHuis(); void laadApparaten(); },
  tips: () => {
    const lampen = alleApparaten().filter((a) => a.soort === 'light');
    const kamer = staat.ruimtes?.find((r) => r.apparaten.some((a) => a.soort === 'light'));
    const tips: string[] = [];
    if (kamer) tips.push(`${kamer.naam} ${kamer.apparaten.some((a) => a.soort === 'light' && a.aan) ? 'uit' : 'aan'}`);
    const dimbaar = lampen.find((l) => l.lamp?.dimbaar);
    if (dimbaar) tips.push(`Dim ${dimbaar.naam.toLowerCase()} naar 30%`);
    const scene = alleApparaten().find(isScene);
    if (scene) tips.push(scene.naam);
    tips.push('Welke lampen zijn aan?', 'Hoe warm is het?');
    return tips;
  },
  hardop: () => staat.inst?.assistent?.hardop !== false,
});
$('vraag-atlas').addEventListener('click', () => opdracht.open());

// "Hey Atlas": per apparaat aan te zetten in het tandwiel › Spraak en AI. Staat Atlas niet vooraan, dan komt er in de
// Windows-app een kleine luisterbol over je scherm; in een browser zie je het als je terugkomt.
const luisterbol = (staat: string, tekst = '', vraag = '') => void window.atlasApp?.luisterbol?.(staat, tekst, vraag)?.catch(() => {});
startHeyAtlas({
  praat: opdracht.praat,
  opname: (wav) => opdracht.naWekwoord(wav, luisterbol),
  staat: (s) => {
    if (s !== 'luistert') return;
    if (document.visibilityState === 'visible' && document.hasFocus()) opdracht.toonLuisteren();
    else luisterbol('luistert', 'Ik luister…');
  },
});

document.addEventListener('keydown', (e) => {
  if (staat.inst?.blokken.sneltoetsen === false || e.ctrlKey || e.metaKey || e.altKey) return;
  const doel = e.target as HTMLElement;
  if (doel.closest('input, select, textarea, [contenteditable], dialog[open]') || document.querySelector('dialog[open]')) return;
  const nummer = Number(e.key);
  if (nummer >= 1 && nummer <= SCHERMEN.length) {
    kiesScherm(SCHERMEN[nummer - 1]);
    e.preventDefault();
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Start

// Het tandwiel is groot en pas na een tik nodig: het komt in een eigen bestand, net als de bediening van tv, led en regels.
let tandwielModule: Promise<typeof import('./instellingen')> | undefined;
function laadTandwiel() {
  return tandwielModule ??= import('./instellingen').then((module) => {
    module.instellingen({ google: () => void laadOverzicht(), opgeslagen: (inst) => zetInst(inst) });
    return module;
  }, (fout) => {
    tandwielModule = undefined;
    throw fout;
  });
}
function openInstellingen(tab?: string) {
  void openNaLaden('Instellingen', laadTandwiel, (module) => module.openInstellingen(tab));
}
$('tandwiel').addEventListener('click', () => openInstellingen());
document.getElementById('meldingen-knop')?.addEventListener('click', () => openInstellingen('meldingen'));
const vooraf = leesAdres();
if (isScherm(vooraf)) staat.scherm = vooraf;
tekenLucht(app, true);
pasToe();
const huisStart = window as Window & { atlasApparaten?: Promise<Response | null> };
let apparatenVerzoek = 0;
const eersteWeergave = Promise.allSettled([laadInstellingen(), laadHuis(), laadApparaten()]);
void laadMeldingen();
void kijkVersie();
void led.laad();

window.addEventListener('online', () => { if (staat.scherm === 'huis') void laadApparaten(); });

const zichtbaar = () => document.visibilityState === 'visible';
// Op Huis staat niets uit /api/huis dat snel verandert (dat zijn weer en camera's), dus daar rustiger.
setInterval(() => {
  if (!zichtbaar() || (staat.scherm === 'huis' && Date.now() - huisGehaald < 30_000)) return;
  void laadHuis();
}, 5_000);
setInterval(() => zichtbaar() && (staat.scherm === 'vandaag' || staat.scherm === 'huis') && void laadApparaten(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && cameraScherm.ververs(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && cameraScherm.laadOpnames(), 30_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && void laadTijdlijn(), 60_000);
setInterval(() => zichtbaar() && staat.scherm === 'media' && staat.inst?.blokken.media !== false && void mediaBlok.laad(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'media' && void laadApps(), 30_000);
setInterval(() => vandaagGegevens(), 5_000);
setInterval(()=>{
  if(zichtbaar()&&ledAan()&&led.stand()?.modus==='darts'&&['huis','vandaag'].includes(staat.scherm))void led.laad();
},3000);
// Het ledpaneel rustig volgen: alleen als het blok aan staat en je Huis of Vandaag (met de ledtegels op je bord) ziet.
setInterval(() => {
  if (!zichtbaar() || !ledAan()) return;
  if (staat.scherm === 'huis' || staat.scherm === 'vandaag') void led.laad();
}, 30_000);
setInterval(laadMeldingen, 5_000);
setInterval(kijkVersie, 30 * 60_000);
setInterval(() => void laadStatus(), 10 * 60_000);
// De lucht, de begroeting en de briefing veranderen met de tijd.
setInterval(() => {
  tekenLucht(app, staat.inst?.blokken.lucht !== false);
  tekenKop();
  tekenBriefing();
}, 60_000);
// Als app op de telefoon: de schil bewaren voor snel openen. Werkt alleen via https (Tailscale) of localhost.
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
// De bediening achter een tik staat in eigen bestanden; die komen na de eerste weergave, als de browser rust heeft.
laadVooruit(eersteWeergave, () => import('./huistv'), () => import('./ledvenster'), () => import('./tv'), () => import('./regeleditor'), laadTandwiel);
