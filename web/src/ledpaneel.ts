// Het ledpaneel als tegels: aan/uit, tekst, voetbal en darts volgen, score, stop, en eigen berichten die je met één
// tik op het paneel zet. Alle tegels kun je net als lampen met + Tegels op Vandaag zetten. Tik op Tekst of Score, of houd een
// ledtegel lang ingedrukt, voor het venster met tekst, kleur, lopende tekst, score en je berichten.
import { meldFout } from './melding';
import type { TegelApparaat } from './tegels';

export type LedStand = {
  bron: 'led-studio' | 'home-assistant' | 'voorbeeld' | null;
  bereikbaar: boolean;
  aan: boolean | null;
  spel?: string;
  hint?: string;
  kleur?: string;
  lopend?: boolean;
  snelheid?: number;
  modus: 'tekst' | 'score' | 'darts' | 'voetbal' | null;
  tekst: string | null;
  brug: boolean | null;
  fout: string | null;
  kan: { voetbal: boolean; darts: boolean; score: boolean };
};
export type Bericht = { id: string; tekst: string; kleur: string; lopend: boolean };
type Actie =
  | { actie: 'aan' | 'uit' | 'voetbal' | 'darts' | 'stop' }
  | { actie: 'tekst'; tekst: string; kleur?: string; lopend?: boolean; snelheid?: number }
  | { actie: 'score'; a: number; b: number };

export const LED = 'ledpaneel.';
export const isLed = (id: string) => id.startsWith(LED);

/** Kleuren die goed leesbaar zijn op het paneel. */
const KLEUREN: [string, string][] = [
  ['#ffffff', 'Wit'],
  ['#a8d8ff', 'IJsblauw'],
  ['#ffc98a', 'Warm'],
  ['#ff5a4f', 'Rood'],
  ['#5ee38a', 'Groen'],
  ['#c39bff', 'Paars'],
];

const MODUS: Record<string, string> = {
  tekst: 'Tekst',
  score: 'Score',
  darts: 'Volgt darts',
  voetbal: 'Volgt voetbal',
};

function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}
function knop(tekst: string, klasse: string, klik: () => void, label?: string) {
  const k = maak('button', klasse, tekst);
  k.type = 'button';
  if (label) k.setAttribute('aria-label', label);
  k.addEventListener('click', klik);
  return k;
}

/** Korte status voor het bedieningsvenster en de toegankelijke naam van de tegel. */
export function ledRegel(s: LedStand | null): string {
  if (!s?.bron) return '';
  if (!s.bereikbaar) return 'Niet bereikbaar';
  if (s.brug === false) return 'Bluetooth-brug offline';
  if (s.aan === false) return 'Uit';
  const wat = s.modus ? MODUS[s.modus] : null;
  if (s.modus === 'tekst' && s.tekst) return `Toont “${s.tekst}”`;
  if (wat) return s.tekst && s.modus !== 'tekst' ? `${wat} · ${s.tekst}` : wat;
  return 'Aan';
}

/** De tegels bij een stand. Voetbal, darts, score en stop alleen als LED Studio meedoet. */
export function ledTegels(s: LedStand | null, berichten: Bericht[]): TegelApparaat[] {
  if (!s?.bron) return [];
  const kan = s.bereikbaar;
  const t = (
    id: string,
    naam: string,
    tekst: string,
    aan: boolean | null,
    bediening: 'schakel' | 'start',
  ): TegelApparaat => ({
    id: LED + id,
    naam,
    soort: 'ledpaneel',
    tekst,
    aan,
    bediening,
    bereikbaar: kan,
  });
  const lijst = [
    t('aan', 'Ledpaneel', s.aan === null ? 'Aan/uit' : s.aan ? 'Aan' : 'Uit', s.aan, 'schakel'),
    t('tekst', 'Tekst', 'Typ iets', null, 'start'),
  ];
  if (s.kan.voetbal)
    lijst.push(
      t('voetbal', 'Voetbal volgen', s.modus === 'voetbal' ? 'Live' : 'Uit', s.modus === 'voetbal', 'schakel'),
    );
  if (s.kan.darts)
    lijst.push(t('darts', 'Darts volgen', s.modus === 'darts' ? 'Live' : 'Uit', s.modus === 'darts', 'schakel'));
  if (s.kan.score)
    lijst.push(
      t('score', 'Scorebord', s.modus === 'score' && s.tekst ? s.tekst : 'Tellen', s.modus === 'score', 'start'),
    );
  if (s.kan.voetbal || s.kan.darts) lijst.push(t('stop', 'Stop live', 'Laat staan wat er staat', null, 'start'));
  for (const b of berichten) lijst.push(t(`bericht_${b.id}`, b.tekst, 'Op paneel zetten', null, 'start'));
  return lijst;
}

