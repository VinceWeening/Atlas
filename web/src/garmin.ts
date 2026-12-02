type Garmin = { gekoppeld: boolean; laatst: string | null; verouderd: boolean; metingen: { id: string; naam: string; eenheid: string; waarde: number | null }[] };
const $ = (id: string) => document.getElementById(id)!;
let bezig = false;
export async function laadGarmin() {
  if (bezig) return;
  bezig = true;
  try {
    const r = await fetch('/api/garmin', { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    if (!r.ok) throw new Error('Garmin niet bereikbaar');
    const g: Garmin = await r.json();
    const status = !g.gekoppeld ? 'Koppel Garmin Connect in Home Assistant.'
      : g.verouderd ? 'Synchronisatie nodig' : 'Verbonden met Garmin Connect';
    $('garmin-status').textContent = status;
    const lijst = $('garmin-metingen');
    const getal = (id: string) => g.metingen.find(m => m.id === id)?.waarde ?? null;
    const fmt = (n: number | null) => n === null ? '\u2014' : n.toLocaleString('nl-NL');
    const el = (tag: string, klasse: string, tekst?: string) => {
      const node = document.createElement(tag);
      node.className = klasse;
      if (tekst !== undefined) node.textContent = tekst;
      return node;
    };
    const body = getal('body_battery');
    const ring = el('div', 'garmin-ring');
    ring.style.setProperty('--niveau', String(Math.max(0, Math.min(100, body ?? 0))));
    ring.setAttribute('aria-hidden', 'true');
    const midden = el('div', 'garmin-ring-midden');
    midden.append(el('strong', 'garmin-ring-getal', fmt(body)), el('span', '', 'van 100'));
    ring.append(midden);
    const energie = el('div', 'garmin-energie');
    const uitleg = el('div', 'garmin-energie-tekst');
    uitleg.append(el('span', 'garmin-eyebrow', 'JE ENERGIE'), el('h3', '', 'Body Battery'),
      el('p', '', body === null ? 'Nog geen meting' : 'Energie volgens Garmin'));
    energie.setAttribute('aria-label', `Body Battery: ${body === null ? 'nog geen gegevens' : body + ' van 100'}`);
    energie.append(ring, uitleg);

    const stappen = getal('steps');
    const doel = getal('daily_step_goal');
    const lopen = el('div', 'garmin-stappen');
    const kop = el('div', 'garmin-stappen-kop');
    kop.append(el('span', 'garmin-eyebrow', 'STAPPEN VANDAAG'), el('span', 'garmin-percentage',
      stappen !== null && doel !== null && doel > 0 ? `${Math.round(stappen / doel * 100)}%` : ''));
    const teller = el('div', 'garmin-stappen-teller');
    teller.append(el('strong', '', fmt(stappen)), el('span', '', doel !== null ? ` / ${fmt(doel)}` : ' stappen'));
    lopen.append(kop, teller);
    if (stappen !== null && doel !== null && doel > 0) {
      const progress = document.createElement('progress');
      progress.max = doel;
      progress.value = Math.min(stappen, doel);
      progress.setAttribute('aria-label', `${fmt(stappen)} van ${fmt(doel)} stappen`);
      lopen.append(progress);
    }
    const details = el('dl', 'garmin-details');
    for (const [id, label, unit] of [['resting_heart_rate', 'Rusthartslag', 'bpm'], ['average_stress_level', 'Stress', '/ 100'],
      ['sleep_score', 'Slaapscore', '/ 100'], ['sleep_duration', 'Slaapduur', '']] as const) {
      const n = getal(id);
      const tile = el('div', 'garmin-detail');
      const value = el('dd', '');
      const formatted = id === 'sleep_duration' && n !== null ? `${Math.floor(n / 60)}u ${Math.round(n % 60)}m` : fmt(n);
      value.append(el('strong', '', formatted), el('span', '', n === null ? 'Nog geen gegevens' : unit));
      tile.append(el('dt', '', label), value);
      details.append(tile);
    }
    lijst.replaceChildren(energie, lopen, details);
    $('garmin-blok').classList.toggle('garmin-waarschuwing', g.verouderd || !g.gekoppeld);
    $('garmin-sync').textContent = g.laatst
      ? `Horloge gesynchroniseerd: ${new Date(g.laatst).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Synchroniseer je horloge met Garmin Connect.';
  } catch {
    $('garmin-status').textContent = 'Ophalen mislukt. Getoonde waarden zijn niet bijgewerkt.';
  } finally { bezig = false; }
}
