// Na het sluiten van een venster hoort de focus terug op de knop waarmee je het opende. De browser
// doet dat alleen als die knop nog bestaat en focus had toen het venster openging. Tegels en regels
// worden juist opnieuw getekend terwijl het venster open staat (na een schakeling, na een fout, bij
// verversen), en sommige knoppen staan even uit tijdens het openen. Daarom onthoudt Atlas niet het
// element alleen, maar ook waar het stond, en zoekt het de knop van nu weer op. Voor alle vensters.

interface Plek {
  el: HTMLElement;
  /** Het venster waar de knop toen in stond. */
  in: HTMLDialogElement | null;
  id: string;
  /** Omliggende onderdelen met een id, het dichtstbijzijnde eerst. */
  vakken: string[];
  rij?: string;
  focus?: string;
  label: string | null;
  tekst: string;
  tag: string;
}

const RAAK = 'button, a[href], input, select, textarea, summary, [tabindex]';
const recent: Plek[] = [];
const vensters = new WeakMap<HTMLDialogElement, Plek>();

function plek(el: HTMLElement): Plek {
  const vakken: string[] = [];
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (n.id) vakken.push(n.id);
  return {
    el,
    in: el.closest('dialog'),
    id: el.id,
    vakken,
    rij: el.closest<HTMLElement>('[data-id]')?.dataset.id,
    focus: el.dataset.focus,
    label: el.getAttribute('aria-label'),
    tekst: (el.textContent ?? '').trim(),
    tag: el.tagName,
  };
}

function onthoud(e: Event) {
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>(RAAK) : null;
  if (!el) return;
  if (recent[recent.length - 1]?.el === el) recent.pop();
  recent.push(plek(el));
  if (recent.length > 20) recent.shift();
}

function bruikbaar(el: HTMLElement): boolean {
  if (!el.isConnected || el.matches(':disabled') || el.closest('[inert], dialog:not([open])')) return false;
  return el.getClientRects().length > 0;
}

function vind(p: Plek): HTMLElement | null {
  if (bruikbaar(p.el)) return p.el;
  const opId = p.id ? document.getElementById(p.id) : null;
  if (opId && bruikbaar(opId)) return opId;
  const vak = p.vakken.map((id) => document.getElementById(id)).find(Boolean) ?? document.body;
  const rij = p.rij ? vak.querySelector<HTMLElement>(`[data-id="${CSS.escape(p.rij)}"]`) : null;
  const knoppen = [...(rij ?? vak).querySelectorAll<HTMLElement>(RAAK)].filter(bruikbaar);
  return (p.focus ? knoppen.find((k) => k.dataset.focus === p.focus) : undefined)
    ?? (p.label ? knoppen.find((k) => k.getAttribute('aria-label') === p.label) : undefined)
    ?? (p.tekst ? knoppen.find((k) => k.tagName === p.tag && (k.textContent ?? '').trim() === p.tekst) : undefined)
    ?? null;
}

/** Vind dezelfde bediening terug als het scherm haar tijdens het laden opnieuw tekent. */
export function volgHerkomst(el: HTMLElement) {
  const bron = plek(el);
  return () => vind(bron);
}

/** De knop is weg (een verwijderd ding): dan het venster eronder, anders het gekozen tabblad. */
function uitwijk(): HTMLElement | null {
  const boven = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
  const kandidaten = boven
    ? boven.querySelectorAll<HTMLElement>(RAAK)
    : document.querySelectorAll<HTMLElement>('[data-huis][aria-selected="true"]');
  return [...kandidaten].find(bruikbaar) ?? null;
}

for (const soort of ['focusin', 'pointerdown', 'click']) document.addEventListener(soort, onthoud, true);

// Safari toont een focusrand als een script de focus zet, ook na een tik. Zolang iemand met een vinger bedient
// blijft die rand op knoppen weg; de eerste toets op een toetsenbord brengt hem terug.
const wortel = document.documentElement;
document.addEventListener('pointerdown', (e) => wortel.toggleAttribute('data-vinger', e.pointerType === 'touch'), true);
document.addEventListener('keydown', () => wortel.removeAttribute('data-vinger'), true);

new MutationObserver((wijzigingen) => {
  for (const w of wijzigingen) {
    const venster = w.target;
    if (!(venster instanceof HTMLDialogElement) || !venster.open || vensters.has(venster)) continue;
    for (let i = recent.length - 1; i >= 0; i--) {
      // Niet uit dit venster zelf, ook niet als die knop er alweer uit is (een vervangen kruisje).
      if (recent[i].in === venster) continue;
      vensters.set(venster, recent[i]);
      break;
    }
  }
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

document.addEventListener('close', (e) => {
  const venster = e.target;
  if (!(venster instanceof HTMLDialogElement)) return;
  const van = vensters.get(venster);
  // Een venster dat meteen weer openging houdt zijn herkomst; de sluitmelding van daarvoor telt niet.
  if (!van || venster.open) return;
  vensters.delete(venster);
  const nu = document.activeElement;
  if (nu instanceof HTMLElement && nu !== document.body && bruikbaar(nu)) return;
  (vind(van) ?? uitwijk())?.focus({ preventScroll: true });
}, true);
