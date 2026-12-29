// De schermen Apparaten (alles uit Home Assistant per ruimte) en Camera's (alle camera's tegelijk).
import { cameraInstelling } from './huis-ui';
import { lampSchuiven, schuiftNu, type LampDelen } from './lamp';
import { meldFout, post } from './melding';
import { maakVloeiendbeeld, vloeiendAan, zetVloeiend } from './livebeeld';
import { vervangMetFocus } from './dom';
import { mediaBediening, mediaBezig, type MediaDelen } from './media';

type Apparaat = {
  id: string;
  naam: string;
  soort: string;
  tekst: string;
  aan: boolean | null;
  bediening: 'schakel' | 'start' | null;
  bereikbaar: boolean;
  lamp?: LampDelen;
  media?: MediaDelen;
};
type Apparaten = { ruimtes: { id: string; naam: string; verdieping: string | null; apparaten: Apparaat[] }[]; overig: Apparaat[] };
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

const staat = { filter: 'alles', zoek: '', data: null as Apparaten | null, fout: false, bezig: new Set<string>(), bewerkt: null as string | null };

type Lijst = 'favorieten' | 'snelkoppelingen';
type Lijsten = {
  heeft: (lijst: Lijst, id: string) => boolean;
  wissel: (lijst: Lijst, id: string) => Promise<void>;
  hernoem: (id: string, naam: string) => Promise<void>;
};

const svg = (pad: string, vul = false) =>
  `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="${vul ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${pad}</svg>`;
const STER = svg('<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>', true);
// Een punaise: vastzetten in het dock onderin.
const PUNAISE = svg('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v6"/>', true);
const POTLOOD = svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>');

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

// Apparaten zonder ruimte in Home Assistant, in groepen in plaats van één grote bak.
const GROEPEN: [string, string[]][] = [
  ['Scènes en scripts', ['scene', 'script']],
  ['Lampen en schakelaars', ['light', 'switch', 'fan', 'input_boolean', 'cover']],
  ['Media', ['media_player', 'vacuum']],
  ['Sensoren', ['sensor', 'binary_sensor', 'climate', 'weather', 'lock']],
  ['Personen', ['person']],
];

