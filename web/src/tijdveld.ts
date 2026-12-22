/** Leest een getypte tijd ruim: 22, 730, 2230 en 22.30 mogen allemaal. Geen geldige tijd geeft null. */
export function leesTijd(tekst: string): string | null {
  const m = /^(\d{1,2})[:.\s]?(\d{2})?$/.exec(tekst.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`;
}
