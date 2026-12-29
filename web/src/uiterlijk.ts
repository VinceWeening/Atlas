export type Thema = 'systeem' | 'licht' | 'donker';
/** Donker in de avond: tussen deze tijden is Atlas donker, wat je kleurmodus ook is. */
export type Avond = { aan: boolean; van: string; tot: string };
const systeem = matchMedia('(prefers-color-scheme: light)');
const TIJD = /^([01]\d|2[0-3]):[0-5]\d$/;
let thema: Thema = 'systeem';
let minderGlas = false;
let avond: Avond = { aan: true, van: '22:00', tot: '07:00' };
try {
  const bewaard = localStorage.getItem('atlas-thema');
  if (bewaard === 'licht' || bewaard === 'donker') thema = bewaard;
  minderGlas = localStorage.getItem('atlas-minder-glas') === 'true';
  const a = JSON.parse(localStorage.getItem('atlas-donker-avond') ?? 'null');
  if (a && typeof a.aan === 'boolean' && TIJD.test(a.van) && TIJD.test(a.tot)) avond = { aan: a.aan, van: a.van, tot: a.tot };
} catch { /* De keuze werkt ook zonder browseropslag, tot de pagina sluit. */ }

/** Of het nu avond is volgens de ingestelde tijden. Een periode mag over middernacht heen lopen. */
export function isAvond(nu = new Date()): boolean {
  if (!avond.aan || avond.van === avond.tot) return false;
  const tijd = `${String(nu.getHours()).padStart(2, '0')}:${String(nu.getMinutes()).padStart(2, '0')}`;
  return avond.van < avond.tot ? tijd >= avond.van && tijd < avond.tot : tijd >= avond.van || tijd < avond.tot;
}

function toepassen() {
  const licht = !isAvond() && (thema === 'licht' || (thema === 'systeem' && systeem.matches));
  document.documentElement.dataset.thema = licht ? 'licht' : 'donker';
  document.documentElement.style.colorScheme = licht ? 'light' : 'dark';
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = licht ? '#e9eef6' : '#0b1120';
  });
  document.documentElement.classList.toggle('minder-glas', minderGlas);
}
export const uiterlijk = () => ({ thema, minderGlas, avond });
/** Geeft aan of de keuze ook voor een volgende keer kon worden bewaard. */
export function kiesUiterlijk(keuze: { thema?: Thema; minderGlas?: boolean; avond?: Avond }): boolean {
  thema = keuze.thema ?? thema;
  minderGlas = keuze.minderGlas ?? minderGlas;
  avond = keuze.avond ?? avond;
  toepassen();
  try {
    localStorage.setItem('atlas-thema', thema);
    localStorage.setItem('atlas-minder-glas', String(minderGlas));
    localStorage.setItem('atlas-donker-avond', JSON.stringify(avond));
    return true;
  } catch { return false; }
}
systeem.addEventListener('change', toepassen);
// Elke halve minuut kijken of de avond begint of voorbij is, en meteen als je terugkomt op de pagina.
setInterval(toepassen, 30_000);
document.addEventListener('visibilitychange', toepassen);
toepassen();
