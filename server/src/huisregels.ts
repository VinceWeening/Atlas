import { createHash } from 'node:crypto';
import { z } from 'zod';

const entity = z
  .string()
  .regex(/^[a-z_]+\.[a-z0-9_]+$/)
  .max(255);
const tekst = z
  .string()
  .trim()
  .min(1)
  .max(90)
  .regex(/^[^{}\x00-\x1f]+$/);
const tijd = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/);
const status = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^{}\x00-\x1f]+$/);
const zon = z.enum(['sunrise', 'sunset']);
const dagen = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const meting = z
  .strictObject({
    soort: z.literal('numeric_state'),
    id: entity,
    boven: z.number().optional(),
    onder: z.number().optional(),
  })
  .refine((x) => x.boven != null || x.onder != null)
  .refine((x) => x.boven == null || x.onder == null || x.boven < x.onder);
const stand = z.strictObject({
  soort: z.literal('state'),
  id: entity,
  waarde: status,
  seconden: z.int().min(0).max(86400).optional(),
});
const start = z.discriminatedUnion('soort', [
  meting,
  stand.extend({ van: status.optional() }),
  z.strictObject({ soort: z.literal('time'), om: tijd }),
  z.strictObject({ soort: z.literal('sun'), moment: zon, minuten: z.int().min(-720).max(720) }),
]);
const check = z.discriminatedUnion('soort', [
  meting,
  stand,
  z
    .strictObject({
      soort: z.literal('time'),
      na: tijd.optional(),
      voor: tijd.optional(),
      dagen: z.array(dagen).max(7).optional(),
    })
    .refine((x) => !!(x.na || x.voor || x.dagen?.length)),
  z.strictObject({ soort: z.literal('sun'), richting: z.enum(['after', 'before']), moment: zon }),
]);
const doel = entity.regex(/^(?:light|input_boolean|switch|fan|media_player)\./);
const stap = z.discriminatedUnion('soort', [
  z.strictObject({ soort: z.literal('wacht'), seconden: z.int().min(1).max(86400) }),
  z.strictObject({ soort: z.literal('scene'), id: entity.regex(/^scene\./) }),
  z.strictObject({ soort: z.literal('volume'), id: entity.regex(/^media_player\./), volume: z.int().min(0).max(100) }),
  z
    .strictObject({
      soort: z.literal('apparaat'),
      id: doel,
      aan: z.boolean(),
      licht: z.int().min(1).max(100).optional(),
      kelvin: z.int().min(1000).max(10000).optional(),
      kleur: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
    })
    .refine(
      (x) => !(x.kelvin && x.kleur) && (!(x.licht || x.kelvin || x.kleur) || (x.aan && x.id.startsWith('light.'))),
    ),
]);
export const regelSchema = z
  .strictObject({
    soort: z.enum(['scene', 'automation']),
    naam: tekst,
    start: z.array(start).max(16),
    eisen: z.array(check).max(24),
    alle: z.boolean(),
    dan: z.array(stap).min(1).max(64),
    anders: z.array(stap).max(64),
    modus: z.enum(['single', 'restart', 'queued', 'parallel']),
  })
  .refine((r) =>
    r.soort === 'automation'
      ? r.start.length > 0 && (!r.anders.length || r.eisen.length > 0)
      : !r.start.length &&
        !r.eisen.length &&
        !r.anders.length &&
        r.dan.every((x) => x.soort === 'apparaat') &&
        new Set(r.dan.map((x) => 'id' in x && x.id)).size === r.dan.length,
  );
export type Regel = z.infer<typeof regelSchema>;
export type Stap = Regel['dan'][number];
export type Start = Regel['start'][number];
export type Eis = Regel['eisen'][number];
export type RegelKop = {
  id: string;
  naam: string;
  actief: boolean;
  bewerkbaar: boolean;
  laatst: string | null;
  sleutel?: string;
};

