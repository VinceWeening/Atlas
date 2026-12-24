// Opdrachten in gewone taal, getypt in de opdrachtbalk of later uitgesproken: "woonkamer uit", "dim bureau naar 30%",
// "filmavond", "hoe warm is het boven". Geen AI: een vaste set zinnen die Atlas zeker goed begrijpt. Alleen lampen,
// schakelaars en scènes; sloten en camera's nooit. Wat geen opdracht is, gaat naar de AI als die aan staat (zie ai.ts).

import type { Energie } from './energie.js';
import type { Apparaat, Apparaten, Huis } from './ha.js';
import { belooft, voorHandelen } from './handelen.js';

export type Antwoord = {
  tekst: string;
  /** Of er iets in huis veranderd is. */
  gedaan: boolean;
  /** Een scherm om naartoe te gaan; dat doet de app zelf. */
  scherm?: 'thuis' | 'overzicht' | 'apparaten' | 'cameras';
  /** Als de lokale AI de zin herschreef: wat Atlas ervan maakte. */
  begrepen?: string;
  /** Of het antwoord van een AI komt (een vrije vraag), zodat de app dat kan laten zien. */
  ai?: boolean;
  /** Welke AI: de lokale op de eigen server, of Claude via internet. */
  bron?: 'lokaal' | 'claude';
  /** Pagina's die Claude op internet vond voor dit antwoord. */
  bronnen?: { titel: string; url: string }[];
};

export type Bron = {
  huis(): Promise<Huis>;
  apparaten(): Promise<Apparaten>;
  energie(): Promise<Energie>;
  lamp(id: string, opdracht: { aan?: boolean; helderheid?: number }): Promise<void>;
  bedien(id: string, aan: boolean): Promise<void>;
  scene(id: string): Promise<void>;
  /** Of Atlas dit apparaat mag bedienen (tandwiel › Spraak en AI). Vragen erover beantwoordt Atlas altijd. */
  mag?: (id: string) => boolean;
  /** Optioneel: AI die een onbekende zin herschrijft naar een zin die Atlas kent. */
  hulp?: (zin: string, namen: { ruimtes: string[]; apparaten: string[]; scenes: string[] }) => Promise<string | null>;
  /** Optioneel: AI die een vrije vraag beantwoordt met wat Atlas weet en algemene kennis. Bedient zelf niets. */
  vraag?: (zin: string) => Promise<{ tekst: string; bron: 'lokaal' | 'claude'; bronnen?: { titel: string; url: string }[] } | null>;
  /** Optioneel: Claude die zelf kiest wat er moet gebeuren en het doet (films, tv, lampen). Zie handelen.ts. */
  handel?: (zin: string) => Promise<Antwoord | null>;
  /** Of er net al een gesprek met de AI loopt; dan is een losse zin als "en morgen?" een vervolgvraag. */
  gesprek?: boolean;
  /** Er is geen weersverwachting voor later: dan zegt Atlas dat zelf, want een klein model verzint er een. */
  geenVerwachting?: boolean;
};

/** Kleine letters, zonder accenten en leestekens, zodat "Camera's" en "cameras" hetzelfde zijn. */
export const gewoon = (zin: string) =>
  zin
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();

const woorden = (zin: string) => gewoon(zin).split(' ').filter(Boolean);
// Woorden die in een naam weinig zeggen; "Plafondlamp woonkamer" moet ook passen op "woonkamer".
const VULLING = new Set(['de', 'het', 'een', 'van', 'in', 'op', 'lamp', 'lampen', 'licht', 'lichten', 'spots', 'scene']);

/** Hoe goed een naam in de zin past: 0 is niet, hoger is beter. Alle betekenisvolle woorden van de naam moeten erin staan. */
function past(naam: string, zin: string[]) {
  const delen = woorden(naam).filter((w) => !VULLING.has(w));
  if (!delen.length) return 0;
  // Een woord mag ook een stukje meer of minder hebben: "slaapkamer" past op "slaapkamers", "cam" niet op "camera".
  const gevonden = delen.filter((d) => zin.some((w) => w === d || (d.length > 4 && (w.startsWith(d) || d.startsWith(w)) && w.length > 3)));
  // Helemaal passend wint altijd van half passend: "bureau" past half op de ruimte "Bureau Vince".
  if (gevonden.length === delen.length) return 100 + delen.length * 10 + delen.join('').length;
  return gevonden.length * 10 + gevonden.join('').length;
}

const SCHERMEN: [RegExp, NonNullable<Antwoord['scherm']>, string][] = [
  [/\bthuis\b|\bhuis\b/, 'thuis', 'Thuis'],
  [/overzicht/, 'overzicht', 'Overzicht'],
  [/apparaten/, 'apparaten', 'Apparaten'],
  [/camera/, 'cameras', "Camera's"],
];
const VOORBEELD = "Probeer 'woonkamer uit', 'dim bureau naar 30%' of 'filmavond'.";

