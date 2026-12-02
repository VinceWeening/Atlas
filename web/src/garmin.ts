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
      : g.verouderd ? 'Gegevens verouderd of nog niet gesynchroniseerd.' : 'Bijgewerkt via Garmin Connect';
    $('garmin-status').textContent = status;
    const lijst = $('garmin-metingen');
    lijst.replaceChildren(...g.metingen.map(m => {
      const rij = document.createElement('div');
      const naam = document.createElement('dt');
      naam.textContent = m.naam;
      const waarde = document.createElement('dd');
      waarde.textContent = m.waarde === null ? 'Nog geen gegevens' : `${m.waarde.toLocaleString('nl-NL')} ${m.eenheid}`;
      rij.append(naam, waarde);
      return rij;
    }));
    $('garmin-sync').textContent = g.laatst
      ? `Horloge gesynchroniseerd: ${new Date(g.laatst).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Synchroniseer je horloge met Garmin Connect.';
  } catch {
    $('garmin-status').textContent = 'Ophalen mislukt. Getoonde waarden zijn niet bijgewerkt.';
  } finally { bezig = false; }
}
