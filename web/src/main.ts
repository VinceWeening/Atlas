import './styles.css';
import './overhaul.css';
import './woning.css';
import './glas.css';
import './uiterlijk';
import { vervangMetFocus } from './dom';
import { instellingen, openInstellingen, type Instellingen } from './instellingen';
import { lampSchuiven, schuiftNu } from './lamp';
import { maakApparaten, maakCameras } from './paginas';
import { meldFout, post } from './melding';
import { begroeting } from './glans';
import { tekenLucht } from './lucht';
import { garminKaart, haalGarmin, meting, type Garmin } from './garmin';
import { startOpdracht } from './opdracht';
import { maakMediaBlok } from './media';
import { maakFilmZoeken } from './films';
import { maakTvBediening } from './tv';
import { maakBriefing, briefingTekst } from './briefing';
import { dimtNu, icoon, icoonVoor, maakTegel, soortVan, staatTekst, type TegelApparaat } from './tegels';
import { metVerwachting, verwacht, type Verwachting } from './verwacht';
import { isLed, ledRegel, maakLedpaneel } from './ledpaneel';

// Atlas in de Glas-vormgeving: vier tabbladen (Vandaag, Huis, Camera's, Media), een briefing in gewone taal en tegels
// zoals in een home-app. De lucht achter alles is de lucht van nu.

maakTvBediening();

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
  huisWeergave: 'ruimtes' as 'ruimtes' | 'apparaten',
  inst: null as Instellingen | null,
  huis: null as Huis | null,
  huisFout: false,
  huisBijgewerkt: 0,
  ruimtes: null as Ruimte[] | null,
  overig: [] as Apparaat[],
  apparatenFout: false,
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
  bewerken: false,
};

// ---------------------------------------------------------------------------------------------------------------
// Schermen