const lijstje = (namen: string[]) => (namen.length <= 1 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);
const graden = (t: number) => `${t.toLocaleString('nl-NL', { maximumFractionDigits: 1 })} graden`;

export async function voerUit(invoer: string, bron: Bron): Promise<Antwoord> {
  const zin = gewoon(invoer)
    .replace(/^(hey |he |hoi |ok )?atlas\b/, '')
    .replace(/\b(alsjeblieft|alstublieft|aub|graag|even|eens|maar|nou)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!zin) return { tekst: `Wat moet ik doen? ${VOORBEELD}`, gedaan: false };
  const z = zin.split(' ');
  const heeft = (re: RegExp) => re.test(zin);

  // Naar een scherm: "ga naar camera's", "open overzicht", of alleen "apparaten".
  const naar = heeft(/^(ga naar|naar|open|toon|laat( me)?( de)? zien|scherm)\b/) || SCHERMEN.some(([re]) => re.test(zin) && z.length <= 2);
  if (naar) {
    const scherm = SCHERMEN.find(([re]) => re.test(zin));
    if (scherm) return { tekst: scherm[2], gedaan: false, scherm: scherm[1] };
  }

  if (
    bron.geenVerwachting &&
    heeft(/\b(weer|weerbericht|regen|regent|regenen|droog|zon|zonnig|sneeuw|sneeuwt|sneeuwen|jas|paraplu|graden|warm|koud)\b/) &&
    heeft(/\b(morgen|overmorgen|vanavond|vannacht|weekend|volgende week|komende dagen|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)\b/) &&
    heeft(/\b(wat|hoe|wordt|word|gaat|moet|kan|komt|blijft|is|heb)\b/) && !heeft(/\b(film|serie|tv|lamp|lampen|kamer)\b/)
  ) return { tekst: 'Dat weet ik niet. Ik zie alleen het weer van nu en de regen van de komende twee uur.', gedaan: false };

  // Een zin die over films, de tv of iets ingewikkelders gaat: eerst de handelende AI, als die aan staat. Anders pakt
  // "film" al snel de scène Filmavond.
  if (bron.handel && voorHandelen(invoer)) {
    const h = await bron.handel(invoer.trim());
    if (h) return h;
  }

  const huis = await bron.huis();
  const mag = (id: string) => bron.mag?.(id) ?? true;
  const magNiet = (naam: string): Antwoord => ({ tekst: `${naam} mag ik nu niet bedienen. Zet het aan bij het tandwiel, Spraak en AI.`, gedaan: false });
  const kamerIn = () => huis.kamers.map((k) => ({ k, score: past(k.naam, z) })).filter((x) => x.score).sort((a, b) => b.score - a.score)[0]?.k;

  // Vragen
  // Met een AI erbij gaan algemene vragen ("hoe warm is de zon?", "hoeveel stroom kost een waterkoker?") naar de AI;
  // alleen vragen over dit huis beantwoordt Atlas zelf.
  const overHuis = (re: RegExp) => !bron.vraag || re.test(zin);
  if (heeft(/\b(hoe (warm|koud)|temperatuur|graden|hoe heet)\b/) && (kamerIn() || overHuis(/\b(het|binnen|buiten|huis)\b/))) {
    const kamer = kamerIn();
    if (kamer?.temperatuur != null) return { tekst: `In ${kamer.naam} is het ${graden(kamer.temperatuur)}.`, gedaan: false };
    const delen = [];
    if (huis.binnen != null) delen.push(`Binnen is het gemiddeld ${graden(huis.binnen)}`);
    if (huis.weer?.temperatuur != null) delen.push(`buiten ${graden(huis.weer.temperatuur)}`);
    return { tekst: delen.length ? `${delen.join(', ')}.` : 'Ik weet de temperatuur nu niet.', gedaan: false };
  }
  if (heeft(/\b(welke|hoeveel) (lampen|lichten)\b|\bwat staat (er )?aan\b|\bbranden er\b/)) {
    const aan = [...huis.kamers.flatMap((k) => k.lampen.filter((l) => l.aan).map((l) => l.naam)), ...huis.losseLampen.filter((l) => l.aan).map((l) => l.naam)];
    return { tekst: aan.length ? `Er ${aan.length === 1 ? 'is één lamp' : `zijn ${aan.length} lampen`} aan: ${lijstje(aan)}.` : 'Alle lampen zijn uit.', gedaan: false };
  }
  if (heeft(/\b(stroom|verbruik|energie|watt|gas)\b/) && heeft(/\b(hoeveel|wat|hoe)\b/) && overHuis(/\b(we|wij|ik|het huis|nu|vandaag|verbruiken|gebruiken)\b/)) {
    const e = await bron.energie();
    const delen = [];
    if (e.vermogen != null) delen.push(e.vermogen < 0 ? `Je levert nu ${-e.vermogen} watt terug` : `Het huis gebruikt nu ${e.vermogen} watt`);
    if (e.vandaag.stroom != null) delen.push(`vandaag ${e.vandaag.stroom.toLocaleString('nl-NL')} kWh`);
    if (e.vandaag.gas != null) delen.push(`${e.vandaag.gas.toLocaleString('nl-NL')} m³ gas`);
    return { tekst: delen.length ? `${delen.join(', ')}.` : 'Ik vind geen energiemeter in Home Assistant.', gedaan: false };
  }

  // Wat er moet gebeuren
  const procent = zin.match(/\b(\d{1,3}) ?(%|procent)/);
  let helderheid = procent ? Math.min(100, Math.max(1, Number(procent[1]))) : null;
  if (helderheid == null && heeft(/\b(dim|dimmen|zachter|donkerder)\b/)) helderheid = 30;
  if (helderheid == null && heeft(/\b(feller|helderder|lichter|vol|maximaal)\b/)) helderheid = 100;
  const uit = heeft(/\b(uit|off|uitzetten|uitdoen)\b/);
  const aan = !uit && (heeft(/\b(aan|on|aanzetten|aandoen|activeer|start)\b/) || helderheid != null);
  const welterusten = heeft(/\b(welterusten|slaap lekker|ik ga slapen|truste)\b/);

  // Scènes: "filmavond" of "start scène werken".
  const scene = huis.scenes.map((s) => ({ s, score: past(s.naam, z) })).filter((x) => x.score).sort((a, b) => b.score - a.score)[0]?.s
    ?? (welterusten ? huis.scenes.find((s) => /slap|nacht|welterusten/i.test(s.naam)) : undefined);
  // Mag de slaapscène niet, dan gaan bij welterusten gewoon de eigen lampen uit.
  if (scene && !uit && (mag(scene.id) || !welterusten)) {
    if (!mag(scene.id)) return magNiet(scene.naam);
    await bron.scene(scene.id);
    return { tekst: `${welterusten ? 'Welterusten. ' : ''}${scene.naam} staat aan.`, gedaan: true };
  }

  const inHuis = [...huis.kamers.flatMap((k) => k.lampen), ...huis.losseLampen];
  const alleLampen = inHuis.filter((l) => mag(l.id));
  const beperkt = alleLampen.length < inHuis.length;
  if (welterusten || heeft(/\b(alle (lampen|lichten)|alles|overal|heel het huis|het hele huis)\b/)) {
    if (!aan && !uit && !welterusten) return { tekst: 'Alle lampen aan of uit?', gedaan: false };
    const doel = welterusten || uit ? alleLampen.filter((l) => l.aan && l.bereikbaar) : alleLampen.filter((l) => !l.aan && l.bereikbaar);
    await Promise.all(doel.map((l) => bron.lamp(l.id, welterusten || uit ? { aan: false } : helderheid ? { helderheid } : { aan: true })));
    if (!alleLampen.length && beperkt) return { ...magNiet('De lampen'), ...(welterusten ? { tekst: 'Welterusten. De lampen mag ik nu niet bedienen.' } : {}) };
    if (welterusten) return { tekst: doel.length ? `Welterusten. ${doel.length === 1 ? 'De laatste lamp is' : `${doel.length} lampen zijn`} uit.` : `Welterusten. ${beperkt ? 'Wat ik mag bedienen' : 'Alles'} was al uit.`, gedaan: doel.length > 0 };
    return { tekst: doel.length ? `${doel.length === 1 ? 'Eén lamp' : `${doel.length} lampen`} ${uit ? 'uit' : 'aan'}.${beperkt ? ' De andere lampen in huis mag ik niet bedienen.' : ''}` : `Alle lampen${beperkt ? ' die ik mag bedienen' : ''} waren al ${uit ? 'uit' : 'aan'}.`, gedaan: doel.length > 0 };
  }

  // Een apparaat of een ruimte. Het langst passende wint, zodat "bureau lamp" de lamp is en "bureau" de ruimte.
  const { ruimtes, overig } = await bron.apparaten();
  const bedienbaar = [...ruimtes.flatMap((r) => r.apparaten), ...overig].filter((a) => a.bediening === 'schakel' && a.bereikbaar);
  const apparaat = bedienbaar.map((a) => ({ a, score: past(a.naam, z) })).filter((x) => x.score).sort((a, b) => b.score - a.score || Number(mag(b.a.id)) - Number(mag(a.a.id)))[0];
  const kamer = huis.kamers.map((k) => ({ k, score: past(k.naam, z) })).filter((x) => x.score && x.k.lampen.length).sort((a, b) => b.score - a.score)[0];

  // Lokale AI aan: laat het model een onduidelijke zin herschrijven, en probeer die één keer. Zelf bedient het model niets.
  // Is het eerder een vraag dan een opdracht, dan krijgt het model hem als vraag; met wat Atlas weet antwoordt het kort.
  // Ook verzoeken als "leg uit…", "bedenk…" of "vertaal…" zijn voor de AI, net als een vervolgvraag in een gesprek.
  const isVraag =
    /\?\s*$/.test(invoer) ||
    /^(wat|wie|wanneer|waar|waarom|hoe|hoeveel|hoelang|welke|welk|moet|heb|hebben|is|zijn|kan|kun|kunnen|zal|zou|wordt|komt|gaat|regent|vertel|leg|geef|noem|bedenk|schrijf|maak een|vertaal|reken|bereken|zoek|help|wil|weet|ik|en|waarvoor|wat als)\b/.test(zin) ||
    (!!bron.gesprek && !aan && !uit);
  const metHulp = async (anders: Antwoord): Promise<Antwoord> => {
    if (!isVraag) {
      const nieuw = await bron.hulp?.(invoer, { ruimtes: huis.kamers.map((k) => k.naam), apparaten: bedienbaar.filter((a) => mag(a.id)).map((a) => a.naam), scenes: huis.scenes.filter((s) => mag(s.id)).map((s) => s.naam) });
      if (nieuw && gewoon(nieuw) !== gewoon(invoer)) {
        const tweede = await voerUit(nieuw, { ...bron, hulp: undefined, vraag: undefined, handel: undefined, gesprek: false });
        if (!tweede.tekst.startsWith('Dat snap ik nog niet')) return { ...tweede, begrepen: nieuw };
      }
    }
    if (bron.handel && !voorHandelen(invoer) && (isVraag || anders.tekst.startsWith('Dat snap ik nog niet'))) {
      const h = await bron.handel(invoer.trim());
      if (h) return h;
    }
    if (!bron.vraag || (!isVraag && !anders.tekst.startsWith('Dat snap ik nog niet'))) return anders;
    const antwoord = await bron.vraag(invoer.trim());
    // Deze AI kan zelf niets bedienen. Zegt hij toch "ik zet de lamp aan", dan is dat niet waar.
    if (antwoord && belooft(antwoord.tekst, invoer)) return { tekst: 'Dat is niet gelukt, er is niets veranderd.', gedaan: false };
    return antwoord ? { tekst: antwoord.tekst, gedaan: false, ai: true, bron: antwoord.bron, ...(antwoord.bronnen ? { bronnen: antwoord.bronnen } : {}) } : anders;
  };
  if (!apparaat && !kamer) return metHulp({ tekst: `Dat snap ik nog niet. ${VOORBEELD}`, gedaan: false });
  // Mag het niet, zeg dat dan meteen, ook als nog niet duidelijk is wat er moest gebeuren.
  const gekozen = apparaat && (!kamer || apparaat.score > kamer.score) ? apparaat.a : null;
  if (!bron.handel && !isVraag) {
    if (gekozen && !mag(gekozen.id)) return magNiet(gekozen.naam);
    if (!gekozen && kamer && !kamer.k.lampen.some((l) => mag(l.id))) return magNiet(kamer.k.naam);
  }
  if (!aan && !uit) return metHulp({ tekst: `${(apparaat && (!kamer || apparaat.score > kamer.score) ? apparaat.a.naam : kamer!.k.naam)}: aan of uit?`, gedaan: false });

  if (apparaat && (!kamer || apparaat.score > kamer.score)) {
    const a: Apparaat = apparaat.a;
    if (!mag(a.id)) return magNiet(a.naam);
    if (a.soort === 'light' && helderheid != null && a.lamp?.dimbaar) {
      await bron.lamp(a.id, { helderheid });
      return { tekst: `${a.naam} op ${helderheid}%.`, gedaan: true };
    }
    if (a.soort === 'light') await bron.lamp(a.id, { aan: !uit });
    else await bron.bedien(a.id, !uit);
    return { tekst: `${a.naam} ${uit ? 'uit' : 'aan'}.`, gedaan: true };
  }

  const k = kamer!.k;
  const mijn = k.lampen.filter((l) => mag(l.id));
  if (!mijn.length) return magNiet(k.naam);
  const lampen = mijn.filter((l) => l.bereikbaar);
  await Promise.all(lampen.map((l) => bron.lamp(l.id, uit ? { aan: false } : helderheid != null && l.dimbaar ? { helderheid } : { aan: true })));
  const wat = lampen.length === 1 ? 'lamp' : `${lampen.length} lampen`;
  return { tekst: `${k.naam}: ${wat} ${uit ? 'uit' : helderheid != null ? `op ${helderheid}%` : 'aan'}.`, gedaan: lampen.length > 0 };
}
