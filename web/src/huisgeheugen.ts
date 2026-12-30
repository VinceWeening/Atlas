// De laatst bekende stand van het huis op dit apparaat. Zo staat Huis er bij het openen meteen, en blijft er iets te zien
// als je huis even niet bereikbaar is. Personen worden niet bewaard.

const SLEUTEL = 'atlas-huis-laatst';
let bewaardOm = 0;

export function laatsteHuis<R, A>(): { tijd: number; ruimtes: R[]; overig: A[] } | null {
  try {
    const h = JSON.parse(localStorage.getItem(SLEUTEL) ?? 'null');
    return h && typeof h.tijd === 'number' && Array.isArray(h.ruimtes) && Array.isArray(h.overig) ? h : null;
  } catch {
    return null;
  }
}

export function bewaarHuis<A extends { soort: string }>(ruimtes: { apparaten: A[] }[], overig: A[]) {
  // Elke vijf seconden schrijven is niet nodig.
  if (Date.now() - bewaardOm < 20_000) return;
  bewaardOm = Date.now();
  const zonder = (lijst: A[]) => lijst.filter((a) => a.soort !== 'person');
  try {
    localStorage.setItem(
      SLEUTEL,
      JSON.stringify({ tijd: bewaardOm, ruimtes: ruimtes.map((r) => ({ ...r, apparaten: zonder(r.apparaten) })), overig: zonder(overig) }),
    );
  } catch {
    // Geen opslag of vol: dan toont Huis bij het openen lege tegels.
  }
}