type Opties = {
  berichten: () => Bericht[];
  bewaarBerichten: (lijst: Bericht[]) => Promise<boolean>;
  /** Na een nieuwe stand: tegels opnieuw tekenen. */
  opVerandering: () => void;
};

export function maakLedpaneel(o: Opties) {
  let stand: LedStand | null = null;
  let score = { a: 0, b: 0 };
  let kleur = KLEUREN[0][0];
  let lopend = false,
    snelheid = 60,
    bezig = false,
    ronde = 0;
  let bewerkId: string | null = null;
  let historie: (typeof score)[] = [];
  let pagina: 'tekst' | 'score' | 'live' = 'tekst';
  let feedback = '';
  let scoreBewerkt = false;
  /** Wat je aan het typen bent; blijft staan als het venster opnieuw getekend wordt. */
  let concept = '';

  const venster = maak('dialog', 'gl g-venster instellingen g-details g-led');
  venster.setAttribute('aria-labelledby', 'led-titel');
  const binnen = maak('div', 'gl-in paneel');
  const kop = maak('div', 'kop');
  const titel = maak('h2', 'kamer-naam', 'Ledpaneel');
  titel.id = 'led-titel';
  const sluit = knop('', 'tv-sluit', () => venster.close(), 'Ledpaneel sluiten');
  sluit.innerHTML =
    '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  kop.append(titel, sluit);
  const inhoud = maak('div', 'g-led-inhoud');
  binnen.append(kop, inhoud);
  venster.append(binnen);
  venster.addEventListener('click', (e) => e.target === venster && venster.close());
  (document.querySelector('.g-app') ?? document.body).append(venster);

  async function laad() {
    if (bezig) return;
    const nu = ++ronde;
    const oud = JSON.stringify(stand);
    try {
      const antwoord = await fetch('/api/ledpaneel',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
      const data = (await antwoord.json()) as LedStand;
      if (nu !== ronde || oud === JSON.stringify(data)) return;
      stand = data;
      if (!venster.open) feedback = '';
    } catch (fout) {
      if (nu !== ronde) return;
      if (stand) stand = { ...stand, bereikbaar: false, fout: 'Geen verbinding met Atlas' };
    }
    o.opVerandering();
    if (venster.open) teken();
  }

  async function doe(actie: Actie) {
    if (bezig) return false;
    bezig = true;
    ronde++;
    feedback = 'Verzenden…';
    const status = inhoud.querySelector('.g-led-staat');
    inhoud.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);
    if (status) status.textContent = feedback;
    try {
      const antwoord = await fetch('/api/ledpaneel', {
        method: 'POST',
        signal:AbortSignal.timeout(30000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(actie),
      });
      const data = await antwoord.json().catch(() => ({}));
      if (!antwoord.ok) throw new Error(data.fout ?? `Server gaf ${antwoord.status}`);
      stand = data as LedStand;
      feedback = stand.bron === 'voorbeeld' ? 'Voorbeeld bijgewerkt' : stand.fout || 'Verzonden';
      if (actie.actie === 'score') scoreBewerkt = false;
      return true;
    } catch (fout) {
      feedback = fout instanceof Error && fout.message ? fout.message : 'Het ledpaneel reageert niet';
      meldFout(feedback);
      return false;
    } finally {
      bezig = false;
      o.opVerandering();
      if (venster.open) teken();
    }
  }

  /** Een tik op een ledtegel. Geeft een belofte, zodat de tegel zolang 'bezig' kan tonen. */
  async function schakel(id: string) {
    const deel = id.slice(LED.length);
    if (deel === 'tekst') return open();
    if (deel === 'score') return open('score');
    if (deel === 'aan') return void (await doe({ actie: stand?.aan ? 'uit' : 'aan' }));
    if (deel === 'voetbal' || deel === 'darts')
      return void (await doe({ actie: stand?.modus === deel ? 'stop' : deel }));
    if (deel === 'stop') return void (await doe({ actie: 'stop' }));
    const b = o.berichten().find((x) => `bericht_${x.id}` === deel);
    if (b) await doe({ actie: 'tekst', tekst: b.tekst, kleur: b.kleur, lopend: b.lopend });
  }

  function open(deel?: 'score' | 'live') {
    feedback = '';
    pagina = deel ?? 'tekst';
    teken();
    if (!venster.open) venster.showModal();
    const doel = venster.querySelector<HTMLElement>('.g-led-tabs [aria-pressed=true]');
    doel?.focus();
  }

  function teken() {
    const s = stand;
    const studio = !!s?.kan.darts;
    if (pagina === 'score' && !s?.kan.score) pagina = 'tekst';
    const huidigeScore = s?.tekst?.match(/^(\d{1,3})\s*-\s*(\d{1,3})$/);
    if (!scoreBewerkt && huidigeScore) score = { a: Number(huidigeScore[1]), b: Number(huidigeScore[2]) };
    const delen: HTMLElement[] = [];
    // Wat er nu op staat, als een smalle donkere strook zoals het paneel zelf.
    const voorbeeld = maak('div', 'g-led-voorbeeld');
    voorbeeld.dataset.aan = String(s?.aan !== false);
    const regel = maak('span', undefined, s?.aan === false ? '' : (s?.tekst ?? ''));
    voorbeeld.append(regel);
    voorbeeld.setAttribute('aria-label', `Op het paneel: ${ledRegel(s) || 'onbekend'}`);
    const status = maak('p', 'g-klein g-led-staat');
    status.setAttribute('role', 'status');
    function preview() {
      const invoer = pagina === 'tekst' && concept.trim() !== '';
      const proef = invoer || pagina === 'score';
      const tekst = invoer
        ? concept.trim()
        : pagina === 'score'
          ? score.a + ' - ' + score.b
          : s?.aan === false
            ? ''
            : (s?.tekst ?? '');
      regel.textContent = tekst;
      regel.style.color = invoer && studio ? kleur : !proef && s?.modus === 'tekst' ? s?.kleur || 'white' : 'white';
      voorbeeld.dataset.aan = String(proef || s?.aan !== false);
      voorbeeld.dataset.loop = String(
        !!tekst && (invoer ? (studio && lopend) || tekst.length > 6 : !proef && s?.lopend),
      );
      voorbeeld.style.setProperty(
        '--duur',
        (Math.max(4, tekst.length * 0.7) * (130 - (invoer ? snelheid : (s?.snelheid ?? 60)))) / 65 + 's',
      );
      voorbeeld.setAttribute('aria-label', (proef ? 'Voorbeeld ' : 'Paneel ') + tekst);
      status.textContent = [
        proef ? 'Voorbeeld' : '',
        feedback,
        ledRegel(s) || 'Geen paneel',
        s?.bron === 'home-assistant' ? 'Via Home Assistant' : s?.bron === 'led-studio' ? 'LED Studio' : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    preview();
    const tabs = maak('div', 'g-led-tabs');
    for (const [id, titel] of [
      ['tekst', 'Bericht'],
      ['score', 'Score'],
      ['live', 'Live'],
    ] as const) {
      if (id === 'score' && !s?.kan.score) continue;
      const b = knop(titel, '', () => {
        pagina = id;
        feedback = '';
        teken();
        inhoud.querySelector<HTMLButtonElement>('.g-led-tabs [aria-pressed=true]')?.focus();
      });
      b.setAttribute('aria-pressed', String(pagina === id));
      tabs.append(b);
    }
    delen.push(voorbeeld, status, tabs);
    if (s?.fout) delen.push(maak('p', 'g-klein g-led-let-op', s.fout));

    // Tekst
    const vorm = maak('form', 'g-led-vorm');
    const labelRij = maak('div', 'g-led-label');
    const label = maak('label', 'lbl', 'Tekst');
    label.htmlFor = 'led-tekst';
    const veld = maak('input', 'inst-veld');
    veld.id = 'led-tekst';
    veld.maxLength = 80;
    veld.placeholder = 'Bijvoorbeeld: Eten is klaar';
    veld.autocomplete = 'off';
    veld.value = concept;
    const teller = maak('span', 'g-klein g-led-teller', `${concept.length}/80`);
    veld.addEventListener('input', () => {
      concept = veld.value;
      feedback = '';
      preview();
      teller.textContent = `${veld.value.length}/80`;
    });
    const kleuren = maak('div', 'g-led-kleuren');
    kleuren.setAttribute('role', 'radiogroup');
    kleuren.setAttribute('aria-label', 'Kleur');
    for (const [waarde, naam] of KLEUREN) {
      const k = knop(
        '',
        'g-led-kleur',
        () => {
          kleur = waarde;
          preview();
          for (const ander of kleuren.children) ander.setAttribute('aria-checked', String(ander === k));
        },
        naam,
      );
      k.setAttribute('role', 'radio');
      k.setAttribute('aria-checked', String(waarde === kleur));
      k.style.setProperty('--kleur', waarde);
      kleuren.append(k);
    }
    const loopRij = maak('label', 'g-led-loop');
    const loop = maak('input');
    loop.type = 'checkbox';
    loop.checked = lopend;
    loop.addEventListener('change', () => {
      lopend = loop.checked;
      preview();
    });
    loopRij.append(loop, document.createTextNode(' Lopende tekst (langer dan 6 tekens loopt altijd)'));
    const knoppen = maak('div', 'g-knoppen');
    const zet = maak('button', 'g-pil g-sterk-knop', 'Op paneel zetten');
    zet.type = 'submit';
    const bewaar = knop(bewerkId ? 'Wijziging bewaren' : 'Bewaren als bericht', 'g-pil g-mat', async () => {
      const tekst = veld.value.trim();
      if (!tekst) return veld.focus();
      const lijst = o.berichten();
      if (!bewerkId && lijst.length >= 20) return meldFout('Hooguit 20 berichten');
      const nieuw = { id: bewerkId ?? Math.random().toString(36).slice(2, 10), tekst, kleur, lopend };
      if (bewerkId && !lijst.some((b) => b.id === bewerkId)) {
        feedback = 'Bericht is verwijderd';
        preview();
        return;
      }
      if (
        !(await o.bewaarBerichten(bewerkId ? lijst.map((b) => (b.id === bewerkId ? nieuw : b)) : [...lijst, nieuw]))
      ) {
        feedback = 'Bewaren mislukt';
        preview();
        return;
      }
      bewerkId = null;
      concept = '';
      feedback = 'Bericht bewaard';
      teken();
    });
    knoppen.append(zet, bewaar);
    labelRij.append(label, teller);
    vorm.append(labelRij, veld);
    if (studio) {
      const tempo = maak('input');
      tempo.type = 'range';
      tempo.min = '1';
      tempo.max = '100';
      tempo.value = String(snelheid);
      const rij = maak('label', 'g-led-tempo');
      const getal = maak('span', 'g-klein', String(snelheid));
      tempo.oninput = () => {
        snelheid = Number(tempo.value);
        getal.textContent = tempo.value;
        preview();
      };
      rij.append('Snelheid', tempo, getal);
      vorm.append(kleuren, loopRij, rij);
    } else vorm.append(maak('p', 'g-klein', 'Je stuurt platte tekst. Voor kleur en snelheid is LED Studio nodig.'));
    if (bewerkId)
      knoppen.append(
        knop('Annuleren', 'g-pil g-mat', () => {
          bewerkId = null;
          concept = '';
          teken();
        }),
      );
    vorm.append(knoppen);
    vorm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tekst = veld.value.trim();
      if (!tekst) return veld.focus();
      zet.disabled = true;
      if ((await doe({ actie: 'tekst', tekst, kleur, lopend, snelheid })) && !bewerkId) concept = '';
      teken();
      zet.disabled = false;
    });
    if (pagina === 'tekst') delen.push(vorm);

    // Score
    if (s?.kan.score && pagina === 'score') {
      const blok = maak('section', 'g-led-score');
      blok.setAttribute('aria-label', 'Scorebord');
      blok.append(maak('h3', 'lbl', 'Score'));
      const rij = maak('div', 'g-led-score-rij');
      const kant = (zijde: 'a' | 'b', naam: string) => {
        const vak = maak('div', 'g-led-teller-vak');
        const getal = maak('span', 'g-led-getal', String(score[zijde]));
        getal.setAttribute('aria-live', 'polite');
        const stap = (n: number) => () => {
          if (bezig) return;
          const nieuw = Math.max(0, Math.min(999, score[zijde] + n));
          if (nieuw === score[zijde]) return;
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          feedback = '';
          score[zijde] = nieuw;
          getal.textContent = String(nieuw);
          preview();
          undo.disabled = false;
        };
        vak.append(
          knop('−', 'g-pil g-mat', stap(-1), `${naam} min één`),
          getal,
          knop('+', 'g-pil g-mat', stap(1), `${naam} plus één`),
        );
        return vak;
      };
      const undo = knop('Herstel', 'g-pil g-mat', () => {
        score = historie.pop() ?? score;
        scoreBewerkt = true;
        feedback = '';
        teken();
      });
      undo.disabled = !historie.length;
      rij.append(kant('a', 'Links'), maak('span', 'g-led-streep', '–'), kant('b', 'Rechts'));
      const acties = maak('div', 'g-knoppen');
      acties.append(
        knop('Op paneel', 'g-pil g-sterk-knop', () => void doe({ actie: 'score', a: score.a, b: score.b })),
        undo,
        knop('Wissel kanten', 'g-pil g-mat', () => {
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          score = { a: score.b, b: score.a };
          teken();
        }),
        knop('Op nul', 'g-pil g-mat', () => {
          historie = [...historie.slice(-49), { ...score }];
          scoreBewerkt = true;
          score = { a: 0, b: 0 };
          teken();
        }),
      );
      blok.append(rij, acties);
      delen.push(blok);
    }

    // Eigen berichten
    const berichten = o.berichten();
    if (berichten.length && pagina === 'tekst') {
      const blok = maak('section', 'g-led-berichten');
      blok.append(
        maak('h3', 'lbl', 'Berichten'),
        maak('p', 'g-klein', 'Zet ze als tegel op Vandaag via Bewerken › Tegel toevoegen.'),
      );
      for (const b of berichten) {
        const rij = maak('div', 'g-led-bericht');
        const naam = maak('span', 'g-led-bericht-tekst', b.tekst);
        naam.style.setProperty('--kleur', b.kleur);
        rij.append(
          naam,
          knop(
            'Bewerk',
            'g-pil g-mat',
            () => {
              bewerkId = b.id;
              concept = b.tekst;
              kleur = b.kleur;
              lopend = b.lopend;
              teken();
              inhoud.querySelector('input')?.focus();
            },
            'Bewerk ' + b.tekst,
          ),
          knop(
            'Op paneel',
            'g-pil g-mat',
            () => void doe({ actie: 'tekst', tekst: b.tekst, kleur: b.kleur, lopend: b.lopend }),
            `${b.tekst} op paneel zetten`,
          ),
          knop(
            '×',
            'g-pil g-mat g-led-weg',
            async () => {
              if (!(await o.bewaarBerichten(o.berichten().filter((x) => x.id !== b.id)))) return;
              if (bewerkId === b.id) bewerkId = null;
              teken();
            },
            `${b.tekst} verwijderen`,
          ),
        );
        blok.append(rij);
      }
      delen.push(blok);
    }

    if (pagina === 'live') {
      const live = maak('section', 'g-led-live');
      live.append(maak('h3', 'lbl', studio ? 'Live volgen' : 'Live koppelen'));
      if (studio) {
        for (const [id, naam] of [
          ['darts', 'Darts'],
          ['voetbal', 'Voetbal'],
        ] as const) {
          if (!s?.kan[id]) continue;
          const aan = s.modus === id;
          const b = knop(
            naam + (aan ? ' stoppen' : ' volgen'),
            'g-pil g-mat',
            () => void doe({ actie: aan ? 'stop' : id }),
          );
          b.setAttribute('aria-pressed', String(aan));
          live.append(b);
        }
        live.append(
          maak(
            'p',
            'g-klein',
            s?.modus === 'darts'
              ? [s.spel, s.tekst, s.hint].filter(Boolean).join(' · ')
              : 'Darts volgt de gekoppelde partij. Voetbal volgt automatisch de wedstrijd.',
          ),
        );
      } else
        live.append(
          maak(
            'p',
            'g-klein',
            'Atlas gebruikt Home Assistant. Verbind LED Studio via LED_URL en LED_KEY op de Atlas-server om darts en voetbal te volgen.',
          ),
        );
      const link = maak('a', 'g-pil g-mat', 'Open Darts ↗');
      link.href = 'https://darts.poulekings.nl/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const studioLink = maak('a', 'g-pil g-mat', 'LED Studio ↗');
      studioLink.href = 'https://led.poulekings.nl/';
      studioLink.target = '_blank';
      studioLink.rel = 'noopener noreferrer';
      live.append(
        link,
        studioLink,
        knop('Vernieuwen', 'g-pil g-mat', () => void laad()),
      );
      delen.push(live);
    }
    // Stop en aan/uit onderaan, zoals in LED Studio.
    const onder = maak('div', 'g-knoppen g-led-onder');
    if (pagina !== 'live' && (s?.modus === 'voetbal' || s?.modus === 'darts'))
      onder.append(knop('Live koppeling stoppen', 'g-pil g-mat', () => void doe({ actie: 'stop' })));
    if (s?.bron)
      onder.append(
        knop(s.aan ? 'Paneel uit' : 'Paneel aan', 'g-pil g-mat', () => void doe({ actie: s.aan ? 'uit' : 'aan' })),
      );
    delen.push(onder);

    const focus = document.activeElement?.id;
    const selectie =
      document.activeElement instanceof HTMLInputElement && focus === 'led-tekst'
        ? ([document.activeElement.selectionStart, document.activeElement.selectionEnd] as const)
        : null;
    inhoud.replaceChildren(...delen);
    if (focus === 'led-tekst') {
      veld.focus({ preventScroll: true });
      if (selectie) veld.setSelectionRange(...selectie);
    }
  }

  function kaart() {
    const vak = maak('div', 'g-tegel-vak led-kaart');
    const s = stand;
    const live = s?.modus === 'darts' || s?.modus === 'voetbal';
    const tekst = !s?.bereikbaar ? 'Offline' : s.aan === false ? 'Uit' : s.tekst || s.spel || 'Ledpaneel';
    const scherm = knop(
      '', 'g-tegel g-led-voorbeeld',
      () => open(live ? 'live' : s?.modus === 'score' ? 'score' : undefined),
      'Ledpaneel openen · ' + (ledRegel(s) || tekst),
    );
    scherm.dataset.focus = 'ledpaneel.aan';
    scherm.setAttribute('aria-haspopup', 'dialog');
    const rust = !s?.bereikbaar || s.aan === false;
    const speler = !rust && s.modus === 'darts' && s.spel
      ? tekst.match(/^(.+?)\s+(?:·\s*)?(\S+)$/)
      : null;
    const regel = (waarde: string, klasse = '') => {
      const lijn = maak('span', klasse, waarde);
      // Houd de hele score in beeld, ook op een smalle telefoon.
      lijn.style.setProperty('--led-maat', 128 / Math.max(1, Array.from(waarde).length) + 'cqw');
      return lijn;
    };
    if (speler) {
      scherm.append(regel(speler[1], 'led-speler'), regel(speler[2], 'led-score'));
    } else {
      const lijn = regel(tekst, rust ? 'led-rust' : '');
      if (!rust && s.kleur && s.modus === 'tekst') lijn.style.color = s.kleur;
      if (!rust && s.modus === 'tekst' && (s.lopend || tekst.length > 15)) {
        scherm.dataset.loop = 'true';
        scherm.style.setProperty('--duur', Math.max(6, tekst.length * 0.45) + 's');
      }
      scherm.append(lijn);
    }
    vak.append(scherm);
    return vak;
  }
  return { kaart, laad, schakel, open, stand: () => stand, tegels: () => ledTegels(stand, o.berichten()) };
}
