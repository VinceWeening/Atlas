import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import ts from 'typescript';

const map = mkdtempSync(join(tmpdir(), 'atlas-mijn-huis-'));
process.env.DATA_DIR = map;
after(() => rmSync(map, { recursive: true, force: true }));
const { huisBeheer } = await import('../server/dist/huisbeheer.js');
const { leesRegel, schrijfRegel, regelSchema } = await import('../server/dist/huisregels.js');
const { HomeAssistant } = await import('../server/dist/ha.js');
const { VoorbeeldHuis } = await import('../server/dist/voorbeeld.js');
const routes = (t, backend = new VoorbeeldHuis()) => {
  const app = Fastify();
  huisBeheer(app, backend);
  t.after(() => app.close());
  return async (pad, status = 200, payload, method = payload ? 'PUT' : 'GET') => {
    const r = await app.inject({ url: '/api/huis/' + pad, method, payload });
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  };
};
test('voorbeeld toont een eigen afstandsbediening en camerabediening', async () => {
  const huis = new VoorbeeldHuis();
  const [remote] = await huis.tvRemotes();
  await huis.tvOpenApp(remote.id, 'vuur');
  assert.equal((await huis.media())[0].media.titel, 'Haardvuur');
  await huis.tvToets(remote.id, 'MEDIA_PLAY_PAUSE');
  assert.equal((await huis.media())[0].media.staat, 'pauze');
  assert.deepEqual(await huis.cameraOpties('camera.andere'), []);
  const [optie] = await huis.cameraOpties('camera.voordeur');
  await huis.cameraOptie(optie, false);
  assert.equal((await huis.cameraOpties('camera.voordeur'))[0].aan, false);
});
test('Home Assistant-lijsten met sensortriggers en één status zijn bewerkbaar', () => {
  const r = leesRegel('automation', {
    alias: 'Avond',
    triggers: [{ trigger: 'state', entity_id: ['binary_sensor.a', 'binary_sensor.b'], from: ['off'], to: ['on'] }],
    conditions: [{ condition: 'and', conditions: [{ condition: 'state', entity_id: 'switch.tv', state: ['off'] }] }],
    actions: [{ action: 'light.turn_on', target: { entity_id: 'light.bureau' } }],
  });
  assert.equal(r.start.length, 2);
  assert.equal(r.start[1].waarde, 'on');
  assert.equal(r.eisen[0].waarde, 'off');
  assert.equal(r.alle, true);
});
test('ongeldige profielen blokkeren alleen het overschrijven van de indeling', async (t) => {
  const bestand = join(map, 'voorbeeld-profielen.json');
  writeFileSync(bestand, '{"profielen":[]}');
  try {
    const api = routes(t);
    const bord = await api('profielen');
    assert.equal(bord.profielen[0].id, 'thuis');
    await api('profielen', 503, bord);
    assert.equal(readFileSync(bestand, 'utf8'), '{"profielen":[]}');
    writeFileSync(bestand, '{"profielen":');
    await routes(t)('profielen', 503, bord);
    assert.equal(readFileSync(bestand, 'utf8'), '{"profielen":');
  } finally {
    unlinkSync(bestand);
  }
});
test('profielen delen de indeling maar niet de naam of tegels, met versiecontrole', async (t) => {
  const api = routes(t);
  const bord = await api('profielen');
  assert.equal(bord.profielen[0].tegels, null);
  bord.profielen.push({
    id: 'gast',
    naam: 'Gast',
    tegels: [{ id: 'sensor.temperatuur', maat: 'vol', kleur: '#00eeff', vorm: 'meter', max: 35 }],
  });
  const opgeslagen = await api('profielen', 200, bord);
  assert.equal(opgeslagen.versie, bord.versie + 1);
  await api('profielen', 409, bord);
  assert.deepEqual(await routes(t)('profielen'), opgeslagen);
  const slecht = structuredClone(opgeslagen);
  slecht.profielen[1].naam = 'thuis';
  await api('profielen', 400, slecht);
  slecht.profielen[1].naam = 'Gast';
  slecht.profielen[1].tegels[0].kleur = 'red; background:url(a)';
  await api('profielen', 400, slecht);
  assert.deepEqual(await api('profielen'), opgeslagen);
});

