import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// De briefing op Vandaag, los getest: zonder browser en zonder server.
const code = ts.transpileModule(readFileSync(new URL('../web/src/briefing.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(code, context);
const { maakBriefing, briefingTekst, MAX_ZINNEN } = context.exports;

// 2 december 2026, 16:57 in Nederland.
const MIDDAG = new Date('2026-12-02T15:57:00Z');
const AVOND = new Date('2026-12-02T20:15:00Z');
const basis = (over = {}) => ({
  nu: MIDDAG,
  aan: { weer: true, agenda: true, mail: true, garmin: true, belangrijk: true, afval: true, vertrek: true },
  weer: { omschrijving: 'Bewolkt', temperatuur: 9.4 },
  regen: { tekst: 'Regen, droog vanaf 17:15', nu: true, komt: true },
  agenda: null,
  mail: null,
  vertrek: null,
  bodyBattery: 62,
  belangrijk: [],
  afval: [],
  ...over,
});
const tekst = (over) => briefingTekst(maakBriefing(basis(over)));

test('without Google the agenda and mail are skipped silently', () => {
  const t = tekst();
  assert.equal(t, 'Het regent nog tot 17:15, daarna wordt het droog bij 9°. Je Body Battery staat op 62, dus je hebt nog genoeg energie over.');
  assert.doesNotMatch(t, /google|koppel/i);
});

test('the next appointment today comes first, tomorrow after the last one', () => {
  const agenda = { vandaag: [{ tijd: '14:00', titel: 'Lunch' }, { tijd: '19:00', titel: 'Eten bij ouders' }], morgen: '09:00 · Stage' };
  assert.match(tekst({ agenda }), /Om 19:00 staat Eten bij ouders in je agenda\./);
  assert.match(tekst({ agenda, nu: AVOND }), /Morgen om 09:00 begint Stage\./);
  assert.match(tekst({ agenda: { vandaag: [], morgen: '' } }), /Je agenda is leeg tot en met morgen\./);
});

test('times, names and numbers are emphasised', () => {
  const zinnen = maakBriefing(basis({ mail: 2 }));
  const nadruk = zinnen.flat().filter((d) => typeof d !== 'string').map((d) => d.nadruk);
  assert.deepEqual([...nadruk], ['17:15', '2', '62']);
});

test('rain phrases follow Buienradar', () => {
  assert.match(tekst({ regen: { tekst: 'Regen vanaf 18:30', nu: false, komt: true } }), /Het is 9° en bewolkt; vanaf 18:30 gaat het regenen\./);
  assert.match(tekst({ regen: { tekst: 'Droog tot 19:00', nu: false, komt: false } }), /Het blijft voorlopig droog, 9° en bewolkt\./);
  assert.match(tekst({ regen: null }), /^Het is 9° en bewolkt\./);
});

test('topics that are switched off disappear, and an empty briefing stays calm', () => {
  const uit = { weer: false, agenda: false, mail: false, garmin: false, belangrijk: false, afval: false, vertrek: false };
  assert.equal(tekst({ aan: uit, mail: 3 }), 'Alles is rustig. Er is niets dat nu je aandacht vraagt.');
  assert.doesNotMatch(tekst({ aan: { ...uit, weer: true } }), /Body Battery/);
});

test('the briefing never grows beyond four sentences', () => {
  const zinnen = maakBriefing(basis({
    nu: AVOND,
    agenda: { vandaag: [], morgen: '09:00 · Stage' },
    mail: 3,
    belangrijk: [{ titel: 'Verslag', dagen: 2 }],
    afval: [{ naam: 'GFT', dagen: 1 }],
  }));
  assert.equal(MAX_ZINNEN, 4);
  assert.equal(zinnen.length, 4);
  assert.match(briefingTekst(zinnen), /^Het regent nog tot 17:15/);
  assert.match(briefingTekst(zinnen), /Zet vanavond GFT aan de straat; dat wordt morgen opgehaald\./);
});

test('deadlines and departure use plain Dutch', () => {
  assert.match(tekst({ belangrijk: [{ titel: 'Verslag', dagen: 0 }] }), /Verslag is vandaag\./);
  assert.match(tekst({ belangrijk: [{ titel: 'Verslag', dagen: 3 }, { titel: 'Later', dagen: 30 }] }), /Verslag is over 3 dagen\./);
  const vertrek = { om: '2026-12-02T17:40:00Z', plek: 'Xafax', titel: 'Stage' };
  assert.match(tekst({ vertrek }), /Vertrek om 18:40 naar Xafax\./);
  assert.doesNotMatch(tekst({ vertrek: { ...vertrek, om: '2026-12-03T07:40:00Z' } }), /Vertrek/);
});
