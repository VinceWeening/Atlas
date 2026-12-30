/**
 * Alleen een gewone zin van Atlas komt in beeld. Een technische tekst (foutcode, adres, naam van een fout) of een los
 * woord vervangen we door `anders`.
 */
export function gewoneTaal(tekst: unknown, anders: string) {
  if (typeof tekst !== 'string') return anders;
  const t = tekst.trim();
  const zin = t.length <= 220 && /^[\p{Lu}0-9‘“"']/u.test(t) && /\s/.test(t) && !t.includes('\n');
  const technisch = /error|exception|undefined|unexpected|failed|refused|https?:|[{}<>]|gaf \d{3}|status \d{3}|fetch|timeout|json/i.test(t)
    || /\bE[A-Z]{4,}\b/.test(t);
  return zin && !technisch ? t : anders;
}
