// Atlas laten handelen: bij een zin als "ik heb zin in een film, zet Iron Man aan op de tv" kiest Claude zelf wat er moet
// gebeuren en doet dat met een klein, vast setje gereedschap: een gewone Atlas-opdracht (lampen, schakelaars, scènes),
// een film of serie zoeken, iets afspelen op de tv en een tv-app openen. Meer kan het niet: sloten, alarm, camera's en
// verwarming zitten er bewust niet bij, en aanvragen in Seerr doet het nooit zelf. Uit te zetten in het tandwiel
// (Spraak en AI › Atlas mag zelf dingen doen). Zonder AI valt Atlas terug op de vaste zinnen en de gewone AI.

import Anthropic from '@anthropic-ai/sdk';
import { denkt } from './ai.js';

export type Gevonden = { titel: string; jaar: string | null; soort: string; staat: string; id?: string };

const plat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Welke titel uit de bibliotheek bedoeld wordt. Dit doet Atlas zelf en niet het model: een klein model raakt een id kwijt
 * of leest de lijst verkeerd. Precies dezelfde naam wint, dan een naam die ermee begint, dan de oudste ("Iron Man" is
 * deel 1). Past geen enkele naam, dan null: liever niets starten dan de verkeerde film.
 */
export function kiesTitel(lijst: Gevonden[], gevraagd: string): Gevonden | null {
  const jaar = /\b(?:19|20)\d{2}\b/.exec(gevraagd)?.[0];
  const zonderJaar = plat(gevraagd.replace(/\(?\b(?:19|20)\d{2}\b\)?/, ' '));
  const heel = plat(gevraagd);
  const punten = (t: Gevonden) => {
    const naam = plat(t.titel);
    // Een jaartal kan ook de titel zelf zijn ("1917", "Blade Runner 2049").
    if (naam === heel) return 4;
    if (!zonderJaar) return 0;
    const basis = naam === zonderJaar ? 3 : naam.startsWith(`${zonderJaar} `) ? 2 : ` ${naam} `.includes(` ${zonderJaar} `) ? 1 : 0;
    return basis && jaar && t.jaar !== jaar ? 0 : basis;
  };
  return (
    lijst
      .filter((t) => t.id)
      .map((t) => ({ t, p: punten(t) }))
      .filter((x) => x.p > 0)
      .sort((a, b) => b.p - a.p || Number(a.t.jaar ?? 9999) - Number(b.t.jaar ?? 9999))[0]?.t ?? null
  );
}

/**
 * Dezelfde titel zoals Jellyfin hem kent: "Iron Man (2008)" geeft daar niets en "Iron Man 1" of "deel 2" ook niet.
 * Per vorm: waarop gezocht wordt, en wat er dan gekozen moet worden (met het jaartal, als dat genoemd is).
 */
