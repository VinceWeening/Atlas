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
