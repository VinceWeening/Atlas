import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../web/src/uiterlijk.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function omgeving(bewaard = {}, geblokkeerd = false) {
  const opslag = new Map(Object.entries(bewaard));
  const root = { dataset: {}, style: {}, classList: { toggle(naam, aan) { this[naam] = aan; } } };
  const systeem = { matches: true, addEventListener(_, fn) { this.wissel = fn; } };
  const meta = {};
  const context = {
    exports: {}, matchMedia: () => systeem,
    document: { documentElement: root, querySelectorAll: () => [meta] },
    localStorage: {
      getItem(k) { if (geblokkeerd) throw Error('opslag geblokkeerd'); return opslag.get(k) ?? null; },
      setItem(k, v) { if (geblokkeerd) throw Error('opslag geblokkeerd'); opslag.set(k, v); },
    },
  };
  vm.runInNewContext(code, context);
  return { api: context.exports, opslag, root, systeem, meta };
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