const regel = {
  naam: 'Avond',
  soort: 'automation',
  modus: 'restart',
  start: [
    { soort: 'time', om: '18:00' },
    { soort: 'sun', moment: 'sunset', minuten: -15 },
    { soort: 'state', id: 'media_player.tv_woonkamer', waarde: 'playing', van: 'idle', seconden: 20 },
  ],
  alle: false,
  eisen: [
    { soort: 'time', na: '17:00', voor: '23:30', dagen: ['mon', 'sat'] },
    { soort: 'numeric_state', id: 'sensor.woonkamer_temperatuur', boven: 0, onder: 20 },
  ],
  dan: [
    { soort: 'apparaat', id: 'light.woonkamer', aan: true, licht: 42, kleur: '#fc2a34' },
    { soort: 'wacht', seconden: 150 },
    { soort: 'volume', id: 'media_player.tv_woonkamer', volume: 24 },
    { soort: 'scene', id: 'scene.filmavond' },
  ],
  anders: [{ soort: 'apparaat', id: 'light.woonkamer', aan: false }],
};
test('drie aanleidingen, OF, tijden, uitstel, volume, kleur en anders blijven behouden', () => {
  const output = schrijfRegel(regelSchema.parse(regel));
  assert.equal(output.triggers[1].offset, '-00:15:00');
  assert.equal(output.actions[0].if[0].condition, 'or');
  assert.deepEqual(output.actions[0].then[0].data.rgb_color, [252, 42, 52]);
  assert.equal(output.actions[0].then[1].delay, '00:02:30');
  assert.equal(output.actions[0].then[2].data.volume_level, 0.24);
  assert.deepEqual(JSON.parse(JSON.stringify(leesRegel('automation', output))), regel);
});
test('bestaande scène behoudt afgeronde helderheid, extra attributen en metadata', () => {
  const config = {
    id: '123',
    name: 'Rust',
    icon: 'mdi:sofa',
    metadata: { 'light.bureau': { entity_only: true } },
    entities: { 'light.bureau': { state: 'on', brightness: 128, effect: 'night' }, 'light.keuken': 'off' },
  };
  const r = leesRegel('scene', config);
  r.naam = 'Avond';
  r.dan[1].aan = true;
  const nieuw = schrijfRegel(r, config);
  assert.deepEqual(nieuw.entities['light.bureau'], config.entities['light.bureau']);
  assert.deepEqual(nieuw.metadata, config.metadata);
  assert.equal(nieuw.entities['light.keuken'].state, 'on');
  assert.equal(nieuw.icon, config.icon);
});
test('gemengde scène houdt niet-bewerkbare onderdelen en exacte helderheid bij een kleurwijziging', () => {
  const andere = {
    'media_player.tv': { state: 'playing', source: 'HDMI 4' },
    'cover.raam': { state: 'open', current_position: 92 },
  };
  const config = {
    name: 'TV',
    entities: { ...andere, 'light.bureau': { state: 'on', brightness: 128 } },
    metadata: { 'cover.raam': { entity_only: true } },
  };
  const r = leesRegel('scene', config);
  assert.equal(r.dan.length, 1);
  r.dan[0].kleur = '#fe0001';
  const resultaat = schrijfRegel(r, config);
  assert.equal(resultaat.entities['light.bureau'].brightness, 128);
  assert.deepEqual(resultaat.entities['light.bureau'].rgb_color, [254, 0, 1]);
  assert.deepEqual(resultaat.metadata, config.metadata);
  for (const [key, value] of Object.entries(andere)) assert.deepEqual(resultaat.entities[key], value);
  r.dan.push({ soort: 'apparaat', id: 'media_player.tv', aan: true });
  assert.throws(() => schrijfRegel(r, config));
});

