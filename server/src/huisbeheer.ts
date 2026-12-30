import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HomeAssistant } from './ha.js';
import type { VoorbeeldHuis } from './voorbeeld.js';
import { instellingen } from './instellingen.js';
import { bewaar, lees, map } from './opslag.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  regelSchema,
  leesRegel,
  vasteApparaten,
  schrijfRegel,
  versie,
  type Regel,
  type RegelKop,
} from './huisregels.js';

const naam = z.string().trim().min(1).max(40);
const tegel = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z_]+\.[a-z0-9_-]+$/)
    .max(255),
  maat: z.enum(['klein', 'breed', 'vol']),
  kleur: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  titel: naam.optional(),
  vorm: z.enum(['standaard', 'waarde', 'meter']).optional(),
  max: z.number().positive().max(1e9).optional(),
  apps: z
    .array(z.enum(['vuur', 'haard', 'jellyfin', 'youtube', 'netflix', 'prime', 'disney']))
    .max(7)
    .optional(),
});
const profiel = z.strictObject({
  id: z.string().regex(/^[a-z0-9_-]{1,60}$/),
  naam,
  tegels: z.array(tegel).max(80).nullable(),
});
const indeling = z
  .strictObject({ versie: z.int().nonnegative(), profielen: z.array(profiel).min(1).max(20) })
  .refine((x) => new Set(x.profielen.map((p) => p.id)).size === x.profielen.length)
  .refine((x) => new Set(x.profielen.map((p) => p.naam.toLowerCase())).size === x.profielen.length);
export type Bord = z.infer<typeof indeling>;
export type HuisTegel = z.infer<typeof tegel>;
export type Profiel = z.infer<typeof profiel>;

type Config = Record<string, unknown>;
type Demo = Record<string, { config: Config; actief: boolean }>;
const voorbeeld: Demo = {
  'scene.filmavond': {
    actief: false,
    config: {
      name: 'Filmavond',
      entities: { 'light.woonkamer': { state: 'on', brightness: 50 }, 'light.keuken': 'off' },
    },
  },
  'scene.werken': {
    actief: false,
    config: { name: 'Werken', entities: { 'light.bureau': { state: 'on', brightness: 240 } } },
  },
  'scene.slapen': {
    actief: false,
    config: { name: 'Slapen', entities: { 'light.bureau': 'off', 'light.keuken': 'off' } },
  },
  'automation.avond': {
    actief: true,
    config: {
      alias: 'Licht bij zonsondergang',
      triggers: [{ trigger: 'sun', event: 'sunset', offset: '-00:15:00' }],
      conditions: [],
      actions: [{ action: 'light.turn_on', target: { entity_id: 'light.woonkamer' }, data: { brightness_pct: 60 } }],
    },
  },
};
const wijzig = z.strictObject({
  id: z
    .string()
    .regex(/^(scene|automation)\.[a-z0-9_]+$/)
    .nullable(),
  versie: z.string().length(64).nullable(),
  regel: regelSchema,
});
const fout = (reply: FastifyReply, status: number, bericht: string) => reply.code(status).send({ fout: bericht });
const bewerkId = /^(scene|automation)\.[a-z0-9_]+$/;

