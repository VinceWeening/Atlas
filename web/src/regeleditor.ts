import type { Regel, RegelKop, Stap, Start, Eis } from '../../server/src/huisregels';
import { api, cameraInstelling, isTv, dialoog, el, fout, invoer, keuze, knop, symbool, tijd, veld, type Ding } from './huis-ui';
import { vervangMetFocus } from './dom';
import { meldFout, wisFout, toonBevestiging, toonActie } from './melding';
import { icoon, icoonVoor, naLoslaten } from './tegels';
import { bewaakMelding } from './vensterhulp';
import { naVensters, volgLaag, volgVenster } from './venstergeschiedenis';

type Rij = Start | Eis | Stap;
type Deel = 'start' | 'eisen' | 'dan' | 'anders';
type Groep = { voorbeeld: boolean; regels: RegelKop[] };
const schakelbaar = /^(?:light|input_boolean|switch|fan|media_player)\./;
const dagen = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const dagNamen = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const momenten: [string, string][] = [
  ['sunset', 'Zonsondergang'],
  ['sunrise', 'Zonsopkomst'],
];
const modi: [string, string][] = [
  ['single', 'Nieuwe start overslaan'],
  ['restart', 'Opnieuw beginnen'],
  ['queued', 'Daarna nog eens uitvoeren'],
  ['parallel', 'Ook tegelijk uitvoeren'],
];
const typen: Record<Rij['soort'], string> = {
  time: 'Tijd',
  state: 'Apparaatstatus',
  sun: 'Zon',
  numeric_state: 'Meetwaarde',
  apparaat: 'Apparaat instellen',
  scene: 'Scène starten',
  volume: 'Volume',
  wacht: 'Wachten',
};
const standen: [string, string][] = [
  ['on', 'Aan / gedetecteerd'],
  ['off', 'Uit / vrij'],
  ['playing', 'Speelt'],
  ['paused', 'Gepauzeerd'],
  ['idle', 'Inactief'],
  ['open', 'Open'],
  ['closed', 'Dicht'],
  ['home', 'Thuis'],
  ['not_home', 'Afwezig'],
];
const standNaam = (id: string) => standen.find(([k]) => k === id)?.[1] ?? id;
/** Een stand als stukje van een gewone zin: "Zodra de deur open is". */
function standZin(id: string, stand: string) {
  const sensor = id.startsWith('binary_sensor.');
  const zinnen: Record<string, string> = {
    on: sensor ? 'iets detecteert' : 'aan is',
    off: sensor ? 'niets meer detecteert' : 'uit is',
    playing: 'speelt',
    paused: 'gepauzeerd is',
    idle: 'niets doet',
    open: 'open is',
    closed: 'dicht is',
    home: 'thuis is',
    not_home: 'weg is',
  };
  return zinnen[stand] ?? `op ‘${stand}’ staat`;
}
/** 5400 seconden wordt "1 uur en 30 minuten". */
function duur(seconden: number) {
  const delen: [number, string, string][] = [
    [Math.floor(seconden / 3600), 'uur', 'uur'],
    [Math.floor((seconden % 3600) / 60), 'minuut', 'minuten'],
    [seconden % 60, 'seconde', 'seconden'],
  ];
  return delen
    .filter(([n]) => n)
    .map(([n, een, meer]) => `${n} ${n === 1 ? een : meer}`)
    .join(' en ');
}
const witNaam = (kelvin: number) => (kelvin < 3300 ? 'warm wit' : kelvin < 5000 ? 'neutraal wit' : 'koel wit');
/** Geef de invoer in dit veld een naam, zodat de controle hem kan aanwijzen. */
function merk(vak: HTMLElement, naam: string, verplicht = false) {
  const invoerveld = vak.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
  invoerveld.dataset.veld = naam;
  invoerveld.required = verplicht;
  return vak;
}
function statusVeld(naam: string, huidig: string, fn: (v: string) => void, leeg = false) {
  const opties: [string, string][] = leeg ? [['', 'Elke stand'], ...standen] : [...standen];
  const anders = '__eigen__';
  const eigen = !opties.some(([s]) => s === huidig);
  const groep = el('div', 'hb-delen');
  const waarde = invoer('text', eigen ? huidig : '', fn);
  waarde.maxLength = 80;
  waarde.placeholder = 'Bijvoorbeeld standby';
  waarde.dataset.veld = 'waarde';
  const vrij = veld('Eigen status', waarde);
  vrij.hidden = !eigen;
  groep.append(
    veld(
      naam,
      keuze([...opties, [anders, 'Eigen status…']], eigen ? anders : huidig, (v) => {
        vrij.hidden = v !== anders;
        fn(v === anders ? waarde.value : v);
        if (v === anders) waarde.focus();
      }),
    ),
    vrij,
  );
  return groep;
}
const labels: Record<Deel, string> = { start: 'Wanneer starten?', eisen: 'Alleen als', dan: 'Acties', anders: 'Anders' };
const soortVraag: Record<Deel, string> = { start: 'Type startmoment', eisen: 'Type voorwaarde', dan: 'Type actie', anders: 'Type actie' };
const erbij: Record<Deel, string> = { start: '+ Startmoment toevoegen', eisen: '+ Voorwaarde toevoegen', dan: '+ Actie toevoegen', anders: '+ Actie toevoegen' };
function nieuw(soort: Regel['soort']): Regel {
  return {
    soort,
    naam: '',
    start: soort === 'scene' ? [] : [{ soort: 'time', om: '' }],
    eisen: [],
    alle: true,
    dan: [],
    anders: [],
    modus: 'single',
  };
}
function cijfer(naam: string, v: number | undefined, fn: (n: number | undefined) => void, min?: number, max?: number) {
  const n = invoer('number', v ?? '', (s) => fn(s === '' ? undefined : Number(s)));
  n.step = 'any';
  if (min != null) n.min = String(min);
  if (max != null) n.max = String(max);
  return veld(naam, n);
}
function pad(id: string) {
  return 'regels/' + encodeURIComponent(id);
}
function origineel(k: RegelKop) {
  const link = el('a', 'hb-link', 'Open in uitgebreide editor ↗');
  const host = location.hostname.startsWith('atlas.')
    ? 'https://ha.' + location.hostname.slice(6)
    : location.protocol + '//' + location.hostname + ':8123';
  link.href =
    host +
    '/config/' +
    (k.id.startsWith('scene.') ? 'scene' : 'automation') +
    '/' +
    (k.sleutel ? 'edit/' + encodeURIComponent(k.sleutel) : 'dashboard');
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
// Sleutelvolgorde en lege lijsten tellen niet als wijziging (bijv. een weekdag aan en weer uit).
function afdruk(regel: Regel) {
  return JSON.stringify(regel, (_, v) => {
    if (Array.isArray(v)) return v.length ? v : undefined;
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)));
    return v;
  });
}

/** Eén stap als gewone zin, voor de controle vóór het opslaan. */
const stapZin = (x: Rij, deel: Deel, naamVan: (id: string) => string) => {
  const naam = 'id' in x ? naamVan(x.id) : '';
  const zodra = deel === 'start' ? 'Zodra ' : 'Als ';
  switch (x.soort) {
    case 'time': {
      if ('om' in x) return 'Om ' + x.om;
      const uren = x.na && x.voor ? `tussen ${x.na} en ${x.voor}` : x.na ? `na ${x.na}` : x.voor ? `vóór ${x.voor}` : '';
      const gekozen = dagen.filter((d) => x.dagen?.includes(d)).map((d) => dagNamen[dagen.indexOf(d)].toLowerCase());
      const zin = [uren, gekozen.length ? 'op ' + gekozen.join(', ') : ''].filter(Boolean).join(' ');
      return zin.charAt(0).toUpperCase() + zin.slice(1);
    }
    case 'sun': {
      const zon = x.moment === 'sunset' ? 'zonsondergang' : 'zonsopkomst';
      if ('richting' in x) return (x.richting === 'before' ? 'Vóór ' : 'Na ') + zon;
      return x.minuten ? `${duur(Math.abs(x.minuten) * 60)} ${x.minuten < 0 ? 'vóór' : 'na'} ${zon}` : 'Bij ' + zon;
    }
    case 'state':
      return (
        zodra +
        naam +
        ' ' +
        standZin(x.id, x.waarde) +
        (x.seconden ? `, minstens ${duur(x.seconden)} lang` : '') +
        ('van' in x && x.van ? ` (eerst: ${standNaam(x.van).toLowerCase()})` : '')
      );
    case 'numeric_state':
      return (
        zodra +
        naam +
        (x.boven != null && x.onder != null
          ? ` tussen ${x.boven} en ${x.onder}`
          : x.boven != null
            ? ` boven ${x.boven}`
            : ` onder ${x.onder}`) +
        (deel === 'start' ? ' komt' : ' is')
      );
    case 'wacht':
      return 'Wacht ' + duur(x.seconden);
    case 'scene':
      return `Start de scène ${naam}`;
    case 'volume':
      return `Volume van ${naam} op ${x.volume}%`;
    case 'apparaat':
      return (
        naam +
        (x.aan ? ' aan' : ' uit') +
        (x.licht ? ` op ${x.licht}%` : '') +
        (x.kelvin ? `, ${witNaam(x.kelvin)}` : '') +
        (x.kleur ? ', in deze kleur:' : '')
      );
  }
};