test('alleen de tijd wijzigen bewaart de originele lichtstand en volumeactie', () => {
  const config = {
    alias: 'TV',
    trigger: { platform: 'time', at: '09:45:00' },
    action: [
      { service: 'light.turn_on', data: { entity_id: 'light.bureau', brightness: 128 } },
      { action: 'media_player.volume_set', target: { entity_id: 'media_player.voor' }, data: { volume_level: 0.346 } },
    ],
  };
  const r = leesRegel('automation', config);
  r.start[0].om = '08:30';
  assert.deepEqual(schrijfRegel(r, config).actions, config.action);
  for (const data of [{ brightness: 0 }, { rgb_color: '{{ test }}' }, { color_temp_kelvin: '{{ test }}' }]) {
    assert.throws(() =>
      leesRegel('automation', {
        ...config,
        action: [{ action: 'light.turn_on', target: { entity_id: 'light.bureau' }, data }],
      }),
    );
  }
});
test('een nieuwe voorbeeldscène verschijnt ook bij de beschikbare tegels', async (t) => {
  const huis = new VoorbeeldHuis();
  const api = routes(t, huis);
  const regel = leesRegel('scene', { name: 'Lezen', entities: { 'light.bureau': 'on' } });
  await api('regels', 200, { id: null, versie: null, regel });
  assert.ok((await huis.apparaten()).overig.some((a) => a.soort === 'scene' && a.naam === regel.naam));
});
test('oude HA-velden blijven leesbaar en complexe acties of uitgeschakelde stappen worden niet vervangen', () => {
  const oud = {
    alias: 'Ochtend',
    trigger: [{ platform: 'time', at: '09:45:00' }],
    action: [{ service: 'light.turn_on', data: { entity_id: 'light.bureau' } }],
  };
  assert.equal(leesRegel('automation', oud).dan[0].aan, true);
  assert.throws(() => leesRegel('automation', { ...oud, action: [{ choose: [] }] }));
  assert.throws(() => leesRegel('automation', { ...oud, action: [{ ...oud.action[0], enabled: false }] }));
  assert.throws(() =>
    leesRegel('automation', { ...oud, action: [{ action: 'shell_command.x', target: { entity_id: 'switch.tv' } }] }),
  );
});
test('demo maakt een regel, kan inschakelen en weigert een verouderde versie', async (t) => {
  const api = routes(t);
  await api('regels', 200, { id: null, versie: null, regel });
  const kop = (await api('regels')).regels.find((x) => x.naam === regel.naam);
  const origineel = await api('regels/' + kop.id);
  assert.deepEqual(origineel.regel, regel);
  await api('regels/' + kop.id + '/actief', 200, { actief: false });
  assert.equal((await api('regels')).regels.find((x) => x.id === kop.id).actief, false);
  await api('regels', 200, { ...origineel, id: kop.id, regel: { ...regel, naam: 'Na het eten' } });
  await api('regels', 409, { ...origineel, id: kop.id });
  for (const onjuist of [
    { soort: 'apparaat', id: 'lock.voordeur', aan: true },
    { soort: 'apparaat', id: 'light.niet_gevonden', aan: true },
    { soort: 'volume', id: 'media_player.tv_woonkamer', volume: 150 },
    { soort: 'wacht', seconden: -1 },
  ]) {
    await api('regels', 400, { id: null, versie: null, regel: { ...regel, dan: [onjuist] } });
  }
  await api('regels', 400, {
    id: null,
    versie: null,
    regel: { ...regel, start: [{ soort: 'state', id: 'light.bureau', waarde: '{{ states }}' }] },
  });
});
test('native HA stuurt alleen gevalideerde configuratie naar de geregistreerde sleutel', async (t) => {
  const ha = new HomeAssistant({ url: 'http://ha.test', token: 'test-only' });
  const api = routes(t, ha),
    calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.authorization, 'Bearer test-only');
    if (url.endsWith('/api/states'))
      return Response.json([
        { entity_id: 'scene.avond', attributes: { id: '543', friendly_name: 'Avond' } },
        { entity_id: 'light.keuken', attributes: {} },
        { entity_id: 'automation.nacht', state: 'on', attributes: { id: '99', friendly_name: 'Nacht' } },
      ]);
    if (url === 'http://ha.test/api/config/scene/config/543' && !init.method)
      return Response.json({ id: '543', name: 'Avond', entities: { 'light.keuken': 'off' } });
    if (url.endsWith('/api/config/automation/config/99') && !init.method)
      return Response.json({ alias: 'Nacht', actions: [{ choose: [], secret: 'prive' }] });
    calls.push([url, init.method, JSON.parse(init.body)]);
    return Response.json({ result: 'ok' });
  });
  const scene = await api('regels/scene.avond');
  const spec = await api('regels/automation.nacht', 422);
  assert.ok(!JSON.stringify(spec).includes('prive'));
  assert.equal(calls.length, 0);
  scene.regel.dan[0].aan = true;
  assert.deepEqual(scene.vast, []);
  await api('regels', 400, { id: 'scene.avond', ...scene }); // Velden voor alleen-lezen worden niet meegeschreven.
  await api('regels', 200, { id: 'scene.avond', regel: scene.regel, versie: scene.versie });
  await api('regels/automation.nacht/actief', 200, { actief: false });
  assert.deepEqual(calls, [
    [
      'http://ha.test/api/config/scene/config/543',
      'POST',
      { name: 'Avond', entities: { 'light.keuken': { state: 'on' } }, metadata: {} },
    ],
    ['http://ha.test/api/services/automation/turn_off', 'POST', { entity_id: 'automation.nacht', stop_actions: false }],
  ]);
});
test('demo verwijdert precies één eigen regel, alleen met de versie van het openen', async (t) => {
  const huis = new VoorbeeldHuis();
  const api = routes(t, huis);
  const nieuw = leesRegel('scene', { name: 'Weg ermee', entities: { 'light.bureau': 'on' } });
  await api('regels', 200, { id: null, versie: null, regel: nieuw });
  const voor = (await api('regels')).regels;
  const kop = voor.find((x) => x.naam === 'Weg ermee');
  const open = await api('regels/' + kop.id);
  await api('regels/' + kop.id, 400, undefined, 'DELETE'); // zonder versie
  await api('regels/' + kop.id + '?versie=' + '0'.repeat(64), 409, undefined, 'DELETE');
  await api('regels/scene.bestaat_niet?versie=' + open.versie, 404, undefined, 'DELETE');
  await api('regels/light.bureau?versie=' + open.versie, 400, undefined, 'DELETE');
  await api('regels/' + kop.id + '?versie=' + open.versie, 200, undefined, 'DELETE');
  const na = (await api('regels')).regels;
  assert.deepEqual(na.map((x) => x.id), voor.filter((x) => x.id !== kop.id).map((x) => x.id));
  assert.ok(!(await huis.apparaten()).overig.some((a) => a.naam === 'Weg ermee'));
  await api('regels/' + kop.id + '?versie=' + open.versie, 404, undefined, 'DELETE');
});
test('native HA verwijdert alleen via de sleutel en nooit een regel uit YAML of na een wijziging', async (t) => {
  const ha = new HomeAssistant({ url: 'http://ha.test', token: 'test-only' });
  const api = routes(t, ha),
    calls = [];
  let avond = { id: '543', name: 'Avond', entities: { 'light.keuken': 'off' } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/api/states'))
      return Response.json([
        { entity_id: 'scene.avond', attributes: { id: '543', friendly_name: 'Avond' } },
        { entity_id: 'scene.yaml', attributes: { friendly_name: 'Uit YAML' } },
        { entity_id: 'automation.raar', attributes: { id: '77', friendly_name: 'Raar' } },
        { entity_id: 'light.keuken', attributes: {} },
      ]);
    if (url === 'http://ha.test/api/config/scene/config/543' && !init.method) return Response.json(avond);
    if (url === 'http://ha.test/api/config/automation/config/77' && !init.method)
      return Response.json({
        id: '78',
        alias: 'Raar',
        triggers: [{ trigger: 'sun', event: 'sunset' }],
        conditions: [],
        actions: [{ action: 'light.turn_on', target: { entity_id: 'light.keuken' } }],
      });
    calls.push([url, init.method]);
    return Response.json({ result: 'ok' });
  });
  const open = await api('regels/scene.avond');
  await api('regels/scene.yaml?versie=' + open.versie, 404, undefined, 'DELETE');
  const raar = await api('regels/automation.raar', 200);
  await api('regels/automation.raar?versie=' + raar.versie, 409, undefined, 'DELETE'); // sleutel klopt niet met id
  const eerder = avond;
  avond = { ...avond, name: 'Avond (elders gewijzigd)' };
  await api('regels/scene.avond?versie=' + open.versie, 409, undefined, 'DELETE');
  assert.deepEqual(calls, []);
  avond = eerder;
  await api('regels/scene.avond?versie=' + open.versie, 200, undefined, 'DELETE');
  assert.deepEqual(calls, [['http://ha.test/api/config/scene/config/543', 'DELETE']]);
});
test('camera-instellingen verdwijnen uit de lijst, dubbele tv-entiteiten vormen één tegel', async () => {
  const alsModule = (naam, vervang = (js) => js) => {
    const { outputText } = ts.transpileModule(readFileSync(new URL('../web/src/' + naam, import.meta.url), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    return 'data:text/javascript;base64,' + Buffer.from(vervang(outputText)).toString('base64');
  };
  const ui = await import(alsModule('huis-ui.ts', (js) => ['vensterhulp', 'gewonetaal'].reduce(
    (uit, naam) => uit.replace(`'./${naam}'`, JSON.stringify(alsModule(naam + '.ts'))), js)));
  const tv = { id: 'media_player.tv_achter', soort: 'media_player', naam: 'TV achter' };
  const lijst = ui.hoofdApparaten([
    tv,
    { ...tv, id: tv.id + '_2' },
    { ...tv, id: tv.id + '_3' },
    { id: 'switch.cam_3_autofocus', naam: 'Scherpstellen' },
    { id: 'switch.cam_3_ir_lamp', naam: 'IR lamp' },
    { id: 'light.bank', naam: 'Bank' },
  ]);
  assert.deepEqual(
    lijst.map((x) => x.id),
    [tv.id, 'light.bank'],
  );
  assert.deepEqual(ui.hoofdApparaten([{ ...tv, id: tv.id + '_2' }, tv]), [tv]);
});