function kiesScherm(scherm: Scherm, opties: { weergave?: 'ruimtes' | 'apparaten' } = {}) {
  const ander = scherm !== staat.scherm;
  staat.scherm = scherm;
  if (opties.weergave) staat.huisWeergave = opties.weergave;
  if (scherm !== 'vandaag') staat.bewerken = false;
  try { history.replaceState(null, '', `#${scherm}`); } catch { /* Geen geschiedenis, geen probleem. */ }
  pasToe();
  if (ander) {
    window.scrollTo({ top: 0, behavior: 'instant' });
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
  app.dataset.scherm = staat.scherm;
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
  $('huis-ruimtes').hidden = apparatenOpen;
  document.querySelectorAll<HTMLButtonElement>('[data-huis]').forEach((k) => k.setAttribute('aria-pressed', String(k.dataset.huis === staat.huisWeergave)));
  $('pagina-cameras').hidden = staat.scherm !== 'cameras';
  if (apparatenOpen) apparaten.laad();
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
}

document.querySelectorAll<HTMLButtonElement>('.g-tab').forEach((k) => k.addEventListener('click', () => kiesScherm(k.dataset.scherm as Scherm)));
document.querySelectorAll<HTMLButtonElement>('[data-huis]').forEach((k) =>
  k.addEventListener('click', () => kiesScherm('huis', { weergave: k.dataset.huis as 'ruimtes' | 'apparaten' })),
);
$('merk').addEventListener('click', (e) => {
  e.preventDefault();
  kiesScherm('vandaag');
});
window.addEventListener('hashchange', () => {
  const doel = location.hash.slice(1);
  if (isScherm(doel) && doel !== staat.scherm) kiesScherm(doel);
});

// ---------------------------------------------------------------------------------------------------------------
// Apparaten: één bron voor de tegels op Vandaag en Huis

// Het ledpaneel doet mee als gewone tegels, zodat je ze ook kunt vastzetten op Vandaag.
const led = maakLedpaneel({
  berichten: () => staat.inst?.ledpaneel?.berichten ?? [],
  bewaarBerichten: (berichten) => bewaarInst({ ledpaneel: { berichten } }),
  opVerandering: () => tekenTegels(),
});
const ledAan = () => staat.inst?.blokken.ledpaneel !== false;
const ledTegels = () => (ledAan() ? led.tegels() : []);
const alleApparaten = () => [...(staat.ruimtes ?? []).flatMap((r) => r.apparaten), ...staat.overig, ...ledTegels()];
const vind = (id: string) => alleApparaten().find((a) => a.id === id);
const isLedSchakelaar = (id: string) => /^switch\.led_ble_/.test(id);
/** De kamer waar het ledpaneel in Home Assistant hangt; daar staan zijn tegels op Huis. */
const ledKamer = () => staat.ruimtes?.find((r) => r.apparaten.some((a) => isLedSchakelaar(a.id)));
const plekVan = (id: string): string | undefined =>
  isLed(id) ? (ledKamer()?.naam ?? (id === 'ledpaneel.aan' ? undefined : 'Ledpaneel')) : staat.ruimtes?.find((r) => r.apparaten.some((a) => a.id === id))?.naam;
/** Instelknoppen van camera's en speakers horen niet tussen de lampen; die staan wel bij Alle apparaten. */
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

async function schakel(a: Apparaat) {
  if (staat.bezig.has(a.id) || !a.bereikbaar || !a.bediening) return;
  if (isLed(a.id)) return schakelLed(a);
  const start = a.bediening === 'start';
  const nieuw = start ? true : !a.aan;
  if (start) {
    staat.gestart.add(a.id);
    setTimeout(() => { staat.gestart.delete(a.id); tekenTegels(); }, 1600);
  } else a.aan = nieuw; // meteen tonen, de volgende ronde van Home Assistant bevestigt het
  staat.bezig.add(a.id);
  tekenTegels();
  try {
    await post(`/api/apparaat/${encodeURIComponent(a.id)}`, { aan: nieuw });
    if (!start) verwacht(staat.verwacht, a.id, nieuw);
  } catch (fout) {
    console.error('Bedienen mislukt', fout);
    meldFout(`${a.naam} reageert niet`);
    if (!start) a.aan = !nieuw;
  }
  staat.bezig.delete(a.id);
  tekenTegels();
  herlaadNaBedienen();
}

/** Home Assistant meldt een nieuwe stand vaak pas na een seconde of twee: kort daarna nog eens kijken. */
function herlaadNaBedienen() {
  setTimeout(() => { void laadApparaten(); void laadHuis(); }, 700);
  setTimeout(() => void laadApparaten(), 2_500);
}

async function dim(a: Apparaat, helderheid: number) {
  if (staat.bezig.has(a.id)) return;
  const vorig = { aan: a.aan, helderheid: a.lamp?.helderheid ?? null };
  a.aan = helderheid > 0;
  if (a.lamp && helderheid > 0) a.lamp.helderheid = helderheid;
  staat.bezig.add(a.id);
  tekenTegels();
  try {
    await post(`/api/lamp/${encodeURIComponent(a.id)}`, helderheid > 0 ? { helderheid } : { aan: false });
    verwacht(staat.verwacht, a.id, helderheid > 0, helderheid);
  } catch (fout) {
    console.error('Dimmen mislukt', fout);
    meldFout(`${a.naam} reageert niet`);
    a.aan = vorig.aan;
    if (a.lamp) a.lamp.helderheid = vorig.helderheid;
  }
  staat.bezig.delete(a.id);
  tekenTegels();
  herlaadNaBedienen();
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
    dim: a.soort === 'light' ? (n) => void dim(nu(), n) : undefined,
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

function verplaats(i: number, stap: number) {
  const ids = [...(staat.inst?.favorieten ?? [])];
  const j = i + stap;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  void bewaarFavorieten(ids);
}
const losmaken = (id: string) => void bewaarFavorieten((staat.inst?.favorieten ?? []).filter((x) => x !== id));

async function bewaarFavorieten(ids: string[]) {
  if (!staat.inst) return;
  staat.inst = { ...staat.inst, favorieten: ids };
  tekenVandaag();
  await bewaarInst({ favorieten: ids });
}

function tekenVastgezet() {
  if (dimtNu() || schuiftNu()) return;
  const vak = $('vastgezet');
  const ids = staat.inst?.favorieten ?? [];
  const bewerk = $<HTMLButtonElement>('vastgezet-bewerk');
  bewerk.hidden = !ids.length && !staat.bewerken;
  tekst(bewerk, staat.bewerken ? 'Klaar' : 'Bewerken');
  bewerk.setAttribute('aria-pressed', String(staat.bewerken));
  const sleutel = JSON.stringify([ids, staat.bewerken, ids.map((id) => vind(id) ?? null), [...staat.bezig], [...staat.gestart], !!staat.ruimtes]);
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;
  if (!staat.inst || (!staat.ruimtes && !staat.apparatenFout && ids.length)) {
    vak.replaceChildren(...ladend(ids.length || 4));
    return;
  }
  if (!ids.length) {
    const leeg = maak('div', 'g-kaart g-mat g-leeg');
    const knop = maak('button', 'g-pil g-sterk-knop', 'Tegels kiezen');
    knop.type = 'button';
    knop.addEventListener('click', openKiezen);
    leeg.append(
      maak('p', 'g-sterk', 'Zet hier je vaste lampen, scènes en apparaten neer.'),
      maak('p', 'g-klein', 'Ze blijven altijd op dezelfde plek staan, in de volgorde die jij kiest.'),
      knop,
    );
    vervangMetFocus(vak, leeg);
    return;
  }
  const tegels: HTMLElement[] = ids.map((id, i) => {
    const a = vind(id) ?? { id, naam: 'Niet gevonden', soort: 'onbekend', tekst: '', aan: null, bediening: null, bereikbaar: false };
    const bewerkDelen = staat.bewerken
      ? { eerder: i > 0 ? () => verplaats(i, -1) : null, later: i < ids.length - 1 ? () => verplaats(i, 1) : null, weg: () => losmaken(id) }
      : undefined;
    return tegel(a, { plek: plekVan(id), bewerk: bewerkDelen });
  });
  if (staat.bewerken) {
    const plus = maak('button', 'g-tegel-plus');
    plus.type = 'button';
    plus.append(maak('span', 'g-plus-teken', '+'), maak('span', undefined, 'Tegel toevoegen'));
    plus.addEventListener('click', openKiezen);
    tegels.push(plus);
  }
  vervangMetFocus(vak, ...tegels);
}

function tekenVandaag() {
  tekenKop();
  tekenBriefing();
  tekenGarmin();
  tekenVerbinding();
  tekenVastgezet();
}

$('briefing-aanpassen').addEventListener('click', () => openInstellingen('scherm'));
$('vastgezet-bewerk').addEventListener('click', () => {
  staat.bewerken = !staat.bewerken;
  tekenVastgezet();
});

// ---------------------------------------------------------------------------------------------------------------
// Huis

function tekenHuis() {
  if (dimtNu() || schuiftNu()) return;
  const ruimtes = staat.ruimtes;
  const lampen = alleApparaten().filter((a) => a.soort === 'light');
  const aan = lampen.filter((l) => l.aan);
  const plekken = [...new Set(aan.map((l) => plekVan(l.id)).filter((p): p is string => !!p))];
  const lijst = (namen: string[]) => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);
  tekst(
    $('lampen-aan'),
    !ruimtes ? (staat.apparatenFout ? 'Home Assistant is even niet bereikbaar.' : 'Huis laden…')
      : aan.length === 0 ? 'Alle lampen zijn uit.'
      : `${aan.length} ${aan.length === 1 ? 'lamp' : 'lampen'} aan${plekken.length ? ` in ${lijst(plekken)}` : ''}.`,
  );
  $('alles-uit').hidden = aan.length === 0;

  tekenLed();
  const ledHier = ledKamer();
  const ledLijst = ledHier ? ledTegels() : [];
  const sleutel = JSON.stringify([ruimtes, staat.overig, [...staat.bezig], [...staat.gestart], ledLijst]);
  const vak = $('ruimtes');
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;

  const scenes = alleApparaten().filter(isScene);
  $('scenes-sectie').hidden = scenes.length === 0;
  vervangMetFocus($('scenes'), ...scenes.map((s) => tegel(s)));

  if (!ruimtes) {
    vak.replaceChildren(...(staat.apparatenFout ? [] : [maak('div', 'g-tegels', undefined)]));
    if (!staat.apparatenFout) vak.firstElementChild?.append(...ladend(6));
    return;
  }
  const secties: HTMLElement[] = [];
  for (const r of ruimtes) {
    // Huis is alles per kamer: het ledpaneel staat in de kamer waar het in Home Assistant hangt.
    const dingen = [...r.apparaten.filter(hoortInHuis), ...(r === ledHier ? ledLijst : [])];
    if (!dingen.length) continue;
    const sectie = maak('section', 'g-sectie g-ruimte');
    sectie.setAttribute('aria-label', r.naam);
    const kop = maak('div', 'g-sectie-kop');
    const lampenHier = dingen.filter((d) => d.soort === 'light');
    const aanHier = lampenHier.filter((d) => d.aan).length;
    kop.append(maak('h2', undefined, r.naam), maak('span', 'g-klein', lampenHier.length ? (aanHier ? `${aanHier} van ${lampenHier.length} aan` : 'Alles uit') : ''));
    const tegels = maak('div', 'g-tegels');
    tegels.append(...dingen.map((d) => tegel(d)));
    sectie.append(kop, tegels);
    secties.push(sectie);
  }
  const overig = staat.overig.filter(hoortInHuis);
  if (overig.length) {
    const details = maak('details', 'g-sectie g-overig');
    const kop = maak('summary', undefined, `Zonder ruimte (${overig.length})`);
    const tegels = maak('div', 'g-tegels');
    tegels.append(...overig.map((d) => tegel(d)));
    details.append(kop, tegels);
    secties.push(details);
  }
  // Een open "Zonder ruimte" blijft open bij het verversen.
  const wasOpen = vak.querySelector<HTMLDetailsElement>('.g-overig')?.open;
  vervangMetFocus(vak, ...secties);
  const nieuw = vak.querySelector<HTMLDetailsElement>('.g-overig');
  if (nieuw && wasOpen) nieuw.open = true;
}

function tekenLed() {
  // Hangt het paneel in een kamer, dan staan de tegels daar; dit losse blok is alleen voor een paneel zonder kamer.
  const tegels = ledKamer() ? [] : ledTegels();
  const sectie = $('led-sectie');
  sectie.hidden = !tegels.length;
  if (!tegels.length) return;
  const stand = led.stand();
  tekst($('led-regel'), ledRegel(stand));
  const vak = $('led-tegels');
  const sleutel = JSON.stringify([tegels, [...staat.bezig].filter(isLed), [...staat.gestart].filter(isLed)]);
  if (vak.dataset.sleutel === sleutel) return;
  vak.dataset.sleutel = sleutel;
  vervangMetFocus(vak, ...tegels.map((t) => tegel(t)));
}
$('led-open').addEventListener('click', () => led.open());

$('alles-uit').addEventListener('click', async () => {
  const aan = alleApparaten().filter((a) => a.soort === 'light' && a.aan && a.bereikbaar);
  if (!aan.length) return;
  for (const l of aan) l.aan = false;
  tekenTegels();
  const mislukt: Apparaat[] = [];
  await Promise.all(aan.map((l) => post(`/api/apparaat/${encodeURIComponent(l.id)}`, { aan: false }).catch(() => mislukt.push(l))));
  if (mislukt.length) meldFout(`${mislukt.length} ${mislukt.length === 1 ? 'lamp reageerde' : 'lampen reageerden'} niet`);
  const gelukt = aan.filter((l) => !mislukt.includes(l));
  for (const l of gelukt) verwacht(staat.verwacht, l.id, false);
  if (gelukt.length) {
    toonActie(`${gelukt.length} ${gelukt.length === 1 ? 'lamp' : 'lampen'} uit`, 'Ongedaan maken', async () => {
      await Promise.all(gelukt.map((l) => post(`/api/apparaat/${encodeURIComponent(l.id)}`, { aan: true }).then(() => verwacht(staat.verwacht, l.id, true), () => staat.verwacht.delete(l.id))));
      herlaadNaBedienen();
    });
  }
  setTimeout(() => { void laadApparaten(); void laadHuis(); }, 700);
});

// ---------------------------------------------------------------------------------------------------------------
// Details van een tegel: helderheid, eigen naam en vastzetten

const detailsVenster = $<HTMLDialogElement>('tegel-venster');
function schakelaar(label: string, aan: boolean, wissel: (aan: boolean) => void) {
  const k = maak('button', 'schakelaar');
  k.type = 'button';
  k.setAttribute('role', 'switch');
  k.setAttribute('aria-checked', String(aan));
  k.setAttribute('aria-label', label);
  k.addEventListener('click', () => {
    aan = !aan;
    k.setAttribute('aria-checked', String(aan));
    wissel(aan);
  });
  return k;
}

function openDetails(a: Apparaat) {
  tekst($('tegel-titel'), a.naam);
  const plek = plekVan(a.id);
  const inhoud: HTMLElement[] = [];
  const kop = maak('div', 'g-details-kop');
  const bol = icoon(icoonVoor(a), 28);
  bol.classList.add('g-details-icoon');
  kop.dataset.soort = soortVan(a);
  kop.dataset.aan = String(!!a.aan);
  kop.append(bol, maak('p', 'g-klein', `${plek ? `${plek} · ` : ''}${staatTekst(a)}`));
  inhoud.push(kop);

  if (a.bediening) {
    const rij = maak('div', 'lamp');
    rij.append(maak('div', 'lamp-info', a.bediening === 'start' ? 'Starten' : 'Aan of uit'));
    if (a.bediening === 'start') {
      const start = maak('button', 'knop', 'Nu starten');
      start.type = 'button';
      start.addEventListener('click', () => void schakel(vind(a.id) ?? a));
      rij.append(start);
    } else {
      const s = schakelaar(`${a.naam} aan`, !!a.aan, () => void schakel(vind(a.id) ?? a));
      // Warm betekent in Atlas altijd: hier brandt licht.
      if (a.soort === 'light') s.classList.add('warm');
      rij.append(s);
    }
    inhoud.push(rij);
  }
  if (a.soort === 'light' && a.lamp) {
    const schuiven = lampSchuiven({ ...a, lamp: a.lamp }, () => setTimeout(() => void laadApparaten(), 400));
    if (schuiven) inhoud.push(schuiven);
  }
  if (a.soort === 'media_player') {
    const naarMedia = maak('button', 'knop zacht', 'Bedienen bij Media ›');
    naarMedia.type = 'button';
    naarMedia.addEventListener('click', () => {
      detailsVenster.close();
      kiesScherm('media');
    });
    inhoud.push(naarMedia);
  }
  const vast = maak('div', 'lamp');
  vast.append(maak('div', 'lamp-info', 'Vastzetten op Vandaag'));
  vast.append(schakelaar(`${a.naam} vastzetten op Vandaag`, !!staat.inst?.favorieten.includes(a.id), (aan) => {
    const ids = staat.inst?.favorieten ?? [];
    void bewaarFavorieten(aan ? [...ids.filter((x) => x !== a.id), a.id] : ids.filter((x) => x !== a.id));
  }));
  inhoud.push(vast);

  const naamRij = maak('form', 'g-naam-rij');
  const veld = maak('input', 'inst-veld');
  veld.value = staat.inst?.namen[a.id] ?? '';
  veld.placeholder = a.naam;
  veld.maxLength = 60;
  const label = maak('label', 'g-klein', 'Eigen naam');
  label.htmlFor = veld.id = 'tegel-naam';
  const opslaan = maak('button', 'knop', 'Bewaren');
  opslaan.type = 'submit';
  naamRij.append(label, veld, opslaan);
  naamRij.addEventListener('submit', async (e) => {
    e.preventDefault();
    await bewaarInst({ namen: { [a.id]: veld.value } });
    void laadApparaten();
    void laadHuis();
    detailsVenster.close();
  });
  inhoud.push(naamRij, maak('p', 'g-klein', 'Leeg laten zet de naam uit Home Assistant terug. Home Assistant zelf verandert niet.'));

  $('tegel-inhoud').replaceChildren(...inhoud);
  if (!detailsVenster.open) detailsVenster.showModal();
}
$('tegel-sluit').addEventListener('click', () => detailsVenster.close());
detailsVenster.addEventListener('click', (e) => e.target === detailsVenster && detailsVenster.close());

// ---------------------------------------------------------------------------------------------------------------
// Tegels kiezen voor Vandaag

const kiesVenster = $<HTMLDialogElement>('kies-venster');
function tekenKiezen() {
  const zoek = $<HTMLInputElement>('kies-zoek').value.trim().toLowerCase();
  const ids = staat.inst?.favorieten ?? [];
  const groepen: [string, Apparaat[]][] = [
    ['Scènes', alleApparaten().filter(isScene)],
    ...(staat.ruimtes ?? []).map((r) => [r.naam, r.apparaten.filter((a) => a.bediening && !isScene(a))] as [string, Apparaat[]]),
    ['Zonder ruimte', staat.overig.filter((a) => a.bediening && !isScene(a))],
    ['Ledpaneel', ledTegels()],
  ];
  const delen: HTMLElement[] = [];
  for (const [naam, lijst] of groepen) {
    const zichtbaar = lijst.filter((a) => !zoek || `${a.naam} ${naam}`.toLowerCase().includes(zoek));
    if (!zichtbaar.length) continue;
    delen.push(maak('h3', 'lbl', naam));
    for (const a of zichtbaar) {
      const rij = maak('div', 'lamp g-kies-rij');
      const info = maak('div', 'lamp-info');
      info.append(icoon(icoonVoor(a), 20), maak('span', undefined, a.naam));
      rij.append(info, schakelaar(`${a.naam} op Vandaag`, ids.includes(a.id), (aan) => {
        const nu = staat.inst?.favorieten ?? [];
        void bewaarFavorieten(aan ? [...nu.filter((x) => x !== a.id), a.id] : nu.filter((x) => x !== a.id));
      }));
      delen.push(rij);
    }
  }
  if (!delen.length) delen.push(maak('p', 'muted klein', staat.ruimtes ? 'Niets gevonden.' : 'Het huis wordt nog geladen.'));
  $('kies-lijst').replaceChildren(...delen);
}
function openKiezen() {
  $<HTMLInputElement>('kies-zoek').value = '';
  tekenKiezen();
  kiesVenster.showModal();
}
$('kies-zoek').addEventListener('input', tekenKiezen);
$('kies-sluit').addEventListener('click', () => kiesVenster.close());
kiesVenster.addEventListener('click', (e) => e.target === kiesVenster && kiesVenster.close());

// ---------------------------------------------------------------------------------------------------------------
// Instellingen

async function bewaarInst(deel: Partial<Instellingen>) {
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
    meldFout('Bewaren lukte niet');
  }
}

