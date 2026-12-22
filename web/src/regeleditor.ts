import type { Regel, RegelKop, Stap, Start, Eis } from '../../server/src/huisregels';
import { api, cameraInstelling, dialoog, el, fout, invoer, keuze, knop, symbool, veld, type Ding } from './huis-ui';
import { post } from './melding';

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
  ['single', 'Eén keer tegelijk'],
  ['restart', 'Opnieuw starten'],
  ['queued', 'In de wachtrij'],
  ['parallel', 'Tegelijk uitvoeren'],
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
function statusVeld(naam: string, huidig: string, fn: (v: string) => void, leeg = false) {
  const opties: [string, string][] = leeg ? [['', 'Elke stand'], ...standen] : [...standen];
  const anders = '__eigen__';
  const eigen = !opties.some(([s]) => s === huidig);
  const groep = el('div', 'hb-delen');
  const waarde = invoer('text', eigen ? huidig : '', fn);
  waarde.maxLength = 80;
  waarde.placeholder = 'Status in Home Assistant';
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
const labels: Record<Deel, string> = { start: 'Wanneer', eisen: 'Alleen als', dan: 'Dan', anders: 'Anders' };
function nieuw(soort: Regel['soort']): Regel {
  return {
    soort,
    naam: '',
    start: soort === 'scene' ? [] : [{ soort: 'time', om: '20:00' }],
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
  const link = el('a', 'hb-link', 'Open in Home Assistant ↗');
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

export function maakRegels(root: HTMLElement, apparatenVan: () => Ding[], ververs: () => void) {
  let groep: Groep = { voorbeeld: false, regels: [] };
  let zoek = '',
    filter = 'alle',
    stempel = 0;
  async function laad() {
    const ronde = ++stempel;
    if (!groep.regels.length) root.replaceChildren(el('p', 'hb-sub', 'Scènes en automatiseringen ophalen…'));
    try {
      const data = await api<Groep>('regels');
      if (ronde !== stempel) return;
      groep = data;
      overzicht();
    } catch (e) {
      root.replaceChildren(el('p', 'hb-melding', fout(e)), knop('Opnieuw', laad));
    }
  }
  function overzicht(melding = '') {
    const balk = el('div', 'hb-rij hb-balk');
    const acties = el('div', 'hb-acties');
    acties.append(
      knop('+ Scène', () => bewerk(nieuw('scene'))),
      knop('+ Automatisering', () => bewerk(nieuw('automation')), 'hb-primair'),
    );
    balk.append(el('h2', '', 'Scènes en automatiseringen'), acties);
    const zoekbalk = el('div', 'hb-zoek');
    const zoeken = invoer('search', zoek, (s) => {
      zoek = s;
      toon();
    });
    zoeken.placeholder = 'Zoek op naam';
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
          toon();
        },
      ),
    );
    zoekbalk.querySelector('select')!.setAttribute('aria-label', 'Filter regels');
    const inhoud = el('div', 'hb-regellijst');
    const status = el(
      'p',
      'hb-sub',
      melding ||
        (groep.voorbeeld
          ? 'Voorbeeldhuis · wijzigingen blijven in de demo.'
          : 'Wijzigingen gelden voor de hele woning.'),
    );
    status.setAttribute('role', 'status');
    function toon() {
      inhoud.replaceChildren();
      for (const type of ['scene', 'automation']) {
        const scene = type === 'scene';
        const regels = groep.regels
          .filter(
            (x) =>
              x.id.startsWith(type + '.') &&
              (filter === 'alle' || filter === type || (filter === 'uit' && !scene && !x.actief)) &&
              (x.naam + ' ' + x.id).toLowerCase().includes(zoek.trim().toLowerCase()),
          )
          .sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
        if (!regels.length) continue;
        inhoud.append(el('h3', '', (scene ? 'Scènes' : 'Automatiseringen') + ' · ' + regels.length));
        for (const k of regels) {
          const rij = el('div', 'hb-regel');
          const info = el('div');
          info.append(
            el('strong', '', k.naam),
            el(
              'small',
              'hb-sub',
              scene
                ? 'Scène'
                : (k.actief ? 'Actief' : 'Uitgeschakeld') +
                    (k.laatst
                      ? ' · Laatst ' +
                        new Date(k.laatst).toLocaleString('nl-NL', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''),
            ),
          );
          const edit = knop('Bewerk', async () => {
            edit.disabled = true;
            try {
              const data = await api<{ regel: Regel; versie: string; vast?: string[] }>(pad(k.id));
              bewerk(data.regel, k, data.versie, data.vast);
            } catch (e) {
              const d = dialoog(k.naam);
              d.inhoud.append(el('p', '', fout(e)));
              if (!groep.voorbeeld) d.voet.append(origineel(k));
            } finally {
              edit.disabled = false;
            }
          });
          edit.setAttribute('aria-label', 'Bewerk ' + k.naam);
          const aan = knop(scene ? 'Start' : k.actief ? 'Aan' : 'Uit', async () => {
            if (scene) {
              const d = dialoog(k.naam + ' starten?');
              d.inhoud.append(
                el(
                  'p',
                  'hb-sub',
                  groep.voorbeeld
                    ? 'In dit voorbeeld verandert er thuis niets.'
                    : 'De apparaten gaan naar de opgeslagen stand.',
                ),
              );
              d.voet.append(
                knop('Annuleren', () => d.venster.close()),
                knop(
                  'Start scène',
                  async () => {
                    try {
                      if (!groep.voorbeeld) await post('/api/scene/' + encodeURIComponent(k.id));
                      status.textContent = k.naam + (groep.voorbeeld ? ' · voorbeeld' : ' gestart');
                      d.venster.close();
                      ververs();
                    } catch (e) {
                      d.melding.textContent = fout(e);
                    }
                  },
                  'hb-primair',
                ),
              );
              return;
            }
            aan.disabled = true;
            try {
              await api(pad(k.id) + '/actief', { actief: !k.actief });
              k.actief = !k.actief;
              toon();
              status.textContent = k.naam + (k.actief ? ' ingeschakeld' : ' uitgeschakeld');
            } catch (e) {
              status.textContent = fout(e);
            } finally {
              aan.disabled = false;
            }
          });
          if (!scene) {
            aan.setAttribute('aria-pressed', String(k.actief));
            aan.setAttribute('aria-label', k.naam + ' actief');
          } else aan.setAttribute('aria-label', 'Start ' + k.naam);
          rij.append(symbool(scene ? 'speel' : 'regel'), info, aan, edit);
          inhoud.append(rij);
        }
      }
      if (!inhoud.childElementCount) inhoud.append(el('p', 'hb-sub', 'Geen regels gevonden.'));
    }
    root.replaceChildren(balk, status, zoekbalk, inhoud);
    toon();
  }

  function bewerk(regel: Regel, kop?: RegelKop, versie?: string, vast: string[] = []) {
    const scene = regel.soort === 'scene';
    const apparaten = apparatenVan().filter((a) => !cameraInstelling(a) && !vast.includes(a.id));
    const lijst = (soort: Rij['soort']): [string, string][] => {
      if (soort === 'scene') return groep.regels.filter((x) => x.id.startsWith('scene.')).map((x) => [x.id, x.naam]);
      return apparaten
        .filter((a) =>
          soort === 'apparaat'
            ? schakelbaar.test(a.id)
            : soort === 'volume'
              ? a.media?.kan.volume
              : soort === 'numeric_state'
                ? a.soort === 'sensor'
                : !['scene', 'script'].includes(a.soort),
        )
        .map((a): [string, string] => [a.id, [a.plek, a.naam].filter(Boolean).join(' · ')])
        .sort((a, b) => a[1].localeCompare(b[1], 'nl'));
    };
    const types = (deel: Deel): Rij['soort'][] =>
      scene
        ? ['apparaat']
        : deel === 'start' || deel === 'eisen'
          ? ['time', 'sun', 'state', 'numeric_state']
          : ['apparaat', 'scene', 'volume', 'wacht'];
    function eerste(t: Rij['soort'], deel: Deel): Rij {
      const id = lijst(t)[0]?.[0] ?? '';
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
          return { soort: t, id, boven: 20 };
        case 'time':
          return deel === 'start' ? { soort: t, om: '20:00' } : { soort: t, na: '18:00', voor: '23:00' };
        case 'sun':
          return deel === 'start'
            ? { soort: t, moment: 'sunset', minuten: 0 }
            : { soort: t, richting: 'after', moment: 'sunset' };
      }
    }
    const titel = (scene ? 'Scène' : 'Automatisering') + (kop ? ' bewerken' : ' maken');
    const { inhoud, venster, voet, melding } = dialoog(titel, true);
    const veldNaam = invoer('text', regel.naam, (v) => (regel.naam = v.trim()));
    veldNaam.maxLength = 90;
    veldNaam.placeholder = scene ? 'Bijvoorbeeld Filmavond' : 'Bijvoorbeeld Avondlicht';
    const delen = el('div', 'hb-delen');
    const naamVan = (id: string) =>
      apparaten.find((a) => a.id === id)?.naam ?? groep.regels.find((x) => x.id === id)?.naam ?? id;
    const actieTitel = (x: Rij) => {
      const naam = 'id' in x ? naamVan(x.id) : '';
      switch (x.soort) {
        case 'time':
          return 'om' in x
            ? 'Om ' + x.om
            : [
                x.na ? 'na ' + x.na : '',
                x.voor ? 'vóór ' + x.voor : '',
                x.dagen?.map((d) => dagNamen[dagen.indexOf(d)]).join(' '),
              ]
                .filter(Boolean)
                .join(' ');
        case 'sun':
          return [
            'richting' in x ? (x.richting === 'before' ? 'Vóór' : 'Na') : '',
            x.moment === 'sunset' ? 'zonsondergang' : 'zonsopkomst',
            'minuten' in x && x.minuten ? (x.minuten > 0 ? '+' : '') + x.minuten + ' min' : '',
          ]
            .filter(Boolean)
            .join(' ');
        case 'state':
          return (
            naam +
            ' ' +
            ('van' in x && x.van ? standNaam(x.van) + ' → ' : '') +
            standNaam(x.waarde) +
            (x.seconden ? ' gedurende ' + x.seconden + ' s' : '')
          );
        case 'numeric_state':
          return [naam, x.boven != null ? 'boven ' + x.boven : '', x.onder != null ? 'onder ' + x.onder : '']
            .filter(Boolean)
            .join(' ');
        case 'wacht':
          return 'Wacht ' + x.seconden + ' s';
        case 'scene':
          return 'Start ' + naam;
        case 'volume':
          return naam + ' volume ' + x.volume + '%';
        case 'apparaat':
          return [naam, x.aan ? 'aan' : 'uit', x.licht ? x.licht + '%' : '', x.kleur, x.kelvin ? x.kelvin + ' K' : '']
            .filter(Boolean)
            .join(' · ');
      }
    };
    function rij(x: Rij, deel: Deel, index: number) {
      const reeks: Rij[] = regel[deel];
      const vak = el('div', 'hb-stap');
      const velden = el('div', 'hb-velden');
      if (!scene)
        velden.append(
          veld(
            'Soort',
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
          veld(
            x.soort === 'scene' ? 'Scène' : 'Apparaat',
            keuze(opties, x.id, (id) => {
              x.id = id;
              if (x.soort === 'apparaat') {
                delete x.licht;
                delete x.kelvin;
                delete x.kleur;
              }
              bouw();
            }),
          ),
        );
        if (!opties.length) velden.append(el('small', 'hb-sub', 'Geen passende apparaten gevonden.'));
      }
      if (x.soort === 'time') {
        if ('om' in x)
          velden.append(
            veld(
              'Tijdstip',
              invoer('time', x.om, (v) => (x.om = v)),
            ),
          );
        else {
          velden.append(
            veld(
              'Na',
              invoer('time', x.na ?? '', (v) => (x.na = v || undefined)),
            ),
            veld(
              'Vóór',
              invoer('time', x.voor ?? '', (v) => (x.voor = v || undefined)),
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
          velden.append(cijfer('Minuten eerder (−) of later', x.minuten, (v) => (x.minuten = v ?? 0), -720, 720));
      }
      if (x.soort === 'state') {
        if (deel === 'start') {
          const start = x as Extract<Start, { soort: 'state' }>;
          velden.append(statusVeld('Van', start.van ?? '', (v) => (start.van = v || undefined), true));
        }
        velden.append(
          statusVeld(deel === 'start' ? 'Naar' : 'Status', x.waarde, (v) => (x.waarde = v)),
          cijfer('Minimaal seconden', x.seconden ?? 0, (v) => (x.seconden = v || undefined), 0, 86400),
        );
      }
      if (x.soort === 'numeric_state')
        velden.append(
          cijfer('Boven', x.boven, (v) => (x.boven = v)),
          cijfer('Onder', x.onder, (v) => (x.onder = v)),
        );
      if (x.soort === 'wacht') velden.append(cijfer('Seconden', x.seconden, (v) => (x.seconden = v ?? 0), 1, 86400));
      if (x.soort === 'volume') velden.append(cijfer('Volume (%)', x.volume, (v) => (x.volume = v ?? 0), 0, 100));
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
          const kleuren: [string, string][] = [['geen', 'Ongewijzigd']];
          if (lamp?.kleurtemp || x.kelvin) kleuren.push(['wit', 'Wittint']);
          if (lamp?.rgb || x.kleur) kleuren.push(['rgb', 'Kleur']);
          if (kleuren.length > 1)
            velden.append(
              veld(
                'Licht',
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
              cijfer('Wittint (K)', x.kelvin, (v) => (x.kelvin = v), lamp?.kleurtemp?.min, lamp?.kleurtemp?.max),
            );
        }
      }
      const acties = el('div', 'hb-acties');
      function verplaats(delta: number) {
        reeks.splice(index + delta, 0, ...reeks.splice(index, 1));
        bouw();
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
      acties.append(
        knop(
          'Verwijder',
          () => {
            reeks.splice(index, 1);
            bouw();
          },
          'hb-weg',
        ),
      );
      vak.append(velden, acties);
      return vak;
    }
    function bouw() {
      const scroll = inhoud.scrollTop;
      delen.replaceChildren();
      for (const deel of ['start', 'eisen', 'dan', 'anders'] as const) {
        if (scene && deel !== 'dan') continue;
        if (deel === 'anders' && !regel.eisen.length && !regel.anders.length) continue;
        const blok = el('section', 'hb-deel');
        const kop = el('div', 'hb-rij');
        const koptekst = scene ? 'Apparaten' : labels[deel];
        kop.append(el('h3', '', koptekst));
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
          '+ ' + (scene ? 'Apparaat' : deel === 'start' ? 'Aanleiding' : deel === 'eisen' ? 'Voorwaarde' : 'Actie'),
          () => {
            const reeks: Rij[] = regel[deel];
            const stap = eerste(types(deel)[0], deel);
            if (scene && stap.soort === 'apparaat') {
              const vrij = lijst('apparaat').find(([id]) => !reeks.some((x) => 'id' in x && x.id === id));
              if (!vrij) {
                melding.textContent = 'Alle beschikbare apparaten zijn al toegevoegd.';
                return;
              }
              stap.id = vrij[0];
            }
            reeks.push(stap);
            bouw();
            delen
              .querySelectorAll<HTMLElement>('[data-deel="' + deel + '"] .hb-stap')
              [reeks.length - 1]?.scrollIntoView({ block: 'nearest' });
          },
        );
        blok.dataset.deel = deel;
        blok.append(toevoegen);
        delen.append(blok);
      }
      inhoud.scrollTop = scroll;
    }
    const formulier = el('div', 'hb-delen');
    formulier.append(veld('Naam', veldNaam));
    if (!scene)
      formulier.append(
        veld(
          'Bij opnieuw starten',
          keuze(modi, regel.modus, (v) => (regel.modus = v as Regel['modus'])),
        ),
      );
    const behouden = () =>
      el(
        'p',
        'hb-sub',
        'Deze apparaten blijven ongewijzigd. Je kunt ze in Home Assistant aanpassen. ' +
          vast.map((id) => apparatenVan().find((a) => a.id === id)?.naam ?? id).join(', '),
      );
    if (vast.length) formulier.append(behouden());
    formulier.append(delen);
    function controle() {
      if (!regel.naam || !regel.dan.length || (!scene && !regel.start.length)) {
        melding.textContent =
          'Vul de naam in en voeg ' + (scene ? 'een apparaat' : 'een aanleiding en een actie') + ' toe.';
        return;
      }
      if (regel.anders.length && !regel.eisen.length) {
        melding.textContent = 'Voeg een voorwaarde toe of verwijder de anders-acties.';
        return;
      }
      if (scene && new Set(regel.dan.map((x) => 'id' in x && x.id)).size !== regel.dan.length) {
        melding.textContent = 'Een apparaat mag maar één keer in de scène staan.';
        return;
      }
      for (const x of [...regel.start, ...regel.eisen, ...regel.dan, ...regel.anders]) {
        if ('id' in x && !x.id) {
          melding.textContent = 'Kies een apparaat of een scène voor elke stap.';
          return;
        }
        if (x.soort === 'state' && !x.waarde.trim()) {
          melding.textContent = 'Kies de status van het apparaat.';
          return;
        }
        if (
          x.soort === 'numeric_state' &&
          ((x.boven == null && x.onder == null) || (x.boven != null && x.onder != null && x.boven >= x.onder))
        ) {
          melding.textContent = 'Vul een grens in. De bovengrens moet hoger zijn dan de ondergrens.';
          return;
        }
        if (x.soort === 'time' && ('om' in x ? !x.om : !x.na && !x.voor && !x.dagen?.length)) {
          melding.textContent = 'Kies een tijd of weekdag.';
          return;
        }
      }
      const foutVeld = Array.from(formulier.querySelectorAll('input')).find((x) => !x.checkValidity());
      if (foutVeld) {
        foutVeld.reportValidity();
        return;
      }
      const samenvatting = el('div', 'hb-delen');
      samenvatting.append(
        el('h3', '', regel.naam),
        el(
          'p',
          'hb-sub',
          groep.voorbeeld
            ? 'Dit voorbeeld blijft lokaal.'
            : scene
              ? 'Opslaan past de scène aan voor iedereen. De scène wordt niet gestart.'
              : 'De automatisering wordt opgeslagen in Home Assistant en kan daarna automatisch starten.',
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
              : labels[deel] + (deel === 'eisen' ? (regel.alle ? ' · allemaal' : ' · minstens één') : ''),
          ),
        );
        for (const x of regel[deel]) samenvatting.append(el('p', 'hb-samenvatting', actieTitel(x)));
      }
      if (vast.length) samenvatting.append(behouden());
      inhoud.replaceChildren(samenvatting);
      inhoud.scrollTop = 0;
      melding.textContent = '';
      const terug = knop('Terug', wijzig);
      const bewaren = knop(
        'Opslaan',
        async () => {
          bewaren.disabled = true;
          terug.disabled = true;
          try {
            await api('regels', { id: kop?.id ?? null, versie: versie ?? null, regel });
            venster.close();
            ververs();
            await laad();
            const bericht = root.querySelector('[role=status]');
            if (bericht)
              bericht.textContent =
                regel.naam + ' opgeslagen.' + (groep.voorbeeld ? ' Alleen in het voorbeeldhuis.' : '');
            if (!groep.voorbeeld)
              setTimeout(() => {
                if (!root.hidden) void laad();
              }, 2500);
          } catch (e) {
            melding.textContent = fout(e);
            bewaren.disabled = false;
            terug.disabled = false;
          }
        },
        'hb-primair',
      );
      voet.replaceChildren(terug, bewaren);
    }
    function wijzig() {
      inhoud.replaceChildren(formulier);
      melding.textContent = '';
      voet.replaceChildren();
      if (kop && !groep.voorbeeld) voet.append(origineel(kop));
      if (kop && !vast.length)
        voet.append(
          knop('Kopie maken', () => {
            venster.close();
            bewerk({ ...regel, naam: regel.naam + ' (kopie)' });
          }),
        );
      voet.append(knop('Controleren', controle, 'hb-primair'));
    }
    bouw();
    wijzig();
  }
  return { laad };
}