export function versie(config: unknown) {
  return createHash('sha256').update(JSON.stringify(config)).digest('hex');
}
function duur(sec: number) {
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
function sensor(s: Extract<Start, { soort: 'state' | 'numeric_state' }>, trigger: boolean) {
  return s.soort === 'state'
    ? {
        entity_id: s.id,
        [trigger ? 'to' : 'state']: s.waarde,
        ...('van' in s && s.van ? { from: s.van } : {}),
        ...(s.seconden ? { for: duur(s.seconden) } : {}),
      }
    : {
        entity_id: s.id,
        ...(s.boven != null ? { above: s.boven } : {}),
        ...(s.onder != null ? { below: s.onder } : {}),
      };
}
function aanleiding(s: Start) {
  const trigger = s.soort;
  if (s.soort === 'time') return { trigger, at: s.om };
  if (s.soort === 'sun')
    return { trigger, event: s.moment, offset: (s.minuten < 0 ? '-' : '') + duur(Math.abs(s.minuten) * 60) };
  return { trigger, ...sensor(s, true) };
}
function voorwaarde(s: Eis) {
  const condition = s.soort;
  if (s.soort === 'sun') return { condition, [s.richting]: s.moment };
  if (s.soort === 'time')
    return {
      condition,
      ...(s.na ? { after: s.na } : {}),
      ...(s.voor ? { before: s.voor } : {}),
      ...(s.dagen?.length ? { weekday: s.dagen } : {}),
    };
  return { condition, ...sensor(s, false) };
}
function lamp(a: Extract<Stap, { soort: 'apparaat' }>, scene: boolean) {
  const data: Record<string, unknown> = {};
  if (a.licht) data[scene ? 'brightness' : 'brightness_pct'] = scene ? Math.round((a.licht * 255) / 100) : a.licht;
  if (a.kelvin) data.color_temp_kelvin = a.kelvin;
  if (a.kleur)
    data.rgb_color = a.kleur
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16));
  return data;
}
function actie(a: Stap) {
  if (a.soort === 'wacht') return { delay: duur(a.seconden) };
  const target = { entity_id: a.id };
  if (a.soort === 'scene') return { action: 'scene.turn_on', target };
  if (a.soort === 'volume')
    return { action: 'media_player.volume_set', target, data: { volume_level: a.volume / 100 } };
  return { action: a.id.split('.')[0] + (a.aan ? '.turn_on' : '.turn_off'), target, data: lamp(a, false) };
}

type Obj = Record<string, unknown>;
function object(v: unknown): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Onbekende configuratie');
  return v as Obj;
}
function enkel(v: unknown) {
  return Array.isArray(v) && v.length === 1 ? v[0] : v;
}
function lijst(v: unknown) {
  return v == null ? [] : Array.isArray(v) ? v : [v];
}
function controle(o: Obj, keys: string[]) {
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new Error('Uitgebreide instelling');
}
function seconden(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'object') {
    const d = object(v);
    controle(d, ['hours', 'minutes', 'seconds', 'milliseconds']);
    if (d.milliseconds) throw new Error('Milliseconden');
    return Number(d.hours ?? 0) * 3600 + Number(d.minutes ?? 0) * 60 + Number(d.seconds ?? 0);
  }
  if (typeof v !== 'string' || !/^-?\d+:\d\d(:\d\d)?$/.test(v)) throw new Error('Tijdsduur');
  const [h, m, s = 0] = v.replace('-', '').split(':').map(Number);
  return (v.startsWith('-') ? -1 : 1) * (3600 * h + 60 * m + s);
}
function leesStart(v: unknown, trigger: boolean) {
  const s = object(v);
  const soort = trigger ? (s.trigger ?? s.platform) : s.condition;
  const basis = trigger ? ['platform', 'trigger', 'enabled'] : ['condition', 'enabled'];
  if (s.enabled != null && s.enabled !== true) throw new Error('Uitgeschakelde stap');
  if (soort === 'time') {
    controle(s, [...basis, ...(trigger ? ['at'] : ['after', 'before', 'weekday'])]);
    return trigger ? { soort, om: enkel(s.at) } : { soort, na: s.after, voor: s.before, dagen: lijst(s.weekday) };
  }
  if (soort === 'sun') {
    controle(s, [...basis, ...(trigger ? ['event', 'offset'] : ['after', 'before'])]);
    if (!trigger && s.after && s.before) throw new Error('Zonvenster');
    return trigger
      ? { soort, moment: s.event, minuten: seconden(s.offset ?? 0) / 60 }
      : { soort, richting: s.after ? 'after' : 'before', moment: s.after ?? s.before };
  }
  const id = enkel(s.entity_id);
  if (soort === 'numeric_state') {
    controle(s, [...basis, 'entity_id', 'above', 'below']);
    return { soort, id, boven: s.above, onder: s.below };
  }
  controle(s, [...basis, 'entity_id', 'for', ...(trigger ? ['from', 'to'] : ['state'])]);
  return {
    soort,
    id,
    waarde: enkel(trigger ? s.to : s.state),
    ...(trigger && s.from != null ? { van: enkel(s.from) } : {}),
    ...(s.for ? { seconden: seconden(s.for) } : {}),
  };
}
function leesApparaat(id: unknown, aan: boolean, d: Obj) {
  const rgb = d.rgb_color;
  const kleur =
    Array.isArray(rgb) && rgb.length === 3 && rgb.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)
      ? '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('')
      : undefined;
  const licht =
    d.brightness_pct ??
    (typeof d.brightness === 'number' ? Math.max(1, Math.round((d.brightness * 100) / 255)) : undefined);
  const kelvin = d.color_temp_kelvin;
  return {
    soort: 'apparaat',
    id,
    aan,
    ...(aan && String(id).startsWith('light.')
      ? { licht, ...(kelvin && (!kleur || d.color_mode === 'color_temp') ? { kelvin } : { kleur }) }
      : {}),
  };
}
function leesActie(v: unknown) {
  const a = object(v);
  if ('delay' in a) {
    controle(a, ['delay']);
    return { soort: 'wacht', seconden: seconden(a.delay) };
  }
  if ('scene' in a) {
    controle(a, ['scene']);
    return { soort: 'scene', id: a.scene };
  }
  controle(a, ['action', 'service', 'target', 'data', 'entity_id', 'metadata', 'enabled']);
  if ((a.enabled != null && a.enabled !== true) || (a.metadata && Object.keys(object(a.metadata)).length))
    throw new Error('Afwijkende actie');
  const target = object(a.target ?? {}),
    data = object(a.data ?? {});
  controle(target, ['entity_id']);
  const id = enkel(target.entity_id ?? a.entity_id ?? data.entity_id);
  if (typeof id !== 'string') throw new Error('Meervoudig doel');
  const service = a.action ?? a.service;
  if (service === 'media_player.volume_set') {
    controle(data, ['volume_level', 'entity_id']);
    return { soort: 'volume', id, volume: Math.round(Number(data.volume_level) * 100) };
  }
  if (service === 'scene.turn_on') {
    controle(data, ['entity_id']);
    return { soort: 'scene', id };
  }
  const soort = id.split('.')[0];
  if (service !== soort + '.turn_on' && service !== soort + '.turn_off') throw new Error('Speciale actie');
  controle(data, ['entity_id', 'brightness', 'brightness_pct', 'color_temp_kelvin', 'rgb_color']);
  const aan = service === soort + '.turn_on';
  if (!aan || soort !== 'light') controle(data, ['entity_id']);
  if (
    data.brightness != null &&
    (typeof data.brightness !== 'number' || data.brightness < 1 || data.brightness > 255 || data.brightness_pct != null)
  )
    throw new Error('Speciale helderheid');
  const apparaat: Obj = leesApparaat(id, aan, data);
  if ((data.rgb_color != null && !apparaat.kleur) || (data.color_temp_kelvin != null && !apparaat.kelvin))
    throw new Error('Speciale kleur');
  return apparaat;
}

