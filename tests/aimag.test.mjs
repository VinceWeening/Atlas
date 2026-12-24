import { test } from 'node:test';
import assert from 'node:assert/strict';
import { magGroepen, magLijst, metLedpaneelNaam } from '../server/dist/aimag.js';
import { voerUit } from '../server/dist/opdracht.js';

const app = (id, naam, over = {}) => ({ id, naam, soort: id.split('.')[0], tekst: '', aan: true, bediening: 'schakel', bereikbaar: true, ...over });
const APPARATEN = {
  ruimtes: [
    { id: 'woonkeuken', naam: 'Woonkeuken', verdieping: null, apparaten: [app('light.eettafel', 'Eettafel'), app('media_player.tv_achter', 'TV achter')] },
    { id: 'zolder', naam: 'Kamer Vince', verdieping: null, apparaten: [app('light.bureau', 'Bureau'), app('light.spots', 'Zolderspots'), app('media_player.tv_boven', 'tv Vince'), app('sensor.warmte', 'Warmte', { bediening: null })] },
  ],
  overig: [app('media_player.beamer', 'Beamer', { bereikbaar: false }), app('switch.led', 'Ledpaneel')],
};
const SCENES = [{ id: 'scene.nacht', naam: 'Nacht' }];
const TVS = [{ id: 'remote.tv_boven', naam: 'tv Vince', bereikbaar: true }, { id: 'remote.tv_achter', naam: 'TV achter', bereikbaar: true }];

test('standaard mag de AI alleen de eigen kamer, met de tv als één schakelaar', () => {
  const g = magGroepen(APPARATEN, SCENES, TVS, null);
  assert.equal(g[0].naam, 'Kamer Vince');
  assert.deepEqual(magLijst(g).sort(), ['light.bureau', 'light.spots', 'media_player.tv_boven', 'remote.tv_boven']);
  assert.deepEqual(g.map((x) => x.naam), ['Kamer Vince', 'Woonkeuken', 'Zonder kamer', 'Scènes']);
  assert.ok(!g.flatMap((x) => x.items).some((i) => i.id === 'media_player.beamer'));
});

test('een eigen keuze gaat voor, ook als die leeg is', () => {
  assert.deepEqual(magLijst(magGroepen(APPARATEN, SCENES, TVS, [])), []);
  assert.deepEqual(magLijst(magGroepen(APPARATEN, SCENES, TVS, ['light.eettafel'])), ['light.eettafel']);
});

const l = (id, naam) => ({ id, naam, aan: true, helderheid: 80, dimbaar: true, bereikbaar: true, kleurtemp: null });
const huis = { bron: 'homeassistant', binnen: 20, weer: null, losseLampen: [], scenes: SCENES, kamers: [
  { id: 'woonkeuken', naam: 'Woonkeuken', verdieping: null, temperatuur: 20, lampen: [l('light.eettafel', 'Eettafel')] },
  { id: 'zolder', naam: 'Kamer Vince', verdieping: null, temperatuur: 20, lampen: [l('light.bureau', 'Bureau'), l('light.spots', 'Zolderspots')] },
] };
const vraag = async (zin, ids) => {
  const gedaan = [];
  const a = await voerUit(zin, { huis: async () => huis, apparaten: async () => APPARATEN, energie: async () => ({}), lamp: async (id) => void gedaan.push(id), bedien: async (id) => void gedaan.push(id), scene: async (id) => void gedaan.push(id), mag: (id) => ids.includes(id) });
  return { ...a, gedaan2: gedaan };
};
const EIGEN = ['light.bureau', 'light.spots', 'media_player.tv_boven', 'remote.tv_boven'];

test('opdrachten blijven binnen wat mag, en zeggen eerlijk als iets niet mag', async () => {
  assert.deepEqual((await vraag('alles uit', EIGEN)).gedaan2, ['light.bureau', 'light.spots']);
  // De slaapscène mag niet, dus alleen de eigen lampen.
  assert.deepEqual((await vraag('welterusten', EIGEN)).gedaan2, ['light.bureau', 'light.spots']);
  for (const zin of ['eettafel lichter', 'woonkeuken gezelliger', 'eettafel uit', 'woonkeuken uit', 'nacht aan', 'tv achter uit']) {
    const a = await vraag(zin, EIGEN);
    assert.deepEqual(a.gedaan2, [], zin);
    assert.match(a.tekst, /mag ik nu niet/, zin);
  }
  assert.deepEqual((await vraag('bureau uit', EIGEN)).gedaan2, ['light.bureau']);
  assert.deepEqual((await vraag('kamer vince uit', ['light.bureau'])).gedaan2, ['light.bureau']);
  // Een vraag gaat over het hele huis, ook over wat Atlas niet mag bedienen.
  assert.match((await vraag('welke lampen staan aan', EIGEN)).tekst, /3 lampen/);
});

test('de begin-lijst van Vince: bureau, zolderspots, overloopspots, tv en ledpaneel samen bovenaan', () => {
  const thuis = metLedpaneelNaam({
    ruimtes: [
      { id: 'overloop', naam: 'Overloop', verdieping: null, apparaten: [app('light.centrd_overl1_spots', 'Overloopspots')] },
      { id: 'woonkeuken', naam: 'Woonkeuken', verdieping: null, apparaten: [app('light.eettafel', 'Eettafel')] },
      { id: 'zolder_zolder', naam: 'Kamer Vince', verdieping: null, apparaten: [app('light.bureau_vince', 'Bureau'), app('light.centrd_zolder_spots', 'Zolderspots'), app('media_player.tv_vince', 'tv Vince')] },
    ],
    overig: [app('switch.led_ble_a010b756', 'LED_BLE_A010B756'), app('switch.led_ble_a010b756_auto_update', 'LED_BLE_A010B756 Auto update')],
  });
  const g = magGroepen(thuis, SCENES, [{ id: 'remote.tv_vince', naam: 'tv Vince', bereikbaar: true }], null);
  assert.equal(g[0].naam, 'Mijn kamer');
  assert.deepEqual(g[0].items.map((i) => i.naam).sort(), ['Bureau', 'Ledpaneel', 'Overloopspots', 'Zolderspots', 'tv Vince']);
  assert.ok(g.slice(1).every((x) => x.items.every((i) => !i.aan)));
  assert.equal(magLijst(g).length, 6);
});
