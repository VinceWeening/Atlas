import type { Bord, HuisTegel } from '../../server/src/huisbeheer';
import type { Garmin } from './garmin';
import { dimtNu, icoon, icoonVoor, maakTegel } from './tegels';
import { APPS, basisApps, maakTvTegel, type Remote } from './tvtegel';
import { openNaLaden } from './vensterladen';
import {
  api,
  bijElkaar,
  cameraInstelling,
  dialoog,
  el,
  fout,
  hoofdApparaten,
  invoer,
  isTv,
  keuze,
  knop,
  symbool,
  toets,
  veld,
  type Ding,
} from './huis-ui';

type Camera = { id: string; naam: string; kamer: string | null; beweging: string | null };
type Huis = { bron: string; cameras: Camera[]; weer: { temperatuur: number | null; omschrijving: string } | null };
type Opties = {
  bezig: Set<string>;
  gestart: Set<string>;
  apparaten: () => Ding[];
  huis: () => Huis | null;
  garmin: () => Garmin | null;
  storing: () => boolean;
  details: (a: Ding) => void;
  schakel: (a: Ding) => Promise<void>;
  dim: (a: Ding, n: number, sinds?: number) => Promise<unknown>;
  kamerUpdate: () => void;
  openTv: (id: string) => void;
  ledKaart: () => HTMLElement;
  ledStand: () => unknown;
  ververs: () => void;
  camera: (id: string) => void;
  regels: () => void;
  /** Vastgezet op Vandaag van vroeger: wordt eenmalig de indeling van een profiel zonder eigen keuze. */
  favorieten: () => string[];
};
type Item = {
  id: string;
  naam: string;
  groep: string;
  plek?: string;
  apparaat?: Ding;
  camera?: Camera;
  waarde?: string;
  sub?: string;
  max?: number;
};
const naamCamera = (s: string) => s.replace(/\s*mainstream$/i, '').replace(/^cam\s*(\d+)$/i, 'Camera $1');
const getal = (s: string) =>
  Number(
    s
      .replace(/\.(?=\d{3}(?:\D|$))/g, '')
      .match(/-?\d+(?:[,.]\d+)?/)?.[0]
      .replace(',', '.'),
  );
const formaat = (i: Item): HuisTegel => ({
  id: i.id,
  maat: i.camera ? 'breed' : 'klein',
});
const vasteMaat = (t: HuisTegel, a?: Ding) => t.id === 'ledpaneel.aan' || (!!a && isTv(a));
const PAL = ['#73dec5', '#85bcff', '#ffbf6b', '#e6acff', '#ff919f', '#cee68e'];
const keuzeKey = 'atlas.huis.profiel';
const leesKeuze = () => {
  try {
    return localStorage.getItem(keuzeKey);
  } catch {
    return null;
  }
};
const schrijfKeuze = (id: string) => {
  try {
    localStorage.setItem(keuzeKey, id);
  } catch {
    /* Tijdelijk profiel. */
  }
};

