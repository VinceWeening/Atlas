// Het ledpaneel als tegels: aan/uit, tekst, voetbal en darts volgen, score, stop, en eigen berichten die je met één
// tik op het paneel zet. Alle tegels kun je net als lampen met + Tegels op Vandaag zetten. Tik op Tekst of Score, of houd een
// ledtegel lang ingedrukt, voor het venster met tekst, kleur, lopende tekst, score en je berichten.
import { openNaLaden } from './vensterladen';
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
export function controleerStand(data: LedStand) {
  if (!data?.kan || typeof data.bereikbaar !== 'boolean' || (data.tekst !== null && typeof data.tekst !== 'string') ||
      ![data.kan.score, data.kan.voetbal, data.kan.darts].every(v => typeof v === 'boolean'))
    throw new Error(data?.fout || 'Geen volledige stand ontvangen. Probeer opnieuw.');
  return data;
}

/** `snelheid` ontbreekt bij berichten van vóór ronde 18; die lopen op de standaardsnelheid. */
export type Bericht = { id: string; tekst: string; kleur: string; lopend: boolean; snelheid?: number };
export const STANDAARD_SNELHEID = 60;
/** Loopt deze tekst? Langer dan zes tekens past niet op het paneel en loopt altijd, net als in LED Studio. */
export const loopt = (tekst: string, lopend: boolean) => lopend || tekst.trim().length > 6;
/** De opdracht voor een tekst: vanuit het formulier, de lijst en een tegel op Vandaag precies dezelfde. */
export const tekstOpdracht = (b: Omit<Bericht, 'id'>) => ({
  actie: 'tekst' as const,
  tekst: b.tekst,
  kleur: b.kleur,
  lopend: loopt(b.tekst, b.lopend),
  snelheid: b.snelheid ?? STANDAARD_SNELHEID,
});
export const LED = 'ledpaneel.';
export const isLed = (id: string) => id.startsWith(LED);

const MODUS: Record<string, string> = {
  tekst: 'Tekst',
  score: 'Score',
  darts: 'Volgt darts',
  voetbal: 'Volgt voetbal',
};

export function maak<K extends keyof HTMLElementTagNameMap>(tag: K, klasse?: string, inhoud?: string) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (inhoud !== undefined) el.textContent = inhoud;
  return el;
}
export function knop(tekst: string, klasse: string, klik: () => void, label?: string) {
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

export type LedOpties = {
  kiesBericht: () => void;
  berichten: () => Bericht[];
  bewaarBerichten: (lijst: Bericht[]) => Promise<boolean>;
  /** Na een nieuwe stand: tegels opnieuw tekenen. */
  opVerandering: () => void;
};

export type LedModel = { stand: LedStand | null; bezig: boolean; ronde: number };

export function maakLedpaneel(o: LedOpties) {
  const model: LedModel = { stand: null, bezig: false, ronde: 0 };
  let bediening: ReturnType<typeof import('./ledvenster').maakLedvenster> | undefined;
  async function venster() {
    const { maakLedvenster } = await import('./ledvenster');
    return bediening ??= maakLedvenster(o, model, laad);
  }
  function open(deel?: 'score' | 'live') {
    return openNaLaden('Ledpaneel', venster, v => v.open(deel));
  }
  async function schakel(id: string) {
    if (id === LED + 'tekst' || id === LED + 'score') return open(id === LED + 'score' ? 'score' : undefined);
    const v = await venster().catch(() => null);
    if (!v) {
      meldFout('Ledpaneel laden is mislukt. Vernieuw de pagina.', 'led-laden', () => location.reload());
      return;
    }
    await v.schakel(id);
  }

  async function laad() {
    if (model.bezig) return;
    const nu = ++model.ronde;
    const oud = JSON.stringify(model.stand);
    try {
      const antwoord = await fetch('/api/ledpaneel',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if (!antwoord.ok) throw new Error(`Server gaf ${antwoord.status}`);
      const data = (await antwoord.json()) as LedStand;
      if (nu !== model.ronde || oud === JSON.stringify(data)) return;
      model.stand = controleerStand(data);
    } catch (fout) {
      if (nu !== model.ronde) return;
      if (model.stand) model.stand = { ...model.stand, bereikbaar: false, fout: 'Geen verbinding met Atlas' };
    }
    o.opVerandering();
    bediening?.ververs();
  }

  function kaart() {
    const vak = maak('div', 'g-tegel-vak led-kaart');
    const s = model.stand;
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
  return { kaart, laad, schakel, open, stand: () => model.stand, tegels: () => ledTegels(model.stand, o.berichten()) };
}