const ruimteVan = (a: Ding) => a.plek?.trim() || 'Zonder ruimte';

// Dezelfde naam als op de tegel. Alleen bij twee gelijke namen komt de ruimte erbij, en pas dan de soort.
function apparaatNaam(a: Ding, alle: Ding[]) {
  const soort: Record<string, string> = {
    light: 'lamp', switch: 'schakelaar', input_boolean: 'schakelaar', fan: 'ventilator',
    media_player: isTv(a) ? 'tv' : 'speaker', sensor: 'sensor', binary_sensor: 'sensor',
    climate: 'thermostaat', cover: 'zonwering', ledpaneel: 'ledpaneel',
  };
  const naam = a.naam.trim();
  const klein = (x: Ding) => x.naam.trim().toLocaleLowerCase('nl');
  const dubbel = alle.filter((x) => x.id !== a.id && klein(x) === klein(a));
  let tekst = dubbel.length ? naam + ' · ' + ruimteVan(a) : naam;
  if (dubbel.some((x) => ruimteVan(x) === ruimteVan(a))) tekst += ' (' + (soort[a.soort] ?? 'apparaat') + ')';
  // Het ledpaneel is voor Home Assistant een schakelaar; zeg wat het is als de naam dat niet doet.
  if (/ledpaneel/i.test(a.id + ' ' + a.naam) && !/ledpaneel/i.test(tekst)) tekst += ' (ledpaneel)';
  return tekst;
}

