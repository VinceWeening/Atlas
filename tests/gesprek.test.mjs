import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// De rekenkant van een doorlopend gesprek (spoor B), zonder microfoon, browser of server.
const code = ts.transpileModule(readFileSync(new URL('../web/src/gesprek-logica.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {}, JSON };
vm.runInNewContext(code, context);
const { isOnderbreking, isAfsluiter, zinnenSplitser, regelLezer, naluisterTijd, isEchteZin, ONDERBREEK } = context.exports;
const w = (word, conf = 1) => ({ word, conf });

test('stop, wacht even en hey Atlas onderbreken hem', () => {
  assert.equal(isOnderbreking([w('stop')]), true);
  assert.equal(isOnderbreking([w('wacht'), w('even')]), true);
  assert.equal(isOnderbreking([w('hey'), w('atlas')]), true);
  assert.equal(isOnderbreking([w('[unk]'), w('laat'), w('maar')]), true);
});

test('Atlas onderbreekt zichzelf niet', () => {
  // Hij zegt zelf "Atlas Seasons": een los atlas telt niet.
  assert.equal(isOnderbreking([w('atlas')]), false);
  assert.equal(isOnderbreking([w('[unk]'), w('atlas'), w('[unk]')]), false);
  // Onzeker gehoord, of een stopwoord midden in een lange zin, telt ook niet.
  assert.equal(isOnderbreking([w('stop', 0.6)]), false);
  assert.equal(isOnderbreking([w('stil'), w('wacht'), w('stop'), w('even')]), false);
  assert.equal(isOnderbreking([w('[unk]')]), false);
  assert.equal(isOnderbreking([]), false);
});

test('alle onderbreekwoorden zijn kort', () => {
  for (const z of ONDERBREEK) assert.ok(z.split(' ').length <= 2, z);
});

test('dankjewel en dat was het sluiten het gesprek af', () => {
  for (const zin of ['Dankjewel.', 'dank je', 'Oké, bedankt!', 'Dat was het', 'dat was alles Atlas', 'Laat maar', 'Nee dankje', 'top dankjewel', 'Stop maar']) {
    assert.equal(isAfsluiter(zin), true, zin);
  }
});

test('een echte vraag sluit niets af', () => {
  for (const zin of ['Dankjewel, en wat heb ik morgen?', 'bedankt voor de lampen, zet de tv aan', 'Wat was het weer gisteren?', 'stop de muziek in de keuken', '']) {
    assert.equal(isAfsluiter(zin), false, zin);
  }
});

test('een gestreamd antwoord komt in hele zinnen', () => {
  const s = zinnenSplitser();
  const uit = [];
  for (const stuk of ['Je hebt morgen van ', 'negen tot vijf stage. Om acht', ' uur is er een vergadering! Wil je', ' nog sporten?']) uit.push(...s.voeg(stuk));
  assert.deepEqual(uit, ['Je hebt morgen van negen tot vijf stage.', 'Om acht uur is er een vergadering!']);
  assert.equal(s.rest(), 'Wil je nog sporten?');
  assert.equal(s.rest(), '');
});

test('tijden en afkortingen breken geen zin', () => {
  const s = zinnenSplitser();
  assert.deepEqual([...s.voeg('Ben je om 18.30 vrij? Ja, bv. tot 20.00 uur. ')], ['Ben je om 18.30 vrij?', 'Ja, bv. tot 20.00 uur.']);
  // Een heel korte zin wordt aan de volgende geplakt, dan klinkt het niet hakkerig.
  const k = zinnenSplitser();
  assert.deepEqual([...k.voeg('Oké. Ik zet de lampen uit. ')], ['Oké. Ik zet de lampen uit.']);
});

test('regels uit de stroom, ook als een regel middenin breekt', () => {
  const lees = regelLezer();
  assert.deepEqual(JSON.parse(JSON.stringify(lees('{"soort":"stuk","tekst":"Hal'))), []);
  const a = lees('lo"}\n{"soort":"status","tekst":"Agenda bekijken"}\nkapot\n{"soort":"kla');
  assert.equal(a.length, 2);
  assert.equal(a[0].tekst, 'Hallo');
  assert.equal(a[1].soort, 'status');
  const b = lees('ar","antwoord":{"tekst":"Hallo","gedaan":false}}', true);
  assert.equal(b.length, 1);
  assert.equal(b[0].antwoord.tekst, 'Hallo');
});

test('na een vraag terug luistert Atlas langer', () => {
  assert.ok(naluisterTijd('Zal ik die in je sportagenda zetten?') > naluisterTijd('De lampen zijn uit.'));
});

test('ruis en Whisper-spoken tellen niet als vraag', () => {
  for (const t of ['', '...', 'Ondertiteld door', '[muziek]', 'eh', 'Hm.']) assert.equal(isEchteZin(t), false, t);
  for (const t of ['ja', 'Morgen?', 'Maak er half zes van.', 'en de keuken?']) assert.equal(isEchteZin(t), true, t);
});

test('bv. en o.a. midden in een lange zin breken hem niet', () => {
  const s = zinnenSplitser();
  assert.deepEqual([...s.voeg('Je kunt vanavond iets doen, bv. sporten of o.a. lezen. Of slapen. ')], ['Je kunt vanavond iets doen, bv. sporten of o.a. lezen.']);
});
