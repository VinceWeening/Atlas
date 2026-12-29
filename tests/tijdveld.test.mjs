import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../web/src/tijdveld.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(code, context);
const { leesTijd } = context.exports;

test('een getypte tijd mag kort of met punt, en wordt altijd uu:mm', () => {
  for (const [in_, uit] of [['22:00', '22:00'], ['22', '22:00'], ['7', '07:00'], ['730', '07:30'], ['2230', '22:30'], ['22.30', '22:30'], [' 6:05 ', '06:05']]) {
    assert.equal(leesTijd(in_), uit, in_);
  }
});

test('onzin en onmogelijke tijden worden geweigerd', () => {
  for (const t of ['', '24:00', '12:60', '99', 'tien', '7:5', '22:00:00']) assert.equal(leesTijd(t), null, t);
});
