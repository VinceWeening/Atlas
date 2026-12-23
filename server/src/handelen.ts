// Atlas laten handelen: bij een zin als "ik heb zin in een film, zet Iron Man aan op de tv" kiest Claude zelf wat er moet
// gebeuren en doet dat met een klein, vast setje gereedschap: een gewone Atlas-opdracht (lampen, schakelaars, scènes),
// een film of serie zoeken, iets afspelen op de tv en een tv-app openen. Meer kan het niet: sloten, alarm, camera's en
// verwarming zitten er bewust niet bij, en aanvragen in Seerr doet het nooit zelf. Uit te zetten in het tandwiel
// (Spraak en AI › Atlas mag zelf dingen doen). Zonder AI valt Atlas terug op de vaste zinnen en de gewone AI.

import Anthropic from '@anthropic-ai/sdk';
import { denkt } from './ai.js';

export type Gereedschap = {
  /** Een vaste Atlas-opdracht uitvoeren, zonder AI. Geeft het antwoord van Atlas terug. */
  opdracht: (zin: string) => Promise<{ tekst: string; gedaan: boolean }>;
  zoekFilm: (zoekterm: string) => Promise<{ titel: string; jaar: string | null; soort: string; staat: string; id?: string }[]>;
  /** Speelt een titel uit de bibliotheek af; zet zo nodig eerst Jellyfin op de tv aan. */
  speelFilm: (id: string) => Promise<{ tv: string; titel: string }>;
  tvApp: (app: string) => Promise<string>;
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

const tools = (g: Gereedschap): Anthropic.Beta.BetaTool[] => [
  {
    name: 'huis_opdracht',
    description:
      'Voert één gewone Atlas-opdracht uit in huis. Vormen: "<ruimte of apparaat> aan", "<ruimte of apparaat> uit", "dim <ruimte of apparaat> naar <getal>%", "alle lampen aan", "alle lampen uit", "<scène>" (bijvoorbeeld "filmavond"), "welke lampen zijn aan", "hoe warm is het in <ruimte>". Gebruik de echte namen uit het overzicht.',
    input_schema: { type: 'object', properties: { zin: { type: 'string', description: 'De opdracht, kort, in het Nederlands' } }, required: ['zin'] },
  },
  {
    name: 'zoek_film',
    description: 'Zoekt een film of serie in de eigen Jellyfin-bibliotheek en in wat er aangevraagd kan worden. Alleen titels met een id staan in de bibliotheek en kunnen afgespeeld worden.',
    input_schema: { type: 'object', properties: { zoekterm: { type: 'string', description: 'Titel of deel ervan, bijvoorbeeld "iron man"' } }, required: ['zoekterm'] },
  },
  {
    name: 'speel_op_tv',
    description: 'Speelt een film of serie uit de bibliotheek af op de tv, vanaf waar je was. Zet zo nodig eerst Jellyfin op de tv aan; dat kan een halve minuut duren. Gebruik het id uit zoek_film.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'tv_app',
    description: `Opent een app op de tv (zet de tv zo nodig aan). Kan: ${g.tvApps.join(', ')}.`,
    input_schema: { type: 'object', properties: { app: { type: 'string', enum: g.tvApps } }, required: ['app'] },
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
      return { tekst: lijst.length ? JSON.stringify(lijst.slice(0, 8)) : 'Niets gevonden.', gedaan: false };
    }
    if (naam === 'speel_op_tv') {
      const s = await g.speelFilm(tekst(invoer.id));
      return { tekst: `${s.titel} speelt nu op ${s.tv}.`, gedaan: true };
    }
    if (naam === 'tv_app') return { tekst: await g.tvApp(tekst(invoer.app)), gedaan: true };
    return { tekst: 'Onbekend gereedschap.', gedaan: false, fout: true };
  } catch (fout) {
    return { tekst: fout instanceof Error ? fout.message : 'Dat lukte niet.', gedaan: false, fout: true };
  }
}

/**
 * Laat Claude een zin afhandelen met het gereedschap hierboven. null als Claude er niet is of niet antwoordde; dan doet
 * Atlas wat het anders ook zou doen.
 */
export async function handel(zin: string, g: Gereedschap, opties: { gesproken: boolean; overMij: string; gesprek: { vraag: string; antwoord: string }[]; cloud?: boolean }): Promise<Gehandeld | null> {
  if (!claude && !ollama) return null;
  const [weet, namen] = await Promise.all([g.weet().catch(() => ''), g.namen().catch(() => ({ ruimtes: [], apparaten: [], scenes: [] }))]);
  const systeem = [
    'Je bent Atlas, de assistent van Vince, thuis in Heiloo. Je spreekt Nederlands, kort en vriendelijk, zoals een slimme huisgenoot.',
    'Je mag zelf dingen in huis doen met het gereedschap dat je hebt. Bedenk wat Vince echt wil en doe dat in zo weinig stappen als nodig.',
    'Voorbeeld: "ik heb zin in een film, zet Iron Man aan" = zoek_film("iron man"), kies de beste titel uit de bibliotheek en speel_op_tv. Past het, dan mag je het licht sfeervol maken met een scène als "filmavond" of door te dimmen, maar alleen als Vince daar om vraagt of het duidelijk bij de vraag past.',
    'Zijn er meerdere titels die passen (zoals Iron Man 1, 2 en 3), kies dan de eerste film tenzij Vince een andere noemt, en zeg welke je startte.',
    'Staat een titel niet in de bibliotheek, speel dan niets af en zeg dat hij er niet is en dat Vince hem kan aanvragen bij Media. Vraag zelf nooit iets aan.',
    'Sloten, alarm, camera\'s en verwarming bedien je nooit; daar heb je ook geen gereedschap voor.',
    'Lukt iets niet, zeg dan eerlijk wat er misging en wat Vince kan doen. Verzin niet dat iets gelukt is.',
    'Is het gewoon een vraag zonder actie, beantwoord hem dan kort met wat je weet.',
    opties.gesproken ? 'Je antwoord wordt hardop uitgesproken: één of twee korte zinnen, zonder opsomming of opmaak.' : 'Antwoord in een paar korte zinnen zonder markdown.',
    ...(opties.overMij ? ['', 'Wat Vince over zichzelf vertelt:', opties.overMij] : []),
    '',
    `Ruimtes: ${namen.ruimtes.join(', ') || 'geen'}.`,
    `Apparaten: ${namen.apparaten.slice(0, 80).join(', ') || 'geen'}.`,
    `Scènes: ${namen.scenes.join(', ') || 'geen'}.`,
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
        return { tekst: opties.gesproken ? tekst.replace(/\s+/g, ' ') : tekst, gedaan, ai: true, bron: 'lokaal' };
      }
      berichten.push({ role: 'assistant', content: bericht.content ?? '', tool_calls: oproepen });
      for (const o of oproepen) {
        const u = await voerToolUit(g, o.function.name, o.function.arguments ?? {});
        gedaan ||= u.gedaan;
        berichten.push({ role: 'tool', tool_name: o.function.name, content: u.fout ? `Fout: ${u.tekst}` : u.tekst });
      }
    }
    return gedaan ? { tekst: 'Gedaan.', gedaan, ai: true, bron: 'lokaal' } : null;
  } catch {
    return gedaan ? { tekst: 'Gedaan, maar ik kon het niet afronden.', gedaan, ai: true, bron: 'lokaal' } : null;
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
