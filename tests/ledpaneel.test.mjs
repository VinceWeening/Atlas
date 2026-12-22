import test from 'node:test';
import assert from 'node:assert/strict';
import { alsActie, naarStudio, vanStudio } from '../server/dist/ledpaneel.js';

test('alleen geldige opdrachten voor het ledpaneel komen door', () => {
  assert.deepEqual(alsActie({ actie: 'aan' }), { actie: 'aan' });
  assert.deepEqual(alsActie({ actie: 'tekst', tekst: '  Eten is klaar ', kleur: '#ffc98a', lopend: true }), {
    actie: 'tekst',
    tekst: 'Eten is klaar',
    kleur: '#ffc98a',
    lopend: true,
  });
  assert.equal(alsActie({ actie: 'tekst', tekst: '' }), null);
  assert.equal(alsActie({ actie: 'tekst', tekst: 'x'.repeat(81) }), null);
  assert.equal(alsActie({ actie: 'tekst', tekst: 'hoi', kleur: 'red' }), null);
  assert.equal(alsActie({ actie: 'score', a: 1000, b: 0 }), null);
  assert.equal(alsActie({ actie: 'score', a: 1.5, b: 0 }), null);
  assert.equal(alsActie({ actie: 'layout' }), null);
  assert.equal(alsActie(null), null);
});

test('opdrachten gaan in de vorm van LED Studio naar /send', () => {
  assert.deepEqual(naarStudio({ actie: 'uit' }), { mode: 'power', on: false });
  assert.deepEqual(naarStudio({ actie: 'tekst', tekst: 'Hoi' }), {
    mode: 'text',
    text: 'Hoi',
    color: '#ffffff',
    speed: 60,
  });
  assert.deepEqual(naarStudio({ actie: 'tekst', tekst: 'Hoi', kleur: '#ffffff', lopend: false }), {
    mode: 'text',
    text: 'Hoi',
    color: '#ffffff',
    scroll: false,
    speed: 60,
  });
  assert.deepEqual(naarStudio({ actie: 'voetbal' }), { mode: 'voetbal', follow: 'auto' });
  assert.deepEqual(naarStudio({ actie: 'score', a: 3, b: 1 }), { mode: 'score', a: 3, b: 1 });
  assert.deepEqual(naarStudio({ actie: 'stop' }), { mode: 'stop' });
});

test('de stand van LED Studio wordt gewone taal, ontbrekende velden worden null', () => {
  const s = vanStudio({
    power: true,
    mode: 'text',
    last: { kind: 'text', message: 'Hallo Vince', rgb: [255, 206, 72] },
    bridge: true,
    error: '',
  });
  assert.equal(s.aan, true);
  assert.equal(s.modus, 'tekst');
  assert.equal(s.tekst, 'Hallo Vince');
  assert.equal(s.brug, true);
  assert.equal(s.fout, null);
  const leeg = vanStudio({ mode: 'none' });
  assert.equal(leeg.aan, null);
  assert.equal(leeg.modus, null);
  assert.equal(leeg.brug, null);
  assert.equal(vanStudio({ bridge: false }).brug, false);
  assert.equal(vanStudio({ mode: 'score', last: { kind: 'layout', left: '3', right: '1', texts: [] } }).tekst, '3 - 1');
  assert.equal(vanStudio({ mode: 'none', last: { kind: 'layout', label: 'leeg', texts: [] } }).tekst, null);
  const voetbal = vanStudio({
    mode: 'voetbal',
    foot: { shown: 7, matches: [{ id: 7, home: { abbr: 'AZ', score: 2 }, away: { abbr: 'AJA', score: 1 } }] },
  });
  assert.equal(voetbal.tekst, 'AZ 2-1 AJA');
  const darts = vanStudio({
    mode: 'darts',
    game: {
      players: [
        { name: 'Vince', score: 301 },
        { name: 'Tim', score: 280 },
      ],
      active: 1,
    },
  });
  assert.equal(darts.tekst, 'Tim 280');
});

test('tekst naar LED Studio is compleet en gebruikt een geldige snelheid', () => {
  assert.equal(alsActie({ actie: 'tekst', tekst: 'hoi', snelheid: 101 }), null);
  assert.equal(alsActie({ actie: 'tekst', tekst: 'hoi', snelheid: 0 }), null);
  assert.deepEqual(naarStudio(alsActie({ actie: 'tekst', tekst: 'Hoi', snelheid: 30 })), {
    mode: 'text',
    text: 'Hoi',
    color: '#ffffff',
    speed: 30,
  });
  const s = vanStudio({
    mode: 'text',
    last: { kind: 'text', message: 'Hoi', rgb: [0, 80, 254], effect: '1', speed: 30 },
  });
  assert.equal(s.kleur, '#0050fe');
  assert.equal(s.lopend, true);
  assert.equal(s.snelheid, 30);
});
test('ook zonder LED Studio is een score als tekst mogelijk', async () => {
  const { Ledpaneel } = await import('../server/dist/ledpaneel.js');
  const verstuurd = [];
  const paneel = new Ledpaneel({
    async ledpaneel() {
      return { tekst: { id: 'text.led_ble_a_display', waarde: verstuurd[0]?.[1] ?? '' } };
    },
    async zetTekst(id, v) {
      verstuurd.push([id, v]);
    },
  });
  assert.equal((await paneel.stand()).kan.score, true);
  await paneel.doe({ actie: 'score', a: 23, b: 7 });
  assert.deepEqual(verstuurd, [['text.led_ble_a_display', '23-7']]);
  await assert.rejects(() => paneel.doe({ actie: 'darts' }));
});
test('het dartpaneel geeft de uitgooiroute, spelhint en een verlopen verbinding weer', () => {
  const game = { mode: '501', leg: 3, active: 0, players: [{ name: 'A', score: 40 }], route: ['D20'] };
  const data = { mode: 'darts', game, seen: Date.now() / 1000 };
  assert.equal(vanStudio(data).hint, 'D20');
  assert.equal(vanStudio({ ...data, game: { ...game, route: [], hint: 'BULL' } }).hint, 'BULL');
  assert.equal(vanStudio({ ...data, seen: 1 }).tekst, 'Wacht op partij');
  assert.equal(vanStudio({ ...data, seen: 1 }).hint, undefined);
});
