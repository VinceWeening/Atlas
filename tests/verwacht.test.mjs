import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Een tegel houdt de nieuwe stand vast tot Home Assistant die bevestigt. Los getest: zonder browser en zonder server.
const code = ts.transpileModule(readFileSync(new URL('../web/src/verwacht.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(code, context);
const { verwacht, metVerwachting, WACHTTIJD } = context.exports;

const NU = 1_000_000;
const lamp = (aan, helderheid = null) => ({ id: 'light.bureau', naam: 'Bureau', aan, lamp: { helderheid, dimbaar: true, kleurtemp: null } });

test('na vegen blijft de tegel aan terwijl Home Assistant nog uit meldt', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', true, 60, NU);
  const getoond = metVerwachting(lamp(false), lijst, NU + 600);
  assert.equal(getoond.aan, true);
  assert.equal(getoond.lamp.helderheid, 60);
  assert.equal(lijst.size, 1, 'de verwachting blijft staan tot er bevestiging is');
});

test('zodra Home Assistant de stand bevestigt, geldt Home Assistant weer', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', true, 60, NU);
  const getoond = metVerwachting(lamp(true, 59), lijst, NU + 2000);
  assert.equal(getoond.lamp.helderheid, 59, 'een procent verschil is afronding, geen andere stand');
  assert.equal(lijst.size, 0);
});

test('dimmen naar een andere helderheid wacht ook op de nieuwe helderheid', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', true, 30, NU);
  const getoond = metVerwachting(lamp(true, 80), lijst, NU + 600);
  assert.equal(getoond.lamp.helderheid, 30);
});

test('uitvegen houdt de tegel uit', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', false, 0, NU);
  assert.equal(metVerwachting(lamp(true, 40), lijst, NU + 600).aan, false);
  assert.equal(metVerwachting(lamp(false), lijst, NU + 1200).aan, false);
  assert.equal(lijst.size, 0);
});

test('reageert Home Assistant niet, dan wint na de wachttijd de echte stand', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', true, 60, NU);
  const getoond = metVerwachting(lamp(false), lijst, NU + WACHTTIJD + 1);
  assert.equal(getoond.aan, false);
  assert.equal(lijst.size, 0);
});

test('andere apparaten en lampen zonder helderheid blijven ongemoeid', () => {
  const lijst = new Map();
  verwacht(lijst, 'light.bureau', true, null, NU);
  const ander = { id: 'switch.koffie', aan: false, lamp: null };
  assert.equal(metVerwachting(ander, lijst, NU), ander);
  const zonderHelderheid = { id: 'light.bureau', aan: true, lamp: null };
  assert.equal(metVerwachting(zonderHelderheid, lijst, NU + 600), zonderHelderheid);
});
