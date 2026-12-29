import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Een nep-Ollama: het model roept eerst gereedschap aan en antwoordt daarna. Zo is de hele route te testen.
let stappen = [];
const verzoeken = [];
const server = http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => (b += d));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/version') return res.end('{"version":"0"}');
    verzoeken.push(JSON.parse(b));
    res.end(JSON.stringify({ message: { role: 'assistant', content: '', ...stappen.shift() } }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.OLLAMA_URL = `http://127.0.0.1:${server.address().port}`;
delete process.env.ANTHROPIC_API_KEY;
const { belooft, handel, kiesTitel } = await import('../server/dist/handelen.js');
test.after(() => server.close());

const film = (titel, jaar, id) => ({ titel, jaar, soort: 'film', staat: id ? 'beschikbaar' : 'nieuw', ...(id ? { id } : {}) });
const MARVEL = [film('Iron Man 3', '2013', 'c'), film('Iron Man 2', '2010', 'b'), film('Iron Man', '2008', 'a'), film('The Iron Mask', '2019')];

test('de juiste titel uit de bibliotheek', () => {
  assert.equal(kiesTitel(MARVEL, 'iron man')?.id, 'a');
  assert.equal(kiesTitel(MARVEL, 'Iron Man 2')?.id, 'b');
  assert.equal(kiesTitel(MARVEL, 'Iron Man (2008)')?.id, 'a');
  assert.equal(kiesTitel(MARVEL.slice(0, 2), 'iron man')?.id, 'b');
  assert.equal(kiesTitel([film('1917', '2019', 'x')], '1917')?.id, 'x');
  assert.equal(kiesTitel([film('Blade Runner 2049', '2017', 'y')], 'blade runner 2049')?.id, 'y');
});

test('liever niets dan de verkeerde film', () => {
  assert.equal(kiesTitel([film('Iron Man', '2008')], 'iron man'), null);
  assert.equal(kiesTitel(MARVEL, 'Iron Man (1999)'), null);
  assert.equal(kiesTitel([film('Batman Begins', '2005', 'z')], 'iron man'), null);
  assert.equal(kiesTitel(MARVEL, ''), null);
});

const gereedschap = (gestart, lijst = MARVEL) => ({
  opdracht: async () => ({ tekst: 'ok', gedaan: true }),
  zoekFilm: async () => lijst,
  speelFilm: async (id) => (gestart.push(id), { tv: 'Tv', titel: 'Iron Man', bevestigd: true }),
  tvApp: async () => 'ok',
  tvs: async () => ['tv Vince', 'TV achter'],
  tvApps: ['jellyfin'],
  weet: async () => '',
  namen: async () => ({ ruimtes: [], apparaten: [], scenes: [] }),
});
const speel = { tool_calls: [{ function: { name: 'speel_op_tv', arguments: { titel: 'Iron Man' } } }] };

test('"ja" na een voorstel start de film alsnog, met alleen de titel uit het gesprek', async () => {
  const gestart = [];
  stappen = [speel, { content: 'Iron Man start op de tv.' }];
  const a = await handel('ja', gereedschap(gestart), { gesproken: false, overMij: '', cloud: false, gesprek: [{ vraag: 'ik wil iron man kijken op de tv', antwoord: 'Ik heb Iron Man (2008) gevonden. Wil je die kijken?' }] });
  assert.deepEqual(gestart, ['a']);
  assert.equal(a.gedaan, true);
});

test('niet in de bibliotheek: niets starten en dat ook zeggen tegen het model', async () => {
  const gestart = [];
  stappen = [speel, { content: 'Die staat er niet in.' }];
  const a = await handel('zet iron man aan', gereedschap(gestart, [film('Iron Man', '2008')]), { gesproken: false, overMij: '', cloud: false, gesprek: [] });
  assert.deepEqual(gestart, []);
  assert.equal(a.gedaan, false);
  assert.match(verzoeken.at(-1).messages.at(-1).content, /niet in de bibliotheek/);
});

const { sessieVanTv, tvSessies } = await import('../server/dist/films.js');
const sessie = (id, naam, over = {}) => ({ id, naam, gebruiker: null, bediening: true, speelt: false, actief: 0, ...over });

test('de film gaat naar de geopende tv en nooit naar een andere', () => {
  const T = 1000;
  // Zelfde naam wint, ook als de andere tv recenter actief was.
  assert.equal(sessieVanTv([], [sessie('a', 'TV achter', { actief: 2000 }), sessie('v', 'tv Vince')], ['tv Vince'], T)?.id, 'v');
  // Andere naam in Jellyfin: de app die er na het openen bij kwam.
  const achter = sessie('a', 'TV achter');
  assert.equal(sessieVanTv([achter], [achter, sessie('v', 'Philips')], ['tv Vince'], T)?.id, 'v');
  // Stond al open en werd wakker.
  assert.equal(sessieVanTv([sessie('v', 'Philips')], [sessie('v', 'Philips', { actief: 1500 })], ['tv Vince'], T)?.id, 'v');
  // Alleen de andere tv is open, of daar kijkt iemand: niets kiezen.
  assert.equal(sessieVanTv([achter], [{ ...achter, actief: 1500 }], ['tv Vince'], T, ['TV achter']), null);
  assert.equal(sessieVanTv([], [sessie('x', 'Chromecast', { speelt: true, actief: 1500 })], ['tv Vince'], T), null);
  assert.equal(sessieVanTv([], [sessie('x', 'Een'), sessie('y', 'Twee')], ['tv Vince'], T), null);
  // De app is nog niet klaar om te bedienen.
  assert.equal(sessieVanTv([], [sessie('v', 'tv Vince', { bediening: false })], ['tv Vince'], T), null);
});

test('alleen Jellyfin op een tv telt als sessie', () => {
  const s = tvSessies([
    { Client: 'Jellyfin Web', Id: 'aaaaaaaa1', DeviceName: 'Chrome' },
    { Client: 'Jellyfin Android TV', Id: 'bbbbbbbb1', DeviceName: 'tv Vince', SupportsMediaControl: true, NowPlayingItem: {}, LastActivityDate: '2026-12-24T00:00:00Z' },
  ]);
  assert.deepEqual(s.map((x) => [x.naam, x.bediening, x.speelt]), [['tv Vince', true, true]]);
});

test('een jaartal of "deel 1" erbij vindt de film ook, al zoekt Jellyfin daar niet op', async () => {
  for (const [titel, id] of [['Iron Man (2008)', 'a'], ['Iron Man 1', 'a'], ['Iron Man deel 2', 'b'], ['Iron Man deel 1 (2008)', 'a']]) {
    const gestart = [];
    stappen = [{ tool_calls: [{ function: { name: 'speel_op_tv', arguments: { titel } } }] }, { content: 'Start.' }];
    const zoekFilm = async (q) => MARVEL.filter((f) => f.titel.toLowerCase().includes(q.toLowerCase()));
    await handel(`zet ${titel} aan`, { ...gereedschap(gestart), zoekFilm }, { gesproken: false, overMij: '', cloud: false, gesprek: [] });
    assert.deepEqual(gestart, [id], titel);
  }
});

test('hele route: Jellyfin openen op de tv, wachten tot hij er is, daar starten en kijken of het speelt', async () => {
  const { Films } = await import('../server/dist/films.js');
  const ID = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
  const ACHTER = 'c1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';
  const VINCE = 'e1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';
  const echt = globalThis.fetch;
  process.env.JELLYFIN_KEY = 'test-only';
  let open = false;
  let rondes = 0;
  const speelt = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/Sessions') {
      const rij = (Id, DeviceName) => ({ Id, DeviceName, Client: 'Jellyfin Android TV', UserId: ID, SupportsMediaControl: true, LastActivityDate: new Date().toISOString(), ...(speelt.includes(Id) ? { NowPlayingItem: {} } : {}) });
      return Response.json([rij(ACHTER, 'TV achter'), ...(open && ++rondes > 2 ? [rij(VINCE, 'Philips')] : [])]);
    }
    if (u.pathname === '/Items') return Response.json({ Items: [{ Id: ID, Name: 'Iron Man', Type: 'Movie', UserData: {} }] });
    const m = /^\/Sessions\/(\w+)\/Playing$/.exec(u.pathname);
    assert.ok(m && init.method === 'POST', u.pathname);
    speelt.push(m[1]);
    return new Response(null, { status: 204 });
  };
  try {
    const films = new Films({ vind: async () => 'http://jellyfin.test' }, { vind: async () => null }, console, false);
    const tv = { namen: ['tv Vince'], andere: ['TV achter'], open: async () => void (open = true) };
    assert.deepEqual(await films.speelOpTv(ID, tv, 1), { tv: 'tv Vince', titel: 'Iron Man', bevestigd: true });
    assert.deepEqual(speelt, [VINCE]);
    // Opent Jellyfin niet, dan start er niets, ook niet op de andere tv.
    await assert.rejects(films.speelOpTv(ID, { ...tv, open: async () => void (open = false) }, 1), /Er is niets gestart/);
    assert.deepEqual(speelt, [VINCE]);
  } finally {
    globalThis.fetch = echt;
  }
});