function vormen(titel: string): [zoek: string, kies: string][] {
  const net = (t: string) => t.replace(/\s+/g, ' ').trim();
  const deel = net(titel.replace(/\b(?:deel|part)\s+(?=\d)/i, ''));
  const eerste = net(deel.replace(/\s1(?=\s*(?:\(|$))/, ' '));
  const lijst: [string, string][] = [titel, deel, eerste].flatMap((t): [string, string][] => [
    [t, t],
    [net(t.replace(/\(?\b(?:19|20)\d{2}\b\)?/, ' ')), t],
  ]);
  return lijst.filter(([z, k], i) => z.length > 1 && lijst.findIndex(([a, b]) => a === z && b === k) === i);
}

export type Gereedschap = {
  /** Een vaste Atlas-opdracht uitvoeren, zonder AI. Geeft het antwoord van Atlas terug. */
  opdracht: (zin: string) => Promise<{ tekst: string; gedaan: boolean }>;
  zoekFilm: (zoekterm: string) => Promise<Gevonden[]>;
  /** Speelt een titel uit de bibliotheek af; opent zelf Jellyfin op de tv. Zonder tv: de vaste tv. */
  speelFilm: (id: string, tv?: string) => Promise<{ tv: string; titel: string; bevestigd: boolean }>;
  tvApp: (app: string, tv?: string) => Promise<string>;
  /** Namen van de tv's, de vaste tv eerst. */
  tvs: () => Promise<string[]>;
  /** De apps die op de tv geopend kunnen worden. */
  tvApps: string[];
  /** Een kort overzicht van wat Atlas nu weet (huis, agenda, weer). */
  weet: () => Promise<string>;
  /** Namen van ruimtes, apparaten en scènes, zodat Claude de juiste opdracht kiest. */
  namen: () => Promise<{ ruimtes: string[]; apparaten: string[]; scenes: string[] }>;
};

export type Gehandeld = { tekst: string; gedaan: boolean; ai: true; bron: 'claude' | 'lokaal' };

const sleutel = process.env.ANTHROPIC_API_KEY?.trim() || null;
const model = process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5';
const claude = sleutel ? new Anthropic({ apiKey: sleutel, maxRetries: 1 }) : null;
// Lokale AI (Ollama) kan het ook, als het model met gereedschap overweg kan (bijvoorbeeld qwen3:8b op een pc met een
// NVIDIA-kaart). Die gaat dan voor: gratis en het blijft thuis. Lukt het lokaal niet, dan Claude als dat mag.
const ollama = process.env.OLLAMA_URL?.trim().replace(/\/+$/, '') || null;
const ollamaModel = process.env.OLLAMA_HANDEL_MODEL?.trim() || process.env.OLLAMA_MODEL?.trim() || 'qwen2.5:3b';
export const kanHandelen = (cloud = true) => !!ollama || (cloud && !!claude);

const MAX_RONDES = 6;

const TV_VELD = { type: 'string', description: 'Alleen invullen als Vince zelf een bepaalde tv noemt; anders weglaten' };

const tools = (g: Gereedschap): Anthropic.Beta.BetaTool[] => [
  {
    name: 'huis_opdracht',
    description:
      'Voert één gewone Atlas-opdracht uit in huis. Vormen: "<ruimte of apparaat> aan", "<ruimte of apparaat> uit", "dim <ruimte of apparaat> naar <getal>%", "alle lampen aan", "alle lampen uit", "<scène>" (bijvoorbeeld "filmavond"), "welke lampen zijn aan", "hoe warm is het in <ruimte>". Gebruik de echte namen uit het overzicht.',
    input_schema: { type: 'object', properties: { zin: { type: 'string', description: 'De opdracht, kort, in het Nederlands' } }, required: ['zin'] },
  },
  {
    name: 'zoek_film',
    description: 'Kijkt welke films of series er zijn, zonder iets te starten. Alleen voor vragen als "welke films van Batman heb ik?". Wil Vince iets kijken, gebruik dan meteen speel_op_tv.',
    input_schema: { type: 'object', properties: { zoekterm: { type: 'string', description: 'Titel of deel ervan, bijvoorbeeld "iron man"' } }, required: ['zoekterm'] },
  },
  {
    name: 'speel_op_tv',
    description: 'Zoekt een film of serie in de bibliotheek en speelt hem meteen af op de tv, vanaf waar je was. Zet zo nodig eerst Jellyfin op de tv aan; dat kan een halve minuut duren.',
    input_schema: { type: 'object', properties: { titel: { type: 'string', description: 'Alleen de titel, bijvoorbeeld "Iron Man" of "Iron Man 2"' }, tv: TV_VELD }, required: ['titel'] },
  },
  {
    name: 'tv_app',
    description: `Opent een app op de tv (zet de tv zo nodig aan). Kan: ${g.tvApps.join(', ')}.`,
    input_schema: { type: 'object', properties: { app: { type: 'string', enum: g.tvApps }, tv: TV_VELD }, required: ['app'] },
  },
];

async function voerToolUit(g: Gereedschap, naam: string, invoer: Record<string, unknown>): Promise<{ tekst: string; gedaan: boolean; fout?: boolean }> {
  const tekst = (w: unknown) => (typeof w === 'string' ? w.slice(0, 200) : '');
  try {
    if (naam === 'huis_opdracht') {
      const a = await g.opdracht(tekst(invoer.zin));
      return { tekst: a.tekst, gedaan: a.gedaan, fout: a.tekst.startsWith('Dat snap ik nog niet') };
    }
    if (naam === 'zoek_film') {
      const lijst = await g.zoekFilm(tekst(invoer.zoekterm));
      const regel = (t: Gevonden) => `${t.titel}${t.jaar ? ` (${t.jaar})` : ''}`;
      const eigen = lijst.filter((t) => t.id).slice(0, 8).map(regel);
      const los = lijst.filter((t) => !t.id).slice(0, 5).map(regel);
      return { tekst: `In de bibliotheek: ${eigen.join(', ') || 'niets'}. Niet in de bibliotheek: ${los.join(', ') || 'niets'}.`, gedaan: false };
    }
    if (naam === 'speel_op_tv') {
      const titel = tekst(invoer.titel);
      let lijst: Gevonden[] = [];
      let keuze: Gevonden | null = null;
      for (const [zoek, kies] of vormen(titel)) {
        const gevonden = await g.zoekFilm(zoek);
        if (gevonden.some((t) => t.id)) lijst = gevonden;
        if ((keuze = kiesTitel(gevonden, kies))) break;
      }
      if (!keuze?.id) {
        const eigen = lijst.filter((t) => t.id).slice(0, 4).map((t) => t.titel);
        return { tekst: `"${titel}" staat niet in de bibliotheek; er is niets gestart.${eigen.length ? ` Wel gevonden: ${eigen.join(', ')}.` : ''} Aanvragen kan bij Media.`, gedaan: false, fout: true };
      }
      const s = await g.speelFilm(keuze.id, tekst(invoer.tv) || undefined);
      return { tekst: s.bevestigd ? `${s.titel} speelt nu op ${s.tv}.` : `${s.titel} is naar ${s.tv} gestuurd, maar ik zie nog niet dat hij speelt.`, gedaan: true };
    }
    if (naam === 'tv_app') return { tekst: await g.tvApp(tekst(invoer.app), tekst(invoer.tv) || undefined), gedaan: true };
    return { tekst: 'Onbekend gereedschap.', gedaan: false, fout: true };
  } catch (fout) {
    return { tekst: fout instanceof Error ? fout.message : 'Dat lukte niet.', gedaan: false, fout: true };
  }
}

/**
 * Alleen een tv die Vince zelf noemde (of Atlas net voorstelde) telt. Het model vult er soms zelf een in, en dan zou de
 * film op de verkeerde tv starten. Niet genoemd = de vaste tv.
 */
function alleenGenoemdeTv(g: Gereedschap, zin: string, gesprek: { vraag: string; antwoord: string }[]): Gereedschap {
  const laatste = gesprek.at(-1);
  const gezegd = plat([zin, laatste?.vraag, laatste?.antwoord].filter(Boolean).join(' ')).split(' ');
  const genoemd = (tv?: string) =>
    tv && plat(tv).split(' ').some((w) => !['de', 'tv', 'op', 'in', 'mijn', 'van', 'het'].includes(w) && gezegd.includes(w)) ? tv : undefined;
  return { ...g, speelFilm: (id, tv) => g.speelFilm(id, genoemd(tv)), tvApp: (app, tv) => g.tvApp(app, genoemd(tv)) };
}

/**
 * Laat Claude een zin afhandelen met het gereedschap hierboven. null als Claude er niet is of niet antwoordde; dan doet
 * Atlas wat het anders ook zou doen.
 */
export async function handel(zin: string, alles: Gereedschap, opties: { gesproken: boolean; overMij: string; gesprek: { vraag: string; antwoord: string }[]; cloud?: boolean }): Promise<Gehandeld | null> {
  if (!claude && !ollama) return null;
  const g = alleenGenoemdeTv(alles, zin, opties.gesprek);
  const [weet, namen, tvs] = await Promise.all([
    g.weet().catch(() => ''),
    g.namen().catch(() => ({ ruimtes: [], apparaten: [], scenes: [] })),
    g.tvs().catch((): string[] => []),
  ]);
  const systeem = [
    'Je bent Atlas, de assistent van Vince, thuis in Heiloo. Je spreekt Nederlands, kort en vriendelijk, zoals een slimme huisgenoot.',
    'Je mag zelf dingen in huis doen met het gereedschap dat je hebt. Bedenk wat Vince echt wil en doe dat in zo weinig stappen als nodig.',
    'Er gebeurt alleen iets als je het gereedschap aanroept. Zeggen dat je iets doet is niet genoeg: roep eerst het gereedschap aan en antwoord pas daarna.',
    'Wil Vince iets kijken en noemt hij een titel, roep dan meteen speel_op_tv aan, ook als het in een langere zin zit. Vraag niet eerst om bevestiging. Zegt hij "ja" op een vraag van jou, roep dan het gereedschap aan voor wat je voorstelde. Past het, dan mag je het licht sfeervol maken met een scène als "filmavond" of door te dimmen, maar alleen als Vince daar om vraagt of het duidelijk bij de vraag past.',
    'Bied na afloop niets extra\'s aan.',
    'Zeg welke titel je startte. Staat een titel niet in de bibliotheek, zeg dat dan en dat hij hem kan aanvragen bij Media. Vraag zelf nooit iets aan.',
    'Je praat met Vince zelf: zeg "je", nooit "Vince kan".',
    'Sloten, alarm, camera\'s en verwarming bedien je nooit; daar heb je ook geen gereedschap voor.',
    'Lukt iets niet, zeg dan eerlijk wat er misging en wat Vince kan doen. Verzin niet dat iets gelukt is.',
    'Is het gewoon een vraag zonder actie, beantwoord hem dan kort met wat je weet.',
    opties.gesproken ? 'Je antwoord wordt hardop uitgesproken: één of twee korte zinnen, zonder opsomming of opmaak.' : 'Antwoord in een paar korte zinnen zonder markdown.',
    ...(opties.overMij ? ['', 'Wat Vince over zichzelf vertelt:', opties.overMij] : []),
    '',
    `Ruimtes: ${namen.ruimtes.join(', ') || 'geen'}.`,
    `Apparaten: ${namen.apparaten.slice(0, 80).join(', ') || 'geen'}.`,
    `Scènes: ${namen.scenes.join(', ') || 'geen'}.`,
    'Dit is alles wat je nu mag bedienen. Noemt Vince iets dat er niet bij staat, zeg dan dat je dat nu niet mag gebruiken en dat hij het kan aanzetten bij het tandwiel, Spraak en AI. Kies nooit zelf iets anders.',
    `Tv's: ${tvs.join(', ') || 'geen'}.${tvs.length > 1 ? ` "De tv" is ${tvs[0]}.` : ''}`,
    '',
    'Wat Atlas nu weet:',
    weet,
  ].join('\n');
  if (ollama && (await ollamaWakker())) {
    const lokaal = await handelLokaal(systeem, zin, g, opties);
    if (lokaal) return lokaal;
  }
  if (!claude || opties.cloud === false) return null;
  const berichten: Anthropic.Beta.BetaMessageParam[] = [
    ...opties.gesprek.slice(-4).flatMap((b): Anthropic.Beta.BetaMessageParam[] => [
      { role: 'user', content: b.vraag },
      { role: 'assistant', content: b.antwoord },
    ]),
    { role: 'user', content: zin },
  ];
  let gedaan = false;
  try {
    for (let ronde = 0; ronde < MAX_RONDES; ronde++) {
      const antwoord = await claude.beta.messages.create(
        { model, max_tokens: 1500, system: systeem, messages: berichten, tools: tools(g), output_config: { effort: 'low' } },
        { timeout: 45_000 },
      );
      if (antwoord.stop_reason === 'refusal') return null;
      const gebruik = antwoord.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (antwoord.stop_reason !== 'tool_use' || !gebruik.length) {
        const tekst = antwoord.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('')
          .replace(/\*\*|__|[#`]/g, '')
          .trim();
        if (!tekst) return null;
        return { tekst: opties.gesproken ? tekst.replace(/\s+/g, ' ') : tekst, gedaan, ai: true, bron: 'claude' };
      }
      berichten.push({ role: 'assistant', content: antwoord.content });
      const uitkomsten: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const t of gebruik) {
        const u = await voerToolUit(g, t.name, (t.input ?? {}) as Record<string, unknown>);
        gedaan ||= u.gedaan;
        uitkomsten.push({ type: 'tool_result', tool_use_id: t.id, content: u.tekst, ...(u.fout ? { is_error: true } : {}) });
      }
      berichten.push({ role: 'user', content: uitkomsten });
    }
    return { tekst: gedaan ? 'Gedaan.' : 'Dat lukte me niet in een paar stappen.', gedaan, ai: true, bron: 'claude' };
  } catch {
    return gedaan ? { tekst: 'Gedaan, maar ik kon het niet afronden.', gedaan, ai: true, bron: 'claude' } : null;
  }
}

// Staat de pc met de lokale AI uit of slaapt hij, dan niet een minuut wachten maar meteen door naar Claude. De uitkomst
// geldt dertig seconden.
let wakker: { ok: boolean; tijd: number } = { ok: false, tijd: 0 };
async function ollamaWakker() {
  if (Date.now() - wakker.tijd < 30_000) return wakker.ok;
  let ok = false;
  try {
    ok = (await fetch(`${ollama}/api/version`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    ok = false;
  }
  wakker = { ok, tijd: Date.now() };
  return ok;
}

type OllamaBericht = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[]; tool_name?: string };

/**
 * Zegt het antwoord dat er iets gebeurt? Een klein model antwoordt soms "ik start de film" zonder het gereedschap aan te
 * roepen. Een vraag ("zal ik de film starten?") of een vraag van Vince ("wat speelt er nu?") telt niet mee.
 */
export function belooft(antwoord: string, zin: string) {
  if (/^\s*(?:wat|welke|wie|waar|wanneer|hoe|hoeveel|waarom|is|zijn|staat|staan|speelt|heb)\b/i.test(zin)) return false;
  // Een kale opdracht als antwoord ("dim Plafondlamp naar 40%") hoort in het gereedschap, niet bij Vince.
  if (/^\s*(?:dim|zet|doe|speel|start|open)\b[^.!?\n]*(?:%|\b(?:aan|uit|procent))[.!]?\s*$/i.test(antwoord)) return true;
  return (antwoord.match(/[^.!?\n]+[.!?]?/g) ?? []).some(
    (deel) =>
      !deel.endsWith('?') &&
      !/\b(?:niet|geen|niets)\b/i.test(deel) &&
      /\bik (?:start|speel|zet|doe|open|dim|schakel|ga)\b|\b(?:start|speel|zet|doe|open|dim|schakel|ga) ik\b|\bik heb\b.*\b(?:gestart|aangezet|uitgezet|geopend|gedimd|opgezet)\b|\b(?:speelt|start|begint|gaat|staat) (?:nu|op|aan|uit|open|zo|meteen)\b|\b(?:is|wordt) (?:nu )?(?:gestart|aangezet|uitgezet|geopend)\b/i.test(deel),
  );
}

/** Dezelfde aanpak met de lokale AI. null als Ollama niet bereikbaar is of niets zinnigs teruggeeft. */
async function handelLokaal(systeem: string, zin: string, g: Gereedschap, opties: { gesproken: boolean; gesprek: { vraag: string; antwoord: string }[] }): Promise<Gehandeld | null> {
  const lijst = tools(g).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  const berichten: OllamaBericht[] = [
    { role: 'system', content: systeem },
    ...opties.gesprek.slice(-4).flatMap((b): OllamaBericht[] => [
      { role: 'user', content: b.vraag },
      { role: 'assistant', content: b.antwoord },
    ]),
    { role: 'user', content: zin },
  ];
  let gedaan = false;
  let herinnerd = false;
  let misging = '';
  let mislukt = 0;
  // Wat er echt gebeurde, in de woorden van het gereedschap. Is er iets gedaan, dan is dat het antwoord: een klein model
  // maakt daar soms een ander verhaal van.
  const gebeurd: string[] = [];
  const klaar = (): Gehandeld => ({ tekst: gebeurd.filter((t) => !/^Dat snap ik nog niet|aan of uit\?$|(?:waren|was) al (?:uit|aan)/.test(t)).join(' ') || gebeurd.join(' '), gedaan, ai: true, bron: 'lokaal' });
  try {
    for (let ronde = 0; ronde < MAX_RONDES; ronde++) {
      const antwoord = await fetch(`${ollama}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: ollamaModel, stream: false, ...(denkt(ollamaModel) ? { think: false } : {}), keep_alive: '30m', options: { temperature: 0.2, num_ctx: 8192 }, messages: berichten, tools: lijst }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!antwoord.ok) return null;
      const bericht = ((await antwoord.json()) as { message?: OllamaBericht }).message;
      if (!bericht) return null;
      const oproepen = bericht.tool_calls ?? [];
      if (!oproepen.length) {
        const tekst = bericht.content.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*|__|[#`]/g, '').trim();
        if (!tekst) return null;
        if (!gedaan && belooft(tekst, zin)) {
          // Nooit een belofte doorgeven die niet waar is: één keer terugsturen, en anders eerlijk zijn.
          if (herinnerd) return { tekst: misging || 'Dat is niet gelukt, er is niets gestart. Probeer het nog eens.', gedaan, ai: true, bron: 'lokaal' };
          herinnerd = true;
          berichten.push({ role: 'assistant', content: tekst }, { role: 'user', content: 'Er is nog niets gebeurd: je hebt geen gereedschap aangeroepen. Roep nu het juiste gereedschap aan voor mijn vraag.' });
          continue;
        }
        if (gedaan) return klaar();
        return { tekst: opties.gesproken ? tekst.replace(/\s+/g, ' ') : tekst, gedaan, ai: true, bron: 'lokaal' };
      }
      berichten.push({ role: 'assistant', content: bericht.content ?? '', tool_calls: oproepen });
      for (const o of oproepen) {
        const u = await voerToolUit(g, o.function.name, o.function.arguments ?? {});
        gedaan ||= u.gedaan;
        if (o.function.name !== 'zoek_film') {
          if (!gebeurd.includes(u.tekst)) gebeurd.push(u.tekst);
          // Blijft het model hangen in opdrachten die niet lukken, dan is dat nee het antwoord.
          if (!u.gedaan && (misging === u.tekst || ++mislukt >= 3)) return gedaan ? klaar() : { tekst: u.tekst, gedaan, ai: true, bron: 'lokaal' };
          if (!u.gedaan) misging = u.tekst;
        }
        berichten.push({ role: 'tool', tool_name: o.function.name, content: u.fout ? `Fout: ${u.tekst}` : u.tekst });
      }
    }
    return gedaan ? klaar() : misging ? { tekst: misging, gedaan, ai: true, bron: 'lokaal' } : null;
  } catch {
    return gedaan ? klaar() : null;
  }
}

/** Of een zin eerder iets voor de handelende AI is dan voor de vaste zinnen. */
export function voorHandelen(zin: string) {
  const z = zin.toLowerCase();
  return (
    /\b(film|films|serie|series|aflevering|kijken|afspelen|speel|zet .+ op|youtube|netflix|jellyfin|disney|prime|haard|open)\b/.test(z) ||
    z.split(/\s+/).filter(Boolean).length > 6
  );
}
