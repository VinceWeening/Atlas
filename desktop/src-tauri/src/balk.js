// De eigen vensterbalk van de Windows-app. De app zet dit script in elke pagina van het hoofdvenster, dus ook in het
// verbindscherm en de Cloudflare-inlog. Op de Atlas-pagina schuiven de knoppen in de kop van Atlas zelf; elders staan
// ze rechtsboven op een donker plaatje. Slepen kan aan elk leeg stuk van de kop.
//
// Alles gaat op coördinaten in plaats van op klikken op de knoppen: zo blijven ze ook werken als er een dialoog open
// staat, want die maakt de rest van de pagina onklikbaar.
(() => {
  if (window.top !== window || window.__atlasBalk) return;
  window.__atlasBalk = true;

  const doe = (wat) => window.__TAURI_INTERNALS__.invoke(`plugin:window|${wat}`).catch(() => {});
  // Voor het tandwiel van Atlas: daar staat de updateknop van de Windows-app. Buiten de app bestaat dit niet.
  window.atlasApp = {
    zoekUpdate: () => window.__TAURI_INTERNALS__.invoke('update_zoek'),
    installeerUpdate: () => window.__TAURI_INTERNALS__.invoke('update_installeer'),
    // De luisterbol over het scherm na "Hey Atlas", als Atlas zelf niet vooraan staat.
    luisterbol: (staat, tekst, vraag) => window.__TAURI_INTERNALS__.invoke('luisterbol', { staat, tekst, vraag }),
  };
  const STROOK = 32; // hoogte van de sleepstrook op pagina's zonder Atlas-kop
  const KLIKBAAR = 'a, button, input, select, textarea, label, summary, video, [role="button"], [role="tab"], [role="slider"], [contenteditable="true"]';

  function start() {
    const gast = document.createElement('div');
    gast.id = 'atlas-vensterbalk';
    gast.setAttribute('popover', 'manual');
    gast.style.cssText = 'all: initial; position: fixed; inset: 0 0 auto auto; margin: 0; padding: 0; border: 0; background: none; overflow: visible; pointer-events: none; color-scheme: normal;';
    const wortel = gast.attachShadow({ mode: 'open' });
    wortel.innerHTML = `
      <style>
        .knoppen { display: flex; gap: 2px; margin: 21px 20px 0 0; padding: 3px; border-radius: 999px; color: var(--g-tekst, #f4f6fa); }
        .los { margin: 6px 6px 0 0; background: rgba(14, 17, 24, 0.82); color: #f4f6fa; }
        button { all: unset; box-sizing: border-box; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; opacity: 0.78; transition: background-color 140ms ease-out, opacity 140ms ease-out; }
        .los button { width: 30px; height: 30px; }
        button.op { opacity: 1; background: var(--g-mat-hover, rgba(255, 255, 255, 0.15)); }
        button.in { transform: scale(0.94); }
        button.op[data-doe="close"] { background: #e5484d; color: #fff; }
        svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
        .groot .heel, .knoppen:not(.groot) .terug { display: none; }
        @media (prefers-reduced-motion: reduce) { button { transition: none; } button.in { transform: none; } }
      </style>
      <div class="knoppen" role="group" aria-label="Venster">
        <button type="button" data-doe="minimize" aria-label="Minimaliseren"><svg viewBox="0 0 12 12"><path d="M1.5 6h9"/></svg></button>
        <button type="button" data-doe="toggle_maximize" aria-label="Vergroten"><svg class="heel" viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="2"/></svg><svg class="terug" viewBox="0 0 12 12"><rect x="1.2" y="3.6" width="7.2" height="7.2" rx="1.8"/><path d="M4 1.3h4.6a2.1 2.1 0 0 1 2.1 2.1V8"/></svg></button>
        <button type="button" data-doe="close" aria-label="Sluiten naar systeemvak"><svg viewBox="0 0 12 12"><path d="m2 2 8 8M10 2l-8 8"/></svg></button>
      </div>`;
    const knoppen = wortel.querySelector('.knoppen');
    const lijst = [...wortel.querySelectorAll('button')];
    const stijl = document.createElement('style');
    // Ruimte voor de knoppen naast de profielknop. De tabbalk blijft in het midden staan.
    stijl.textContent = '.g-kop-rechts { margin-right: 122px; } .g-kop { -webkit-user-select: none; user-select: none; cursor: default; }';
    document.head.append(stijl);
    document.documentElement.append(gast);

    const kop = document.querySelector('.g-kop');
    knoppen.classList.toggle('los', !kop);

    // Steeds opnieuw bovenop: een dialoog die later opent, zou anders over de knoppen heen liggen.
    const bovenop = () => {
      try {
        if (gast.matches(':popover-open')) gast.hidePopover();
        gast.showPopover();
      } catch {}
    };
    bovenop();
    new MutationObserver((l) => { if (l.some((m) => m.target.localName === 'dialog')) bovenop(); })
      .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });

    const volledig = () => !!document.fullscreenElement;
    document.addEventListener('fullscreenchange', () => { knoppen.style.visibility = volledig() ? 'hidden' : ''; });

    const isGroot = async () => {
      const groot = await window.__TAURI_INTERNALS__.invoke('plugin:window|is_maximized').catch(() => false);
      knoppen.classList.toggle('groot', groot === true);
      lijst[1].setAttribute('aria-label', groot === true ? 'Herstellen' : 'Vergroten');
    };
    void isGroot();
    let wacht;
    window.addEventListener('resize', () => { clearTimeout(wacht); wacht = setTimeout(isGroot, 80); });

    // De knop onder de muis. Sluiten loopt door tot in de hoek, zodat je hem in een vergroot venster blind raakt.
    function knopOp(x, y) {
      if (volledig()) return null;
      for (const k of lijst) {
        const r = k.getBoundingClientRect();
        const hoek = k.dataset.doe === 'close';
        if (x >= r.left - 1 && x < (hoek ? innerWidth : r.right + 1) && y >= (hoek ? 0 : r.top) && y < r.bottom) return k;
      }
      return null;
    }
    const isSleepplek = (e) => {
      if (volledig() || !(e.target instanceof Element) || e.target.closest(KLIKBAAR)) return false;
      if (kop?.contains(e.target)) return true;
      return e.clientY < STROOK;
    };
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    let ingedrukt = null;
    const teken = (k) => lijst.forEach((b) => { b.classList.toggle('op', b === k); b.classList.toggle('in', b === k && b === ingedrukt); });

    const luister = (soort, f) => window.addEventListener(soort, f, { capture: true });
    luister('pointermove', (e) => teken(e.pointerType === 'touch' ? null : knopOp(e.clientX, e.clientY)));
    document.documentElement.addEventListener('mouseleave', () => teken(null));
    window.addEventListener('blur', () => teken(null));
    luister('pointerdown', (e) => { if (knopOp(e.clientX, e.clientY)) e.stopImmediatePropagation(); });
    luister('pointerup', (e) => { if (knopOp(e.clientX, e.clientY)) e.stopImmediatePropagation(); });
    luister('mousedown', (e) => {
      if (e.button !== 0) return;
      const k = knopOp(e.clientX, e.clientY);
      if (k) { stop(e); ingedrukt = k; teken(k); return; }
      if (!isSleepplek(e)) return;
      stop(e);
      void doe(e.detail === 2 ? 'toggle_maximize' : 'start_dragging');
    });
    luister('mouseup', (e) => {
      const k = knopOp(e.clientX, e.clientY);
      const was = ingedrukt;
      ingedrukt = null;
      teken(k);
      if (k) stop(e);
      if (k && k === was) { teken(null); void doe(k.dataset.doe); }
    });
    // Een muisklik is hierboven al afgehandeld. Met het toetsenbord (detail 0) komt hij hier binnen.
    luister('click', (e) => {
      if (e.detail > 0) { if (knopOp(e.clientX, e.clientY)) stop(e); return; }
      const k = e.composedPath().find((n) => lijst.includes(n));
      if (k) { stop(e); void doe(k.dataset.doe); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
