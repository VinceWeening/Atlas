// Kaarten van verschillende hoogte in kolommen zonder gaten: elke kaart komt op de eerste vrije plek, in leesvolgorde.
// De stylesheet maakt rijen van 1 px (zie --hu-kolommen); hier krijgt elke kaart zijn eigen hoogte in rijen.
import { legUitNaVervangen } from './dom';

export function vulKolommen(vak: HTMLElement) {
  const leg = () => {
    // Een verborgen tab meet nul. Bewaar zijn rijen tot hij weer zichtbaar is, ook voor scrollherstel.
    if (!vak.getClientRects().length) return;
    const gat = parseFloat(getComputedStyle(vak).columnGap) || 0;
    const kaarten = [...vak.children] as HTMLElement[];
    const hoogtes = kaarten.map((k) => k.offsetHeight);
    kaarten.forEach((k, i) => {
      const rijen = hoogtes[i] ? `span ${Math.ceil(hoogtes[i] + gat)}` : '';
      if (k.style.gridRowEnd !== rijen) k.style.gridRowEnd = rijen;
    });
  };
  const maat = new ResizeObserver(leg);
  const volg = () => {
    maat.disconnect();
    for (const k of vak.children) maat.observe(k);
    leg();
  };
  // vervangMetFocus legt meteen uit, zodat de pagina nooit even te kort is; de observer vangt de rest op.
  legUitNaVervangen(vak, volg);
  new MutationObserver(volg).observe(vak, { childList: true });
  volg();
}
