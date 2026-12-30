/** Zo lang blijft een gewone melding staan; een fout of een melding met een knop staat langer. */
const KORT = 2_400, LANG = 10_000;

export function bewaakMelding(venster: HTMLElement, plek: HTMLElement, terug?: () => HTMLElement | null) {
  plek.dataset.laag = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let vast = false;

  function weg() {
    const hadFocus = plek.contains(document.activeElement);
    plek.replaceChildren();
    if (hadFocus) terug?.()?.focus({ preventScroll: true });
  }
  function loop() {
    clearTimeout(timer);
    const tekst = plek.textContent?.trim() ?? '';
    if (!tekst || vast || (plek.dataset.fout === 'true' && plek.querySelector('button')) || tekst.endsWith('…') || 'blijft' in plek.dataset || plek.querySelector('.g-venster-fout')) return;
    if (!plek.closest('.g-app[data-scherm="huis"]')) return;
    timer = setTimeout(weg, plek.dataset.fout === 'true' || plek.querySelector('button') ? LANG : KORT);
  }
  // Houd bij een gecentreerd venster de bovenkant op zijn plek als de melding eronder past.
  // Een bevestiging groeit juist naar boven, zodat de knoppen in de voet blijven staan.
  // offsetHeight rondt af en dan schuift een knop alsnog een halve pixel; de berekende hoogte niet.
  const hoog = (el: HTMLElement) => parseFloat(getComputedStyle(el).height) || 0;
  const zetPlek = () => {
    if (plek.closest('.huis-stand')) return;
    const ruimte = Math.max(0, innerHeight - hoog(venster) - 32);
    const groei = hoog(plek) ? hoog(plek) + (parseFloat(getComputedStyle(plek.parentElement!).rowGap) || 0) : 0;
    const richting = venster.matches('[role=alertdialog]') ? -1 : 1;
    venster.style.setProperty('--melding-y', richting * Math.min(groei, ruimte) / 2 + 'px');
  };
  const maat = new ResizeObserver(() => {
    if (!plek.isConnected) return maat.disconnect();
    zetPlek();
  });
  maat.observe(plek);
  maat.observe(venster);
  // Meteen bij de nieuwe tekst, niet pas als de ResizeObserver meet: de knop onder je vinger staat dan geen moment verkeerd.
  new MutationObserver(() => { zetPlek(); loop(); }).observe(plek, { childList: true, characterData: true, subtree: true });
  const pas = (aan: boolean) => () => { vast = aan; loop(); };
  plek.addEventListener('pointerenter', pas(true));
  plek.addEventListener('pointerleave', pas(false));
  plek.addEventListener('focusin', pas(true));
  plek.addEventListener('focusout', pas(false));
  if (!venster.matches('#tegel-venster, .tv-scherm, .g-led') || venster.classList.contains('huis-veeg')) return;
  const kop = venster;
  kop.classList.add('huis-veeg');
  let start: { x: number; y: number } | undefined;
  kop.addEventListener('pointerdown', e => {
    if (!(e.target as Element).closest('header, .kop, .hb-rij') || e.pointerType !== 'touch' || !e.isPrimary || (e.target as Element).closest('button')) return;
    start = { x: e.clientX, y: e.clientY };
    kop.setPointerCapture(e.pointerId);
  });
  kop.addEventListener('pointercancel', () => { start = undefined; });
  kop.addEventListener('pointerup', e => {
    if (start && e.clientY - start.y > 64 && Math.abs(e.clientX - start.x) < 48 && venster instanceof HTMLDialogElement)
      venster.close();
    start = undefined;
  });
}

/** Zet data-meer op een scrollvak zolang er onder de rand nog inhoud staat. */
export function wijsOpMeer(vak: HTMLElement) {
  let gepland = false;
  const meet = () => {
    if (gepland) return;
    gepland = true;
    requestAnimationFrame(() => {
      gepland = false;
      const meer = String(vak.scrollHeight - vak.clientHeight - vak.scrollTop > 6);
      if (vak.dataset.meer !== meer) vak.dataset.meer = meer;
    });
  };
  vak.addEventListener('scroll', meet, { passive: true });
  vak.addEventListener('toggle', meet, true);
  vak.addEventListener('load', meet, true);
  new ResizeObserver(meet).observe(vak);
  new MutationObserver(meet).observe(vak, { childList: true, subtree: true });
  meet();
}
