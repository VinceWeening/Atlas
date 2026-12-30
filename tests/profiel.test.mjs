import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Een oude installatie met de startschermen van vóór Glas (Thuis en Overzicht).
const map = mkdtempSync(join(tmpdir(), 'atlas-profiel-'));
writeFileSync(join(map, 'instellingen.json'), JSON.stringify({ start: { breed: 'thuis', smal: 'overzicht' } }));
process.env.DATA_DIR = map;
const { instellingen, zetInstellingen } = await import('../server/dist/instellingen.js');
after(() => rmSync(map, { recursive: true, force: true }));

test('old start screens open on Vandaag', () => {
  assert.deepEqual(instellingen().start, { breed: 'vandaag', smal: 'vandaag' });
  assert.equal(instellingen().profiel.naam, '');
});

test('the four tabs are valid start screens, anything else is refused', () => {
  assert.equal(zetInstellingen({ start: { breed: 'huis', smal: 'media' } }), null);
  assert.deepEqual(instellingen().start, { breed: 'huis', smal: 'media' });
  assert.equal(zetInstellingen({ start: { breed: 'kelder', smal: 'media' } }), 'Ongeldig startscherm');
  assert.deepEqual(instellingen().start, { breed: 'huis', smal: 'media' });
});

test('a saved LED message keeps its speed, older ones get 60', () => {
  const b = { id: 'a', tekst: 'Eten is klaar', kleur: '#FFC98A', lopend: true };
  const bewaar = (extra) => zetInstellingen({ ledpaneel: { berichten: [{ ...b, ...extra }] } });
  for (const [extra, snelheid] of [[{}, 60], [{ snelheid: 1 }, 1], [{ snelheid: 25 }, 25], [{ snelheid: 100 }, 100]]) {
    assert.equal(bewaar(extra), null);
    assert.deepEqual(instellingen().ledpaneel.berichten, [{ ...b, kleur: '#ffc98a', snelheid }]);
  }
  for (const snelheid of [0, 101, 2.5, '25']) assert.equal(bewaar({ snelheid }), 'Snelheid is 1 tot 100');
  assert.equal(instellingen().ledpaneel.berichten[0].snelheid, 100);
});

test('the name for the greeting is trimmed and kept short', () => {
  assert.equal(zetInstellingen({ profiel: { naam: '  Vince ' } }), null);
  assert.equal(instellingen().profiel.naam, 'Vince');
  assert.match(zetInstellingen({ profiel: { naam: 'x'.repeat(41) } }), /40 tekens/);
  assert.equal(zetInstellingen({ profiel: 'Vince' }), 'Ongeldig profiel');
  assert.equal(instellingen().profiel.naam, 'Vince');
});

test('weather is a briefing topic that can be switched off', () => {
  assert.equal(instellingen().blokken.weer, true);
  assert.equal(zetInstellingen({ blokken: { weer: false } }), null);
  assert.equal(instellingen().blokken.weer, false);
});