// Voor een gemengde scène blijven speciale apparaten precies zoals ze in HA stonden.
function sceneDelen(config: Obj) {
  const vast: Obj = {};
  const dan: Stap[] = [];
  for (const [id, value] of Object.entries(object(config.entities))) {
    entity.parse(id);
    const d = typeof value === 'string' || typeof value === 'boolean' ? { state: value } : object(value);
    const aan = d.state === 'on' || d.state === true;
    if (
      !['on', 'off', true, false].includes(d.state as string) ||
      !doel.safeParse(id).success ||
      (id.startsWith('light.') && aan && d.brightness === 0)
    ) {
      vast[id] = value;
      continue;
    }
    const actie = stap.safeParse(leesApparaat(id, aan, d));
    if (actie.success) dan.push(actie.data);
    else vast[id] = value;
  }
  return { vast, dan };
}
export function vasteApparaten(raw: Obj) {
  return Object.keys(sceneDelen(raw).vast);
}

// Alleen herkenbare velden bewerken. Onbekende stappen worden nooit stilzwijgend weggeschreven.
export function leesRegel(soort: Regel['soort'], raw: Obj): Regel {
  if (soort === 'scene') {
    const { dan } = sceneDelen(raw);
    return regelSchema.parse({
      soort,
      naam: raw.name,
      dan,
      start: [],
      eisen: [],
      alle: true,
      anders: [],
      modus: 'single',
    });
  }
  if (
    raw.use_blueprint ||
    (raw.trigger && raw.triggers) ||
    (raw.action && raw.actions) ||
    (raw.condition && raw.conditions)
  )
    throw new Error('Afwijkende configuratie');
  let eisen = lijst(raw.conditions ?? raw.condition),
    dan = lijst(raw.actions ?? raw.action),
    anders: unknown[] = [];
  if (dan.length === 1 && 'if' in object(dan[0])) {
    const blok = object(dan[0]);
    controle(blok, ['if', 'then', 'else']);
    if (eisen.length) throw new Error('Geneste voorwaarden');
    eisen = lijst(blok.if);
    dan = lijst(blok.then);
    anders = lijst(blok.else);
  }
  const logisch = eisen.length === 1 ? object(eisen[0]).condition : null;
  const alle = logisch !== 'or';
  if (logisch === 'or' || logisch === 'and') {
    const groep = object(eisen[0]);
    controle(groep, ['condition', 'conditions']);
    eisen = lijst(groep.conditions);
    if (!eisen.length) throw new Error('Lege groep');
  }
  return regelSchema.parse({
    soort,
    naam: raw.alias,
    start: lijst(raw.triggers ?? raw.trigger).flatMap((v) => {
      const s = object(v);
      if (Array.isArray(s.entity_id) && s.entity_id.length > 1) {
        return s.entity_id.map((id) => leesStart({ ...s, entity_id: id }, true));
      }
      return [leesStart(s, true)];
    }),
    alle,
    eisen: eisen.map((s) => leesStart(s, false)),
    dan: dan.map(leesActie),
    anders: anders.map(leesActie),
    modus: raw.mode ?? 'single',
  });
}
export function schrijfRegel(r: Regel, oud: Obj = {}): Obj {
  const { id, ...basis } = oud;
  if (r.soort === 'scene') {
    const vorige = oud.entities ? object(oud.entities) : {};
    const entities: Obj = oud.entities ? sceneDelen(oud).vast : {};
    for (const a of r.dan) {
      if (a.soort !== 'apparaat') throw new Error('Geen scèneactie');
      if (Object.hasOwn(entities, a.id)) throw new Error('Beschermd apparaat');
      const v = vorige[a.id];
      const data: Obj = typeof v === 'object' ? { ...object(v) } : {};
      const oudAan = v === 'on' || v === true || data.state === 'on' || data.state === true;
      const origineel: Obj = leesApparaat(a.id, oudAan, data);
      if (v != null && versie(stap.parse(origineel)) === versie(a)) {
        entities[a.id] = v;
        continue;
      }
      if (!a.aan) {
        entities[a.id] = { state: 'off' };
        continue;
      }
      if (a.id.startsWith('light.')) {
        if (!a.licht) delete data.brightness;
        if (a.kleur !== origineel.kleur || a.kelvin !== origineel.kelvin) {
          for (const k of [
            'rgb_color',
            'hs_color',
            'xy_color',
            'color_temp',
            'color_temp_kelvin',
            'rgbw_color',
            'rgbww_color',
            'color_mode',
          ])
            delete data[k];
          if (a.kleur || a.kelvin) data.color_mode = a.kleur ? 'rgb' : 'color_temp';
        }
      }
      const wijzigingen = lamp(a, true);
      if (a.licht === origineel.licht && data.brightness != null) delete wijzigingen.brightness;
      if (a.kleur === origineel.kleur && a.kelvin === origineel.kelvin) {
        delete wijzigingen.rgb_color;
        delete wijzigingen.color_temp_kelvin;
      }
      entities[a.id] = { ...data, state: 'on', ...wijzigingen };
    }
    const metadata = Object.fromEntries(
      Object.entries(object(basis.metadata ?? {})).filter(([k]) => Object.hasOwn(entities, k)),
    );
    return { ...basis, name: r.naam, entities, metadata };
  }
  const { trigger, condition, action, ...rest } = basis;
  const tests = r.eisen.map(voorwaarde);
  const criteria = r.alle || !tests.length ? tests : [{ condition: 'or', conditions: tests }];
  // Bewaar o.a. de exacte helderheid en het volume als alleen een tijdstip is gewijzigd.
  const origineel = oud.alias ? leesRegel('automation', oud) : undefined;
  const vorige = lijst(oud.actions ?? oud.action);
  const groep = vorige.length === 1 && 'if' in object(vorige[0]) ? object(vorige[0]) : null;
  const naarActies = (deel: 'dan' | 'anders', bron: unknown[]) =>
    r[deel].map((x, i) => {
      const oud = origineel?.[deel][i];
      return oud && versie(oud) === versie(x) ? bron[i] : actie(x);
    });
  const acties = naarActies('dan', groep ? lijst(groep.then) : vorige);
  return {
    ...rest,
    alias: r.naam,
    mode: r.modus,
    triggers: r.start.map(aanleiding),
    conditions: r.anders.length ? [] : criteria,
    actions: r.anders.length
      ? [{ if: criteria, then: acties, else: naarActies('anders', lijst(groep?.else)) }]
      : acties,
  };
}