export function huisBeheer(app: FastifyInstance, huis: HomeAssistant | VoorbeeldHuis) {
  const ha = huis instanceof HomeAssistant ? huis : null;
  const demo = ha ? {} : lees<Demo>('voorbeeld-regels', voorbeeld);
  function toonVoorbeeldScenes() {
    if (!(huis instanceof HomeAssistant))
      huis.zetScenes(
        Object.entries(demo)
          .filter(([id]) => id.startsWith('scene.'))
          .map(([id, x]) => ({ id, naam: String(x.config.name) })),
      );
  }
  toonVoorbeeldScenes();
  const standaard: Bord = {
    versie: 0,
    profielen: [{ id: 'thuis', naam: instellingen().profiel.naam || 'Thuis', tegels: null }],
  };
  const bestand = ha ? 'huis-profielen' : 'voorbeeld-profielen';
  function leesProfielen(): unknown {
    try {
      return JSON.parse(readFileSync(join(map, bestand + '.json'), 'utf8'));
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? standaard : null;
    }
  }
  const geladen = indeling.safeParse(leesProfielen());
  let bord = geladen.success ? geladen.data : standaard;
  if (!geladen.success) app.log.warn('Ongeldige huisprofielen. Voorgestelde indeling is alleen-lezen.');
  app.get('/api/huis/profielen', async (_, reply) => reply.header('cache-control', 'no-store').send(bord));
  app.put('/api/huis/profielen', { bodyLimit: 1024 * 1024 }, async (req, reply) => {
    if (!geladen.success) return fout(reply, 503, 'Het profielbestand is beschadigd. Het is niet overschreven.');
    const data = indeling.safeParse(req.body);
    if (!data.success)
      return fout(reply, 400, 'Gebruik maximaal 20 unieke profielnamen en 80 geldige tegels per profiel.');
    if (data.data.versie !== bord.versie)
      return fout(reply, 409, 'De indeling is elders gewijzigd. Herlaad voordat je opnieuw bewerkt.');
    const nieuw = { ...data.data, versie: bord.versie + 1 };
    bewaar(bestand, nieuw);
    bord = nieuw;
    return bord;
  });

  async function register() {
    if (ha) return ha.huisRegister();
    const data = await huis.apparaten();
    return [
      ...Object.entries(demo).map(([id, v]) => ({
        id,
        naam: String(v.config.name ?? v.config.alias),
        actief: v.actief,
        sleutel: id,
        laatst: null,
      })),
      ...[...data.ruimtes.flatMap((r) => r.apparaten), ...data.overig]
        .filter((a) => !demo[a.id])
        .map((a) => ({ id: a.id, naam: a.naam, actief: false, sleutel: null, laatst: null })),
    ];
  }
  app.get('/api/huis/regels', async (_, reply) => {
    try {
      const regels: RegelKop[] = (await register())
        .filter((x) => bewerkId.test(x.id))
        .map((x) => ({
          id: x.id,
          naam: instellingen().namen[x.id] || x.naam,
          actief: x.actief,
          bewerkbaar: !!x.sleutel,
          laatst: x.laatst,
          ...(ha && x.sleutel ? { sleutel: x.sleutel } : {}),
        }));
      return reply.header('cache-control', 'no-store').send({ voorbeeld: !ha, regels });
    } catch {
      return fout(reply, 502, 'Je huis is even niet bereikbaar.');
    }
  });
  const soortVan = (id: string) => (id.startsWith('scene.') ? 'scene' : 'automation');
  const haal = async (id: string, key: string) => (ha ? ha.bewerkConfig(soortVan(id), key) : demo[id].config);
  app.get<{ Params: { id: string } }>('/api/huis/regels/:id', async (req, reply) => {
    const { id } = req.params;
    if (!bewerkId.test(id)) return fout(reply, 400, 'Ongeldige regel');
    try {
      const item = (await register()).find((x) => x.id === id);
      if (!item?.sleutel) return fout(reply, 404, 'Deze regel is op een andere plek gemaakt en kun je hier niet aanpassen.');
      const raw = await haal(id, item.sleutel);
      try {
        const regel = leesRegel(soortVan(id), raw);
        return reply
          .header('cache-control', 'no-store')
          .send({ regel, versie: versie(raw), ...(regel.soort === 'scene' ? { vast: vasteApparaten(raw) } : {}) });
      } catch {
        return fout(
          reply,
          422,
          'Deze regel heeft stappen die Atlas niet kent. Pas hem aan in de uitgebreide editor, zodat er niets verloren gaat.',
        );
      }
    } catch {
      return fout(
        reply,
        502,
        'Deze regel is nu niet te openen. Controleer bij Koppelingen of Atlas je huis mag beheren.',
      );
    }
  });
  let schrijft = false;
  app.put('/api/huis/regels', { bodyLimit: 80 * 1024 }, async (req, reply) => {
    const data = wijzig.safeParse(req.body);
    if (!data.success)
      return fout(
        reply,
        400,
        'Controleer de naam, tijden, waarden en acties. Gebruik elk apparaat maar één keer in een scène.',
      );
    const { id, versie: oud, regel } = data.data;
    if (id && soortVan(id) !== regel.soort) return fout(reply, 400, 'Ander type regel.');
    if (schrijft) return fout(reply, 409, 'Bezig met opslaan. Probeer het nog een keer.');
    schrijft = true;
    try {
      const alles = await register();
      const ids = new Set(alles.map((x) => x.id));
      for (const x of [...regel.start, ...regel.eisen, ...regel.dan, ...regel.anders]) {
        if ('id' in x && !ids.has(x.id))
          return fout(reply, 400, 'Een gekozen apparaat bestaat niet meer. Kies opnieuw.');
      }
      const key = id ? alles.find((x) => x.id === id)?.sleutel : randomUUID().replaceAll('-', '');
      if (!key) return fout(reply, 404, 'Deze regel is niet beschikbaar.');
      let basis: Config = {};
      if (id) {
        basis = await haal(id, key);
        if (versie(basis) !== oud)
          return fout(reply, 409, 'Sinds het openen is deze regel gewijzigd. Open hem opnieuw.');
        try {
          leesRegel(regel.soort, basis);
          if (regel.soort === 'scene') {
            const vast = new Set(vasteApparaten(basis));
            if (regel.dan.some((a) => 'id' in a && vast.has(a.id)))
              return fout(reply, 422, 'Dit apparaat kun je hier niet aanpassen.');
          }
        } catch {
          return fout(reply, 422, 'Deze regel kun je alleen in de uitgebreide editor aanpassen.');
        }
      }
      const config = schrijfRegel(regel, basis);
      if (ha) await ha.bewerkConfig(regel.soort, key, config);
      else {
        const naam = id ?? regel.soort + '.' + key;
        const wijziging = { actief: demo[naam]?.actief ?? regel.soort === 'automation', config };
        bewaar('voorbeeld-regels', { ...demo, [naam]: wijziging });
        demo[naam] = wijziging;
        toonVoorbeeldScenes();
      }
      return { ok: true, voorbeeld: !ha };
    } catch {
      return fout(
        reply,
        502,
        'Het is niet zeker of het opslaan is gelukt. Kijk eerst of de regel klopt voordat je opnieuw opslaat.',
      );
    } finally {
      schrijft = false;
    }
  });
  // Verwijderen kan alleen voor een regel die in de editor van Home Assistant is gemaakt (met een eigen sleutel), en
  // alleen als hij sinds het openen niet is gewijzigd. Home Assistant haalt dan precies dat ene item weg.
  app.delete<{ Params: { id: string }; Querystring: { versie?: string } }>('/api/huis/regels/:id', async (req, reply) => {
    const { id } = req.params;
    const oud = req.query.versie;
    if (!bewerkId.test(id)) return fout(reply, 400, 'Ongeldige regel');
    if (typeof oud !== 'string' || !/^[0-9a-f]{64}$/.test(oud)) return fout(reply, 400, 'Open de regel opnieuw voordat je hem verwijdert.');
    if (schrijft) return fout(reply, 409, 'Bezig met opslaan. Probeer het nog een keer.');
    schrijft = true;
    try {
      let key: string | null | undefined;
      let basis: Config;
      try {
        key = (await register()).find((x) => x.id === id)?.sleutel;
        if (!key)
          return fout(
            reply,
            404,
            'Deze regel is op een andere plek gemaakt, bijvoorbeeld in een YAML-bestand. Verwijder hem daar, dan blijft de rest van dat bestand heel.',
          );
        basis = await haal(id, key);
      } catch {
        return fout(reply, 502, 'Je huis is even niet bereikbaar. Er is niets verwijderd.');
      }
      if (versie(basis) !== oud) return fout(reply, 409, 'Sinds het openen is deze regel gewijzigd. Open hem opnieuw.');
      // Home Assistant bewaart de sleutel ook in het item zelf. Klopt die niet, dan raken we niets aan.
      if (ha && basis.id !== undefined && basis.id !== key) return fout(reply, 409, 'Deze regel klopt niet met Home Assistant. Er is niets verwijderd.');
      try {
        if (ha) await ha.verwijderConfig(soortVan(id), key);
        else {
          delete demo[id];
          bewaar('voorbeeld-regels', demo);
          toonVoorbeeldScenes();
        }
      } catch {
        return fout(reply, 502, 'Het is niet zeker of verwijderen is gelukt. Kijk in de lijst voordat je het opnieuw probeert.');
      }
      return { ok: true, voorbeeld: !ha };
    } finally {
      schrijft = false;
    }
  });
  app.put<{ Params: { id: string } }>('/api/huis/regels/:id/actief', async (req, reply) => {
    const { id } = req.params;
    const keuze = z.strictObject({ actief: z.boolean() }).safeParse(req.body);
    if (!keuze.success || !/^automation\.[a-z0-9_]+$/.test(id)) return fout(reply, 400, 'Kies een automatisering.');
    try {
      if (!(await register()).some((x) => x.id === id)) return fout(reply, 404, 'Niet gevonden.');
      if (ha) await ha.regelAan(id, keuze.data.actief);
      else {
        const wijziging = { ...demo[id], actief: keuze.data.actief };
        bewaar('voorbeeld-regels', { ...demo, [id]: wijziging });
        demo[id] = wijziging;
      }
      return { ok: true };
    } catch {
      return fout(reply, 502, 'Wijzigen niet gelukt.');
    }
  });
}
