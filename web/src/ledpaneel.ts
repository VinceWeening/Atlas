// Het ledpaneel als tegels: aan/uit, tekst, voetbal en darts volgen, score, stop, en eigen berichten die je met één
// tik op het paneel zet. Alle tegels kun je net als lampen met + Tegels op Vandaag zetten. Tik op Tekst of Score, of houd een
// ledtegel lang ingedrukt, voor het venster met tekst, kleur, lopende tekst, score en je berichten.
import { meldFout } from './melding';
import type { TegelApparaat } from './tegels';

export type LedStand = {
  bron: 'led-studio' | 'home-assistant' | 'voorbeeld' | null;
  bereikbaar: boolean;
  aan: boolean | null;
  modus: 'tekst' | 'score' | 'darts' | 'voetbal' | null;
  tekst: string | null;
  brug: boolean | null;
  fout: string | null;
  kan: { voetbal: boolean; darts: boolean; score: boolean };
};
export type Bericht = { id: string; tekst: string; kleur: string; lopend: boolean };
type Actie =
  | { actie: 'aan' | 'uit' | 'voetbal' | 'darts' | 'stop' }
  | { actie: 'tekst'; tekst: string; kleur?: string; lopend?: boolean }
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

const MODUS: Record<string, string> = { tekst: 'Tekst', score: 'Score', darts: 'Volgt darts', voetbal: 'Volgt voetbal' };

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

/** Korte regel over wat het paneel nu doet, voor onder de kop en op de aan/uit-tegel. */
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
  const t = (id: string, naam: string, tekst: string, aan: boolean | null, bediening: 'schakel' | 'start'): TegelApparaat => ({
    id: LED + id,
    naam,
    soort: 'ledpaneel',
    tekst,
    aan,
    bediening,
    bereikbaar: kan,
  });
  const lijst = [t('aan', 'Ledpaneel', s.aan === null ? 'Aan/uit' : s.aan ? 'Aan' : 'Uit', s.aan, 'schakel'), t('tekst', 'Tekst', 'Typ iets', null, 'start')];
  if (s.kan.voetbal) lijst.push(t('voetbal', 'Voetbal volgen', s.modus === 'voetbal' ? 'Live' : 'Uit', s.modus === 'voetbal', 'schakel'));
  if (s.kan.darts) lijst.push(t('darts', 'Darts volgen', s.modus === 'darts' ? 'Live' : 'Uit', s.modus === 'darts', 'schakel'));
  if (s.kan.score) lijst.push(t('score', 'Scorebord', s.modus === 'score' && s.tekst ? s.tekst : 'Tellen', s.modus === 'score', 'start'));
  if (s.kan.voetbal || s.kan.darts) lijst.push(t('stop', 'Stop live', 'Laat staan wat er staat', null, 'start'));
  for (const b of berichten) lijst.push(t(`bericht_${b.id}`, b.tekst, 'Op paneel zetten', null, 'start'));
  return lijst;
}

type Opties = {
  berichten: () => Bericht[];
  bewaarBerichten: (lijst: Bericht[]) => Promise<void>;
  /** Na een nieuwe stand: tegels opnieuw tekenen. */
  opVerandering: () => void;
};

