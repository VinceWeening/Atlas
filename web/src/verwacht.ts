// Wat Atlas net heeft bediend, tot Home Assistant het bevestigt. Een lamp meldt zijn nieuwe stand vaak pas na een
// seconde of twee. Zonder dit springt een tegel na vegen of tikken even terug naar de oude stand, terwijl de lamp al brandt.

export type Verwachting = { aan: boolean; helderheid: number | null; tot: number };
type Stand = { id: string; aan: boolean | null; lamp?: { helderheid: number | null } | null };

/** Zo lang houdt een tegel de nieuwe stand vast als Home Assistant nog niets bevestigt. Daarna geldt Home Assistant. */
export const WACHTTIJD = 8_000;

/** Onthoud wat er net gevraagd is. Helderheid null betekent: maakt niet uit. */
export function verwacht(lijst: Map<string, Verwachting>, id: string, aan: boolean, helderheid: number | null = null, nu = Date.now()) {
  lijst.set(id, { aan, helderheid: aan ? helderheid : null, tot: nu + WACHTTIJD });
}

/** De stand voor de tegel: die van Home Assistant, of zolang die nog niet klopt met wat net gevraagd is, de gevraagde. */
export function metVerwachting<T extends Stand>(a: T, lijst: Map<string, Verwachting>, nu = Date.now()): T {
  const v = lijst.get(a.id);
  if (!v) return a;
  // Home Assistant rekent in 0 tot 255; een procent ernaast is gewoon afronding.
  const helderKlopt = v.helderheid == null || a.lamp?.helderheid == null || Math.abs(a.lamp.helderheid - v.helderheid) <= 2;
  if (nu > v.tot || (a.aan === v.aan && helderKlopt)) {
    lijst.delete(a.id);
    return a;
  }
  return { ...a, aan: v.aan, lamp: a.lamp && v.helderheid != null ? { ...a.lamp, helderheid: v.helderheid } : a.lamp };
}
