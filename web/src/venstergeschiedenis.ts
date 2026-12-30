// Terug sluit het bovenste venster. Elk open venster krijgt een eigen plek in de browsergeschiedenis; het adres blijft
// gelijk, dus het tabblad en de leespositie eronder veranderen niet. Sluit je met × of Escape, dan verdwijnt die plek weer.

type Vraag = { moet: () => boolean; stel: (naSluiten?: () => void) => void };
type Open = { venster: HTMLDialogElement; adres: string; vraag?: Vraag; sluit?: () => void };

const stand = () => Number(history.state?.atlasVenster) || 0;
const open: Open[] = [];
let wachtrij: (() => void)[] = [];
/** Het aantal vensterplekken tot en met de huidige plek in de geschiedenis. */
let diep = stand();
let onderweg = false;
let wachtOpAdres = false;
let daarna: (() => void) | undefined;
let klok: ReturnType<typeof setTimeout> | undefined;

function ga(stappen: number, na?: () => void) {
  onderweg = true;
  daarna = na;
  // Lukt teruggaan niet (geen geschiedenis), dan blijft Atlas niet wachten.
  klok = setTimeout(aangekomen, 1000);
  history.go(stappen);
}

function aangekomen() {
  clearTimeout(klok);
  onderweg = false;
  diep = stand();
  const na = daarna;
  daarna = undefined;
  na?.();
  stemAf();
}

/** Laat de geschiedenis weer kloppen met de vensters die open zijn. */
function stemAf() {
  if (onderweg) return;
  for (let i = open.length - 1; i >= 0; i--) if (!open[i].venster.open) open.splice(i, 1);
  if (diep > open.length) return ga(open.length - diep);
  try {
    // De pagina eronder staat al goed; laat de browser bij teruggaan niet zelf naar een oude plek scrollen.
    if (diep < open.length) history.scrollRestoration = 'manual';
    while (diep < open.length) history.pushState({ atlasVenster: ++diep }, '');
  } catch { /* Geen geschiedenis, geen probleem. */ }
  if (open.length) return;
  // De browser kan na popstate nog scroll herstellen. Rond dit af buiten die gebeurtenis.
  if (history.scrollRestoration === 'manual') setTimeout(rondAf, 0);
  else rondAf();
}

function rondAf() {
  if (onderweg || open.length) return;
  history.scrollRestoration = 'auto';
  const klaar = wachtrij;
  wachtrij = [];
  for (const doe of klaar) doe();
}

window.addEventListener('popstate', (event) => {
  if (onderweg) return aangekomen();
  const adres = location.hash;
  const laatste = open.at(-1);
  // Een ingetikt adres maakt een nieuwe stap boven het venster. Ga terug naar het formulier voor de sluitvraag.
  if (laatste?.venster.open && event.state === null && adres !== laatste.adres
    && /^#(?:huis(?:\/(?:ruimtes|apparaten|regels))?|vandaag|cameras|media)$/.test(adres)) {
    wachtOpAdres = true;
    return ga(-1, () => {
      wachtOpAdres = false;
      const navigeer = () => document.dispatchEvent(new CustomEvent('atlas-nieuw-adres', { detail: adres }));
      const vraag = [...open].reverse().find((laag) => laag.venster.open && laag.vraag?.moet())?.vraag;
      if (vraag) vraag.stel(navigeer);
      else naVensters(navigeer);
    });
  }
  diep = stand();
  while (open.length > diep) {
    const { venster, vraag, sluit } = open[open.length - 1];
    if (venster.open && vraag?.moet()) {
      // Eerst terug naar de plek van dit venster, daarna pas de vraag stellen.
      return ga(open.length - diep, () => vraag.stel());
    }
    open.pop();
    if (venster.open) (sluit ?? (() => venster.close()))();
  }
  stemAf();
});
document.addEventListener('close', stemAf, true);

/** Meld een venster dat net open is. Met `vraag` controleert Atlas eerst of het zomaar dicht mag. */
export function volgVenster(venster: HTMLDialogElement, vraag?: Vraag) {
  const bekend = open.find((o) => o.venster === venster && !o.sluit);
  if (bekend) bekend.vraag = vraag ?? bekend.vraag;
  else open.push({ venster, vraag, adres: location.hash });
  stemAf();
}

/** Een tijdelijk uitgeklapt deel binnen een venster krijgt zijn eigen Terug-stap. */
export function volgLaag(venster: HTMLDialogElement, sluit: () => void, vraag?: Vraag) {
  const laag = { venster, sluit, vraag, adres: location.hash };
  open.push(laag);
  stemAf();
  return () => {
    const index = open.indexOf(laag);
    if (index < 0) return;
    open.splice(index, 1);
    stemAf();
  };
}

export const adresInBehandeling = () => wachtOpAdres;

export function laatstGeopendVenster() {
  return open.filter(({ venster }) => venster.open).at(-1)?.venster;
}

document.addEventListener('atlas-venster', (e) => volgVenster(e.target as HTMLDialogElement));

/** Sluit open vensters en voer dit uit zodra de geschiedenis weer op de pagina zelf staat. */
export function naVensters(doe: () => void) {
  wachtrij.push(doe);
  for (const { venster } of [...open].reverse()) if (venster.open) venster.close();
  stemAf();
}

// Na herladen zijn alle vensters dicht: ruim hun plekken op.
stemAf();