export function maakApparaten(opVerandering: () => void, lijsten: Lijsten) {
  const pagina = document.getElementById('pagina-apparaten')!;
  const zoek = pagina.querySelector<HTMLInputElement>('#apparaten-zoek')!;
  const filters = pagina.querySelector<HTMLElement>('#apparaten-filters')!;
  const lijst = pagina.querySelector<HTMLElement>('#apparaten-lijst')!;
  const dataStatus = maak('p', 'muted klein');
  dataStatus.setAttribute('role', 'status');
  dataStatus.hidden = true;
  lijst.before(dataStatus);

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

  async function bedien(a: Apparaat, aan: boolean) {
    if (!a.bereikbaar || staat.bezig.has(a.id)) return;
    staat.bezig.add(a.id);
    if (a.bediening === 'schakel') a.aan = aan; // meteen tonen, de volgende ronde bevestigt het
    teken();
    try {
      await post(`/api/apparaat/${encodeURIComponent(a.id)}`, { aan });
    } catch (fout) {
      console.error('Bedienen mislukt', fout);
      meldFout(`${a.naam} reageert niet`);
      if (a.bediening === 'schakel') a.aan = !aan;
    }
    staat.bezig.delete(a.id);
    teken();
    setTimeout(() => {
      laad();
      opVerandering();
    }, 600);
  }

  /** Zet de naam om in een tekstvak. Enter bewaart, Escape laat het zoals het was, leeg zet de naam uit Home Assistant terug. */
  function bewerkNaam(a: Apparaat, plek: HTMLElement) {
    staat.bewerkt = a.id;
    const veld = maak('input', 'inst-veld naam-veld');
    veld.value = a.naam;
    veld.maxLength = 60;
    veld.setAttribute('aria-label', `Nieuwe naam voor ${a.naam}, leeg laten voor de naam uit Home Assistant`);
    let klaar = false;
    const sluit = async (bewaren: boolean) => {
      if (klaar) return;
      klaar = true;
      staat.bewerkt = null;
      if (bewaren && veld.value.trim() !== a.naam) await lijsten.hernoem(a.id, veld.value.trim());
      laad();
    };
    veld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sluit(true);
      if (e.key === 'Escape') {
        e.preventDefault();
        sluit(false);
      }
    });
    veld.addEventListener('blur', () => sluit(true));
    plek.replaceChildren(veld);
    veld.focus();
    veld.select();
  }

  function rij(a: Apparaat) {
    const r = maak('div', 'lamp apparaat' + (a.bereikbaar ? '' : ' weg'));
    const info = maak('div', 'lamp-info');
    const namen = maak('span');
    namen.append(a.naam, ...(a.tekst ? [maak('small', undefined, a.tekst)] : []));
    info.append(icoon(a.soort), namen);
    r.append(info);
    const knoppen = maak('div', 'rij-knoppen');
    const potlood = maak('button', 'icoon-knop');
    potlood.type = 'button';
    potlood.dataset.focus = `${a.id}:naam`;
    potlood.innerHTML = POTLOOD;
    potlood.setAttribute('aria-label', `${a.naam} een andere naam geven`);
    potlood.title = 'Andere naam geven';
    potlood.addEventListener('click', () => bewerkNaam(a, namen));
    knoppen.append(potlood);
    r.append(knoppen);
    if (a.bediening) {
      // Ster: vastzetten als tegel op Vandaag. (Het dock met knoppen onderin bestaat niet meer.)
      for (const [lijst, beeld, label] of [['favorieten', STER, 'Vandaag']] as const) {
        const aan = lijsten.heeft(lijst, a.id);
        const k = maak('button', 'icoon-knop' + (aan ? ' aan' : ''));
        k.type = 'button';
        k.innerHTML = beeld;
        k.setAttribute('aria-pressed', String(aan));
        k.setAttribute('aria-label', `${a.naam} ${aan ? 'weghalen uit' : 'toevoegen aan'} ${label}`);
        k.title = aan ? `Weghalen uit ${label}` : `Toevoegen aan ${label}`;
        k.addEventListener('click', async () => {
          await lijsten.wissel(lijst, a.id);
          teken();
        });
        knoppen.append(k);
      }
    }
    if (a.bediening === 'schakel') {
      // Alleen een lamp krijgt een warme schakelaar; de rest ijsblauw.
      const s = maak('button', 'schakelaar' + (a.soort === 'light' ? ' warm' : ''));
      s.type = 'button';
      s.setAttribute('role', 'switch');
      s.setAttribute('aria-checked', String(!!a.aan));
      s.setAttribute('aria-label', `${a.naam} ${a.aan ? 'uitzetten' : 'aanzetten'}`);
      s.setAttribute('aria-busy', String(staat.bezig.has(a.id)));
      s.disabled = !a.bereikbaar;
      s.setAttribute('aria-disabled', String(staat.bezig.has(a.id)));
      s.addEventListener('click', () => bedien(a, !a.aan));
      r.append(s);
    } else if (a.bediening === 'start') {
      const k = maak('button', 'knop zacht', 'Start');
      k.type = 'button';
      k.setAttribute('aria-label', `${a.naam} starten`);
      k.setAttribute('aria-busy', String(staat.bezig.has(a.id)));
      k.setAttribute('aria-disabled', String(staat.bezig.has(a.id)));
      k.addEventListener('click', () => bedien(a, true));
      r.append(k);
    }
    const schuiven = lampSchuiven(a, () => setTimeout(laad, 400));
    if (schuiven) r.append(schuiven);
    // Tv's en speakers: afspelen, volume en bron onder de rij. Aan en uit blijft de schakelaar.
    const media = a.media && mediaBediening({ ...a, media: a.media }, () => setTimeout(laad, 400), false);
    if (media) r.append(media);
    r.querySelectorAll<HTMLElement>('button, input, select').forEach((el, i) => el.dataset.focus = `${a.id}:bediening:${i}`);
    return r;
  }

  function past(a: Apparaat, ruimte: string) {
    if(cameraInstelling(a))return false;
    const soorten = FILTERS.find(([id]) => id === staat.filter)?.[2];
    if (soorten && !soorten.includes(a.soort)) return false;
    return !staat.zoek || `${a.naam} ${ruimte} ${a.id}`.toLowerCase().includes(staat.zoek);
  }

  function teken() {
    filters.querySelectorAll<HTMLButtonElement>('button').forEach((k) => k.setAttribute('aria-pressed', String(k.dataset.filter === staat.filter)));
    if (!staat.data) {
      lijst.replaceChildren(...(staat.fout ? [maak('p', 'muted', 'Home Assistant is niet bereikbaar.')] : [maak('div', 'gl laden-kaart'), maak('div', 'gl laden-kaart'), maak('div', 'gl laden-kaart')]));
      return;
    }
    const overig = staat.data.overig;
    const losse = GROEPEN.map(([naam, soorten]) => ({ id: `__${naam}`, naam, verdieping: 'Zonder ruimte', apparaten: overig.filter((a) => soorten.includes(a.soort)) }));
    const rest = overig.filter((a) => !GROEPEN.some(([, soorten]) => soorten.includes(a.soort)));
    const groepen = [...staat.data.ruimtes, ...losse, ...(rest.length ? [{ id: '__rest', naam: 'Overig', verdieping: 'Zonder ruimte', apparaten: rest }] : [])];
    const kaarten = groepen
      .map((g) => ({ ...g, apparaten: g.apparaten.filter((a) => past(a, g.naam)) }))
      .filter((g) => g.apparaten.length)
      .map((g) => {
        const kaart = maak('section', 'gl ruimte-kaart');
        const binnen = maak('div', 'gl-in paneel');
        const kop = maak('div', 'kop');
        const lijst = maak('div', 'lijst');
        lijst.append(...g.apparaten.map(rij));
        kop.append(maak('h2', 'kamer-naam', g.naam), maak('span', 'lbl', g.verdieping ?? ''));
        binnen.append(kop, lijst);
        kaart.append(binnen);
        return kaart;
      });
    vervangMetFocus(lijst, ...(kaarten.length ? kaarten : [maak('p', 'muted', 'Niets gevonden.')]));
  }

  async function laad() {
    try {
      const antwoord = await fetch('/api/apparaten', { signal: AbortSignal.timeout(12_000) });
      if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
      staat.data = await antwoord.json();
      staat.fout = false;
    } catch {
      staat.fout = true;
    }
    dataStatus.hidden = !staat.fout;
    dataStatus.textContent = 'Niet bijgewerkt: je ziet de laatst bekende apparaatstanden. Atlas probeert het opnieuw.';
    // Niet opnieuw tekenen terwijl iemand een schakelaar indrukt of een naam aan het typen is.
    const kiest = lijst.contains(document.activeElement) && document.activeElement?.matches('select');
    if (!staat.bezig.size && !schuiftNu() && !mediaBezig() && !kiest && !staat.bewerkt) teken();
  }

  teken();
  return { laad };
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