export function maakRegels(root: HTMLElement, apparatenVan: () => Ding[], ververs: () => void, startScene: (k: RegelKop) => Promise<boolean>, herstelApparaten: () => Promise<unknown>) {
  // De laatst bekende lijst op dit apparaat: bij het openen meteen te zien, en tijdens een storing (alleen lezen).
  const LAATST = 'atlas-regels-laatst';
  const bewaard = (() => {
    try {
      const b = JSON.parse(localStorage.getItem(LAATST) ?? 'null');
      return b && typeof b.tijd === 'number' && Array.isArray(b.groep?.regels) ? (b as { tijd: number; groep: Groep }) : null;
    } catch { return null; }
  })();
  let groep: Groep = bewaard?.groep ?? { voorbeeld: false, regels: [] };
  let standVan = bewaard?.tijd ?? 0;
  /** Tijdens een storing kun je kijken en zoeken, maar niets bedienen. */
  function alleenLezen(aan: boolean) {
    for (const vak of root.querySelectorAll<HTMLElement>('.hb-regellijst:not(.huis-laden), .hb-acties')) vak.inert = aan;
    root.classList.toggle('hb-alleen-lezen', aan);
  }
  let zoek = '',
    filter = 'alle',
    stempel = 0;
  let opnieuw: ReturnType<typeof setTimeout> | undefined;
  /** Rijen op de plek waar straks de regels staan. */
  function laden() {
    const wacht = el('p', 'hb-sub', 'Scènes en automatiseringen laden…');
    wacht.setAttribute('role', 'status');
    const rijen = el('div', 'hb-regellijst huis-laden');
    rijen.setAttribute('aria-hidden', 'true');
    rijen.append(...Array.from({ length: 6 }, () => el('div', 'hb-laadrij')));
    root.replaceChildren(wacht, rijen);
  }
  // Tonen van het tabblad haalt de lijst niet opnieuw als die net (of nog) onderweg is; opslaan en verwijderen roepen
  // laad() direct aan en verversen dus altijd.
  let apparaatStoring = '';
  let regelStoring = '';
  function toonStoring() {
    const tekst = apparaatStoring || regelStoring;
    let vak = root.querySelector<HTMLElement>('.huis-storing');
    alleenLezen(!!tekst);
    if (!tekst) {
      const herstelFocus = vak?.contains(document.activeElement);
      vak?.remove();
      if (herstelFocus) root.querySelector<HTMLElement>('.hb-zoek input')?.focus({ preventScroll: true });
      return;
    }
    if (!vak) {
      vak = el('div', 'huis-storing');
      const zin = el('p');
      zin.setAttribute('role', 'status');
      const probeer = knop('Opnieuw proberen', async () => {
        if (probeer.getAttribute('aria-busy') === 'true') return;
        probeer.setAttribute('aria-busy', 'true');
        probeer.textContent = 'Verbinden…';
        if (apparaatStoring) await herstelApparaten();
        if (regelStoring) await laad();
        probeer.removeAttribute('aria-busy');
        probeer.textContent = 'Opnieuw proberen';
      }, 'g-pil g-mat');
      vak.append(zin, probeer);
      root.prepend(vak);
    }
    const zin = vak.querySelector('p')!;
    if (zin.textContent !== tekst) zin.textContent = tekst;
  }
  function apparatenBijgewerkt(storing: string) {
    if (apparaatStoring === storing) return;
    apparaatStoring = storing;
    uitleg.clear();
    toonStoring();
    if (!storing) root.querySelectorAll<HTMLElement>('[data-uitleg]').forEach(vak => zichtbaar.observe(vak));
  }
  let gehaald = 0;
  let onderweg: Promise<void> | null = null;
  // Regels die nu worden omgezet of gestart. Een lijst die vóór die tik is opgevraagd, kent de nieuwe stand nog niet.
  const wijzigingen = new Set<Promise<void>>();
  let wijziging = 0;
  function begintWijziging() {
    let klaar!: () => void;
    const bezigMet = new Promise<void>((r) => { klaar = r; });
    wijziging++;
    wijzigingen.add(bezigMet);
    return () => { wijzigingen.delete(bezigMet); klaar(); };
  }
  function toon() {
    if (onderweg) return onderweg;
    if (Date.now() - gehaald < 3000) return Promise.resolve();
    return laad();
  }
  function laad() {
    const klaar = haal().finally(() => { if (onderweg === klaar) onderweg = null; });
    onderweg = klaar;
    return klaar;
  }
  async function haal(): Promise<void> {
    const ronde = ++stempel;
    const wijzigingVooraf = wijziging;
    clearTimeout(opnieuw);
    if (!groep.regels.length && !root.querySelector('.huis-storing')) laden();
    // Nog niets van de server, wel van de vorige keer: dat staat er meteen (en wordt zo vervangen).
    else if (!gehaald && groep.regels.length && !root.querySelector('.hb-regellijst:not(.huis-laden)')) overzicht();
    try {
      const data = await api<Groep>('regels');
      await naLoslaten();
      if (ronde !== stempel) return;
      if (wijziging !== wijzigingVooraf) {
        await Promise.all(wijzigingen);
        if (ronde === stempel) await haal();
        return;
      }
      regelStoring = '';
      groep = data;
      gehaald = standVan = Date.now();
      try { localStorage.setItem(LAATST, JSON.stringify({ tijd: gehaald, groep })); } catch { /* geen opslag */ }
      overzicht();
    } catch (e) {
      if (ronde !== stempel) return;
      // Wat er al stond blijft staan. Atlas probeert het vanzelf opnieuw zolang je hier bent.
      const van = gehaald || standVan;
      const vandaag = van && new Date(van).toDateString() === new Date().toDateString();
      const om = van && new Date(van).toLocaleString('nl-NL', vandaag
        ? { hour: '2-digit', minute: '2-digit' }
        : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      regelStoring = `Je huis is even niet bereikbaar.\n${om ? `Stand van ${om}. ` : ''}Atlas blijft het proberen.`;
      if (!groep.regels.length) root.querySelectorAll('.huis-laden, :scope > .hb-sub').forEach(el => el.remove());
      toonStoring();
      opnieuw = setTimeout(() => !root.hidden && root.closest('[hidden]') === null && void laad(), 10_000);
    }
  }
  // Zichtbare automatiseringen, twee tegelijk. De lijst wacht niet op de details.
  const uitleg = new Map<string, { tot: number; zin: Promise<string> }>();
  const wachtlijst = new Map<HTMLElement, string>();
  let bezig = 0;
  const zichtbaar = new IntersectionObserver((items) => {
    for (const item of items) {
      const vak = item.target as HTMLElement;
      if (item.isIntersecting) wachtlijst.set(vak, vak.dataset.uitleg!);
      else wachtlijst.delete(vak);
    }
    vulUitleg();
    // Een scherm vooruit laden: de details staan er al als je erheen scrolt.
  }, { rootMargin: `${window.innerHeight}px 0px` });
  function vulUitleg() {
    while (bezig < 2 && wachtlijst.size) {
      const [vak, id] = wachtlijst.entries().next().value!;
      wachtlijst.delete(vak);
      zichtbaar.unobserve(vak);
      if (!vak.isConnected) continue;
      let item = uitleg.get(id);
      if (!item || item.tot < Date.now()) {
        const zin = api<{ regel: Regel }>(pad(id)).then(({ regel }) => {
          const naam = (id: string) => apparatenVan().find(a => a.id === id)?.naam
            ?? groep.regels.find(k => k.id === id)?.naam ?? (apparaatStoring ? 'Apparaat niet bereikbaar' : id.split('.')[1].replaceAll('_', ' '));
          const kort = (rij: Rij[], deel: Deel) => stapZin(rij[0], deel, naam).replace(', in deze kleur:', '')
            + (rij.length > 1 ? ' +' + (rij.length - 1) : '');
          return kort(regel.start, 'start') + ' → ' + kort(regel.dan, 'dan');
        }).catch(() => 'Details niet beschikbaar');
        item = { tot: Date.now() + 60_000, zin };
        uitleg.set(id, item);
      }
      bezig++;
      void item.zin.then(zin => {
        if (vak.isConnected) {
          vak.title = vak.textContent = zin;
          vak.classList.remove('hb-laadt');
        }
        bezig--;
        vulUitleg();
      });
    }
  }
  /** Regels die je net aanzette blijven in het filter Uitgeschakeld staan tot je het filter of de zoekterm wijzigt. */
  const blijft = new Set<string>();
  const standaardTekst = () =>
    groep.voorbeeld ? 'Voorbeeldhuis · wijzigingen blijven in de demo.' : 'Wijzigingen gelden voor de hele woning.';
  function overzicht(melding = '') {
    const balk = el('div', 'hb-rij hb-balk');
    const acties = el('div', 'hb-acties');
    acties.append(
      knop('+ Scène', () => bewerk(nieuw('scene'))),
      knop('+ Automatisering', () => bewerk(nieuw('automation')), 'hb-primair'),
    );
    balk.append(acties);
    const zoekbalk = el('div', 'hb-zoek');
    const zoeken = invoer('search', zoek, (s) => {
      zoek = s;
      blijft.clear();
      toon();
    });
    zoeken.placeholder = matchMedia('(max-width: 420px), (min-width: 840px) and (max-height: 500px)').matches ? 'Zoek in regels' : 'Zoek een scène of automatisering';
    zoeken.title = 'Zoek een scène of automatisering';
    zoeken.setAttribute('aria-label', 'Zoek regels');
    zoekbalk.append(
      zoeken,
      keuze(
        [
          ['alle', 'Alles'],
          ['scene', 'Scènes'],
          ['automation', 'Automatiseringen'],
          ['uit', 'Uitgeschakeld'],
        ],
        filter,
        (v) => {
          filter = v;
          blijft.clear();
          toon();
        },
      ),
    );
    const soort = zoekbalk.querySelector('select')!;
    soort.setAttribute('aria-label', 'Filter regels');
    const filterNaam = el('span', 'hb-filternaam');
    const toonFilter = () => {
      filterNaam.textContent = soort.value === 'alle' ? '' : soort.selectedOptions[0].text;
      soort.title = filterNaam.textContent || 'Filter regels';
    };
    soort.addEventListener('change', toonFilter);
    toonFilter();
    zoekbalk.append(filterNaam);
    const inhoud = el('div', 'hb-regellijst');
    const status = el(
      'p',
      'hb-sub',
      melding || standaardTekst(),
    );
    status.setAttribute('role', 'status');
    // Alleen voor de schermlezer: zichtbaar zou hij tussen de knoppen en het zoekveld staan.
    status.classList.add('hb-stil');
    function toon() {
      zichtbaar.disconnect();
      wachtlijst.clear();
      inhoud.replaceChildren();
      for (const type of ['scene', 'automation']) {
        const scene = type === 'scene';
        const regels = groep.regels
          .filter(
            (x) =>
              x.id.startsWith(type + '.') &&
              (filter === 'alle' || filter === type || (filter === 'uit' && !scene && (!x.actief || blijft.has(x.id)))) &&
              (x.naam + ' ' + x.id).toLowerCase().includes(zoek.trim().toLowerCase()),
          )
          .sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
        if (!regels.length) continue;
        inhoud.append(el('h2', '', (scene ? 'Scènes' : 'Automatiseringen') + ' · ' + regels.length));
        const namen = new Map<string, RegelKop[]>();
        for (const k of groep.regels) {
          if (!k.id.startsWith(type + '.')) continue;
          if (!namen.has(k.naam)) namen.set(k.naam, []);
          namen.get(k.naam)!.push(k);
        }
        for (const k of regels) {
          const zelfde = namen.get(k.naam)!;
          const titel = zelfde.length > 1 ? k.naam + ' (' + (zelfde.indexOf(k) + 1) + ')' : k.naam;
          const rij = el('div', 'hb-regel');
          rij.dataset.id = k.id;
          const info = el('div');
          info.append(Object.assign(el('strong', '', titel), { title: titel }));
          const uit = el('small', 'hb-regel-uit', 'Uit');
          uit.classList.toggle('hb-aan', k.actief);
          if (!scene) {
            info.append(uit);
            const zin = el('small', 'hb-sub hb-uitleg', k.bewerkbaar ? 'Details laden…' : 'Beheerd in Home Assistant');
            if (k.bewerkbaar) {
              // Zolang de uitleg laadt, houdt hij twee regels vrij; daarna is de kaart zo hoog als zijn tekst.
              zin.classList.add('hb-laadt');
              zin.dataset.uitleg = k.id;
              zichtbaar.observe(zin);
            }
            info.append(zin);
            if (k.laatst) info.append(el('small', 'hb-sub', 'Laatst ' + new Date(k.laatst).toLocaleString('nl-NL', {
              day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
            })));
          }
          const edit = knop('Bewerken', async () => {
            edit.disabled = true;
            try {
              const data = await api<{ regel: Regel; versie: string; vast?: string[] }>(pad(k.id));
              bewerk(data.regel, { ...k, naam: titel }, data.versie, data.vast);
            } catch (e) {
              const d = dialoog(titel);
              const tekst = fout(e);
              d.inhoud.append(el('p', '', tekst));
              if (/andere plek/.test(tekst))
                d.inhoud.append(el('p', 'hb-sub', 'Aanpassen en verwijderen doe je daarom ook op die plek. Zo blijft de rest van dat bestand heel.'));
              if (!groep.voorbeeld) d.voet.append(origineel(k));
              // Een regel op een andere plek lukt een volgende keer ook niet; een verbroken verbinding wel.
              const nogEens = knop('Opnieuw proberen', () => {
                naVensters(() => {
                  const huidig = [...root.querySelectorAll<HTMLButtonElement>('[data-focus]')]
                    .find((b) => b.dataset.focus === 'bewerk:' + k.id);
                  (huidig ?? edit).click();
                });
              }, 'hb-primair');
              if (!/andere plek/.test(tekst)) {
                d.voet.append(nogEens);
                nogEens.focus({ preventScroll: true });
              }
            } finally {
              edit.disabled = false;
            }
          });
          edit.replaceChildren(symbool('bewerk'));
          edit.title = titel + ' bewerken';
          edit.setAttribute('aria-label', titel + ' bewerken');
          let herstel: ReturnType<typeof setTimeout> | undefined;
          const aan = knop(scene ? 'Start' : '', () => wissel());
          async function wissel(ongedaan = false) {
            if (aan.getAttribute('aria-busy') === 'true') return;
            aan.setAttribute('aria-busy', 'true');
            const wijzigingKlaar = begintWijziging();
            wisFout(k.id);
            try {
              if (scene) {
                clearTimeout(herstel);
                aan.textContent = 'Starten…';
                const gelukt = await startScene(k);
                aan.textContent = gelukt ? 'Gestart' : 'Start';
                if (gelukt) herstel = setTimeout(() => {
                  if (aan.textContent === 'Gestart') aan.textContent = 'Start';
                }, 1600);
                return;
              }
              await api(pad(k.id) + '/actief', { actief: !k.actief });
              k.actief = !k.actief;
              aan.setAttribute('aria-checked', String(k.actief));
              uit.classList.toggle('hb-aan', k.actief);
              if (filter === 'uit') blijft.add(k.id);
              const tekst = `${titel} ${k.actief ? 'aangezet' : 'uitgezet'}`;
              status.textContent = tekst;
              const terugkoppeling = ongedaan ? toonBevestiging(tekst) : toonActie(tekst, 'Ongedaan maken', () => {
                const huidig = [...root.querySelectorAll<HTMLButtonElement>('[data-regel]')]
                  .find(knop => knop.dataset.regel === k.id);
                if (huidig && huidig !== aan) huidig.click();
                else void wissel(true);
              }, {
                terug: () => [...root.querySelectorAll<HTMLElement>('[data-regel]')]
                  .find(knop => knop.dataset.regel === k.id && knop.getClientRects().length) ?? null,
              });
              terugkoppeling.vak.setAttribute('aria-live', 'off');
            } catch (e) {
              meldFout(`${titel} is niet ${k.actief ? 'uitgezet' : 'aangezet'}. ${fout(e)}`, k.id, () => {
                // De lijst kan intussen opnieuw getekend zijn. Bedien dan de schakelaar die nu in beeld staat, en alleen
                // als hij nog niet goed staat.
                const huidig = [...root.querySelectorAll<HTMLButtonElement>('[data-regel]')]
                  .find(knop => knop.dataset.regel === k.id);
                if (!huidig || huidig === aan) void wissel(ongedaan);
                else if (huidig.getAttribute('aria-checked') === String(k.actief)) huidig.click();
              });
            } finally {
              aan.setAttribute('aria-busy', 'false');
              wijzigingKlaar();
            }
          }
          if (!scene) {
            aan.classList.add('schakelaar');
            aan.setAttribute('role', 'switch');
            aan.setAttribute('aria-checked', String(k.actief));
            aan.setAttribute('aria-label', 'Automatisering ' + titel);
            aan.dataset.regel = k.id;
          } else {
            aan.setAttribute('aria-label', 'Start ' + titel);
            aan.classList.add('hb-start');
            aan.dataset.regel = k.id;
            aan.setAttribute('aria-live', 'polite');
          }
          // Vaste sleutels: bij het verversen nooit de focus op de knop van een andere regel.
          aan.dataset.focus = 'aan:' + k.id;
          edit.dataset.focus = 'bewerk:' + k.id;
          // Een scène heeft hier hetzelfde icoon als op Ruimtes.
          rij.append(scene ? icoon(icoonVoor({ id: k.id, naam: k.naam, soort: 'scene' })) : symbool('regel'), info, aan, edit);
          inhoud.append(rij);
        }
      }
      if (!inhoud.childElementCount) {
        const wat = { alle: 'regels', scene: 'scènes', automation: 'automatiseringen', uit: 'uitgeschakelde regels' }[filter] ?? 'regels';
        const leeg = el('p', 'hb-sub', zoek.trim()
          ? `Geen ${wat} gevonden met “${zoek.trim()}”.`
          : filter === 'uit' ? 'Er zijn geen uitgeschakelde automatiseringen.' : `Er zijn nog geen ${wat}.`);
        leeg.setAttribute('role', 'status');
        inhoud.append(leeg);
        if (zoek || filter !== 'alle') {
          inhoud.append(knop('Alle regels tonen', () => {
            zoek = zoeken.value = '';
            filter = soort.value = 'alle';
            toonFilter();
            toon();
            zoeken.focus();
          }));
        }
      }
    }
    toon();
    // Stond de focus op "Opnieuw proberen", dan is dat blok nu weg: verder bij de kop van de lijst.
    const uitStoring = !!root.querySelector('.huis-storing')?.contains(document.activeElement);
    vervangMetFocus(root, balk, status, zoekbalk, inhoud);
    toonStoring();
    if (uitStoring) {
      zoeken.focus({ preventScroll: true });
    }
  }

  /**
   * Wijs een net opgeslagen regel aan: in beeld scrollen, kort oplichten en de focus op Bewerken, zodat je ziet waar hij
   * staat en meteen verder kunt. Valt hij buiten de zoekopdracht of het filter, dan gaan die eerst weg.
   */
  function markeer(doel: { id?: string; naam: string; soort: string }, focus = true) {
    const k =
      groep.regels.find((x) => x.id === doel.id) ??
      groep.regels.find((x) => x.naam === doel.naam && x.id.startsWith(doel.soort + '.'));
    if (!k) return false;
    const zoekRij = () => root.querySelector<HTMLElement>(`.hb-regel[data-id="${CSS.escape(k.id)}"]`);
    let rij = zoekRij();
    if (!rij && (zoek || filter !== 'alle')) {
      zoek = '';
      filter = 'alle';
      overzicht(root.querySelector(':scope > [role=status]')?.textContent ?? '');
      rij = zoekRij();
    }
    if (!rij) return false;
    rij.classList.remove('hb-net');
    void rij.offsetWidth;
    rij.classList.add('hb-net');
    const rustig = matchMedia('(prefers-reduced-motion: reduce)').matches;
    rij.scrollIntoView({ block: 'center', behavior: rustig ? 'auto' : 'smooth' });
    if (focus) rij.querySelector<HTMLButtonElement>('button[data-focus^="bewerk:"]')?.focus({ preventScroll: true });
    return true;
  }

  function bewerk(regel: Regel, kop?: RegelKop, versie?: string, vast: string[] = [], kopie = false) {
    const begin = kopie ? '' : afdruk(regel);
    const scene = regel.soort === 'scene';
    const apparaten = apparatenVan().filter((a) => !cameraInstelling(a) && !vast.includes(a.id));
    // De derde waarde is de ruimte: de keuzelijst zet apparaten daar onder.
    const lijst = (soort: Rij['soort']): [string, string, string?][] => {
      if (soort === 'scene') return groep.regels.filter((x) => x.id.startsWith('scene.')).map((x) => [x.id, x.naam]);
      const keuzes = apparaten
        .filter((a) =>
          soort === 'apparaat'
            ? schakelbaar.test(a.id)
            : soort === 'volume'
              ? a.media?.kan.volume
              : soort === 'numeric_state'
                ? a.soort === 'sensor'
                : !['scene', 'script'].includes(a.soort),
        );
      // Dubbel is een naam alleen als beide in deze lijst staan.
      return keuzes
        .map((a): [string, string, string] => [a.id, apparaatNaam(a, keuzes), ruimteVan(a)])
        .sort((a, b) => Number(a[2] === 'Zonder ruimte') - Number(b[2] === 'Zonder ruimte')
          || a[2].localeCompare(b[2], 'nl') || a[1].localeCompare(b[1], 'nl'));
    };
    const types = (deel: Deel): Rij['soort'][] =>
      scene
        ? ['apparaat']
        : deel === 'start' || deel === 'eisen'
          ? ['time', 'sun', 'state', 'numeric_state']
          : ['apparaat', 'scene', 'volume', 'wacht'];
    function eerste(t: Rij['soort'], deel: Deel): Rij {
      // Nooit zelf iets kiezen: een vooringevuld apparaat of tijdstip staat zo ongemerkt in je regel.
      const id = '';
      switch (t) {
        case 'apparaat':
          return { soort: t, id, aan: true };
        case 'scene':
          return { soort: t, id };
        case 'volume':
          return { soort: t, id, volume: 20 };
        case 'wacht':
          return { soort: t, seconden: 30 };
        case 'state':
          return { soort: t, id, waarde: 'on' };
        case 'numeric_state':
          return { soort: t, id };
        case 'time':
          return deel === 'start' ? { soort: t, om: '' } : { soort: t };
        case 'sun':
          return deel === 'start'
            ? { soort: t, moment: 'sunset', minuten: 0 }
            : { soort: t, richting: 'after', moment: 'sunset' };
      }
    }
    const titel = (scene ? 'Scène' : 'Automatisering') + (kop ? ' bewerken' : ' maken');
    const oudeNaam = regel.naam;
    const { inhoud, venster, voet, melding, sluit } = dialoog(titel, true);
    const kopTekst = venster.querySelector<HTMLElement>('header h2')!;
    const teller = el('small', 'hb-stapteller');
    const kopGroep = el('div', 'hb-kopgroep');
    kopTekst.replaceWith(kopGroep);
    kopTekst.tabIndex = -1;
    const aankondiging = el('span', 'hb-stil');
    aankondiging.setAttribute('role', 'status');
    aankondiging.setAttribute('aria-atomic', 'true');
    kopGroep.append(kopTekst, teller, aankondiging);
    /** Stap 1 is invullen, stap 2 controleren en opslaan. */
    function stap(naam: string, nummer: 1 | 2) {
      kopTekst.textContent = naam;
      // Heet een andere regel precies zo, dan staat hier welke van de twee dit is, met hetzelfde nummer als in de lijst.
      const welke = kop && kop.naam !== oudeNaam ? kop.naam : '';
      teller.textContent = kop ? welke : `Stap ${nummer} van 2`;
      teller.hidden = !teller.textContent;
      aankondiging.textContent = kop ? [naam, welke].filter(Boolean).join(' · ') : `Stap ${nummer} van 2 · ${naam}`;
      if (nummer === 1) plaatsNodig();
      else nodig.remove();
      if (kop) {
        knopWeg.hidden = nummer !== 1;
        if (kopieKnop) kopieKnop.hidden = nummer !== 1;
      }
      venster.setAttribute('aria-label', aankondiging.textContent);
    }
    /** Alleen voor een regel uit de editor van Home Assistant; de server weigert de rest en zegt waarom. */
    function verwijderKnop() {
      return knop('Regel verwijderen', () => {
        if (bevestiging?.open || !kop) return;
        const soortNaam = scene ? 'scène' : 'automatisering';
        const d = dialoog(`${kop.naam} verwijderen?`);
        bevestiging = d.venster;
        const uitleg = el(
          'p',
          '',
          groep.voorbeeld
            ? `De ${soortNaam} verdwijnt uit het voorbeeldhuis. Thuis verandert er niets.`
            : `De ${soortNaam} verdwijnt uit Home Assistant, voor iedereen in huis.${scene ? '' : ' Hij start daarna niet meer.'} Dit kun je niet ongedaan maken.`,
        );
        uitleg.id = 'hb-verwijder-uitleg';
        d.venster.setAttribute('role', 'alertdialog');
        bewaakMelding(d.venster, d.melding, () => d.sluit);
        d.venster.setAttribute('aria-describedby', uitleg.id);
        d.inhoud.append(uitleg);
        const houden = knop('Annuleren', () => d.venster.close(), 'hb-primair');
        const weg = knop(
          'Verwijderen',
          async () => {
            wisFout('verwijder:' + kop.id);
            weg.disabled = houden.disabled = true;
            weg.textContent = 'Verwijderen…';
            weg.setAttribute('aria-busy', 'true');
            try {
              await api(pad(kop.id) + '?versie=' + encodeURIComponent(versie ?? ''), undefined, 'DELETE');
              bewaard = true;
              const rijen = [...root.querySelectorAll<HTMLElement>('.hb-regel[data-id]')];
              const index = rijen.findIndex((rij) => rij.dataset.id === kop.id);
              const buren = index < 0 ? [] : [rijen[index + 1]?.dataset.id, rijen[index - 1]?.dataset.id];
              const gesloten = new Promise<void>((klaar) => naVensters(klaar));
              ververs();
              await Promise.all([gesloten, laad()]);
              const buur = buren.filter((id) => id !== undefined)
                .map((id) => root.querySelector<HTMLButtonElement>(
                  '[data-id="' + CSS.escape(id) + '"] button[data-focus^="bewerk:"]:enabled',
                )).find(Boolean);
              const nieuwKnop = [...root.querySelectorAll<HTMLButtonElement>('.hb-balk button')].find((b) =>
                b.textContent === (scene ? '+ Scène' : '+ Automatisering'),
              );
              const doel = buur ?? nieuwKnop ?? root.querySelector<HTMLElement>('.hb-zoek input, .hb-melding + button');
              if (doel && !root.closest('[hidden]') && !document.querySelector('dialog[open]')) {
                doel.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                doel.focus({ preventScroll: true });
              }
              toonBevestiging(kop.naam + ' verwijderd');
            } catch (e) {
              meldFout(`${scene ? 'Scène' : 'Regel'} niet verwijderd. ${fout(e)}`, 'verwijder:' + kop.id, () => weg.click(), { venster: d.venster });
              weg.disabled = houden.disabled = false;
              weg.textContent = 'Verwijderen';
              weg.removeAttribute('aria-busy');
              houden.focus();
            }
          },
          'hb-weg',
        );
        d.voet.append(weg, houden);
        d.venster.addEventListener('close', () => { if (bevestiging === d.venster) bevestiging = null; }, { once: true });
        houden.focus();
      });
    }
    let bewaard = false;
    let bevestiging: HTMLDialogElement | null = null;
    // Verwijderen staat als prullenbak in de kop: altijd in beeld, zonder een rode rij boven het formulier.
    const knopWeg = verwijderKnop();
    knopWeg.className = 'icoon-knop hb-verwijder';
    knopWeg.setAttribute('aria-label', 'Regel verwijderen');
    knopWeg.title = 'Regel verwijderen';
    knopWeg.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
    if (kop) kopGroep.after(knopWeg);
    const gewijzigd = () => !bewaard && afdruk(regel) !== begin;
    function probeerSluiten(naSluiten?: () => void) {
      if (opslaanBezig) return;
      if (!gewijzigd()) {
        venster.close();
        return;
      }
      // Het sluiten zelf wordt pas even later gemeld, dus kijk of het venster echt nog open is.
      if (bevestiging?.open) return;
      const d = dialoog('Wijzigingen weggooien?');
      bevestiging = d.venster;
      const uitleg = el('p', '', 'Je wijzigingen zijn niet opgeslagen. Als je sluit, gaan ze verloren.');
      uitleg.id = 'hb-weggooien-uitleg';
      d.venster.setAttribute('role', 'alertdialog');
      bewaakMelding(d.venster, d.melding, () => d.sluit);
      d.venster.setAttribute('aria-describedby', uitleg.id);
      d.inhoud.append(uitleg);
      const verder = knop('Verder bewerken', () => d.venster.close(), 'hb-primair');
      d.voet.append(
        knop(
          'Wijzigingen weggooien',
          () => {
            if (naSluiten) naVensters(naSluiten);
            else {
              d.venster.close();
              venster.close();
            }
          },
          'hb-weg',
        ),
        verder,
      );
      d.venster.addEventListener('close', () => { if (bevestiging === d.venster) bevestiging = null; }, { once: true });
      verder.focus();
    }
    let opslaanBezig = false;
    volgVenster(venster, { moet: () => opslaanBezig || gewijzigd(), stel: probeerSluiten });
    // Het standaardkruisje sluit direct; vervang het door een kruisje dat eerst controleert.
    const kruis = sluit.cloneNode(true) as HTMLButtonElement;
    kruis.addEventListener('click', () => probeerSluiten());
    sluit.replaceWith(kruis);
    // Op document, omdat de focus na het wisselen van knoppen buiten het venster kan vallen.
    /** Staat stap 2 open, dan is dit de weg terug naar stap 1. Terug en Escape sluiten eerst die laag. */
    let verlaatControle: (() => void) | null = null;
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || (!bevestiging?.open && !gewijzigd() && !opslaanBezig && !verlaatControle)) return;
      e.preventDefault();
      if (bevestiging?.open) bevestiging.close();
      else if (verlaatControle && !opslaanBezig) verlaatControle();
      else probeerSluiten();
    }
    document.addEventListener('keydown', escape, true);
    // Op Android komt het teruggebaar hier binnen in plaats van in de browsergeschiedenis.
    venster.addEventListener('cancel', (e) => {
      if (e.target !== venster || (!gewijzigd() && !opslaanBezig && !verlaatControle)) return;
      e.preventDefault();
      if (verlaatControle && !opslaanBezig) verlaatControle();
      else probeerSluiten();
    });
    venster.addEventListener(
      'close',
      () => {
        document.removeEventListener('keydown', escape, true);
        bevestiging?.close();
      },
      { once: true },
    );
    const veldNaam = invoer('text', regel.naam, (v) => (regel.naam = v.trim()));
    veldNaam.maxLength = 90;
    veldNaam.placeholder = scene ? 'Bijvoorbeeld Filmavond' : 'Bijvoorbeeld Avondlicht';
    const delen = el('div', scene ? 'hb-delen' : 'hb-delen hb-automatisering');
    const naamVan = (id: string) => {
      const a = apparaten.find((x) => x.id === id);
      return a
        ? apparaatNaam(a, apparaten.filter((x) => schakelbaar.test(x.id) === schakelbaar.test(a.id)))
        : groep.regels.find((x) => x.id === id)?.naam ?? id;
    };
    const modusVeld = scene ? null : veld(
      'Bij een nieuwe start terwijl de regel nog bezig is',
      keuze(modi, regel.modus, (v) => (regel.modus = v as Regel['modus'])),
    );
    const extra = el('div', 'hb-acties hb-extra');
    /** Onthoudt eerder of later, ook als er nog nul minuten staat. */
    const eerder = new WeakMap<Rij, boolean>();
    function rij(x: Rij, deel: Deel, index: number) {
      const reeks: Rij[] = regel[deel];
      const vak = el('div', 'hb-stap' + (scene ? ' hb-stap-kort' : ''));
      vak.dataset.stap = `${deel}:${index}`;
      const velden = el('div', 'hb-velden');
      if (!scene)
        velden.append(
          veld(
            soortVraag[deel],
            keuze(
              types(deel).map((t) => [t, typen[t]]),
              x.soort,
              (v) => {
                reeks[index] = eerste(v as Rij['soort'], deel);
                bouw();
              },
            ),
          ),
        );
      if ('id' in x) {
        const opties = lijst(x.soort);
        velden.append(
          merk(veld(
            x.soort === 'scene' ? 'Scène' : 'Apparaat',
            keuze([...(x.id ? [] : [['', x.soort === 'scene' ? 'Kies een scène' : 'Kies een apparaat'] as [string, string]]), ...opties], x.id, (id) => {
              x.id = id;
              if (x.soort === 'apparaat') {
                delete x.licht;
                delete x.kelvin;
                delete x.kleur;
              }
              bouw();
            }),
          ), 'id'),
        );
        if (!opties.length) velden.append(el('small', 'hb-sub', 'Geen passende apparaten gevonden.'));
      }
      if (x.soort === 'time') {
        if ('om' in x)
          velden.append(
            merk(veld(
              'Tijdstip',
              tijd(x.om, (v) => (x.om = v)),
            ), 'om'),
          );
        else {
          velden.append(
            merk(veld(
              'Na',
              tijd(x.na ?? '', (v) => (x.na = v || undefined)),
            ), 'na'),
            veld(
              'Vóór',
              tijd(x.voor ?? '', (v) => (x.voor = v || undefined)),
            ),
          );
          const week = el('div', 'hb-acties hb-week');
          dagen.forEach((d, i) => {
            const b = knop(dagNamen[i], () => {
              x.dagen = x.dagen?.includes(d) ? x.dagen.filter((t) => t !== d) : [...(x.dagen ?? []), d];
              b.setAttribute('aria-pressed', String(x.dagen.includes(d)));
            });
            b.setAttribute('aria-pressed', String(!!x.dagen?.includes(d)));
            week.append(b);
          });
          velden.append(week, el('small', 'hb-sub', 'Geen dag gekozen betekent elke dag.'));
        }
      }
      if (x.soort === 'sun') {
        if ('richting' in x)
          velden.append(
            veld(
              'Grens',
              keuze(
                [
                  ['after', 'Na'],
                  ['before', 'Vóór'],
                ],
                x.richting,
                (v) => (x.richting = v as typeof x.richting),
              ),
            ),
          );
        velden.append(
          veld(
            'Moment',
            keuze(momenten, x.moment, (v) => (x.moment = v as typeof x.moment)),
          ),
        );
        if ('minuten' in x)
        {
          const zon = x as Extract<Start, { soort: 'sun' }>;
          if (zon.minuten) eerder.set(x, zon.minuten < 0);
          const zet = (n: number) => (zon.minuten = eerder.get(x) ?? true ? -n || 0 : n);
          velden.append(
            cijfer('Aantal minuten', Math.abs(zon.minuten), (v) => zet(Math.abs(v ?? 0)), 0, 720),
            veld(
              'Eerder of later',
              keuze(
                [
                  ['eerder', 'Eerder'],
                  ['later', 'Later'],
                ],
                eerder.get(x) ?? true ? 'eerder' : 'later',
                (v) => {
                  eerder.set(x, v === 'eerder');
                  zet(Math.abs(zon.minuten));
                },
              ),
            ),
          );
        }
      }
      if (x.soort === 'state') {
        if (deel === 'start') {
          const start = x as Extract<Start, { soort: 'state' }>;
          velden.append(statusVeld('Van', start.van ?? '', (v) => (start.van = v || undefined), true));
        }
        velden.append(
          statusVeld(deel === 'start' ? 'Naar' : 'Status', x.waarde, (v) => (x.waarde = v)),
          cijfer('Minstens zo lang (seconden)', x.seconden ?? 0, (v) => (x.seconden = v || undefined), 0, 86400),
        );
      }
      if (x.soort === 'numeric_state')
        velden.append(
          merk(cijfer('Boven', x.boven, (v) => (x.boven = v)), 'grens'),
          cijfer('Onder', x.onder, (v) => (x.onder = v)),
        );
      if (x.soort === 'wacht') velden.append(merk(cijfer('Seconden', x.seconden, (v) => (x.seconden = v ?? 0), 1, 86400), 'aantal', true));
      if (x.soort === 'volume') velden.append(merk(cijfer('Volume (%)', x.volume, (v) => (x.volume = v ?? 0), 0, 100), 'aantal', true));
      if (x.soort === 'apparaat') {
        velden.append(
          veld(
            'Stand',
            keuze(
              [
                ['aan', 'Aan'],
                ['uit', 'Uit'],
              ],
              x.aan ? 'aan' : 'uit',
              (v) => {
                x.aan = v === 'aan';
                if (!x.aan) {
                  delete x.kleur;
                  delete x.kelvin;
                  delete x.licht;
                }
                bouw();
              },
            ),
          ),
        );
        if (x.id.startsWith('light.') && x.aan) {
          const lamp = apparaten.find((a) => a.id === x.id)?.lamp;
          if (lamp?.dimbaar || x.licht) velden.append(cijfer('Helderheid (%)', x.licht, (v) => (x.licht = v), 1, 100));
          const kleuren: [string, string][] = [['geen', 'Niet aanpassen']];
          if (lamp?.kleurtemp || x.kelvin) kleuren.push(['wit', 'Witte tint']);
          if (lamp?.rgb || x.kleur) kleuren.push(['rgb', 'Kleur']);
          if (kleuren.length > 1)
            velden.append(
              veld(
                'Lichtkleur',
                keuze(kleuren, x.kelvin ? 'wit' : x.kleur ? 'rgb' : 'geen', (v) => {
                  delete x.kleur;
                  delete x.kelvin;
                  if (v === 'wit') x.kelvin = lamp?.kleurtemp?.nu ?? lamp?.kleurtemp?.min ?? 2700;
                  if (v === 'rgb') x.kleur = '#ffa64d';
                  bouw();
                }),
              ),
            );
          if (x.kleur)
            velden.append(
              veld(
                'Kleur',
                invoer('color', x.kleur, (v) => (x.kleur = v)),
              ),
            );
          if (x.kelvin)
            velden.append(
              cijfer('Tint (lager is warmer)', x.kelvin, (v) => (x.kelvin = v), lamp?.kleurtemp?.min, lamp?.kleurtemp?.max),
            );
        }
      }
      const acties = el('div', 'hb-acties');
      function verplaats(delta: number) {
        const nieuw = index + delta;
        reeks.splice(nieuw, 0, ...reeks.splice(index, 1));
        bouw();
        focusStap(deel, nieuw, [
          delta < 0 ? 'button[aria-label="Stap omhoog"]:enabled' : 'button[aria-label="Stap omlaag"]:enabled',
          '.hb-acties button[aria-label]:enabled',
        ]);
      }
      if (reeks.length > 1) {
        const op = knop('↑', () => verplaats(-1)),
          neer = knop('↓', () => verplaats(1));
        op.disabled = !index;
        neer.disabled = index === reeks.length - 1;
        op.setAttribute('aria-label', 'Stap omhoog');
        neer.setAttribute('aria-label', 'Stap omlaag');
        acties.append(op, neer);
      }
      if (deel !== 'start' || reeks.length > 1) acties.append(
        knop(
          scene ? 'Apparaat verwijderen' : 'Stap verwijderen',
          () => {
            reeks.splice(index, 1);
            bouw();
            focusStap(deel, Math.min(index, reeks.length - 1), ['.hb-weg']);
          },
          'hb-weg',
        ),
      );
      vak.append(velden, acties);
      return vak;
    }
    function focusStap(deel: Deel, index: number, voorkeur: string[]) {
      const stap = delen.querySelector('[data-stap="' + deel + ':' + index + '"]');
      const doel = voorkeur.map((selector) => stap?.querySelector<HTMLElement>(selector)).find(Boolean)
        ?? stap?.querySelector<HTMLElement>('select, input')
        ?? delen.querySelector<HTMLElement>('[data-voeg="' + deel + '"]');
      const past = stap && stap.getBoundingClientRect().height <= inhoud.clientHeight - 16;
      (past ? stap : doel)?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      doel?.focus({ preventScroll: true });
    }
    function bouw() {
      const scroll = inhoud.scrollTop;
      const blokken: HTMLElement[] = [];
      melding.textContent = '';
      for (const deel of ['start', 'eisen', 'dan', 'anders'] as const) {
        if (scene && deel !== 'dan') continue;
        if (deel === 'anders' && !regel.eisen.length && !regel.anders.length) continue;
        const blok = el('section', 'hb-deel');
        const kop = el('div', 'hb-rij');
        const koptekst = scene ? 'Apparaten' : labels[deel];
        kop.append(el('h3', '', koptekst));
        if (deel === 'eisen' && !regel.eisen.length) kop.append(el('small', 'hb-sub', 'Niet verplicht'));
        if (deel === 'eisen' && regel.eisen.length > 1) {
          const combi = keuze(
            [
              ['alle', 'Aan alle eisen voldoen'],
              ['een', 'Aan minstens één voldoen'],
            ],
            regel.alle ? 'alle' : 'een',
            (v) => (regel.alle = v === 'alle'),
          );
          combi.setAttribute('aria-label', 'Voorwaarden combineren');
          kop.append(combi);
        }
        blok.append(kop);
        if (deel === 'start' && regel.start.length > 1)
          blok.append(el('small', 'hb-sub', 'Elk van deze gebeurtenissen kan de automatisering starten.'));
        if (deel === 'anders') blok.append(el('small', 'hb-sub', 'Alleen als niet aan de voorwaarden wordt voldaan.'));
        regel[deel].forEach((x, index) => blok.append(rij(x, deel, index)));
        const toevoegen = knop(
          scene ? '+ Apparaat toevoegen' : erbij[deel],
          () => {
            const reeks: Rij[] = regel[deel];
            const stap = eerste(types(deel)[0], deel);
            if (scene && stap.soort === 'apparaat') {
              if (!lijst('apparaat').some(([id]) => !reeks.some((x) => 'id' in x && x.id === id))) {
                melding.textContent = 'Alle beschikbare apparaten zijn al toegevoegd.';
                return;
              }
            }
            reeks.push(stap);
            bouw();
            focusStap(deel, reeks.length - 1, []);
          },
        );
        blok.dataset.deel = deel;
        toevoegen.dataset.voeg = deel;
        blok.append(toevoegen);
        blokken.push(blok);
      }
      if (scene) vervangMetFocus(delen, ...blokken);
      else {
        const wanneer = el('div', 'hb-delen');
        const dan = el('div', 'hb-delen');
        wanneer.append(...blokken.slice(0, 2));
        dan.append(...blokken.slice(2), modusVeld!);
        vervangMetFocus(delen, wanneer, dan);
      }
      plaatsExtra();
      inhoud.scrollTop = scroll;
      werkNodig();
      const actief = document.activeElement;
      if (actief instanceof HTMLElement && actief.matches('select') && delen.contains(actief))
        actief.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    const formulier = el('div', 'hb-delen');
    // Bovenaan wat er nog mist, elk met een sprong erheen: op een klein scherm staat dat vaak onder de vouw.
    const nodig = el('div', 'hb-nodig');
    nodig.setAttribute('role', 'group');
    nodig.setAttribute('aria-label', 'Nog nodig');
    function ga(doel: HTMLElement) {
      doel.focus({ preventScroll: true });
      (doel.closest('label') ?? doel.closest('.hb-deel') ?? doel).scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    function werkNodig() {
      const fouten = verzamel();
      const mist = [...new Set(fouten.map((f) => f.kort))];
      if (melding.textContent?.startsWith('Er ontbre')) melding.textContent = foutAantal(fouten.length);
      nodig.hidden = !mist.length;
      // Alleen bij een verandering opnieuw tekenen, zodat een knop zijn focus houdt.
      if (nodig.dataset.sleutel === mist.join('|')) return;
      nodig.dataset.sleutel = mist.join('|');
      nodig.replaceChildren(el('span', '', 'Nog nodig'), ...mist.map((kort) => knop(kort, () => {
        const doel = verzamel().find((f) => f.kort === kort)?.doel;
        if (doel) ga(doel);
      })));
    }
    for (const soort of ['input', 'change', 'click']) formulier.addEventListener(soort, () => werkNodig());
    const breed = matchMedia('(min-width: 760px)');
    function plaatsNodig() {
      if (breed.matches) kopGroep.append(nodig);
      else formulier.prepend(nodig);
    }
    // Breed staan de extra knoppen onder de linkerkolom, waar ruimte is; onder beide kolommen vielen ze net
    // achter de voet.
    function plaatsExtra() {
      if (!extra.childElementCount) return;
      const links = !scene && breed.matches ? delen.firstElementChild : null;
      (links ?? formulier).append(extra);
    }
    const draai = () => {
      if (!formulier.isConnected) return;
      plaatsNodig();
      plaatsExtra();
    };
    breed.addEventListener('change', draai);
    venster.addEventListener('close', () => breed.removeEventListener('change', draai), { once: true });
    formulier.append(veld('Naam', veldNaam));
    const behouden = () =>
      el(
        'p',
        'hb-sub',
        'Deze apparaten blijven ongewijzigd. Je kunt ze alleen in de uitgebreide editor aanpassen: ' +
          vast.map((id) => apparatenVan().find((a) => a.id === id)?.naam ?? id).join(', '),
      );
    if (vast.length) formulier.append(behouden());
    formulier.append(delen);
    /** Zet de uitleg bij elk veld dat nog niet klopt en ga naar het eerste. */
    const foutAantal = (n: number) => !n ? '' : n === 1 ? 'Er ontbreekt nog één ding.' : `Er ontbreken nog ${n} dingen.`;
    function wijsAan(fouten: Map<HTMLElement, string>) {
      formulier.querySelectorAll('.hb-veldfout').forEach((x) => x.remove());
      formulier.querySelectorAll('[aria-invalid], .hb-mist').forEach((x) => {
        x.removeAttribute('aria-invalid');
        x.removeAttribute('aria-describedby');
        x.classList.remove('hb-mist');
      });
      let nummer = 0;
      for (const [doel, tekst] of fouten) {
        const uitleg = el('small', 'hb-veldfout', tekst);
        uitleg.id = `hb-veldfout-${++nummer}`;
        doel.setAttribute('aria-describedby', uitleg.id);
        const label = doel.closest('label');
        if (label) {
          doel.setAttribute('aria-invalid', 'true');
          // De uitleg hoort bij het veld, niet bij de naam ervan.
          uitleg.setAttribute('aria-hidden', 'true');
          label.append(uitleg);
        } else {
          doel.classList.add('hb-mist');
          doel.after(uitleg);
        }
        const weg = () => {
          uitleg.remove();
          doel.removeAttribute('aria-invalid');
          doel.removeAttribute('aria-describedby');
          doel.classList.remove('hb-mist');
          if (!formulier.querySelector('.hb-veldfout')) melding.textContent = '';
        };
        doel.addEventListener(label ? 'input' : 'click', weg, { once: true });
      }
      const eerste = [...fouten.keys()].sort((a, b) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )[0];
      if (!eerste) return;
      melding.textContent = foutAantal(fouten.size);
      eerste.focus({ preventScroll: true });
      (eerste.closest('label') ?? eerste.parentElement!).scrollIntoView({ block: 'center' });
    }
    function verzamel() {
      const fouten = new Map<HTMLElement, { tekst: string; kort: string }>();
      const meld = (doel: HTMLElement | null, tekst: string, kort: string) => {
        if (doel && !fouten.has(doel)) fouten.set(doel, { tekst, kort });
      };
      const voegKnop = (deel: Deel) => formulier.querySelector<HTMLElement>(`[data-voeg="${deel}"]`);
      if (!regel.naam) meld(veldNaam, scene ? 'Geef de scène een naam.' : 'Geef de automatisering een naam.', 'Naam');
      if (!scene && !regel.start.length) meld(voegKnop('start'), 'Voeg toe wanneer dit moet starten.', 'Startmoment');
      if (!regel.dan.length)
        meld(voegKnop('dan'), scene ? 'Voeg minstens één apparaat toe.' : 'Voeg minstens één actie toe.', scene ? 'Apparaat' : 'Actie');
      if (regel.anders.length && !regel.eisen.length)
        meld(voegKnop('eisen'), 'Voeg een voorwaarde toe of verwijder de acties bij Anders.', 'Voorwaarde');
      const gehad = new Set<string>();
      for (const deel of ['start', 'eisen', 'dan', 'anders'] as const) {
        regel[deel].forEach((x, index) => {
          const bij = (naam: string) =>
            formulier.querySelector<HTMLElement>(`[data-stap="${deel}:${index}"] [data-veld="${naam}"]`);
          if ('id' in x && !x.id)
            meld(bij('id'), x.soort === 'scene' ? 'Kies een scène.' : 'Kies een apparaat.', x.soort === 'scene' ? 'Scène kiezen' : 'Apparaat kiezen');
          else if (scene && 'id' in x) {
            if (gehad.has(x.id)) meld(bij('id'), 'Dit apparaat staat al in de scène.', 'Ander apparaat');
            gehad.add(x.id);
          }
          if (x.soort === 'state' && !x.waarde.trim()) meld(bij('waarde'), 'Vul een status in.', 'Status');
          if (x.soort === 'numeric_state') {
            if (x.boven == null && x.onder == null) meld(bij('grens'), 'Vul minstens één grens in.', 'Grens');
            else if (x.boven != null && x.onder != null && x.boven >= x.onder)
              meld(bij('grens'), 'Boven moet lager zijn dan Onder.', 'Grens');
          }
          if (x.soort === 'time') {
            if ('om' in x) {
              if (!x.om) meld(bij('om'), 'Kies een tijd.', 'Tijd');
            } else if (!x.na && !x.voor && !x.dagen?.length) meld(bij('na'), 'Kies een tijd of een weekdag.', 'Tijd of dag');
          }
        });
      }
      for (const x of formulier.querySelectorAll('input')) {
        if (x.closest('[hidden]') || x.checkValidity()) continue;
        const { min, max } = x;
        meld(x, x.type !== 'number' ? 'Controleer dit veld.' : min && max ? `Vul een getal in van ${min} tot en met ${max}.` : 'Vul een getal in.', 'Getal');
      }
      // In de volgorde van het formulier.
      return [...fouten]
        .map(([doel, f]) => ({ doel, ...f }))
        .sort((a, b) => (a.doel.compareDocumentPosition(b.doel) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    }
    function geldig() {
      const fouten = new Map(verzamel().map((f) => [f.doel, f.tekst]));
      wijsAan(fouten);
      return !fouten.size;
    }
    function controle() {
      if (!geldig()) return;
      const leesplek = inhoud.scrollTop;
      const samenvatting = el('div', 'hb-delen hb-controle');
      samenvatting.append(
        el('h3', '', regel.naam),
        el(
          'p',
          'hb-sub',
          groep.voorbeeld
            ? 'Voorbeeldhuis: opslaan verandert alleen deze demo.'
            : scene
              ? 'Opslaan past de scène aan voor iedereen. De scène wordt niet gestart.'
              : 'Na het opslaan werkt de automatisering meteen, voor de hele woning.',
        ),
      );
      for (const deel of ['start', 'eisen', 'dan', 'anders'] as const) {
        if (!regel[deel].length) continue;
        samenvatting.append(
          el(
            'h3',
            '',
            scene
              ? 'Apparaten'
              : deel === 'eisen'
                ? regel.alle ? 'Alleen als dit allemaal klopt' : 'Alleen als minstens één voorwaarde klopt'
                : deel === 'start' ? 'Start wanneer' : labels[deel],
          ),
        );
        for (const x of regel[deel]) {
          const zin = el('p', 'hb-samenvatting', stapZin(x, deel, naamVan));
          if (x.soort === 'apparaat' && x.kleur) {
            const staal = el('span', 'hb-kleurstaal');
            staal.style.background = x.kleur;
            staal.setAttribute('role', 'img');
            staal.setAttribute('aria-label', x.kleur);
            zin.append(' ', staal);
          }
          samenvatting.append(zin);
        }
      }
      if (vast.length) samenvatting.append(behouden());
      stap('Controleren', 2);
      inhoud.replaceChildren(samenvatting);
      inhoud.tabIndex = 0;
      inhoud.scrollTop = 0;
      melding.textContent = '';
      function naarInvullen() {
        verlaatControle = null;
        wijzig();
        inhoud.scrollTop = leesplek;
        controleKnop.focus({ preventScroll: true });
      }
      const sluitLaag = volgLaag(venster, naarInvullen, { moet: () => opslaanBezig, stel: () => undefined });
      verlaatControle = () => {
        sluitLaag();
        naarInvullen();
      };
      voet.replaceChildren(knop('Terug', () => verlaatControle?.()), bewaarKnop());
      kopTekst.focus({ preventScroll: true });
    }
    function bewaarKnop() {
      const bewaren = knop('Opslaan', async () => {
        if (opslaanBezig || (formulier.isConnected && !geldig())) return;
        wisFout('regel-opslaan');
        opslaanBezig = true;
        bewaren.setAttribute('aria-busy', 'true');
        bewaren.textContent = 'Opslaan…';
        inhoud.inert = true;
        kopGroep.parentElement!.inert = true;
        for (const knop of voet.querySelectorAll('button')) knop.disabled = knop !== bewaren;
        try {
          await api('regels', { id: kop?.id ?? null, versie: versie ?? null, regel });
          uitleg.clear();
          bewaard = true;
          // Voor het sluiten: anders springt de focus terug naar een knop die zo meteen opnieuw getekend wordt.
          const plek = root.querySelector<HTMLElement>('.hb-balk .hb-primair');
          venster.close();
          plek?.focus({ preventScroll: true });
          ververs();
          await laad();
          const zoekOp = { id: kop?.id, naam: regel.naam, soort: regel.soort };
          const gevonden = markeer(zoekOp);
          toonBevestiging(regel.naam + ' opgeslagen');
          if (!groep.voorbeeld)
            setTimeout(async () => {
              if (root.hidden) return;
              // Home Assistant meldt een nieuwe regel soms pas na een tel; dan alsnog aanwijzen.
              const focusHier = root.contains(document.activeElement) || document.activeElement === document.body;
              await laad();
              if (!gevonden || focusHier) markeer(zoekOp, focusHier);
            }, 2500);
        } catch (e) {
          meldFout(`${scene ? 'Scène' : 'Regel'} niet opgeslagen. ${fout(e)}`, 'regel-opslaan', () => bewaren.click(), { venster });
          if (venster.open) bewaren.focus({ preventScroll: true });
        } finally {
          opslaanBezig = false;
          bewaren.removeAttribute('aria-busy');
          bewaren.textContent = 'Opslaan';
          inhoud.inert = false;
          kopGroep.parentElement!.inert = false;
          for (const knop of voet.querySelectorAll('button')) knop.disabled = false;
        }
      }, 'hb-primair');
      return bewaren;
    }
    const controleKnop = knop('Controleren', controle, kop ? 'hb-links hb-controle-link' : 'hb-primair');
    if (kop && !groep.voorbeeld) extra.append(origineel(kop));
    if (kop) extra.append(controleKnop);
    const kopieKnop = kop && !vast.length ? knop('Kopie maken', () => {
      venster.close();
      bewerk({ ...regel, naam: regel.naam + ' (kopie)' }, undefined, undefined, [], true);
    }, 'icoon-knop hb-kopie') : null;
    if (kopieKnop) {
      kopieKnop.setAttribute('aria-label', 'Kopie maken');
      kopieKnop.title = 'Kopie maken';
      kopieKnop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
      knopWeg.before(kopieKnop);
    }
    function wijzig() {
      stap(titel, 1);
      inhoud.replaceChildren(formulier);
      inhoud.removeAttribute('tabindex');
      melding.textContent = '';
      voet.replaceChildren(kop ? bewaarKnop() : controleKnop);
    }
    bouw();
    wijzig();
    if (kop) kopTekst.focus({ preventScroll: true });
    else veldNaam.focus();
  }
  return { laad, toon, apparatenBijgewerkt };
}