function zetInst(inst: Instellingen, eerste = false) {
  staat.inst = inst;
  if (eerste) {
    const uitAdres = location.hash.slice(1);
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

async function laadHuis() {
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
  try {
    const antwoord = await fetch('/api/apparaten', { signal: AbortSignal.timeout(12_000) });
    if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
    const data = (await antwoord.json()) as { ruimtes: Ruimte[]; overig: Apparaat[] };
    // Wat net bediend wordt, houdt zijn nieuwe stand tot Home Assistant die bevestigt; anders springt een tegel terug.
    const bezig = new Map(alleApparaten().filter((a) => staat.bezig.has(a.id)).map((a) => [a.id, a]));
    const pas = (a: Apparaat) => bezig.get(a.id) ?? metVerwachting(a, staat.verwacht);
    staat.ruimtes = data.ruimtes.map((r) => ({ ...r, apparaten: r.apparaten.map(pas) }));
    staat.overig = data.overig.map(pas);
    staat.apparatenFout = false;
  } catch (fout) {
    console.error('Apparaten laden mislukt', fout);
    staat.apparatenFout = true;
  }
  tekenTegels();
  if (kiesVenster.open && !kiesVenster.contains(document.activeElement)) tekenKiezen();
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

function toast(inhoud: HTMLElement[], duur: number) {
  const vak = maak('div', 'gl toast g-toast');
  const binnen = maak('div', 'gl-in');
  binnen.append(...inhoud);
  vak.append(binnen);
  $('toasts').replaceChildren(vak);
  const weg = () => {
    vak.classList.add('weg');
    setTimeout(() => vak.remove(), 220);
  };
  const timer = setTimeout(weg, duur);
  return { weg: () => { clearTimeout(timer); weg(); } };
}

function toonActie(bericht: string, knopTekst: string, actie: () => void) {
  const knop = maak('button', 'knop zacht', knopTekst);
  knop.type = 'button';
  const t = toast([maak('strong', 'g-toast-tekst', bericht), knop], 6000);
  knop.addEventListener('click', () => {
    t.weg();
    actie();
  });
}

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

const apparaten = maakApparaten(() => void laadApparaten(), {
  heeft: (lijst, id) => !!staat.inst?.[lijst].includes(id),
  wissel: async (lijst, id) => {
    if (!staat.inst) return;
    const huidig = staat.inst[lijst];
    await bewaarInst({ [lijst]: huidig.includes(id) ? huidig.filter((x) => x !== id) : [...huidig, id] });
  },
  hernoem: async (id, naam) => {
    await bewaarInst({ namen: { [id]: naam } });
    void laadApparaten();
  },
});
const cameraScherm = maakCameras();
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

instellingen({ google: () => void laadOverzicht(), opgeslagen: (inst) => zetInst(inst) });
const vooraf = location.hash.slice(1);
if (isScherm(vooraf)) staat.scherm = vooraf;
tekenLucht(app, true);
pasToe();
void laadInstellingen();
void laadHuis();
void laadApparaten();
void laadOverzicht();
void laadVertrek();
void laadGarmin();
void laadMeldingen();
void kijkVersie();
void led.laad();

const zichtbaar = () => document.visibilityState === 'visible';
setInterval(() => zichtbaar() && void laadHuis(), 5_000);
setInterval(() => zichtbaar() && (staat.scherm === 'vandaag' || staat.scherm === 'huis' || kiesVenster.open) && void laadApparaten(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'huis' && staat.huisWeergave === 'apparaten' && apparaten.laad(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && cameraScherm.ververs(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && cameraScherm.laadOpnames(), 30_000);
setInterval(() => zichtbaar() && staat.scherm === 'cameras' && void laadTijdlijn(), 60_000);
setInterval(() => zichtbaar() && staat.scherm === 'media' && staat.inst?.blokken.media !== false && void mediaBlok.laad(), 5_000);
setInterval(() => zichtbaar() && staat.scherm === 'media' && void laadApps(), 30_000);
setInterval(() => zichtbaar() && void laadOverzicht(), 60_000);
setInterval(() => zichtbaar() && void laadVertrek(), 120_000);
setInterval(() => zichtbaar() && void laadGarmin(), 60_000);
// Het ledpaneel rustig volgen: alleen als het blok aan staat en je Huis ziet, of een ledtegel op Vandaag staat.
setInterval(() => {
  if (!zichtbaar() || !ledAan()) return;
  const vastgezet = (staat.inst?.favorieten ?? []).some(isLed);
  if (staat.scherm === 'huis' || (staat.scherm === 'vandaag' && vastgezet) || kiesVenster.open) void led.laad();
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
