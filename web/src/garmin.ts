// Garmin: energie, stappen en rust uit Garmin Connect via Home Assistant. Alleen lezen; Atlas bewaart niets.
export type Garmin = {
  gekoppeld: boolean;
  laatst: string | null;
  verouderd: boolean;
  metingen: { id: string; naam: string; eenheid: string; waarde: number | null }[];
};

let bezig = false;
/** Haalt de laatste Garmin-waarden op. Null als er al een verzoek loopt. */
export async function haalGarmin(): Promise<Garmin | null> {
  if (bezig) return null;
  bezig = true;
  try {
    const r = await fetch('/api/garmin', { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    if (!r.ok) throw new Error('Garmin niet bereikbaar');
    return (await r.json()) as Garmin;
  } finally {
    bezig = false;
  }
}

export const meting = (g: Garmin | null, id: string) => g?.metingen.find((m) => m.id === id)?.waarde ?? null;

export function energieUitleg(n: number | null) {
  if (n == null) return 'Nog geen meting';
  if (n >= 75) return 'Vol energie';
  if (n >= 50) return 'Genoeg energie over';
  if (n >= 25) return 'Doe het rustig aan';
  return 'Tijd om op te laden';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, klasse: string, tekst?: string) {
  const node = document.createElement(tag);
  if (klasse) node.className = klasse;
  if (tekst !== undefined) node.textContent = tekst;
  return node;
}

const getal = (n: number | null) => (n == null ? '—' : n.toLocaleString('nl-NL'));
const dag = (d: Date) => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
/** Kloktijd; een sync van een andere dag krijgt de datum erbij, zodat oude waarden niet als vandaag lezen. */
const tijd = (iso: string) => {
  const d = new Date(iso);
  const klok = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
  return dag(d) === dag(new Date()) ? klok : `${dag(d)} ${klok}`;
};

/** De inhoud van de Energie-kaart op Vandaag. */
export function garminKaart(g: Garmin) {
  const body = meting(g, 'body_battery');
  const stappen = meting(g, 'steps');
  const doel = meting(g, 'daily_step_goal');
  const rust = meting(g, 'resting_heart_rate');
  const slaap = meting(g, 'sleep_score');

  const kop = el('div', 'g-kaart-kop');
  const sync = el('span', 'g-klein', g.laatst ? `Garmin · ${tijd(g.laatst)}` : 'Garmin');
  if (g.verouderd) {
    sync.textContent = g.laatst ? `Garmin · laatst ${tijd(g.laatst)}` : 'Garmin · niet gesynchroniseerd';
    sync.classList.add('g-let-op');
  }
  kop.append(el('h2', 'g-kaart-titel', 'Energie'), sync);

  const rij = el('div', 'g-energie');
  const omtrek = 2 * Math.PI * 26;
  const deel = body == null ? 0 : (Math.max(0, Math.min(100, body)) / 100) * omtrek;
  const ring = el('span', 'g-ring');
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', body == null ? 'Body Battery: nog geen meting' : `Body Battery ${body} van 100`);
  ring.innerHTML = `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" class="g-ring-baan" stroke-width="7"/><circle cx="32" cy="32" r="26" fill="none" class="g-ring-vul" stroke-width="7" stroke-linecap="round" stroke-dasharray="${deel.toFixed(1)} ${omtrek.toFixed(1)}" transform="rotate(-90 32 32)"/></svg>`;
  ring.append(el('span', 'g-ring-getal', getal(body)));
  const uitleg = el('div', '');
  uitleg.append(el('p', 'g-sterk', 'Body Battery'), el('p', 'g-klein', energieUitleg(body)));
  rij.append(ring, uitleg);

  const raster = el('dl', 'g-meetraster');
  const vak = (waarde: string, label: string) => {
    const v = el('div', '');
    // Label eerst (zoals een lijst hoort), het getal staat via de opmaak er groot boven.
    v.append(el('dt', 'g-klein', label), el('dd', 'g-meetwaarde', waarde));
    return v;
  };
  raster.append(
    vak(getal(stappen), doel ? `stappen van ${getal(doel)}` : 'stappen'),
    vak(getal(rust), 'rusthartslag'),
  );
  const slaapRegel = el('p', 'g-klein', slaap == null ? 'Slaap: nog geen gegevens van je horloge' : `Slaapscore ${slaap} van 100`);
  return [kop, rij, raster, slaapRegel];
}
