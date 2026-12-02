export type Thema = 'systeem' | 'licht' | 'donker';
const systeem = matchMedia('(prefers-color-scheme: light)');
let thema: Thema = 'systeem';
let minderGlas = false;
try {
  const bewaard = localStorage.getItem('atlas-thema');
  if (bewaard === 'licht' || bewaard === 'donker') thema = bewaard;
  minderGlas = localStorage.getItem('atlas-minder-glas') === 'true';
} catch { /* De keuze werkt ook zonder browseropslag, tot de pagina sluit. */ }

function toepassen() {
  const licht = thema === 'licht' || (thema === 'systeem' && systeem.matches);
  document.documentElement.dataset.thema = licht ? 'licht' : 'donker';
  document.documentElement.style.colorScheme = licht ? 'light' : 'dark';
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = licht ? '#e9eef6' : '#0b1120';
  });
  document.documentElement.classList.toggle('minder-glas', minderGlas);
}
export const uiterlijk = () => ({ thema, minderGlas });
/** Geeft aan of de keuze ook voor een volgende keer kon worden bewaard. */
export function kiesUiterlijk(keuze: { thema?: Thema; minderGlas?: boolean }): boolean {
  thema = keuze.thema ?? thema;
  minderGlas = keuze.minderGlas ?? minderGlas;
  toepassen();
  try {
    localStorage.setItem('atlas-thema', thema);
    localStorage.setItem('atlas-minder-glas', String(minderGlas));
    return true;
  } catch { return false; }
}
systeem.addEventListener('change', toepassen);
toepassen();
