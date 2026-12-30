// Het tandwiel: blokken aan/uit, startscherm, belangrijke data en de Google-koppeling.
import { meldFout } from './melding';
import { isAvond, kiesUiterlijk, uiterlijk, type Thema } from './uiterlijk';
import { leesTijd } from './tijdveld';
import { doorpratenAan, heyAtlasAan, heyAtlasBediening, kanHeyAtlas, zetDoorpraten } from './heyatlas';

type Scherm = 'vandaag' | 'huis' | 'cameras' | 'media';
declare global {
  interface Window {
    /** Door de Windows-app in de pagina gezet (desktop/src-tauri/src/balk.js). */
    atlasApp?: {
      zoekUpdate(): Promise<{ huidig: string; nieuw: string | null }>;
      installeerUpdate(): Promise<void>;
      /** De luisterbol over het scherm na "Hey Atlas"; alleen in nieuwere versies van de Windows-app. */
      luisterbol?(staat: string, tekst: string, vraag: string): Promise<void>;
    };
  }
}

export type Datum = { id: string; titel: string; datum: string; van: string | null };
export type Meldingen = {
  pc: boolean;
  popup: boolean;
  duur: number;
  pauzeTot: number;
  telefoon: boolean;
  toestel: string | null;
  soorten: string[];
  camerasUit: string[];
  wachttijd: number;
  zones: string[];
  bekenden: string[];
  stil: Periode;
};
/** Een stuk van de dag, zoals 23:00 tot 07:00; mag over middernacht gaan. */
export type Periode = { aan: boolean; van: string; tot: string };
export type Instellingen = {
  blokken: Record<string, boolean>;
  ingevouwen: string[];
  start: { breed: Scherm; smal: Scherm };
  profiel: { naam: string };
  belangrijk: Datum[];
  meldingen: Meldingen;
  favorieten: string[];
  snelkoppelingen: string[];
  namen: Record<string, string>;
  standen: { ochtend: Periode; avond: Periode };
  weg: { aan: boolean; allesUit: boolean; alleenWeg: boolean };
  vertrek: { reistijd: number; plekken: { naam: string; minuten: number }[] };
  assistent: { vragen: boolean; hardop: boolean; cloud: boolean; handelen?: boolean; overMij: string };
  weergave: { rustig: boolean; beweging: boolean; agendaAantal: number; mailAantal: number };
  ledpaneel?: { berichten: { id: string; tekst: string; kleur: string; lopend: boolean }[] };
};
type Opties = {
  frigate: { ingesteld: boolean; bereikbaar: boolean };
  cameras: string[];
  toestellen: { id: string; naam: string }[];
  soorten: string[];
  zones: string[];
  gezichten: string[];
};

const SOORTNAMEN: Record<string, string> = {
  person: 'Personen',
  car: "Auto's",
  bicycle: 'Fietsen',
  motorcycle: 'Motoren',
  dog: 'Honden',
  cat: 'Katten',
  bird: 'Vogels',
  package: 'Pakketten',
};
const cameraNaam = (camera: string) => camera.replace(/_/g, ' ').replace(/^\w/, (l) => l.toUpperCase());
type Agenda = { id: string; naam: string; kleur: string | null; aan: boolean };
type GoogleStatus = { ingesteld: boolean; gekoppeld: boolean; agendas: Agenda[] };

function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}

function knop(tekst: string, klasse = 'knop') {
  const k = maak('button', klasse, tekst);
  k.type = 'button';
  return k;
}

async function stuur(adres: string, methode: string, body?: unknown) {
  const antwoord = await fetch(adres, {
    method: methode,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await antwoord.json().catch(() => ({}));
  if (!antwoord.ok) throw new Error(data.fout ?? `Server gaf ${antwoord.status}`);
  return data;
}

const BIJWERKEN =
  'sudo docker pull ghcr.io/vinceweening/atlas:latest && cd "$(sudo docker inspect atlas --format \'{{ index .Config.Labels "com.docker.compose.project.working_dir" }}\')" && sudo docker compose up -d';

// Blokken per plek, met één regel uitleg, zodat je weet wat je aan- of uitzet.
const BLOKGROEPEN: [string, [string, string, string][]][] = [
  [
    'Briefing op Vandaag',
    [
      ['weer', 'Weer en regen', 'Hoe warm het is en of het de komende twee uur regent'],
      ['vandaag', 'Agenda', 'Je volgende afspraak vandaag, of de eerste van morgen'],
      ['vertrek', 'Vertrekhulp', 'Hoe laat je weg moet voor een afspraak met een plek'],
      ['mail', 'Mail', 'Hoeveel belangrijke mails er wachten'],
      ['garmin', 'Energie', 'Body Battery uit Garmin, ook als kaart op Vandaag'],
      ['belangrijk', 'Belangrijke data', 'Deadlines, vanaf twee weken van tevoren'],
      ['afval', 'Afvalkalender', 'Wat er morgen aan de straat moet'],
    ],
  ],
  [
    'Media en camera’s',
    [
      ['tv', 'Afstandsbediening', 'Bovenaan Media: pijlen, volume en apps voor je tv'],
      ['media', 'Speelt nu', 'Tv’s en speakers uit Home Assistant: afspelen, volume en bron'],
      ['jellyfin', 'Verder kijken', 'Wat je in Jellyfin aan het kijken bent'],
      ['seerr', 'Aanvragen', 'Seerr: wat er wacht en wat er klaar is'],
      ['downloads', 'Downloads', 'Sonarr en Radarr'],
    ],
  ],
  [
    'Huis',
    [
      ['ledpaneel', 'Ledpaneel', 'Tegels voor het ledpaneel op Huis: aan/uit, tekst, voetbal, darts en score'],
    ],
  ],
  [
    'Extra',
    [
      ['lucht', 'Lucht zoals buiten', 'De achtergrond volgt de lucht boven Heiloo: dag, schemer of nacht'],
      ['opdracht', 'Opdrachtbalk', 'Ctrl+K of /: typ wat Atlas moet doen, zoals ‘woonkamer uit’'],
      ['sneltoetsen', 'Sneltoetsen', '1 t/m 4 voor de tabbladen'],
    ],
  ],
];

function schakelaarRij(naam: string, aan: boolean, wissel: (aan: boolean) => Promise<void>, uitleg?: string) {
  const rij = maak('div', 'lamp');
  const info = maak('div', 'lamp-info');
  if (uitleg) {
    const namen = maak('span');
    namen.append(naam, maak('small', undefined, uitleg));
    info.append(namen);
  } else info.textContent = naam;
  rij.append(info);
  const schakelaar = knop('', 'schakelaar');
  schakelaar.setAttribute('role', 'switch');
  schakelaar.setAttribute('aria-checked', String(aan));
  schakelaar.setAttribute('aria-label', naam);
  schakelaar.addEventListener('click', async () => {
    aan = !aan;
    schakelaar.setAttribute('aria-checked', String(aan));
    try {
      await wissel(aan);
    } catch {
      aan = !aan;
      schakelaar.setAttribute('aria-checked', String(aan));
      meldFout('Bewaren lukte niet');
    }
  });
  rij.append(schakelaar);
  return rij;
}

/** Een rij met een schakelaar en twee tijden (van, tot), voor de standen en de stille uren. */
function periodeRij(naam: string, uitleg: string, p: Periode, bewaar: (p: Periode) => Promise<void>) {
  const rij = schakelaarRij(naam, p.aan, (aan) => bewaar((p = { ...p, aan })), uitleg);
  const tijden = maak('div', 'inst-tijden');
  for (const deel of ['van', 'tot'] as const) {
    const veld = maak('input', 'inst-veld tijd-veld');
    // Een eigen veld op de pc: dat van de browser toont AM/PM als Windows op Engels staat. Op de telefoon het vertrouwde wieltje.
    if (matchMedia('(pointer: coarse)').matches) veld.type = 'time';
    else {
      veld.type = 'text';
      veld.maxLength = 5;
      veld.autocomplete = 'off';
      veld.addEventListener('focus', () => veld.select());
      veld.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') veld.blur();
      });
    }
    veld.value = p[deel];
    veld.setAttribute('aria-label', `${naam} ${deel}`);
    veld.addEventListener('change', async () => {
      const tijd = leesTijd(veld.value);
      veld.value = tijd ?? p[deel];
      if (!tijd) return;
      const vorig = p;
      p = { ...p, [deel]: tijd };
      try {
        await bewaar(p);
      } catch {
        p = vorig;
        veld.value = vorig[deel];
        meldFout('Bewaren lukte niet');
      }
    });
    tijden.append(veld);
    if (deel === 'van') tijden.append(maak('span', 'muted klein', 'tot'));
  }
  rij.classList.add('periode');
  rij.append(tijden);
  return rij;
}

