// De rekenkant van een doorlopend gesprek met Atlas, los van microfoon, browser en server zodat hij te testen is:
// - wanneer je Atlas onderbreekt ("stop", "wacht even", "hey Atlas" terwijl hij praat),
// - wanneer je het gesprek afsluit ("dankjewel", "dat was het"),
// - een antwoord dat in stukjes binnenkomt opdelen in hele zinnen, zodat Atlas al begint te praten voor hij klaar is,
// - en een gestreamd antwoord van de server (één JSON-regel per stukje) uitlezen.
// Het afgesproken formaat met de server staat in docs/spoor-b-gesprek.md.

type Woord = { word: string; conf: number };

/** Woorden waarmee je Atlas midden in een antwoord stil zet. Alleen korte, duidelijke woorden: het spraakmodel hoort ook Atlas zelf. */
export const ONDERBREEK = ['stop', 'wacht', 'wacht even', 'stil', 'laat maar'];

/**
 * Of wat het spraakmodel hoorde terwijl Atlas praatte een onderbreking is. Een los "atlas" telt niet, want dat zegt Atlas
 * zelf ook ("Atlas Seasons"); "hey atlas" wel. Een stopwoord moet zeker zijn en het hele stukje zijn, niet midden in een zin.
 */
export function isOnderbreking(woorden: Woord[], drempel = 0.85) {
  const echt = woorden.filter((w) => w.word !== '[unk]');
  if (!echt.length || echt.length > 3) return false;
  if (echt.some((w) => w.conf < drempel)) return false;
  const zin = echt.map((w) => w.word).join(' ');
  if (/^(hey|he|hallo|oké) atlas$/.test(zin)) return true;
  return ONDERBREEK.includes(zin);
}

/** Of je met deze zin het gesprek afsluit. Dan luistert Atlas niet verder zonder wekwoord. */
export function isAfsluiter(tekst: string) {
  const t = tekst
    .toLowerCase()
    .replace(/[.,!?…]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return false;
  return /^(?:(?:oké|ok|okay|top|mooi|prima|super|goed)\s+)?(?:dank\s?je(?:wel)?|bedankt|dankuwel|dank u(?: wel)?|thanks|dat was (?:het|alles)|laat maar|niks|niets|nee dank(?:\s?je(?:wel)?)?|klaar|tot later|doei|stop(?: maar)?)(?:\s+atlas)?$/.test(t);
}

/**
 * Deelt tekst die in stukjes binnenkomt op in hele zinnen. Geef elk stukje aan `voeg`; je krijgt de zinnen terug die nu
 * af zijn. `rest` geeft wat er aan het eind nog over is. Een zin is af bij . ! ? of een nieuwe regel, gevolgd door een
 * spatie; "bv." of "18.30" breken zo geen zin.
 */
export function zinnenSplitser(minLengte = 12) {
  let buffer = '';
  const voeg = (stuk: string): string[] => {
    buffer += stuk;
    const zinnen: string[] = [];
    for (;;) {
      const eind = zinEind(buffer, minLengte);
      if (eind < 0) break;
      const zin = buffer.slice(0, eind).trim();
      buffer = buffer.slice(eind);
      if (zin) zinnen.push(zin);
    }
    return zinnen;
  };
  const rest = () => {
    const r = buffer.trim();
    buffer = '';
    return r;
  };
  return { voeg, rest };
}

// Afkortingen waar een punt achter staat zonder dat de zin eindigt.
const AFKORTING = /(?:^|\s)(?:bv|bijv|bijvoorbeeld|ca|nr|o\.a|m\.a\.w|d\.w\.z|enz|etc|evt|incl|excl|max|min|mevr|dhr|st|[a-z])\.$/i;

/** Waar de eerste hele zin na minLengte tekens eindigt, of -1. */
function zinEind(tekst: string, minLengte: number) {
  const zoek = /[.!?…]+["')\]]*\s+|\n+/g;
  zoek.lastIndex = minLengte;
  for (let m = zoek.exec(tekst); m; m = zoek.exec(tekst)) {
    if (m[0][0] === '.' && m[0].trim() === '.' && AFKORTING.test(tekst.slice(0, m.index + 1))) continue;
    return m.index + m[0].length;
  }
  return -1;
}

/** Eén regel uit het gestreamde antwoord van /api/opdracht. */
export type StroomRegel =
  | { soort: 'stuk'; tekst: string }
  | { soort: 'status'; tekst: string }
  | { soort: 'klaar'; antwoord: Record<string, unknown> }
  | { soort: 'fout'; fout: string };

/** Leest losse JSON-regels uit stukjes tekst die ergens middenin kunnen breken. Onleesbare regels slaat hij over. */
export function regelLezer() {
  let buffer = '';
  return (stuk: string, eind = false): StroomRegel[] => {
    buffer += stuk;
    const regels = buffer.split('\n');
    buffer = eind ? '' : regels.pop()!;
    const uit: StroomRegel[] = [];
    for (const r of regels) {
      if (!r.trim()) continue;
      try {
        const d = JSON.parse(r) as StroomRegel;
        if (d && typeof d === 'object' && typeof d.soort === 'string') uit.push(d);
      } catch {
        /* half of kapot: overslaan */
      }
    }
    return uit;
  };
}

/** Hoe lang Atlas na een antwoord nog luistert zonder "Hey Atlas", in ms. Een vraag terug krijgt meer tijd. */
export function naluisterTijd(antwoord: string, basis = 7000) {
  return /\?\s*$/.test(antwoord.trim()) ? basis + 4000 : basis;
}

// Wat Whisper soms "hoort" in stilte of ruis. Komt dat binnen terwijl Atlas zonder wekwoord verder luistert, dan negeren.
const SPOOK = /^(?:ondertiteld door|ondertiteling|bedankt voor het kijken|tot de volgende keer|muziek|\[.*\]|\(.*\)|♪.*|\.+)$/i;

/** Of verstane tekst een echte vraag of opdracht lijkt, en niet ruis of een losse klank. Alleen voor verder luisteren. */
export function isEchteZin(tekst: string) {
  const t = tekst.trim().replace(/[.!?…]+$/, '').trim();
  if (!t || SPOOK.test(t)) return false;
  const woorden = t.split(/\s+/).filter((w) => /[a-zà-ÿ0-9]/i.test(w));
  if (!woorden.length) return false;
  // Eén woord kan ("ja", "morgen?", "dankjewel"), maar dan wel een echt woord en niet "eh" of "hm".
  return !(woorden.length === 1 && /^(?:eh+|uh+|hm+|mm+|ah+|oh+)$/i.test(woorden[0]));
}
