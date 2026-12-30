/** Vakken met een eigen indeling (zie kolommen.ts) die meteen na het vervangen opnieuw moeten worden uitgelegd. */
const indeling = new WeakMap<HTMLElement, () => void>();
export function legUitNaVervangen(vak: HTMLElement, leg: () => void) {
  indeling.set(vak, leg);
}
/** Een kaart veranderde van hoogte (bijvoorbeeld uitgeklapt): leg de kolommen er meteen omheen opnieuw uit, niet pas een beeld later. */
export function legUitRond(el: Element) {
  for (let vak = el.parentElement; vak; vak = vak.parentElement) {
    const leg = indeling.get(vak);
    if (leg) return leg();
  }
}

/** Staat er al alleen een laadvoorbeeld (bijvoorbeeld het skelet uit index.html)? Dan hoeft het niet opnieuw: dat scheelt
 * een volledige herberekening van de pagina terwijl die nog laadt. */
export const alleenLadend = (vak: Element) =>
  vak.children.length > 0 && [...vak.children].every((k) => k.matches('.huis-laden, .g-laden'));

/** Herkent dezelfde kaart of tegel in de oude en de nieuwe lijst, ook als er een bij is gekomen. */
const kenmerk = (el: Element) => {
  const h = el as HTMLElement;
  return h.dataset?.focus ?? h.getAttribute('aria-label') ?? h.querySelector('[data-focus]')?.getAttribute('data-focus') ?? null;
};

/** Replace a live list without dropping keyboard focus or the user's scroll position. */
export function vervangMetFocus(vak: HTMLElement, ...inhoud: Node[]) {
  const actief = document.activeElement as HTMLElement | null;
  const pad: number[] = [];
  const sleutel = actief?.dataset.focus;
  const oudLabel = actief?.getAttribute('aria-label');
  const binnen = !!actief && vak.contains(actief);
  if (binnen) {
    for (let el: HTMLElement | null = actief; el && el !== vak; el = el.parentElement) {
      pad.unshift(Array.from(el.parentElement!.children).indexOf(el));
    }
  }
  const scroll = vak.scrollTop;
  // De pagina zelf mag niet verspringen. Zonder dit is het vak heel even leeg of te kort (de rijhoogten van een
  // kolomindeling komen pas na het vervangen) en zet de browser de pagina terug naar boven.
  const pagina = typeof window === 'undefined' ? undefined : window;
  const paginaX = pagina?.scrollX ?? 0,
    paginaY = pagina?.scrollY ?? 0;
  const leg = indeling.get(vak);
  const oud = [...vak.children] as HTMLElement[];
  if (leg) {
    // Neem de oude rijhoogte over, zodat ook de eerste meting al bijna klopt.
    const perKenmerk = new Map(oud.map((k) => [kenmerk(k), k.style.gridRowEnd] as const));
    inhoud.forEach((n, i) => {
      if (!(n instanceof HTMLElement) || !n.style || n.style.gridRowEnd) return;
      const k = kenmerk(n);
      const rijen = (k != null ? perKenmerk.get(k) : undefined) ?? oud[i]?.style.gridRowEnd;
      if (rijen) n.style.gridRowEnd = rijen;
    });
  }
  const vasteHoogte = vak.style?.minHeight;
  if (paginaY > 0 && vak.isConnected && vak.style) vak.style.minHeight = vak.offsetHeight + 'px';
  // Kaarten die niet veranderd zijn, blijven gewoon staan: dan hoeft de browser alleen de rest opnieuw op te bouwen.
  const nieuwe = new Set(inhoud);
  const hergebruik = oud.some((k) => nieuwe.has(k));
  if (hergebruik) {
    for (const k of oud) if (!nieuwe.has(k)) k.remove();
    inhoud.forEach((n, i) => {
      if (vak.childNodes[i] !== n) vak.insertBefore(n, vak.childNodes[i] ?? null);
    });
  } else vak.replaceChildren(...inhoud);
  leg?.();
  if (vak.style) vak.style.minHeight = vasteHoogte ?? '';
  vak.scrollTop = scroll;
  if (pagina && (pagina.scrollY !== paginaY || pagina.scrollX !== paginaX))
    pagina.scrollTo({ left: paginaX, top: paginaY, behavior: 'instant' });
  if (!binnen || !actief || (hergebruik && vak.contains(actief))) return;
  const kandidaten = [...vak.querySelectorAll<HTMLElement>('button, input, select, a[href], [tabindex]')];
  let nieuw = sleutel ? kandidaten.find((el) => el.dataset.focus === sleutel) : undefined;
  if (!nieuw && !sleutel && oudLabel) nieuw = kandidaten.find((el) => el.getAttribute('aria-label') === oudLabel);
  // A vanished entity must never hand keyboard focus to another device by position.
  if (!nieuw && !sleutel) {
    let el: Element | undefined = vak;
    for (const i of pad) el = el?.children[i];
    if (el instanceof HTMLElement && el.tagName === actief.tagName) nieuw = el;
  }
  if (nieuw && !(nieuw instanceof HTMLButtonElement && nieuw.disabled)) nieuw.focus({ preventScroll: true });
}