export function maakHuisbord(root: HTMLElement, o: Opties) {
  let bord: Bord | null = null;
  let profielId = leesKeuze();
  let remotes: Remote[] = [];
  let concept: HuisTegel[] | null = null;
  let bezig = false,
    opslaan = false,
    aanraken = false;
  let profielVerversing = 0;
  const overgezet = new Set<string>();
  let bericht = '',
    sleutel = '',
    laatste = 0;
  let items: Item[] = [];
  let alle: Ding[] = [];
  const profiel = () => bord!.profielen.find((p) => p.id === profielId) ?? bord!.profielen[0];
  function canoniek(id: string) {
    if (!id.startsWith('media_player.')) return id;
    const speler = alle.find((a) => a.id === id);
    return speler && isTv(speler) ? (items.find((i) => i.apparaat && bijElkaar(i.apparaat, speler))?.id ?? id) : id;
  }
  const vind = (t: HuisTegel) => {const id=canoniek(t.id);return items.find((i) => i.id === id);};
  function catalogus() {
    const huis = o.huis(),
      g = o.garmin();
    alle = o.apparaten();
    const lijst: Item[] = [];
    const uniek = new Set<string>();
    const voeg = (x: Item) => {
      if (!uniek.has(x.id)) {
        uniek.add(x.id);
        lijst.push(x);
      }
    };
    for (const a of hoofdApparaten(alle)) {
      if (cameraInstelling(a) || /^(switch|light)\..*_(?:crossfade|loudness|autoplay|ungroup|schermstatus)$/.test(a.id))
        continue;
      if (
        a.id.startsWith('sensor.garmin_connect_') ||
        (a.id.startsWith('switch.led_ble_') && alle.some((b) => b.id === 'ledpaneel.aan'))
      )
        continue;
      const groep = a.id.startsWith('ledpaneel.')
        ? 'Ledpaneel'
        : isTv(a)
          ? 'Televisies'
          : a.soort === 'light'
            ? 'Lampen'
            : a.bediening === 'start'
              ? 'Scènes'
              : a.bediening
                ? 'Apparaten'
                : 'Informatie';
      voeg({
        id: a.id,
        naam: a.naam,
        groep,
        plek: a.plek,
        apparaat: a,
        ...(!a.bediening ? { waarde: a.bereikbaar ? a.tekst : 'Offline' } : {}),
      });
    }
    for (const c of huis?.cameras ?? [])
      voeg({ id: c.id, naam: naamCamera(c.naam), groep: 'Camera’s', plek: c.kamer ?? undefined, camera: c });
    if (huis?.weer)
      voeg({
        id: 'atlas.weer',
        naam: 'Buiten',
        groep: 'Informatie',
        waarde: huis.weer.temperatuur == null ? '—' : huis.weer.temperatuur.toLocaleString('nl-NL') + ' °C',
        sub: huis.weer.omschrijving,
      });
    const lampen = alle.filter((a) => a.soort === 'light');
    voeg({
      id: 'atlas.licht',
      naam: 'Lampen aan',
      groep: 'Informatie',
      waarde: String(lampen.filter((a) => a.aan).length),
      sub: 'Van ' + lampen.length + ' lampen',
      max: lampen.length || 1,
    });
    if (huis?.bron === 'voorbeeld' && g && !g.gekoppeld)
      voeg({
        id: 'garmin.body_battery',
        naam: 'Body Battery',
        groep: 'Garmin',
        waarde: '74',
        max: 100,
        sub: 'Voorbeeld',
      });
    for (const m of g?.metingen ?? []) {
      const max =
        m.eenheid === '/ 100'
          ? 100
          : m.id === 'steps'
            ? (g?.metingen.find((x) => x.id === 'daily_step_goal')?.waarde ?? 10000)
            : undefined;
      const tijd = g?.laatst
        ? new Date(g.laatst).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
        : '';
      voeg({
        id: 'garmin.' + m.id,
        naam: m.naam,
        groep: 'Garmin',
        waarde: m.waarde == null ? '—' : m.waarde.toLocaleString('nl-NL') + (max ? '' : ' ' + m.eenheid),
        max,
        sub: m.waarde == null ? 'Geen meting' : g?.verouderd ? 'Verouderd · ' + tijd : 'Garmin · ' + tijd,
      });
    }
    return lijst;
  }
  function basis() {
    const eerste = (groep: string) => items.filter((i) => i.groep === groep);
    const temp = items.find(
      (i) => i.waarde?.includes('°C') && i.plek && !/processor|batter|cpu|disk|thermostaat.*doel|huid/i.test(i.naam),
    );
    const batterij = items.find((i) => i.id === 'garmin.body_battery' && i.waarde !== '—');
    const tvs = eerste('Televisies')
      .filter((x) => x.apparaat?.bereikbaar || /^media_player\.(?:tv_|beamer)/.test(x.id))
      .sort((a, b) => Number(!!b.apparaat?.bereikbaar) - Number(!!a.apparaat?.bereikbaar));
    const lampen = eerste('Lampen');
    const groep = [
      tvs[0],
      temp ?? items.find((i) => i.id === 'atlas.weer'),
      batterij ?? items.find((i) => i.id === 'atlas.licht'),
      ...lampen.slice(0, 2),
      ...eerste('Scènes').slice(0, 2),
      ...eerste('Camera’s'),
      ...tvs.slice(1),
      ...lampen.slice(2, 4),
    ];
    return groep.filter((i): i is Item => !!i).map(formaat);
  }
  function stelIn(id: string) {
    profielId = id;
    schrijfKeuze(id);
    bericht = '';
    concept = null;
    teken(true);
  }
  async function bewaar(nieuw: Bord, id: string) {
    if (opslaan) return;
    opslaan = true;
    try {
      bord = await api<Bord>('profielen', nieuw);
      stelIn(id);
    } finally {
      opslaan = false;
    }
  }
  function kiesProfiel() {
    const { venster, inhoud, voet, melding } = dialoog('Wie gebruikt Huis?');
    inhoud.append(el('p', 'hb-sub', 'Iedereen kiest een eigen indeling. Profielen delen dezelfde woning en toegang.'));
    const lijst = el('div', 'hb-lijst');
    for (const p of bord!.profielen) {
      const b = knop(
        '',
        () => {
          stelIn(p.id);
          venster.close();
        },
        'hb-keus',
      );
      b.append(
        el('span', 'hb-avatar', p.naam[0].toUpperCase()),
        el('strong', '', p.naam),
        el('small', 'hb-sub', p.id === profiel().id ? 'Gekozen' : 'Kiezen'),
      );
      lijst.append(b);
    }
    inhoud.append(lijst);
    const wijzig = (nieuw: boolean) => {
      const p = profiel();
      let naam = nieuw ? '' : p.naam;
      const input = invoer('text', naam, (s) => (naam = s.trim()));
      input.maxLength = 40;
      let bron = nieuw ? 'leeg' : 'eigen';
      inhoud.replaceChildren(veld('Profielnaam', input));
      if (nieuw)
        inhoud.append(
          veld(
            'Begin met',
            keuze(
              [
                ['leeg', 'Leeg dashboard'],
                ['basis', 'Voorgestelde indeling'],
                ['kopie', 'Kopie van ' + p.naam],
              ],
              bron,
              (v) => (bron = v),
            ),
          ),
        );
      voet.replaceChildren(
        knop('Annuleren', () => venster.close()),
        knop(
          'Opslaan',
          async () => {
            if (!naam) {
              melding.textContent = 'Vul een profielnaam in.';
              return;
            }
            const copy = structuredClone(bord!);
            const id = nieuw ? 'p' + Date.now().toString(36) : p.id;
            if (nieuw)
              copy.profielen.push({
                id,
                naam,
                tegels: bron === 'leeg' ? [] : bron === 'basis' ? null : structuredClone(p.tegels ?? basis()),
              });
            else copy.profielen.find((q) => q.id === id)!.naam = naam;
            try {
              await bewaar(copy, id);
              venster.close();
            } catch (e) {
              melding.textContent = fout(e);
            }
          },
          'hb-primair',
        ),
      );
      input.focus();
    };
    if (bord!.profielen.length > 1)
      voet.append(
        knop(
          'Verwijder profiel',
          () => {
            const p = profiel();
            inhoud.replaceChildren(
              el(
                'p',
                '',
                'Het profiel ' +
                  p.naam +
                  ' en de bijbehorende indeling verdwijnen op alle apparaten. Scènes en automatiseringen blijven bestaan.',
              ),
            );
            voet.replaceChildren(
              knop('Annuleren', () => venster.close()),
              knop(
                'Ja, verwijder ' + p.naam,
                async () => {
                  const copy = structuredClone(bord!);
                  copy.profielen = copy.profielen.filter((q) => q.id !== p.id);
                  try {
                    await bewaar(copy, copy.profielen[0].id);
                    venster.close();
                  } catch (e) {
                    melding.textContent = fout(e);
                  }
                },
                'hb-weg',
              ),
            );
          },
          'hb-weg',
        ),
      );
    voet.append(
      knop('Naam wijzigen', () => wijzig(false)),
      knop('Nieuw profiel', () => wijzig(true), 'hb-primair'),
    );
  }

  function toevoegen(soort = '') {
    const { venster, inhoud, voet, melding } = dialoog('Tegels toevoegen');
    const lijst = el('div', 'hb-lijst');
    let zoek = '',
      groep = soort;
    const selectie = new Set(concept!.map((t) => canoniek(t.id)));
    const toevoegingen = new Set<string>();
    const klaar = knop(
      'Klaar',
      () => {
        if (!concept) return;
        if (concept.length + toevoegingen.size > 80) {
          melding.textContent = 'Er passen maximaal 80 tegels op een bord.';
          return;
        }
        concept.push(
          ...[...toevoegingen].flatMap((id) => {
            const item = items.find((i) => i.id === id);
            return item ? [formaat(item)] : [];
          }),
        );
        venster.close();
        teken(true);
      },
      'hb-primair',
    );
    function vul() {
      const opties = items.filter(
        (i) => (!groep || groep === i.groep) && [i.naam, i.plek, i.id, i.groep].join(' ').toLowerCase().includes(zoek),
      );
      lijst.replaceChildren();
      for (const i of opties) {
        const b = knop(
          '',
          () => {
            if (selectie.has(i.id)) return;
            if (toevoegingen.has(i.id)) toevoegingen.delete(i.id);
            else toevoegingen.add(i.id);
            tekenKeuze();
            klaar.textContent = toevoegingen.size ? 'Toevoegen (' + toevoegingen.size + ')' : 'Klaar';
          },
          'hb-keus',
        );
        const naam = el('span'),
          vink = el('span', 'hb-vink');
        naam.append(
          el('strong', '', i.naam),
          el('small', 'hb-sub', [i.plek || i.groep, i.waarde ?? i.apparaat?.tekst].filter(Boolean).join(' · ')),
        );
        b.disabled = selectie.has(i.id);
        function tekenKeuze() {
          const gekozen = b.disabled || toevoegingen.has(i.id);
          b.setAttribute('aria-pressed', String(gekozen));
          vink.textContent = gekozen ? '✓' : '+';
        }
        tekenKeuze();
        b.append(naam, vink);
        lijst.append(b);
      }
      if (!opties.length) lijst.append(el('p', 'hb-sub', 'Geen tegels gevonden.'));
    }
    const input = invoer('search', '', (v) => {
      zoek = v.trim().toLowerCase();
      vul();
    });
    input.placeholder = 'Zoek een apparaat, ruimte of meting';
    input.setAttribute('aria-label', 'Zoek tegels');
    const filter = keuze(
      [['', 'Alle soorten'], ...[...new Set(items.map((i) => i.groep))].sort().map((g): [string, string] => [g, g])],
      groep,
      (v) => {
        groep = v;
        vul();
      },
    );
    filter.setAttribute('aria-label', 'Soort tegel');
    const zoekbalk = el('div', 'hb-zoek');
    zoekbalk.append(input, filter);
    inhoud.append(zoekbalk, lijst);
    vul();
    voet.append(klaar);
    melding.textContent = 'De indeling geldt zodra je op Opslaan tikt.';
  }

  function pasAan(index: number) {
    const t = structuredClone(concept![index]),
      item = vind(t);
    const { inhoud, voet, venster } = dialoog('Tegel aanpassen');
    const naam = invoer('text', t.titel ?? '', (v) => {
      t.titel = v.trim() || undefined;
    });
    naam.maxLength = 40;
    naam.placeholder = item?.naam ?? t.id;
    inhoud.append(veld('Titel', naam));
    if (!vasteMaat(t, item?.apparaat)) inhoud.append(
      veld(
        'Formaat',
        keuze(
          [
            ['klein', 'Klein'],
            ['breed', 'Breed'],
            ['vol', 'Hele rij'],
          ],
          t.maat,
          (s) => (t.maat = s as HuisTegel['maat']),
        ),
      ),
    );
    const kleuren = el('div', 'hb-acties');
    const eigen = invoer('color', t.kleur ?? PAL[0], (v) => {
      t.kleur = v;
      markeer();
    });
    eigen.setAttribute('aria-label', 'Eigen accentkleur');
    const markeer = () =>
      kleuren
        .querySelectorAll('button')
        .forEach((b, i) => b.setAttribute('aria-pressed', String((t.kleur ?? '') === (PAL[i] ?? ''))));
    for (const [i, k] of PAL.entries()) {
      const b = knop(
        '',
        () => {
          t.kleur = k;
          eigen.value = k;
          markeer();
        },
        'hb-staal',
      );
      b.style.setProperty('--kleur', k);
      b.setAttribute('aria-label', ['Mint', 'Blauw', 'Amber', 'Lila', 'Roze', 'Limoen'][i]);
      kleuren.append(b);
    }
    kleuren.append(
      knop('Automatisch', () => {
        delete t.kleur;
        markeer();
      }),
      eigen,
    );
    markeer();
    inhoud.append(el('h3', '', 'Accentkleur'), kleuren);
    if (item?.waarde != null) {
      const max = invoer('number', t.max ?? item.max ?? 100, (v) => (t.max = Number(v)));
      max.min = '1';
      max.max = '1000000000';
      const bovengrens = veld('Maximum van de meter', max);
      const toon = () => (bovengrens.hidden = t.vorm !== 'meter');
      inhoud.append(
        veld(
          'Weergave',
          keuze(
            [
              ['standaard', 'Automatisch'],
              ['waarde', 'Alleen waarde'],
              ['meter', 'Waarde met meter'],
            ],
            t.vorm ?? 'standaard',
            (v) => {
              t.vorm = v as HuisTegel['vorm'];
              toon();
            },
          ),
        ),
        bovengrens,
      );
      toon();
    }
    if (item?.apparaat && isTv(item.apparaat)) {
      const apps = el('div', 'hb-acties');
      const set = new Set(t.apps ?? basisApps);
      for (const id of Object.keys(APPS) as (keyof typeof APPS)[]) {
        const b = knop(APPS[id], () => {
          if (set.has(id)) set.delete(id);
          else set.add(id);
          t.apps = [...set];
          b.setAttribute('aria-pressed', String(set.has(id)));
        });
        b.setAttribute('aria-pressed', String(set.has(id)));
        apps.append(b);
      }
      inhoud.append(
        el('h3', '', 'Apps op de afstandsbediening'),
        apps,
        el(
          'small',
          'hb-sub',
          'Haardvideo speelt een video via YouTube. Haard-app opent de losse app Open Haard op de tv. Alleen beschikbaar met een Android TV-afstandsbediening.',
        ),
      );
    }
    voet.append(
      knop(
        'Van bord halen',
        () => {
          concept!.splice(index, 1);
          venster.close();
          teken(true);
        },
        'hb-weg',
      ),
      knop(
        'Toepassen',
        () => {
          if (!t.max || t.vorm !== 'meter') delete t.max;
          concept![index] = t;
          venster.close();
          teken(true);
        },
        'hb-primair',
      ),
    );
  }

  function verplaats(van: number, naar: number) {
    if (!concept || naar < 0 || naar >= concept.length || van === naar) return;
    concept.splice(naar, 0, ...concept.splice(van, 1));
    teken(true);
    root.querySelector<HTMLElement>('[data-pos="' + naar + '"] .hb-greep')?.focus({ preventScroll: true });
  }
  function knoppen(vak: HTMLElement, index: number) {
    const rij = el('div', 'hb-verschuif');
    const greep = knop('⠿', () => {}, 'hb-greep');
    greep.setAttribute('aria-label', 'Versleep tegel of gebruik de pijltjestoetsen');
    greep.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      verplaats(index, index + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1));
    };
    let naar = index;
    greep.onpointerdown = (e) => {
      if (e.button !== 0) return;
      greep.setPointerCapture(e.pointerId);
      vak.classList.add('hb-sleep');
    };
    greep.onpointermove = (e) => {
      if (!greep.hasPointerCapture(e.pointerId)) return;
      const doel = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pos]');
      if (doel && root.contains(doel)) {
        root.querySelector('.hb-doel')?.classList.remove('hb-doel');
        doel.classList.add('hb-doel');
        naar = Number(doel.dataset.pos);
      }
      if (e.clientY < 65 || e.clientY > innerHeight - 65) window.scrollBy(0, e.clientY < 65 ? -18 : 18);
    };
    greep.onpointerup = () => {
      vak.classList.remove('hb-sleep');
      root.querySelector('.hb-doel')?.classList.remove('hb-doel');
      verplaats(index, naar);
    };
    greep.onpointercancel = () => {
      naar = index;
      teken(true);
    };
    const links = knop('←', () => verplaats(index, index - 1)),
      rechts = knop('→', () => verplaats(index, index + 1));
    links.setAttribute('aria-label', 'Eerder');
    rechts.setAttribute('aria-label', 'Later');
    links.disabled = index === 0;
    rechts.disabled = index === concept!.length - 1;
    rij.append(
      greep,
      links,
      rechts,
      toets('Tegel aanpassen', 'bewerk', () => pasAan(index)),
    );
    vak.append(rij);
  }

  function kaart(t: HuisTegel, index: number) {
    const item = vind(t),
      a = item?.apparaat;
    const vak = el('article', 'hb-kaart');
    const naam = t.titel || item?.naam || t.id;
    vak.setAttribute('aria-label', naam);
    vak.dataset.maat = vasteMaat(t, a) ? 'klein' : t.maat;
    vak.dataset.pos = String(index);
    const body = el('div', 'hb-body');
    body.inert = !!concept;
    vak.append(body);
    if (concept) knoppen(vak, index);
    const sensor = item?.waarde != null;
    const temp = !!item?.waarde?.includes('°C');
    const cijfer = getal(item?.waarde ?? '');
    const accent =
      t.kleur ??
      (item?.groep === 'Garmin'
        ? PAL[0]
        : temp
          ? cijfer >= 24
            ? PAL[2]
            : cijfer < 18
              ? PAL[1]
              : PAL[0]
          : a?.soort === 'light'
            ? PAL[2]
            : a?.bediening === 'start'
              ? PAL[3]
              : a?.media
                ? PAL[1]
                : PAL[0]);
    vak.style.setProperty('--accent', accent);
    if (!item) {
      body.append(el('strong', '', naam), el('span', 'hb-sub', 'Niet beschikbaar'));
      return vak;
    }
    if (a && isTv(a)) {
      vak.classList.add('hb-glas');
      body.append(tvTegel(a, t, alle));
    } else if (a?.id === 'ledpaneel.aan') {
      vak.classList.add('hb-glas');
      body.append(o.ledKaart());
    } else if (item.camera) {
      vak.classList.add('hb-camera');
      const beeld = el('img');
      beeld.alt = '';
      beeld.loading = 'lazy';
      beeld.src = '/api/camera/' + encodeURIComponent(t.id) + '?t=' + Math.floor(Date.now() / 15000);
      const open = knop('', () => o.camera(t.id), 'hb-cam');
      const status = el('small', '', item.plek || 'Momentopname');
      beeld.onerror = () => {
        beeld.hidden = true;
        status.textContent = 'Beeld niet beschikbaar';
      };
      open.append(beeld, symbool('camera'), el('strong', '', naam), status);
      body.append(open);
    } else if (sensor) {
      const kop = el('div', 'hb-naam');
      kop.append(symbool(temp ? 'temperatuur' : item.groep === 'Garmin' ? 'hart' : 'info'), el('span', '', naam));
      const waarde = el('strong', 'hb-waarde', item.waarde);
      if ((item.waarde?.length ?? 0) > 10) waarde.classList.add('hb-lang');
      body.append(kop, waarde);
      if (Number.isFinite(cijfer) && (t.vorm === 'meter' || (item.max && t.vorm !== 'waarde'))) {
        const meter = el('progress');
        meter.value = 0;
        meter.max = t.max ?? item.max ?? 100;
        meter.value = cijfer;
        meter.setAttribute('aria-label', naam);
        body.append(meter);
      }
      body.append(el('small', 'hb-sub', item.sub || item.plek || item.groep));
    } else if (a && a.bediening) {
      // Lampen, scènes en schakelaars: dezelfde Glas-tegel als op Ruimtes. Tik = aan/uit, vegen = dimmen,
      // lang drukken of rechtsklik = details.
      vak.classList.add('hb-glas');
      const tegel = maakTegel(a, {
        plek: item.plek,
        bezig: o.bezig.has(a.id),
        gestart: o.gestart.has(a.id),
        schakel: () => void o.schakel(a),
        dim: a.soort === 'light' ? (n, sinds) => void o.dim(a, n, sinds) : undefined,
        details: () => o.details(a),
      });
      if (t.titel) tegel.querySelector('.g-tegel-naam')!.textContent = t.titel;
      body.append(tegel);
    } else if (a) {
      const boven = el('div', 'hb-rij');
      const actie = knop('', () => void o.schakel(a), 'hb-hoofd');
      actie.disabled = !a.bereikbaar || o.bezig.has(a.id) || o.gestart.has(a.id);
      actie.setAttribute(
        'aria-label',
        naam + (a.bediening === 'start' ? ' starten' : a.aan ? ' uitzetten' : ' aanzetten'),
      );
      if (a.bediening === 'schakel') actie.setAttribute('aria-pressed', String(a.aan));
      const detail = knop('···', () => o.details(a), 'hb-rond');
      detail.setAttribute('aria-label', 'Details van ' + naam);
      boven.append(icoon(icoonVoor(a), 25), detail);
      const sub = !a.bereikbaar
        ? 'Offline'
        : o.bezig.has(a.id)
          ? 'Bezig…'
          : o.gestart.has(a.id)
            ? 'Gestart'
            : a.bediening === 'start'
              ? a.soort === 'script'
                ? 'Start script'
                : 'Start scène'
              : a.aan
                ? a.lamp?.helderheid != null
                  ? a.lamp.helderheid + '%'
                  : 'Aan'
                : 'Uit';
      actie.append(el('strong', '', naam), el('small', 'hb-sub', [item.plek, sub].filter(Boolean).join(' · ')));
      body.append(boven, actie);
      vak.classList.add('hb-apparaat');
      vak.dataset.aan = String(!!a.aan);
      if (a.lamp?.dimbaar) {
        const dimmer = invoer('range', a.aan ? (a.lamp.helderheid ?? 100) : 0, (v) => {
          actie.querySelector('small')!.textContent = v + '%';
        });
        dimmer.min = '0';
        dimmer.max = '100';
        dimmer.disabled = !a.bereikbaar || o.bezig.has(a.id);
        dimmer.setAttribute('aria-label', 'Helderheid ' + naam);
        dimmer.onchange = () => void o.dim(a, Number(dimmer.value));
        body.append(dimmer);
      }
    }
    return vak;
  }

  function teken(force = false) {
    if (
      !bord ||
      (!force &&
        (concept ||
          aanraken ||
          dimtNu() ||
          root.hidden ||
          (root.contains(document.activeElement) && document.activeElement?.matches('select:focus'))))
    )
      return;
    items = catalogus();
    const p = profiel();
    neemVastgezetOver(p);
    const tegels = concept ?? p.tegels ?? basis();
    const sig = JSON.stringify([
      p.id,
      p.naam,
      tegels,
      tegels.map((t) => [vind(t), o.bezig.has(t.id), o.gestart.has(t.id)]),
      remotes,
      alle.filter(isTv),
      tegels.some(t => t.id === 'ledpaneel.aan') ? o.ledStand() : null,
      o.storing(),
      o.huis()?.bron,
      tegels.some((t) => vind(t)?.camera) ? Math.floor(Date.now() / 15000) : 0,
    ]);
    if (!force && sig === sleutel) return;
    sleutel = sig;
    const kop = el('div', 'hb-rij hb-balk');
    const gebruiker = knop('', kiesProfiel, 'hb-profiel');
    gebruiker.setAttribute('aria-label', 'Profiel kiezen, nu ' + p.naam);
    gebruiker.append(
      el('span', 'hb-avatar', p.naam[0].toUpperCase()),
      el('strong', '', p.naam),
      el('span', 'hb-sub', '⌄'),
    );
    const acties = el('div', 'hb-acties');
    const begin = () => {
      concept = structuredClone(tegels);
      bericht = '';
      teken(true);
    };
    if (concept) {
      kop.append(el('strong', '', 'Bewerk ' + p.naam));
      acties.append(
        knop('Annuleren', () => {
          concept = null;
          bericht = '';
          teken(true);
        }),
        knop('+ Tegels', () => toevoegen()),
        knop(
          'Opslaan',
          async () => {
            const copy = structuredClone(bord!);
            copy.profielen.find((q) => q.id === p.id)!.tegels = concept;
            try {
              await bewaar(copy, p.id);
            } catch (e) {
              bericht = fout(e);
              teken(true);
            }
          },
          'hb-primair',
        ),
      );
    } else {
      kop.append(gebruiker);
      const bewerk = knop('Bewerk', begin);
      bewerk.prepend(symbool('bewerk'));
      acties.append(
        bewerk,
        knop(
          '+ Tegels',
          () => {
            begin();
            toevoegen();
          },
          'hb-primair',
        ),
      );
    }
    kop.append(acties);
    const raster = el('div', 'hb-raster');
    const focus = document.activeElement;
    const positie = focus?.closest<HTMLElement>('[data-pos]')?.dataset.pos;
    const label = focus?.getAttribute('aria-label');
    const meld = el('div', 'hb-sub hb-uitleg');
    meld.textContent =
      bericht ||
      (o.storing()
        ? 'Home Assistant niet bereikbaar. Dit is de laatste stand.'
        : concept
          ? 'Versleep de tegels of gebruik de pijlen. Met het potlood pas je de tegel aan.'
          : o.huis()?.bron === 'voorbeeld'
            ? 'Voorbeeldhuis · geen bediening van echte apparaten.'
            : '');
    root.replaceChildren(kop, meld, raster);
    if (!tegels.length) {
      const leeg = el('section', 'hb-leeg');
      leeg.append(
        el('h2', '', 'Je eerste tegel'),
        el('p', 'hb-sub', 'Kies een apparaat, camera, scène of meting.'),
        knop(
          'Tegels kiezen',
          () => {
            if (!concept) begin();
            toevoegen();
          },
          'hb-primair',
        ),
      );
      raster.append(leeg);
    } else raster.append(...tegels.map(kaart));
    if (!concept) {
      const regel = knop('Scènes en automatiseringen', o.regels, 'hb-regellink');
      regel.prepend(symbool('regel'));
      root.append(regel);
    }
    if (positie && label)
      Array.from(raster.querySelectorAll<HTMLElement>('[data-pos="' + positie + '"] [aria-label]'))
        .find((e) => e.getAttribute('aria-label') === label)
        ?.focus({ preventScroll: true });
  }
  /** Eenmalig: de oude Vastgezet-tegels worden de indeling van een profiel dat nog geen eigen keuze heeft. */
  function neemVastgezetOver(p: ReturnType<typeof profiel>) {
    if (p.tegels != null || concept || opslaan || overgezet.has(p.id) || !alle.length) return;
    const ids = [...new Set(o.favorieten())].filter(
      (id) => !cameraInstelling(alle.find((a) => a.id === id) ?? { id, naam: '' }),
    );
    if (!ids.length) return;
    overgezet.add(p.id);
    const copy = structuredClone(bord!);
    copy.profielen.find((q) => q.id === p.id)!.tegels = ids.map((id) => {
      const item = items.find((i) => i.id === id);
      return item ? formaat(item) : { id, maat: 'klein' };
    });
    void bewaar(copy, p.id).catch(() => overgezet.delete(p.id));
  }
  /** Vastzetten vanuit details of Apparaten: een tegel in het gekozen profiel op Vandaag. */
  async function zetVast(id: string, aan: boolean) {
    if (!bord) await laad();
    if (!bord || concept) return;
    const p = profiel();
    items = catalogus();
    id = canoniek(id);
    const huidig = p.tegels ?? basis();
    const nieuw = aan
      ? huidig.some((t) => canoniek(t.id) === id)
        ? huidig
        : [
            ...huidig,
            (() => {
              const item = items.find((i) => i.id === id);
              return item ? formaat(item) : { id, maat: 'klein' as const };
            })(),
          ]
      : huidig.filter((t) => canoniek(t.id) !== id);
    const copy = structuredClone(bord);
    copy.profielen.find((q) => q.id === p.id)!.tegels = nieuw;
    await bewaar(copy, p.id);
  }
  root.addEventListener('pointerdown', () => (aanraken = true));
  window.addEventListener('pointerup', () => (aanraken = false));
  window.addEventListener('pointercancel', () => (aanraken = false));
  async function laad() {
    if (bezig || concept || opslaan) return;
    // Bij het opstarten vragen pasToe en de instellingen dit vlak na elkaar; één keer is genoeg.
    if (bord && Date.now() - profielVerversing < 3000) return;
    profielVerversing = Date.now();
    bezig = true;
    // Kwam deze poging van "Opnieuw proberen", dan blijft de focus op het bord.
    const vanHier = !bord && root.contains(document.activeElement);
    if (!bord) root.replaceChildren(el('p', 'hb-sub', 'Profielen ophalen…'));
    try {
      const data = await api<Bord>('profielen');
      if (!concept && !opslaan && !document.querySelector('.hb-venster[open]') && (!bord || bord.versie <= data.versie))
        bord = data;
      teken();
    } catch (e) {
      if (!bord) root.replaceChildren(el('p', 'hb-melding', fout(e)), knop('Opnieuw proberen', laad));
    } finally {
      bezig = false;
      if (vanHier && document.activeElement === document.body) root.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    }
  }
  async function afstand() {
    if (Date.now() - laatste < 20000) return;
    laatste = Date.now();
    try {
      const r = await fetch('/api/tv-remotes', { redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (r.ok) remotes = await r.json();
      else remotes = [];
    } catch {
      remotes = [];
    }
    teken();
    o.kamerUpdate();
  }
  let scherm: ReturnType<typeof import('./huistv').openTvScherm> | undefined;
  function tvTegel(a: Ding, t: HuisTegel, lijst: Ding[]) {
    return maakTvTegel(a, t, lijst, remotes, () => openNaLaden('Tv-bediening', () => import('./huistv'), ({ openTvScherm }) => {
      scherm = openTvScherm(a, t, o.apparaten, () => remotes, o.openTv, o.ververs, () => o.details(a));
      scherm.venster.addEventListener('close', () => { scherm = undefined; }, { once: true });
    }));
  }
  function kamerTv(a: Ding) {
    const lijst = o.apparaten();
    const instellingen = bord && profiel().tegels?.find((t) => lijst.some((b) => b.id === t.id && bijElkaar(a, b)));
    return tvTegel(a, instellingen || { id: a.id, maat: 'klein' }, lijst);
  }
  return {
    kamerTv,
    kiesLedtegel() {
      if (!bord || opslaan) return;
      items = catalogus();
      concept ??= structuredClone(profiel().tegels ?? basis());
      teken(true);
      toevoegen('Ledpaneel');
    },
    werkTvBij: () => scherm?.werkBij(),
    haalAfstand: () => void afstand(),
    tvSleutel: () => [remotes, bord?.versie, profielId],
    vast: (id: string) =>
      !!bord && (profiel().tegels ?? (items.length ? basis() : [])).some((t) => canoniek(t.id) === canoniek(id)),
    zetVast,
    laad: () => {
      void afstand();
      return laad();
    },
    teken: () => {
      if (Date.now() - profielVerversing > 30000 && !document.querySelector('.hb-venster[open]')) void laad();
      void afstand();
      teken();
    },
  };
}