test('"ik start de film" zonder iets te doen: het model moet het alsnog doen, anders zegt Atlas eerlijk dat het niet lukte', async () => {
  const zin = 'ik heb zin om een film te kijken kan je iron man aan zetten op de tv';
  const opties = { gesproken: true, overMij: '', cloud: false, gesprek: [] };
  let gestart = [];
  stappen = [{ content: 'Ik start Iron Man op de tv.' }, speel, { content: 'Iron Man speelt nu op tv Vince.' }];
  const goed = await handel(zin, gereedschap(gestart), opties);
  assert.deepEqual(gestart, ['a']);
  assert.equal(goed.tekst, 'Iron Man speelt nu op Tv.'); // wat er echt gebeurde, niet wat het model ervan maakt
  gestart = [];
  stappen = [{ content: 'Ik start Iron Man op de tv.' }, { content: 'Ik start Iron Man op de tv.' }];
  const fout = await handel(zin, gereedschap(gestart), opties);
  assert.equal(fout.gedaan, false);
  assert.match(fout.tekst, /niets gestart/);
});

test('wat een belofte is en wat niet', () => {
  for (const a of ['ik start Iron Man (2008) op de tv.', 'Ik zet de lamp aan.', 'Prima! Iron Man speelt nu op de tv. Geniet!', 'Ik heb de film gestart.', 'dim Plafondlamp naar 40%', 'zet de keuken aan.']) assert.equal(belooft(a, 'ja'), true, a);
  for (const a of ['Zal ik Iron Man starten?', 'Er is niets gestart.', 'Titanic zit niet in de bibliotheek.', 'Het wordt morgen 8 graden.', 'Woonkamer mag ik nu niet bedienen. Zet het aan bij het tandwiel, Spraak en AI.']) assert.equal(belooft(a, 'ja'), false, a);
  assert.equal(belooft('De lamp staat aan.', 'staat de lamp aan'), false);
});