export function maakLedpaneel(o: Opties) {
  let stand: LedStand | null = null;
  let score = { a: 0, b: 0 };
  let kleur = KLEUREN[0][0];
  let lopend = false;
  /** Wat je aan het typen bent; blijft staan als het venster opnieuw getekend wordt. */
  let concept = '';

  const venster = maak('dialog', 'gl g-venster instellingen g-details g-led');
  venster.setAttribute('aria-labelledby', 'led-titel');
  const binnen = maak('div', 'gl-in paneel');
  const kop = maak('div', 'kop');
  const titel = maak('h2', 'kamer-naam', 'Ledpaneel');
  titel.id = 'led-titel';
  const sluit = knop('', 'tv-sluit', () => venster.close(), 'Ledpaneel sluiten');
  sluit.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  kop.append(titel, sluit);
  const inhoud = maak('div', 'g-led-inhoud');
  binnen.append(kop, inhoud);
  venster.append(binnen);
  venster.addEventListener('click', (e) => e.target === venster && venster.close());
  (document.querySelector('.g-app') ?? document.body).append(venster);

  async function laad() {
    try {
      const antwoord = await fetch('/api/ledpaneel');
      if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
      stand = (await antwoord.json()) as LedStand;
    } catch (fout) {
      console.warn('Ledpaneel niet geladen', fout);
    }
    o.opVerandering();
    if (venster.open) teken();
  }

  async function doe(actie: Actie) {
    try {
      const antwoord = await fetch('/api/ledpaneel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(actie) });
      const data = await antwoord.json().catch(() => ({}));
      if (!antwoord.ok) throw new Error(data.fout ?? `Server gaf ${antwoord.status}`);
      stand = data as LedStand;
      return true;
    } catch (fout) {
      meldFout(fout instanceof Error && fout.message ? fout.message : 'Het ledpaneel reageert niet');
      return false;
    } finally {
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
    if (deel === 'voetbal' || deel === 'darts') return void (await doe({ actie: stand?.modus === deel ? 'stop' : deel }));
    if (deel === 'stop') return void (await doe({ actie: 'stop' }));
    const b = o.berichten().find((x) => `bericht_${x.id}` === deel);
    if (b) await doe({ actie: 'tekst', tekst: b.tekst, kleur: b.kleur, lopend: b.lopend });
  }

  function open(deel?: 'score') {
    teken();
    if (!venster.open) venster.showModal();
    const doel = deel === 'score' ? venster.querySelector<HTMLElement>('.g-led-score button') : venster.querySelector<HTMLElement>('#led-tekst');
    doel?.focus();
  }

  function teken() {
    const s = stand;
    const delen: HTMLElement[] = [];
    // Wat er nu op staat, als een smalle donkere strook zoals het paneel zelf.
    const voorbeeld = maak('div', 'g-led-voorbeeld');
    voorbeeld.dataset.aan = String(s?.aan !== false);
    const regel = maak('span', undefined, s?.aan === false ? '' : (s?.tekst ?? ''));
    voorbeeld.append(regel);
    voorbeeld.setAttribute('aria-label', `Op het paneel: ${ledRegel(s) || 'onbekend'}`);
    delen.push(voorbeeld, maak('p', 'g-klein g-led-staat', ledRegel(s) || 'Geen ledpaneel gevonden'));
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
      teller.textContent = `${veld.value.length}/80`;
    });
    const kleuren = maak('div', 'g-led-kleuren');
    kleuren.setAttribute('role', 'radiogroup');
    kleuren.setAttribute('aria-label', 'Kleur');
    for (const [waarde, naam] of KLEUREN) {
      const k = knop('', 'g-led-kleur', () => {
        kleur = waarde;
        for (const ander of kleuren.children) ander.setAttribute('aria-checked', String(ander === k));
      }, naam);
      k.setAttribute('role', 'radio');
      k.setAttribute('aria-checked', String(waarde === kleur));
      k.style.setProperty('--kleur', waarde);
      kleuren.append(k);
    }
    const loopRij = maak('label', 'g-led-loop');
    const loop = maak('input');
    loop.type = 'checkbox';
    loop.checked = lopend;
    loop.addEventListener('change', () => { lopend = loop.checked; });
    loopRij.append(loop, document.createTextNode(' Lopende tekst (langer dan 6 tekens loopt altijd)'));
    const knoppen = maak('div', 'g-knoppen');
    const zet = maak('button', 'g-pil g-sterk-knop', 'Op paneel zetten');
    zet.type = 'submit';
    const bewaar = knop('Bewaren als bericht', 'g-pil g-mat', async () => {
      const tekst = veld.value.trim();
      if (!tekst) return veld.focus();
      const lijst = o.berichten();
      if (lijst.length >= 20) return meldFout('Hooguit 20 berichten');
      await o.bewaarBerichten([...lijst, { id: Math.random().toString(36).slice(2, 10), tekst, kleur, lopend }]);
      teken();
    });
    knoppen.append(zet, bewaar);
    labelRij.append(label, teller);
    vorm.append(labelRij, veld, kleuren, loopRij, knoppen);
    vorm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tekst = veld.value.trim();
      if (!tekst) return veld.focus();
      zet.disabled = true;
      if (await doe({ actie: 'tekst', tekst, kleur, lopend })) concept = '';
      teken();
      zet.disabled = false;
    });
    delen.push(vorm);

    // Score
    if (s?.kan.score) {
      const blok = maak('section', 'g-led-score');
      blok.setAttribute('aria-label', 'Scorebord');
      blok.append(maak('h3', 'lbl', 'Score'));
      const rij = maak('div', 'g-led-score-rij');
      const kant = (zijde: 'a' | 'b', naam: string) => {
        const vak = maak('div', 'g-led-teller-vak');
        const getal = maak('span', 'g-led-getal', String(score[zijde]));
        getal.setAttribute('aria-live', 'polite');
        const stap = (n: number) => () => {
          score[zijde] = Math.max(0, Math.min(999, score[zijde] + n));
          getal.textContent = String(score[zijde]);
        };
        vak.append(knop('−', 'g-pil g-mat', stap(-1), `${naam} min één`), getal, knop('+', 'g-pil g-mat', stap(1), `${naam} plus één`));
        return vak;
      };
      rij.append(kant('a', 'Links'), maak('span', 'g-led-streep', '–'), kant('b', 'Rechts'));
      const acties = maak('div', 'g-knoppen');
      acties.append(
        knop('Op paneel', 'g-pil g-sterk-knop', () => void doe({ actie: 'score', a: score.a, b: score.b })),
        knop('Op nul', 'g-pil g-mat', () => { score = { a: 0, b: 0 }; teken(); }),
      );
      blok.append(rij, acties);
      delen.push(blok);
    }

    // Eigen berichten
    const berichten = o.berichten();
    if (berichten.length) {
      const blok = maak('section', 'g-led-berichten');
      blok.append(maak('h3', 'lbl', 'Berichten'), maak('p', 'g-klein', 'Zet ze als tegel op Vandaag via Bewerken › Tegel toevoegen.'));
      for (const b of berichten) {
        const rij = maak('div', 'g-led-bericht');
        const naam = maak('span', 'g-led-bericht-tekst', b.tekst);
        naam.style.setProperty('--kleur', b.kleur);
        rij.append(
          naam,
          knop('Op paneel', 'g-pil g-mat', () => void doe({ actie: 'tekst', tekst: b.tekst, kleur: b.kleur, lopend: b.lopend }), `${b.tekst} op paneel zetten`),
          knop('×', 'g-pil g-mat g-led-weg', async () => {
            await o.bewaarBerichten(o.berichten().filter((x) => x.id !== b.id));
            teken();
          }, `${b.tekst} verwijderen`),
        );
        blok.append(rij);
      }
      delen.push(blok);
    }

    // Stop en aan/uit onderaan, zoals in LED Studio.
    const onder = maak('div', 'g-knoppen g-led-onder');
    if (s?.kan.voetbal || s?.kan.darts) onder.append(knop('Live koppeling stoppen', 'g-pil g-mat', () => void doe({ actie: 'stop' })));
    if (s?.bron) onder.append(knop(s.aan ? 'Paneel uit' : 'Paneel aan', 'g-pil g-mat', () => void doe({ actie: s.aan ? 'uit' : 'aan' })));
    delen.push(onder);

    const focus = document.activeElement?.id;
    inhoud.replaceChildren(...delen);
    if (focus === 'led-tekst') venster.querySelector<HTMLElement>('#led-tekst')?.focus();
  }

  return { laad, schakel, open, stand: () => stand, tegels: () => ledTegels(stand, o.berichten()) };
}