let openen: ((tab?: string) => void) | null = null;
/** Opent het tandwiel, eventueel op een tabblad: scherm, onderdelen, data, meldingen, assistent, koppelingen of updates. */
export function openInstellingen(tab?: string) {
  openen?.(tab);
}

export function instellingen(terug: { google: () => void; opgeslagen: (inst: Instellingen) => void }) {
  const venster = document.getElementById('instellingen') as HTMLDialogElement;
  const inhoud = document.getElementById('instellingen-inhoud')!;
  const naVerandering = terug.google;

  async function bewaar(deel: { [K in keyof Instellingen]?: Partial<Instellingen[K]> }) {
    const inst: Instellingen = await stuur('/api/instellingen', 'PUT', deel);
    terug.opgeslagen(inst);
    return inst;
  }

  async function tekenAlgemeen() {
    let inst: Instellingen;
    try {
      inst = await (await fetch('/api/instellingen')).json();
    } catch {
      return null;
    }

    // Profiel: je naam voor de begroeting. Later komen hier ook andere accounts.
    const profiel = maak('section', 'inst-sectie');
    profiel.append(maak('h3', 'inst-titel', 'Jouw naam'), maak('p', 'muted klein', 'Voor de begroeting op Vandaag.'));
    const naamVorm = maak('form', 'inst-rij');
    const naamVeld = maak('input', 'inst-veld');
    naamVeld.value = inst.profiel?.naam ?? '';
    naamVeld.maxLength = 40;
    naamVeld.placeholder = 'Je naam';
    naamVeld.setAttribute('aria-label', 'Je naam');
    naamVeld.autocomplete = 'given-name';
    const naamOpslaan = knop('Opslaan');
    naamOpslaan.type = 'submit';
    const naamStatus = maak('p', 'muted klein');
    naamStatus.setAttribute('role', 'status');
    naamVorm.append(naamVeld, naamOpslaan);
    naamVorm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        inst = await bewaar({ profiel: { naam: naamVeld.value } });
        naamStatus.textContent = 'Opgeslagen.';
      } catch (fout) {
        naamStatus.textContent = (fout as Error).message;
      }
    });
    profiel.append(naamVorm, naamStatus);

    const rust = maak('section', 'inst-sectie');
    rust.append(maak('h3', 'inst-titel', 'Kleuren'), maak('p', 'muted klein', 'Geldt alleen op dit apparaat.'));
    const kleurRij = maak('label', 'lamp');
    kleurRij.append(maak('span', 'lamp-info', 'Kleurmodus'));
    const kleur = maak('select', 'inst-veld inst-thema');
    for (const [waarde, naam] of [['systeem', 'Volg systeem'], ['licht', 'Licht'], ['donker', 'Donker']]) kleur.add(new Option(naam, waarde));
    kleur.value = uiterlijk().thema;
    const kleurStatus = maak('p', 'muted klein');
    kleurStatus.setAttribute('role', 'status');
    const kleurBewaren = (gelukt: boolean) => {
      kleurStatus.textContent = !gelukt
        ? 'Toegepast. Je browser kan de keuze niet bewaren voor de volgende keer.'
        : isAvond() && kleur.value !== 'donker' ? `Bewaard. Atlas blijft nog donker tot ${uiterlijk().avond.tot}.` : '';
    };
    kleur.addEventListener('change', () => kleurBewaren(kiesUiterlijk({ thema: kleur.value as Thema })));
    kleurRij.append(kleur);
    rust.append(
      kleurRij,
      periodeRij('Donker in de avond', 'Wordt vanzelf donker en ’s ochtends weer gewoon', uiterlijk().avond, async (avond) => kleurBewaren(kiesUiterlijk({ avond }))),
      schakelaarRij('Minder doorzichtig', uiterlijk().minderGlas, async (aan) => kleurBewaren(kiesUiterlijk({ minderGlas: aan })), 'Beter leesbaar, zonder glaseffect'),
      kleurStatus,
    );
    const bewaarW = async (deel: Partial<Instellingen['weergave']>) => { inst = await bewaar({ weergave: deel }); };
    const beweging = schakelaarRij('Animaties', inst.weergave.beweging, (aan) => bewaarW({ beweging: aan }), 'Op al je apparaten');
    kleurStatus.before(beweging);

    const blokken = maak('section', 'inst-sectie');
    blokken.append(
      maak('h3', 'inst-titel', 'Briefing en onderdelen'),
      maak('p', 'muted klein', 'Wat je uitzet, zie je nergens meer. Wat niet gekoppeld is, slaat Atlas over.'),
    );
    for (const [i, [groep, lijst]] of BLOKGROEPEN.entries()) {
      const raster = maak('div', 'inst-raster');
      for (const [id, naam, uitleg] of lijst)
        raster.append(schakelaarRij(naam, inst.blokken[id] !== false, async (aan) => void (inst = await bewaar({ blokken: { [id]: aan } })), uitleg));
      const details = maak('details', 'inst-details');
      // De briefing staat open: daar kom je met Briefing aanpassen.
      details.open = i === 0;
      details.append(maak('summary', undefined, groep), raster);
      blokken.append(details);
    }

    const start = maak('section', 'inst-sectie');
    start.append(maak('h3', 'inst-titel', 'Startscherm'));
    for (const [soort, naam] of [['breed', 'Op de pc'], ['smal', 'Op de telefoon']] as const) {
      const rij = maak('div', 'lamp');
      const segment = maak('div', 'segment inst-keuze');
      const knoppen = (['vandaag', 'huis', 'cameras', 'media'] as const).map((scherm) => {
        const k = knop({ vandaag: 'Vandaag', huis: 'Huis', cameras: 'Camera’s', media: 'Media' }[scherm], '');
        k.setAttribute('aria-pressed', String(inst.start[soort] === scherm));
        k.addEventListener('click', async () => {
          inst = await bewaar({ start: { ...inst.start, [soort]: scherm } });
          knoppen.forEach((b) => b.setAttribute('aria-pressed', String(b === k)));
        });
        return k;
      });
      segment.append(...knoppen);
      rij.append(maak('div', 'lamp-info', naam), segment);
      start.append(rij);
    }

    const data = maak('section', 'inst-sectie');
    data.append(
      maak('h3', 'inst-titel', 'Belangrijke data'),
      maak('p', 'muted klein', 'Eén dag? Vul dan alleen Tot in.'),
    );
    const regels = maak('div');
    const regel = (d?: Datum) => {
      const r = maak('div', 'inst-datum');
      r.dataset.id = d?.id ?? '';
      const titel = maak('input', 'inst-veld');
      titel.placeholder = 'Naam';
      titel.maxLength = 80;
      titel.value = d?.titel ?? '';
      titel.setAttribute('aria-label', 'Naam');
      const van = maak('input', 'inst-veld');
      van.type = 'date';
      van.value = d?.van ?? '';
      van.setAttribute('aria-label', 'Van (optioneel)');
      const tot = maak('input', 'inst-veld');
      tot.type = 'date';
      tot.value = d?.datum ?? '';
      tot.setAttribute('aria-label', 'Tot, of de dag zelf');
      const weg = knop('×', 'knop zacht');
      weg.setAttribute('aria-label', 'Regel verwijderen');
      weg.addEventListener('click', () => r.remove());
      const datum = (naam: string, veld: HTMLInputElement) => {
        const label = maak('label', 'inst-datum-deel');
        label.append(maak('span', 'klein muted', naam), veld);
        return label;
      };
      r.append(titel, weg, datum('Van', van), datum('Tot', tot));
      return r;
    };
    regels.append(...inst.belangrijk.map(regel));
    const toevoegen = knop('Regel toevoegen', 'knop zacht');
    toevoegen.addEventListener('click', () => regels.append(regel()));
    const opslaan = knop('Opslaan');
    const melding = maak('p', 'klein muted');
    melding.setAttribute('role', 'status');
    opslaan.addEventListener('click', async () => {
      const lijst = [...regels.querySelectorAll<HTMLElement>('.inst-datum[data-id]')]
        .map((r) => {
          const [titel, van, tot] = r.querySelectorAll('input');
          return { id: r.dataset.id || undefined, titel: titel.value, van: van.value || null, datum: tot.value };
        })
        .filter((d) => d.titel.trim() || d.datum);
      try {
        inst = await bewaar({ belangrijk: lijst as Datum[] });
        regels.replaceChildren(...inst.belangrijk.map(regel));
        melding.textContent = 'Opgeslagen.';
      } catch (fout) {
        melding.textContent = (fout as Error).message;
      }
    });
    const rij = maak('div', 'inst-rij');
    rij.append(toevoegen, opslaan);
    data.append(regels, rij, melding);

    // Vertrekhulp: een vaste reistijd, en per plek een eigen tijd. De plek wordt herkend in de titel of de locatie.
    const vertrek = maak('section', 'inst-sectie');
    vertrek.append(
      maak('h3', 'inst-titel', 'Vertrekhulp'),
      maak('p', 'muted klein', 'Zegt wanneer je weg moet voor een afspraak met een locatie. Zet per regel een plek met de reistijd in minuten.'),
    );
    const reistijdRij = maak('div', 'lamp');
    const reistijd = maak('input', 'inst-veld getal-veld');
    reistijd.type = 'number';
    reistijd.min = '0';
    reistijd.max = '300';
    reistijd.value = String(inst.vertrek.reistijd);
    reistijd.setAttribute('aria-label', 'Standaard reistijd in minuten');
    const tijdVak = maak('div', 'inst-tijden');
    tijdVak.append(reistijd, maak('span', 'muted klein', 'min'));
    reistijdRij.append(maak('div', 'lamp-info', 'Standaard reistijd'), tijdVak);
    const plekken = maak('textarea', 'inst-veld inst-tekstvak');
    plekken.rows = 3;
    plekken.placeholder = 'Xafax = 25\nSportschool = 10';
    plekken.value = inst.vertrek.plekken.map((p) => `${p.naam} = ${p.minuten}`).join('\n');
    plekken.setAttribute('aria-label', 'Plekken met reistijd');
    const vertrekOpslaan = knop('Opslaan');
    const vertrekMelding = maak('p', 'klein muted');
    vertrekMelding.setAttribute('role', 'status');
    vertrekOpslaan.addEventListener('click', async () => {
      const lijst = plekken.value
        .split('\n')
        .map((r) => r.match(/^(.+?)\s*[=:]\s*(\d+)\s*(min.*)?$/))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m) => ({ naam: m[1].trim(), minuten: Number(m[2]) }));
      try {
        inst = await bewaar({ vertrek: { reistijd: Number(reistijd.value) || 0, plekken: lijst } });
        plekken.value = inst.vertrek.plekken.map((p) => `${p.naam} = ${p.minuten}`).join('\n');
        vertrekMelding.textContent = 'Opgeslagen.';
      } catch (fout) {
        vertrekMelding.textContent = (fout as Error).message;
      }
    });
    vertrek.append(reistijdRij, plekken, vertrekOpslaan, vertrekMelding);

    // Spraak en AI: drie schakelaars en wat je over jezelf vertelt. Of Whisper, Ollama en Claude er zijn, staat bij Controle.
    const assistent = maak('section', 'inst-sectie');
    assistent.append(
      maak('h3', 'inst-titel', 'Spraak en AI'),
      maak('p', 'muted klein', 'Stel vragen via de balk onderin of met Ctrl+K.'),
    );
    const lokaalA = { ...inst.assistent };
    const bewaarA = async (deel: Partial<Instellingen['assistent']>) => {
      Object.assign(lokaalA, deel);
      inst = await bewaar({ assistent: deel });
    };
    assistent.append(
      schakelaarRij('Vragen beantwoorden', lokaalA.vragen, (aan) => bewaarA({ vragen: aan }), 'Over je dag, je huis en algemene dingen'),
      schakelaarRij('Claude via internet', lokaalA.cloud, (aan) => bewaarA({ cloud: aan }), 'Slimmer en actueel. Je agenda, mailonderwerpen en huis gaan dan mee naar Anthropic'),
      schakelaarRij('Atlas mag zelf dingen doen', lokaalA.handelen !== false, (aan) => bewaarA({ handelen: aan }), 'Films op de tv zetten, tv-apps, lampen en scènes. Met de lokale AI of Claude. Nooit sloten of alarm'),
      schakelaarRij('Antwoorden hardop', lokaalA.hardop, (aan) => bewaarA({ hardop: aan }), 'Alleen als je iets zei, niet als je typte'),
    );
    // Wat de AI mag bedienen, per kamer. Je eigen kamer staat bovenaan en open.
    const magVak = maak('div');
    type MagGroep = { naam: string; items: { id: string; naam: string; aan: boolean }[] };
    const tekenMag = ({ groepen, gekozen }: { groepen: MagGroep[]; gekozen: boolean }) => {
      const uitgeklapt = new Set([...magVak.querySelectorAll('details')].filter((d) => d.open).map((d) => d.dataset.naam));
      const eerste = !magVak.childElementCount;
      magVak.replaceChildren(
        maak('p', 'inst-label', 'Wat de AI mag gebruiken'),
        maak('p', 'muted klein', 'Geldt voor Hey Atlas en de opdrachtbalk. Zelf op een tegel tikken kan altijd.'),
      );
      for (const g of groepen) {
        const vak = maak('details', 'inst-details');
        vak.dataset.naam = g.naam;
        vak.open = eerste ? g.items.some((i) => i.aan) : uitgeklapt.has(g.naam);
        const stand = maak('span', 'muted klein');
        const tel = () => {
          const n = g.items.filter((i) => i.aan).length;
          stand.textContent = n ? `${n} van ${g.items.length} aan` : 'uit';
        };
        tel();
        const kop = maak('summary');
        const naam = maak('span', undefined, g.naam);
        naam.style.marginRight = 'auto';
        stand.style.marginRight = '12px';
        kop.append(naam, stand);
        vak.append(
          kop,
          ...g.items.map((i) =>
            schakelaarRij(i.naam, i.aan, async (aan) => {
              await stuur('/api/ai-apparaten', 'POST', { id: i.id, aan });
              i.aan = aan;
              tel();
              terug.hidden = false;
            }),
          ),
        );
        magVak.append(vak);
      }
      const terug = knop('Terug naar alleen mijn kamer');
      terug.hidden = !gekozen;
      terug.addEventListener('click', async () => {
        try {
          tekenMag(await stuur('/api/ai-apparaten', 'POST', { standaard: true }));
        } catch (fout) {
          meldFout((fout as Error).message);
        }
      });
      magVak.append(terug);
    };
    void stuur('/api/ai-apparaten', 'GET').then(tekenMag).catch(() => {
      magVak.replaceChildren(maak('p', 'muted klein', 'De lijst met apparaten kon niet laden.'));
    });
    assistent.append(magVak);
    // Hey Atlas geldt per apparaat: de pc mag luisteren, de telefoon niet vanzelf ook.
    const hey = heyAtlasBediening();
    if (hey && kanHeyAtlas) {
      const heyStatus = maak('p', 'klein muted');
      heyStatus.setAttribute('role', 'status');
      const toon = () => {
        const { staat, tekst } = hey.staat();
        heyStatus.textContent = staat === 'uit' ? '' : tekst;
        heyStatus.dataset.soort = staat;
      };
      toon();
      const weg = hey.volg(toon);
      // Weg als het tandwiel opnieuw getekend wordt.
      new MutationObserver((_, w) => {
        if (!heyStatus.isConnected) {
          weg();
          w.disconnect();
        }
      }).observe(document.body, { childList: true, subtree: true });
      assistent.append(
        schakelaarRij('Hey Atlas op dit apparaat', heyAtlasAan(), async (aan) => hey.zet(aan), 'Luistert hier op het apparaat zelf. Pas na “Hey Atlas” gaat er iets naar je server'),
        heyStatus,
        schakelaarRij('Doorpraten', doorpratenAan(), async (aan) => zetDoorpraten(aan), 'Na een antwoord luistert Atlas nog even zonder “Hey Atlas”. Zeg “stop” om hem te onderbreken, “dankjewel” om af te sluiten'),
      );
    }
    // Over mij: een paar regels die de AI bij elke vraag meekrijgt. Blijft op de server.
    const overMij = maak('textarea', 'inst-veld inst-tekstvak');
    overMij.rows = 4;
    overMij.maxLength = 3000;
    overMij.placeholder = 'Bijvoorbeeld: ik loop stage bij …, ik sport op dinsdag, ik eet vegetarisch.';
    overMij.value = lokaalA.overMij;
    overMij.setAttribute('aria-label', 'Over mij');
    const overMijOpslaan = knop('Opslaan');
    const overMijMelding = maak('p', 'klein muted');
    overMijMelding.setAttribute('role', 'status');
    overMijOpslaan.addEventListener('click', async () => {
      try {
        await bewaarA({ overMij: overMij.value });
        overMijMelding.textContent = 'Opgeslagen.';
      } catch (fout) {
        overMijMelding.textContent = (fout as Error).message;
      }
    });
    assistent.append(maak('p', 'inst-label', 'Wat de AI over je mag weten'), overMij, overMijOpslaan, overMijMelding);

    return {
      scherm: [rust, start, profiel],
      onderdelen: [blokken],
      assistent: [assistent],
      data: [data, vertrek],
      meldingen: [await tekenMeldingen(inst, (nieuw) => (inst = nieuw)), await tekenWeg(inst, (nieuw) => (inst = nieuw))],
    };
  }

  /** Thuis en weg: via de personen in Home Assistant. */
  async function tekenWeg(inst: Instellingen, zet: (inst: Instellingen) => void) {
    const sectie = maak('section', 'inst-sectie');
    sectie.append(
      maak('h3', 'inst-titel', 'Thuis en weg'),
      maak('p', 'muted klein', 'Werkt via de Home Assistant-app op je telefoon.'),
    );
    const status = maak('p', 'klein muted');
    try {
      const a = (await (await fetch('/api/aanwezig')).json()) as { personen: { naam: string; thuis: boolean }[] };
      status.textContent = a.personen.length
        ? `Gevonden: ${a.personen.map((p) => `${p.naam} (${p.thuis ? 'thuis' : 'weg'})`).join(', ')}`
        : 'Nog geen personen gevonden in Home Assistant. Voeg je telefoon toe aan een persoon onder Instellingen › Personen.';
    } catch {
      status.textContent = '';
    }
    const lokaal = { ...inst.weg };
    const bewaarW = async (deel: Partial<Instellingen['weg']>) => {
      Object.assign(lokaal, deel);
      zet(await bewaar({ weg: deel }));
    };
    sectie.append(
      status,
      schakelaarRij('Thuis en weg', lokaal.aan, (aan) => bewaarW({ aan }), 'Nodig voor de twee hieronder'),
      schakelaarRij('“Alles uit?” als je weggaat', lokaal.allesUit, (aan) => bewaarW({ allesUit: aan }), 'Eén melding met een knop, alleen als er nog lampen branden'),
      schakelaarRij('Camera’s alleen als je weg bent', lokaal.alleenWeg, (aan) => bewaarW({ alleenWeg: aan }), 'Op de telefoon; de pc meldt altijd'),
    );
    return sectie;
  }

  async function tekenMeldingen(inst: Instellingen, zet: (inst: Instellingen) => void) {
    const sectie = maak('section', 'inst-sectie');
    sectie.append(maak('h3', 'inst-titel', 'Meldingen'));
    let opties: Opties;
    try {
      opties = await (await fetch('/api/meldingen/opties')).json();
    } catch {
      sectie.append(maak('p', 'muted', 'De server is niet bereikbaar.'));
      return sectie;
    }
    // Eigen kopie die meteen bijgewerkt wordt, zodat snel na elkaar klikken elkaar niet overschrijft.
    const lokaal = { ...inst.meldingen };
    const m = () => lokaal;
    const bewaarM = async (deel: Partial<Meldingen>) => {
      const vorig = { ...lokaal };
      Object.assign(lokaal, deel);
      try {
        zet(await bewaar({ meldingen: deel }));
      } catch (fout) {
        Object.assign(lokaal, vorig);
        throw fout;
      }
    };

    if (!opties.frigate.ingesteld)
      sectie.append(maak('p', 'muted klein', 'Frigate is niet gevonden. Staat hij niet op poort 5000 van je server, vul dan FRIGATE_URL in bij Atlas in ZimaOS.'));
    else if (!opties.frigate.bereikbaar) sectie.append(maak('p', 'klein warm', 'Frigate reageert niet. Klopt FRIGATE_URL, en staat poort 5000 open?'));

    sectie.append(
      schakelaarRij('Pop-ups in Atlas', m().popup, (aan) => bewaarM({ popup: aan }), 'Als je Atlas open hebt'),
      schakelaarRij('Zwevende melding op de pc', m().pc, (aan) => bewaarM({ pc: aan }), 'Met camerabeeld over je scherm, ook als Atlas dicht is'),
      schakelaarRij('Op de telefoon', m().telefoon, (aan) => bewaarM({ telefoon: aan })),
      periodeRij('Stille uren', 'Wat er was, zie je later bij Vandaag gezien', m().stil, (p) => bewaarM({ stil: p })),
    );

    const pauze = maak('div', 'melding-pauze');
    const pauzeStatus = maak('p', 'muted klein');
    pauzeStatus.setAttribute('role', 'status');
    const tekenPauze = () => { pauzeStatus.textContent = m().pauzeTot > Date.now() ? `Gepauzeerd tot ${new Date(m().pauzeTot).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}.` : 'Even geen meldingen?'; };
    for (const [naam, minuten] of [['Pauzeer 1 uur', 60], ['Pauzeer 8 uur', 480], ['Hervatten', 0]] as const) {
      const k = knop(naam, 'knop zacht');
      k.addEventListener('click', async () => {
        k.disabled = true;
        try { await bewaarM({ pauzeTot: minuten ? Date.now() + minuten * 60_000 : 0 }); tekenPauze(); }
        catch { meldFout('Bewaren lukte niet'); }
        finally { k.disabled = false; }
      });
      pauze.append(k);
    }
    tekenPauze();
    sectie.append(pauzeStatus, pauze);
    const duurRij = maak('div', 'lamp');
    const duur = maak('select', 'kamer-keuze');
    duur.setAttribute('aria-label', 'Duur van een pop-up');
    for (const seconden of [4, 8, 12]) duur.append(Object.assign(maak('option', undefined, `${seconden} seconden`), { value: String(seconden) }));
    duur.value = String(m().duur);
    duur.addEventListener('change', async () => {
      try { await bewaarM({ duur: Number(duur.value) }); }
      catch { duur.value = String(m().duur); meldFout('Bewaren lukte niet'); }
    });
    duurRij.append(maak('div', 'lamp-info', 'Duur van een pop-up'), duur);
    sectie.append(duurRij);

    const toestelRij = maak('div', 'lamp');
    const keuze = maak('select', 'kamer-keuze');
    keuze.setAttribute('aria-label', 'Telefoon voor meldingen');
    keuze.append(Object.assign(maak('option', undefined, opties.toestellen.length ? 'Kies je telefoon' : 'Geen telefoon gevonden'), { value: '' }));
    for (const t of opties.toestellen) keuze.append(Object.assign(maak('option', undefined, t.naam), { value: t.id }));
    keuze.value = m().toestel ?? '';
    keuze.addEventListener('change', () => bewaarM({ toestel: keuze.value || null }));
    toestelRij.append(maak('div', 'lamp-info', 'Telefoon'), keuze);
    sectie.append(toestelRij);

    sectie.append(maak('p', 'inst-label', 'Waarvoor'));
    const soorten = maak('div', 'segment inst-keuze inst-chips');
    for (const soort of opties.soorten) {
      const k = knop(SOORTNAMEN[soort] ?? soort, '');
      k.setAttribute('aria-pressed', String(m().soorten.includes(soort)));
      k.addEventListener('click', async () => {
        const aan = !m().soorten.includes(soort);
        k.setAttribute('aria-pressed', String(aan));
        await bewaarM({ soorten: aan ? [...m().soorten, soort] : m().soorten.filter((s) => s !== soort) }).catch(() => k.setAttribute('aria-pressed', String(!aan)));
      });
      soorten.append(k);
    }
    sectie.append(soorten);

    if (opties.cameras.length) {
      sectie.append(maak('p', 'inst-label', "Camera's"));
      for (const camera of opties.cameras)
        sectie.append(
          schakelaarRij(cameraNaam(camera), !m().camerasUit.includes(camera), (aan) =>
            bewaarM({ camerasUit: aan ? m().camerasUit.filter((c) => c !== camera) : [...m().camerasUit, camera] }),
          ),
        );
    }

    if (opties.zones.length) {
      sectie.append(
        maak('p', 'inst-label', 'Alleen in deze zones'),
        maak('p', 'muted klein', 'Kies je zones bij een camera, dan krijg je alleen een melding als iemand daarin komt (bijvoorbeeld de oprit en niet de stoep).'),
      );
      for (const zone of opties.zones) {
        const [camera, naam] = zone.split('/');
        sectie.append(
          schakelaarRij(`${cameraNaam(camera)} · ${cameraNaam(naam)}`, m().zones.includes(zone), (aan) =>
            bewaarM({ zones: aan ? [...m().zones, zone] : m().zones.filter((z) => z !== zone) }),
          ),
        );
      }
    }

    sectie.append(maak('p', 'inst-label', 'Gezichtsherkenning'));
    if (opties.gezichten.length) {
      sectie.append(maak('p', 'muted klein', 'Herkent Frigate iemand, dan staat de naam in de melding. Wie je hier aanzet, geeft geen melding, bijvoorbeeld als je zelf thuiskomt.'));
      for (const naam of opties.gezichten)
        sectie.append(
          schakelaarRij(`Geen melding voor ${naam}`, m().bekenden.some((b) => b.toLowerCase() === naam.toLowerCase()), (aan) =>
            bewaarM({ bekenden: aan ? [...m().bekenden, naam] : m().bekenden.filter((b) => b.toLowerCase() !== naam.toLowerCase()) }),
          ),
        );
    } else
      sectie.append(
        maak(
          'p',
          'muted klein',
          'Nog geen gezichten gevonden. Zet in Frigate (0.16 of nieuwer) face_recognition aan en voeg in de Face Library een paar foto’s per persoon toe. Daarna verschijnen de namen hier.',
        ),
      );

    sectie.append(
      maak(
        'p',
        'muted klein',
        'Wil je dat Frigate fietsen en auto’s helemaal niet meer volgt? Zet in de Frigate-config onder objects › track alleen person (en eventueel dog of cat).',
      ),
    );

    const wachtRij = maak('div', 'lamp');
    const wacht = maak('select', 'kamer-keuze');
    wacht.setAttribute('aria-label', 'Stilte na een melding');
    for (const minuten of [0, 1, 2, 5, 10, 30])
      wacht.append(Object.assign(maak('option', undefined, minuten === 0 ? 'Geen' : `${minuten} min`), { value: String(minuten) }));
    wacht.value = String(m().wachttijd);
    wacht.addEventListener('change', () => bewaarM({ wachttijd: Number(wacht.value) }));
    wachtRij.append(maak('div', 'lamp-info', 'Stilte per camera na een melding'), wacht);
    sectie.append(wachtRij);

    const filters = maak('details', 'inst-details');
    filters.append(maak('summary', undefined, 'Camera’s, personen en filters'));
    const begin = [...sectie.children].findIndex((el) => el.classList.contains('inst-label') && el.textContent === 'Waarvoor');
    if (begin >= 0) filters.append(...[...sectie.children].slice(begin));
    sectie.append(filters);

    const test = knop('Testmelding', 'knop zacht');
    const melding = maak('p', 'klein muted');
    melding.setAttribute('role', 'status');
    test.addEventListener('click', async () => {
      test.disabled = true;
      try {
        const { telefoon } = await stuur('/api/meldingen/test', 'POST');
        melding.textContent = `Verstuurd. ${telefoon ?? ''}`.trim();
      } catch (fout) {
        melding.textContent = (fout as Error).message;
      }
      test.disabled = false;
    });
    sectie.append(maak('p', 'muted klein', 'Een testmelding komt ook door tijdens een pauze of stille uren.'), test, melding);
    return sectie;
  }

  /** Zoeken en bijwerken van de Windows-app. Alleen te zien in die app (vanaf 0.3); de browser en telefoon hebben hem niet. */
  function tekenApp() {
    const app = window.atlasApp;
    if (!app) return [];
    const sectie = maak('section', 'inst-sectie');
    const tekst = maak('p', 'muted klein', 'Atlas sluit even en opent vanzelf weer.');
    tekst.setAttribute('role', 'status');
    const actie = knop('Zoeken naar update', 'knop zacht');
    let gevonden: string | null = null;
    actie.addEventListener('click', async () => {
      actie.disabled = true;
      try {
        if (gevonden) {
          tekst.textContent = `Versie ${gevonden} wordt opgehaald. Atlas sluit zo en opent vanzelf weer.`;
          await app.installeerUpdate();
          return;
        }
        tekst.textContent = 'Zoeken…';
        const u = await app.zoekUpdate();
        gevonden = u.nieuw;
        tekst.textContent = u.nieuw ? `Versie ${u.nieuw} staat klaar. Je hebt nu ${u.huidig}.` : `Je hebt de nieuwste versie (${u.huidig}).`;
      } catch (fout) {
        gevonden = null;
        tekst.textContent = typeof fout === 'string' ? fout : 'Dat is niet gelukt. Probeer het opnieuw.';
      }
      actie.textContent = gevonden ? 'Nu bijwerken' : 'Zoeken naar update';
      actie.disabled = false;
    });
    sectie.append(maak('h3', 'inst-titel', 'Windows-app'), tekst, actie);
    return [sectie];
  }

  /** Wat Atlas allemaal vindt: groen is goed, warm is iets om naar te kijken, grijs staat uit. */
  /** Hoe je de Windows-app naar een ander serveradres laat wijzen. Dat adres staat in de app zelf, niet op de server. */
  function tekenServer() {
    const sectie = maak('section', 'inst-sectie');
    const adres = maak('code', 'inst-code', location.origin);
    sectie.append(
      maak('h3', 'inst-titel', 'Serveradres'),
      adres,
      maak('p', 'muted klein', 'Wijzigen kan in de Windows-app: klik met rechts op het Atlas-icoon naast de klok en kies Server-adres wijzigen.'),
    );
    return sectie;
  }

  async function tekenStatus() {
    const sectie = maak('section', 'inst-sectie');
    const kop = maak('div', 'kop');
    const opnieuw = knop('Opnieuw kijken', 'knop zacht');
    kop.append(maak('h3', 'inst-titel', 'Wat Atlas vindt'), opnieuw);
    const lijst = maak('ul', 'status-lijst');
    sectie.append(kop, lijst);
    const vul = async () => {
      lijst.replaceChildren(maak('li', 'laden'), maak('li', 'laden kort'));
      opnieuw.disabled = true;
      try {
        const data = (await (await fetch('/api/status')).json()) as { lijst: { naam: string; staat: string; tekst: string }[] };
        lijst.replaceChildren(
          ...data.lijst.map((c) => {
            // De staat als data-attribuut: de klasse "uit" verbergt elk blok.
            const rij = maak('li', 'status-rij');
            rij.dataset.staat = c.staat;
            const tekst = maak('div', 'status-tekst');
            tekst.append(maak('strong', undefined, c.naam), maak('span', 'muted klein', c.tekst));
            rij.append(maak('span', 'status-stip'), tekst);
            rij.setAttribute('aria-label', `${c.naam}: ${c.staat === 'goed' ? 'werkt' : c.staat === 'uit' ? 'staat uit' : 'let op'}. ${c.tekst}`);
            return rij;
          }),
        );
      } catch {
        lijst.replaceChildren(maak('li', 'muted klein', 'De server is niet bereikbaar.'));
      }
      opnieuw.disabled = false;
    };
    opnieuw.addEventListener('click', vul);
    void vul();
    return sectie;
  }

  async function tekenVersie() {
    const sectie = maak('section', 'inst-sectie');
    sectie.append(maak('h3', 'inst-titel', 'Server'));
    let v: { huidig: string; nieuwste: string | null; nieuw: boolean; automatisch?: { status: string; checkedAt?: string; updatedAt?: string; message?: string } | null };
    try {
      v = await (await fetch('/api/versie')).json();
    } catch {
      return sectie;
    }
    sectie.dataset.nieuw = String(v.nieuw);
    sectie.append(maak('p', 'muted klein', v.nieuw ? 'Er staat een nieuwe versie klaar.' : 'Je hebt de nieuwste versie.'));
    if (v.automatisch) {
      const auto = v.automatisch;
      const namen: Record<string, string> = { ophalen: 'De nieuwe versie wordt opgehaald.', bijwerken: 'De server wordt nu bijgewerkt.', terugzetten: 'De vorige versie wordt teruggezet.', teruggezet: 'Bijwerken lukte niet. De vorige versie draait weer.', fout: 'Zoeken naar updates lukte net niet. Atlas probeert het zo opnieuw.' };
      const stand = namen[auto.status] ?? (v.nieuw ? 'Je server werkt zichzelf binnen enkele minuten bij.' : '');
      if (stand) sectie.append(maak('p', 'muted klein', stand));
      const tijd = auto.updatedAt ?? auto.checkedAt;
      if (tijd && Number.isFinite(Date.parse(tijd)))
        sectie.append(maak('p', 'muted klein', `${auto.updatedAt ? 'Bijgewerkt' : 'Gekeken'} op ${new Date(tijd).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`));
      const opnieuw = knop('Opnieuw kijken', 'knop zacht');
      opnieuw.addEventListener('click', async () => {
        opnieuw.disabled = true;
        sectie.replaceWith(await tekenVersie());
      });
      sectie.append(opnieuw);
      if (auto.message) {
        const meer = maak('details', 'inst-details');
        meer.append(maak('summary', undefined, 'Details'), maak('p', 'muted klein', auto.message));
        sectie.append(meer);
      }
    } else if (v.nieuw) {
      const opdracht = maak('code', 'inst-code', BIJWERKEN);
      const kopieer = knop('Opdracht kopiëren', 'knop zacht');
      kopieer.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(BIJWERKEN);
          kopieer.textContent = 'Gekopieerd';
        } catch {
          meer.open = true;
          getSelection()?.selectAllChildren(opdracht);
        }
      });
      const meer = maak('details', 'inst-details');
      meer.append(maak('summary', undefined, 'Opdracht bekijken'), opdracht);
      sectie.append(maak('p', 'muted klein', 'Kopieer de opdracht en plak hem in de terminal van ZimaOS.'), kopieer, meer);
    }
    return sectie;
  }

  // Tabbladen in plaats van één lange lijst. Het laatst gekozen tabblad blijft open bij de volgende keer.
  const TABS = [
    ['scherm', 'Algemeen', '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M5.6 18.4l1.9-1.9M16.5 7.5l1.9-1.9"/>'],
    ['onderdelen', 'Onderdelen', '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'],
    ['data', 'Agenda en mail', '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>'],
    ['meldingen', 'Meldingen', '<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10z"/><path d="M10 20h4"/>'],
    ['assistent', 'Spraak en AI', '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'],
    ['koppelingen', 'Koppelingen', '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>'],
    ['updates', 'Updates', '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>'],
  ] as const;
  type Tab = (typeof TABS)[number][0];
  let tab: Tab = 'scherm';
  try {
    const bewaard = localStorage.getItem('atlas-inst-tab');
    if (TABS.some(([id]) => id === bewaard)) tab = bewaard as Tab;
  } catch {
    // Geen opslag in de browser, dan begint het bij Algemeen.
  }

  async function teken(direct: boolean) {
    const google = maak('div');
    if (!inhoud.childElementCount) inhoud.append(maak('div', 'laden'), maak('div', 'laden kort'));
    const [delen, versie] = await Promise.all([tekenAlgemeen(), tekenVersie()]);
    if (!delen) {
      inhoud.replaceChildren(maak('p', 'muted', 'De server is niet bereikbaar.'));
      return;
    }
    const nieuw = versie.dataset.nieuw === 'true';
    const panelen: Record<Tab, HTMLElement[]> = {
      ...delen,
      data: [google, ...delen.data],
      koppelingen: [await tekenStatus(), tekenServer()],
      updates: [...tekenApp(), versie],
    };
    const balk = maak('div', 'inst-tabs');
    balk.setAttribute('role', 'tablist');
    balk.setAttribute('aria-label', 'Onderdelen van de instellingen');
    balk.setAttribute('aria-orientation', 'vertical');
    const vak = maak('div', 'inst-paneel');
    vak.setAttribute('role', 'tabpanel');
    const indeling = maak('div', 'inst-indeling');
    const terug = knop('‹ Alle instellingen', 'knop inst-terug');
    terug.addEventListener('click', () => {
      indeling.classList.remove('inst-detail');
      knoppen.find((k) => k.getAttribute('aria-selected') === 'true')?.focus();
    });
    const knoppen = TABS.map(([id, naam, icoon]) => {
      const k = knop('', 'inst-tab');
      k.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24">${icoon}</svg>`;
      k.append(maak('span', undefined, naam));
      if (id === 'updates' && nieuw) {
        k.classList.add('inst-nieuw');
        k.setAttribute('aria-label', 'Updates, nieuwe versie beschikbaar');
      }
      k.setAttribute('role', 'tab');
      k.id = `inst-tab-${id}`;
      k.addEventListener('click', () => {
        kies(id);
        indeling.classList.add('inst-detail');
        if (matchMedia('(max-width: 760px)').matches) terug.focus();
      });
      k.addEventListener('keydown', (e) => {
        const stap = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!stap) return;
        e.preventDefault();
        const volgende = TABS[(TABS.findIndex(([t]) => t === id) + stap + TABS.length) % TABS.length][0];
        kies(volgende);
        document.getElementById(`inst-tab-${volgende}`)?.focus();
      });
      return k;
    });
    function kies(id: Tab) {
      tab = id;
      try {
        localStorage.setItem('atlas-inst-tab', id);
      } catch {
        // Niet erg.
      }
      knoppen.forEach((k, i) => {
        const gekozen = TABS[i][0] === id;
        k.setAttribute('aria-selected', String(gekozen));
        k.tabIndex = gekozen ? 0 : -1;
      });
      vak.setAttribute('aria-labelledby', `inst-tab-${id}`);
      vak.replaceChildren(...panelen[id]);
      vak.scrollTop = 0;
    }
    balk.append(...knoppen);
    indeling.append(balk, terug, vak);
    // Op de telefoon begin je bij de lijst, behalve als een knop naar één onderdeel verwijst.
    if (direct) indeling.classList.add('inst-detail');
    inhoud.replaceChildren(indeling);
    kies(tab);
    await tekenGoogle(google);
  }

  async function tekenGoogle(plek: HTMLElement) {
    const sectie = maak('section', 'inst-sectie');
    sectie.append(maak('h3', 'inst-titel', 'Google'));
    plek.replaceChildren(sectie);
    let status: GoogleStatus;
    try {
      status = await (await fetch('/api/google')).json();
    } catch {
      sectie.append(maak('p', 'muted', 'De server is niet bereikbaar.'));
      return;
    }

    if (!status.ingesteld) {
      sectie.append(
        maak('p', 'muted', 'Nog niet ingesteld. Vul GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in bij de app Atlas in ZimaOS. De stappen staan in de README.'),
      );
      return;
    }

    if (!status.gekoppeld) {
      const uitleg = maak('ol', 'inst-stappen');
      for (const regel of [
        'Klik op "Open Google" en geef toestemming.',
        'Je komt daarna op een pagina die niet laadt. Dat hoort zo.',
        'Kopieer het adres uit de adresbalk en plak het hieronder.',
      ])
        uitleg.append(maak('li', undefined, regel));
      const open = knop('Open Google');
      const link = maak('a', 'klein muted');
      link.target = '_blank';
      link.rel = 'noopener';
      const veld = maak('input', 'inst-veld');
      veld.placeholder = 'http://127.0.0.1:8790/google?state=…&code=…';
      veld.setAttribute('aria-label', 'Adres uit de adresbalk');
      const koppel = knop('Koppelen');
      const melding = maak('p', 'klein muted');
      melding.setAttribute('role', 'status');

      open.addEventListener('click', async () => {
        try {
          const { adres } = await stuur('/api/google/start', 'POST');
          link.href = adres;
          link.textContent = 'Opent er niets? Klik dan hier, of open Atlas in je browser en koppel daar.';
          window.open(adres, '_blank', 'noopener');
        } catch (fout) {
          melding.textContent = (fout as Error).message;
        }
      });
      koppel.addEventListener('click', async () => {
        koppel.disabled = true;
        melding.textContent = 'Bezig met koppelen…';
        try {
          await stuur('/api/google/koppel', 'POST', { adres: veld.value });
          naVerandering();
          await tekenGoogle(plek);
        } catch (fout) {
          melding.textContent = (fout as Error).message;
          koppel.disabled = false;
        }
      });
      const rij = maak('div', 'inst-rij');
      rij.append(veld, koppel);
      sectie.append(uitleg, open, link, rij, melding);
      return;
    }

    sectie.append(maak('p', 'muted klein', "Gekoppeld. Kies welke agenda's Atlas laat zien."));
    for (const agenda of status.agendas) {
      const rij = maak('div', 'lamp');
      const naam = maak('div', 'lamp-info');
      const stip = maak('span', 'agenda-stip');
      stip.style.background = agenda.kleur ?? 'var(--ijs)';
      naam.append(stip, maak('span', undefined, agenda.naam));
      const schakelaar = knop('', 'schakelaar');
      schakelaar.setAttribute('role', 'switch');
      schakelaar.setAttribute('aria-checked', String(agenda.aan));
      schakelaar.setAttribute('aria-label', `${agenda.naam} tonen`);
      schakelaar.addEventListener('click', async () => {
        agenda.aan = !agenda.aan;
        schakelaar.setAttribute('aria-checked', String(agenda.aan));
        try {
          await stuur('/api/google/agenda', 'POST', { id: agenda.id, aan: agenda.aan });
          naVerandering();
        } catch {
          agenda.aan = !agenda.aan;
          schakelaar.setAttribute('aria-checked', String(agenda.aan));
        }
      });
      rij.append(naam, schakelaar);
      sectie.append(rij);
    }
    const ontkoppel = knop('Google ontkoppelen', 'knop zacht');
    ontkoppel.addEventListener('click', async () => {
      await stuur('/api/google', 'DELETE');
      naVerandering();
      await tekenGoogle(plek);
    });
    sectie.append(ontkoppel);
  }

  openen = (gekozen) => {
    const direct = TABS.some(([id]) => id === gekozen);
    if (direct) tab = gekozen as Tab;
    if (!venster.open) venster.showModal();
    void teken(direct);
  };
  document.getElementById('tandwiel')!.addEventListener('click', () => openen?.());
  document.getElementById('meldingen-knop')?.addEventListener('click', () => openen?.('meldingen'));
  document.getElementById('instellingen-sluit')!.addEventListener('click', () => venster.close());
  // Klikken naast het venster sluit het ook.
  venster.addEventListener('click', (e) => e.target === venster && venster.close());
}