test('de tv telt alleen als Vince hem noemde: het model mag er niet zelf een kiezen', async () => {
  const keuzes = [];
  const g = { ...gereedschap([]), speelFilm: async (id, tv) => (keuzes.push(tv), { tv: 'Tv', titel: 'Iron Man', bevestigd: true }) };
  const vraag = async (zin, tv, gesprek = []) => {
    stappen = [{ tool_calls: [{ function: { name: 'speel_op_tv', arguments: { titel: 'Iron Man', tv } } }] }, { content: 'Klaar.' }];
    await handel(zin, g, { gesproken: true, overMij: '', cloud: false, gesprek });
  };
  await vraag('ja', 'TV achter', [{ vraag: 'ik wil iron man kijken op de tv', antwoord: 'Wil je die kijken?' }]);
  await vraag('zet iron man aan op de tv achter', 'achter');
  await vraag('ja', 'TV achter', [{ vraag: 'iron man', antwoord: 'Zal ik hem op TV achter starten?' }]);
  assert.deepEqual(keuzes, [undefined, 'achter', 'TV achter']);
});

test('blijft het model een geweigerde opdracht herhalen, dan is de weigering het antwoord', async () => {
  const nee = 'Keuken mag ik nu niet bedienen.';
  const keuken = { tool_calls: [{ function: { name: 'huis_opdracht', arguments: { zin: 'keuken aan' } } }] };
  const zin = 'kan je even zorgen dat het in de keuken wat lichter wordt';
  const g = { ...gereedschap([]), opdracht: async () => ({ tekst: nee, gedaan: false }) };
  const opties = { gesproken: true, overMij: '', cloud: false, gesprek: [] };
  stappen = [keuken, keuken, keuken, keuken, keuken, keuken, keuken, keuken];
  assert.equal((await handel(zin, g, opties)).tekst, nee);
  stappen = [keuken, { content: 'Ik zet de keukenlamp aan.' }, { content: 'Ik zet de keukenlamp aan.' }];
  assert.equal((await handel(zin, g, opties)).tekst, nee);
});

test('ook de AI die alleen vragen beantwoordt, mag niet beweren dat hij iets deed', async () => {
  const { voerUit } = await import('../server/dist/opdracht.js');
  const leeg = { kamers: [], losseLampen: [], scenes: [] };
  const a = await voerUit('kan je even zorgen dat het in de keuken wat lichter wordt', {
    huis: async () => leeg, apparaten: async () => ({ ruimtes: [], overig: [] }), handel: async () => null,
    vraag: async () => ({ tekst: 'Ik zet de keukenlamp aan.', bron: 'lokaal' }),
  });
  assert.match(a.tekst, /niets veranderd/);
});

test('een weersverwachting voor morgen wordt niet verzonnen', async () => {
  const { voerUit } = await import('../server/dist/opdracht.js');
  const leeg = { kamers: [], losseLampen: [], scenes: [] };
  const bron = { huis: async () => leeg, apparaten: async () => ({ ruimtes: [], overig: [] }), geenVerwachting: true, vraag: async () => ({ tekst: 'AI', bron: 'lokaal' }) };
  for (const zin of ['wat voor weer wordt het morgen denk je en moet ik een jas aan', 'gaat het zaterdag regenen?']) assert.match((await voerUit(zin, bron)).tekst, /weet ik niet/, zin);
  for (const zin of ['wat voor weer is het nu?', 'wat moet ik morgen doen?', 'hoe warm is de zon?']) assert.equal((await voerUit(zin, bron)).tekst, 'AI', zin);
});
