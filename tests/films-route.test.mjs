import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// De echte server met nep-antwoorden van Jellyfin en Seerr (zie films-fixture.mjs). Geen echte gegevens of sleutels.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = join(root, 'tests', 'films-fixture.mjs');
const serverUrl = pathToFileURL(join(root, 'server', 'dist', 'index.js')).href;
const DUNE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const TV = 'e1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d7';

async function start(scenario, t) {
  const data = mkdtempSync(join(tmpdir(), 'atlas-films-'));
  const env = {
    ...process.env,
    PORT: '0',
    DATA_DIR: data,
    WEB_DIR: join(data, 'geen-web'),
    JELLYFIN_URL: 'http://jellyfin.test',
    JELLYSEERR_URL: 'http://seerr.test',
    FILMS_SCENARIO: JSON.stringify(scenario),
    ATLAS_SERVER_URL: serverUrl,
  };
  for (const naam of ['HA_URL', 'HA_TOKEN', 'JELLYFIN_KEY', 'SEERR_KEY', 'FRIGATE_URL', 'OLLAMA_URL', 'WHISPER_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
    delete env[naam];
  }
  if (scenario.sleutels.includes('jellyfin')) env.JELLYFIN_KEY = 'test-only-jellyfin';
  if (scenario.sleutels.includes('seerr')) env.SEERR_KEY = 'test-only-seerr';
  const child = spawn(process.execPath, [fixture], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stderr.on('data', (chunk) => {
    output = (output + chunk).slice(-12000);
  });
  const exited = new Promise((done) => child.once('exit', done));
  t.after(async () => {
    child.kill();
    await exited;
    rmSync(data, { recursive: true, force: true });
  });
  const origin = await new Promise((done, fail) => {
    const timeout = setTimeout(() => fail(new Error(`Server startte niet op tijd: ${output}`)), 15000);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      fail(new Error(`Server stopte met ${code}: ${output}`));
    });
    child.stdout.on('data', (chunk) => {
      output = (output + chunk).slice(-12000);
      const poort = output.match(/Server listening at http:\/\/[^:"\\]+:(\d+)/)?.[1];
      if (poort) {
        clearTimeout(timeout);
        done(`http://127.0.0.1:${poort}`);
      }
    });
  });
  // Eén verzoek. De verwachte status is verplicht; anders laat de test de uitvoer van de server zien.
  return async (pad, status, { methode = 'GET', body, type = 'application/json' } = {}) => {
    const antwoord = await fetch(origin + pad, {
      method: methode,
      headers: body === undefined ? undefined : { 'content-type': type },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const data = await antwoord.json().catch(() => null);
    assert.equal(antwoord.status, status, `${JSON.stringify(data)}\n${output}`);
    return data;
  };
}

test('Verder kijken controleert de gekozen tv, accounthistorie en positie voor afspelen',async t=>{
  const sessies=[
    {Id:'1122334455667788',UserId:'11112222',Client:'Jellyfin Android TV',DeviceName:'Boven'},
    {Id:TV,UserId:'33334444',Client:'Jellyfin Android TV',DeviceName:'Beneden'},
    {Id:'99999999',Client:'Web',DeviceName:'PC'},
  ];
  const api=await start({sleutels:['jellyfin'],sessies,hervat:true},t);
  const lijst=await api('/api/huis/verder',200);
  assert.deepEqual(lijst.map(s=>s.tv),['Boven','Beneden']);
  assert.equal(lijst[1].items[0].percentage,38);
  const startOp=(sessie,id,status)=>api('/api/huis/verder',status,{methode:'POST',body:{id,sessie}});
  await startOp('99999999',DUNE,409);
  await startOp('12345678',DUNE,409);
  await startOp(TV,'44444444',409);
  await startOp('../invalid',DUNE,400);
  const gestart=await startOp(TV,DUNE,200);
  assert.equal(gestart.tv,'Beneden');
});

test('zonder Seerr-sleutel: zoeken en aanvragen geven een duidelijke fout', async (t) => {
  const api = await start({ sleutels: ['jellyfin'], sessies: [] }, t);
  const zoek = await api('/api/films/zoek?q=dune', 503);
  assert.match(zoek.fout, /SEERR_KEY/);
  const aanvraag = await api('/api/films/aanvraag', 503, { methode: 'POST', body: { soort: 'movie', id: 693134 } });
  assert.match(aanvraag.fout, /SEERR_KEY/);
});

test('ongeldige invoer krijgt een 400 voordat er iets wordt opgehaald', async (t) => {
  const api = await start({ sleutels: ['jellyfin', 'seerr'], sessies: [] }, t);
  await api('/api/films/zoek?q=a', 400);
  await api('/api/films/zoek', 400);
  await api('/api/films/speel', 400, { methode: 'POST', body: { id: 'input keyevent 3' } });
  await api('/api/films/speel', 400, { methode: 'POST', body: { id: DUNE, extra: true } });
  await api('/api/films/speel', 400, { methode: 'POST', body: `id=${DUNE}`, type: 'text/plain' });
  await api('/api/films/aanvraag', 400, { methode: 'POST', body: { soort: 'person', id: 1 } });
  await api('/api/films/aanvraag', 400, { methode: 'POST', body: { soort: 'movie', id: '693134' } });
});

test('Jellyfin niet open op de tv: afspelen meldt dat, en er wordt niets gestart', async (t) => {
  const api = await start({ sleutels: ['jellyfin', 'seerr'], sessies: [] }, t);
  const antwoord = await api('/api/films/speel', 409, { methode: 'POST', body: { id: DUNE } });
  assert.equal(antwoord.fout, 'Open eerst Jellyfin op de tv');
});

test('Jellyfin open op de tv: zoeken, afspelen en aanvragen werken', async (t) => {
  const api = await start(
    {
      sleutels: ['jellyfin', 'seerr'],
      sessies: [
        {
          Id: TV,
          UserId: 'c1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d8',
          Client: 'Jellyfin Android TV',
          DeviceName: 'Philips',
          SupportsMediaControl: true,
          LastActivityDate: '2026-12-02T18:00:00Z',
        },
      ],
    },
    t,
  );
  const zoek = await api('/api/films/zoek?q=dune', 200);
  assert.deepEqual(
    zoek.items.map((titel) => [titel.titel, titel.staat]),
    [
      ['Dune', 'beschikbaar'],
      ['Dune: Part Two', 'aangevraagd'],
      ['Dune: Prophecy', 'nieuw'],
    ],
  );
  assert.deepEqual(zoek.onvolledig, []);
  assert.deepEqual(await api('/api/films/speel', 200, { methode: 'POST', body: { id: DUNE } }), { tv: 'Philips', titel: 'Dune' });
  assert.deepEqual(await api('/api/films/aanvraag', 200, { methode: 'POST', body: { soort: 'movie', id: 693134 } }), { staat: 'aangevraagd' });
  // Seerr zegt dat deze serie al is aangevraagd: dat is geen fout, alleen de bekende melding.
  assert.deepEqual(await api('/api/films/aanvraag', 200, { methode: 'POST', body: { soort: 'tv', id: 841 } }), { staat: 'aangevraagd' });
});

test('een poster van een onbekende bron of een ongeldige naam geeft 404', async (t) => {
  const api = await start({ sleutels: ['jellyfin', 'seerr'], sessies: [] }, t);
  await api('/api/films/poster/onbekend/x', 404);
  await api('/api/films/poster/tmdb/..%2F..%2Fetc', 404);
});
