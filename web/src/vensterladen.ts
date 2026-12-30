import { meldFout } from './melding';
import { volgHerkomst } from './focusterug';

/** Bij een trage verbinding mag een eerdere tik geen venster openen over een nieuwere keuze. */
let laatste = 0;
export async function openNaLaden<T>(naam: string, laad: () => Promise<T>, open: (module: T) => void) {
  const keuze = ++laatste;
  const adres = location.href;
  const vensters = document.querySelectorAll('dialog[open]');
  const actueel = () => keuze === laatste && location.href === adres &&
    document.querySelectorAll('dialog[open]').length === vensters.length && [...vensters].every(v => v.matches('[open]'));
  // Duurt het laden merkbaar, dan laat de knop zien dat hij bezig is (en de schermlezer hoort het via aria-busy).
  const knop = document.activeElement instanceof HTMLButtonElement && !document.activeElement.hasAttribute('aria-busy')
    ? document.activeElement : null;
  const vindBron = knop ? volgHerkomst(knop) : null;
  let gemarkeerd: HTMLElement | null = null;
  function wisMarkering() {
    gemarkeerd?.removeAttribute('aria-busy');
    gemarkeerd = null;
  }
  function markeer() {
    const bron = actueel() ? vindBron?.() : null;
    if (bron === gemarkeerd) return;
    wisMarkering();
    if (!bron || bron.hasAttribute('aria-busy')) return;
    bron.setAttribute('aria-busy', 'true');
    gemarkeerd = bron;
  }
  // De lijst kan tijdens het laden verversen. Geef de vervangende knop dezelfde laadstand.
  const vervangt = new MutationObserver(markeer);
  const bezig = vindBron ? setTimeout(() => {
    markeer();
    vervangt.observe(knop?.closest('[role=tabpanel], #huis-bord, dialog') ?? document.body, { childList: true, subtree: true });
  }, 150) : undefined;
  let module: T;
  try {
    module = await laad();
  } catch {
    if (actueel()) meldFout(naam + ' laden is mislukt. Vernieuw de pagina.', 'laden:' + naam, () => location.reload());
    return;
  } finally {
    clearTimeout(bezig);
    vervangt.disconnect();
    wisMarkering();
  }
  if (actueel()) open(module);
}

/**
 * Haalt de bediening van tv, ledpaneel en regels op zodra de eerste gegevens getekend zijn en de browser niets te doen heeft. Zo staat
 * de eerste weergave er snel, en opent de eerste tik daarna zonder te wachten. Mislukt het hier, dan meldt het openen het.
 */
export function laadVooruit(eerst: Promise<unknown>, ...laders: (() => Promise<unknown>)[]) {
  const start = () => {
    const rust = (stap: () => void) => 'requestIdleCallback' in window
      ? requestIdleCallback(stap, { timeout: 4000 }) : setTimeout(stap, 1200);
    const volgende = () => {
      const lader = laders.shift();
      if (lader) rust(() => void lader().catch(() => undefined).finally(volgende));
    };
    volgende();
  };
  const geladen = document.readyState === 'complete' ? Promise.resolve()
    : new Promise(klaar => addEventListener('load', klaar, { once: true }));
  void Promise.all([eerst, geladen]).then(() => requestAnimationFrame(() => setTimeout(start)));
}
