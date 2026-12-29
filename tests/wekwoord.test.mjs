import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// De rekenkant van "Hey Atlas", zonder microfoon en zonder browser.
const code = ts.transpileModule(readFileSync(new URL('../web/src/wekwoord-logica.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {}, Int16Array, Float32Array, ArrayBuffer, DataView, Math };
vm.runInNewContext(code, context);
const { isWekwoord, isWekwoordSnel, zonderWekwoord, naar16k, maakWav, GRAMMATICA } = context.exports;
const w = (word, conf = 1) => ({ word, conf });

test('Hey Atlas en Atlas vooraan wekken hem', () => {
  assert.equal(isWekwoord([w('hey', 0.8), w('atlas', 1)]), true);
  assert.equal(isWekwoord([w('atlas', 0.95)]), true);
  assert.equal(isWekwoord([w('atlas', 0.95), w('[unk]', 0.7)]), true);
});

test('Atlas midden in een zin of onzeker telt niet', () => {
  assert.equal(isWekwoord([w('[unk]', 0.9), w('atlas', 1)]), false);
  assert.equal(isWekwoord([w('atlas', 0.6)]), false);
  assert.equal(isWekwoord([w('[unk]', 0.9)]), false);
  assert.equal(isWekwoord([]), false);
});

test('tussentijds alleen bij een duidelijk aanspreekwoord', () => {
  assert.equal(isWekwoordSnel('hey atlas'), true);
  assert.equal(isWekwoordSnel('[unk] hey atlas'), true);
  assert.equal(isWekwoordSnel('atlas'), false);
  assert.equal(isWekwoordSnel('[unk] atlas'), false);
});

test('het wekwoord gaat van de verstane zin af', () => {
  assert.equal(zonderWekwoord('Hé Atlas, woonkamer uit.'), 'woonkamer uit.');
  assert.equal(zonderWekwoord('Hey Atlas. Hoe warm is het?'), 'Hoe warm is het?');
  assert.equal(zonderWekwoord('en dan zei hij, hey atlas, lampen uit'), 'lampen uit');
  assert.equal(zonderWekwoord('Atlas'), '');
  assert.equal(zonderWekwoord('Lampen uit'), 'Lampen uit');
});

test('de grammatica kent atlas en het onbekende', () => {
  assert.ok(GRAMMATICA.includes('atlas'));
  assert.ok(GRAMMATICA.includes('[unk]'));
});

test('geluid wordt een geldig 16 kHz wav', () => {
  const in48 = new Float32Array(4800).fill(0.5);
  const klein = naar16k(in48, 48000);
  assert.equal(klein.length, 1600);
  assert.ok(Math.abs(klein[10] - 16383) < 2);
  const wav = new DataView(maakWav([klein, klein]));
  assert.equal(wav.byteLength, 44 + 3200 * 2);
  assert.equal(String.fromCharCode(wav.getUint8(0), wav.getUint8(1), wav.getUint8(2), wav.getUint8(3)), 'RIFF');
  assert.equal(wav.getUint32(24, true), 16000);
  assert.equal(wav.getUint32(40, true), 6400);
});
