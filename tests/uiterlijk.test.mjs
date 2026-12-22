import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../web/src/uiterlijk.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function omgeving(bewaard = {}, geblokkeerd = false, uur = 12) {
  const klok = { uur, tik: null };
  class Date { getHours() { return Math.floor(klok.uur); } getMinutes() { return Math.round((klok.uur % 1) * 60); } }
  const opslag = new Map(Object.entries(bewaard));
  const root = { dataset: {}, style: {}, classList: { toggle(naam, aan) { this[naam] = aan; } } };
  const systeem = { matches: true, addEventListener(_, fn) { this.wissel = fn; } };
  const meta = {};
  const context = {
    exports: {}, Date, setInterval(fn) { klok.tik = fn; }, matchMedia: () => systeem,
    document: { documentElement: root, querySelectorAll: () => [meta], addEventListener() {} },
    localStorage: {
      getItem(k) { if (geblokkeerd) throw Error('opslag geblokkeerd'); return opslag.get(k) ?? null; },
      setItem(k, v) { if (geblokkeerd) throw Error('opslag geblokkeerd'); opslag.set(k, v); },
    },
  };
  vm.runInNewContext(code, context);
  return { api: context.exports, opslag, root, systeem, meta, klok };
}

test('systeemkeuze volgt een verandering van licht naar donker', () => {
  const e = omgeving();
  assert.equal(e.root.dataset.thema, 'licht');
  e.systeem.matches = false;
  e.systeem.wissel();
  assert.equal(e.root.dataset.thema, 'donker');
  assert.equal(e.meta.content, '#0b1120');
});

test('eigen kleurkeuze blijft leidend en wordt met transparantie bewaard', () => {
  const e = omgeving();
  assert.equal(e.api.kiesUiterlijk({ thema: 'donker', minderGlas: true }), true);
  e.systeem.wissel();
  assert.equal(e.root.dataset.thema, 'donker');
  const herladen = omgeving(Object.fromEntries(e.opslag));
  assert.equal(herladen.root.dataset.thema, 'donker');
  assert.equal(herladen.root.classList['minder-glas'], true);
});

test('ongeldige opgeslagen kleur valt terug op systeem', () => {
  assert.equal(omgeving({ 'atlas-thema': 'onbekend' }).api.uiterlijk().thema, 'systeem');
});

test('geblokkeerde browseropslag verhindert toepassen niet en meldt niet opgeslagen', () => {
  const e = omgeving({}, true);
  assert.equal(e.api.kiesUiterlijk({ thema: 'donker' }), false);
  assert.equal(e.root.dataset.thema, 'donker');
});

test('wordt standaard om 22:00 donker en om 07:00 weer gewoon', () => {
  const e = omgeving({}, false, 21.99);
  assert.equal(e.root.dataset.thema, 'licht');
  for (const [uur, thema] of [[22, 'donker'], [0, 'donker'], [6.98, 'donker'], [7, 'licht']]) {
    e.klok.uur = uur;
    e.klok.tik();
    assert.equal(e.root.dataset.thema, thema, `om ${uur} uur`);
  }
});

test('avondtijden zijn aan te passen, uit te zetten en blijven bewaard', () => {
  const e = omgeving({ 'atlas-thema': 'licht' }, false, 20);
  e.api.kiesUiterlijk({ avond: { aan: true, van: '19:30', tot: '23:00' } });
  assert.equal(e.root.dataset.thema, 'donker');
  assert.equal(omgeving(Object.fromEntries(e.opslag), false, 20).root.dataset.thema, 'donker');
  assert.equal(omgeving(Object.fromEntries(e.opslag), false, 23.5).root.dataset.thema, 'licht');
  e.api.kiesUiterlijk({ avond: { aan: false, van: '19:30', tot: '23:00' } });
  assert.equal(e.root.dataset.thema, 'licht');
});

test('onbruikbare opgeslagen avondtijden vallen terug op 22:00', () => {
  for (const kapot of ['{', '{"aan":true,"van":"25:00","tot":"07:00"}', '5'])
    assert.equal(omgeving({ 'atlas-donker-avond': kapot }).api.uiterlijk().avond.van, '22:00');
});
