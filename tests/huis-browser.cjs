// Vanuit de projectmap met de lokale demo op poort 18795.
// npm install --prefix .preview playwright axe-core
// node tests/huis-browser.cjs            (alles)
// node tests/huis-browser.cjs donker     (alleen dit deel: donker, licht, proeven of regressie)
const assert = require('node:assert/strict');
const { chromium } = require('../.preview/node_modules/playwright');
const axe = require.resolve('../.preview/node_modules/axe-core/axe.min.js');
const basis = 'http://127.0.0.1:18795';

/** Past de gekozen tekst van een keuzelijst in het vak zelf? */
const kiezerPast = kiezer => {
  const stijl = getComputedStyle(kiezer);
  const maat = document.createElement('canvas').getContext('2d');
  maat.font = stijl.font;
  const ruimte = kiezer.clientWidth - parseFloat(stijl.paddingLeft) - parseFloat(stijl.paddingRight);
  return maat.measureText(kiezer.selectedOptions[0].text).width <= ruimte;
};

async function open(browser, width, height, thema, opties = {}) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', ...opties });
  page.setDefaultTimeout(15000);
  page.fouten = [];
  page.on('pageerror', e => page.fouten.push(e.message));
  await page.addInitScript(t => {
    localStorage.setItem('atlas-thema', t);
    localStorage.setItem('atlas-donker-avond', JSON.stringify({ aan: false, van: '22:00', tot: '07:00' }));
  }, thema);
  // Een nagebootst verzoek dat bij het sluiten nog loopt, hoort de proef niet te laten vallen.
  const sluit = page.close.bind(page);
  page.close = async () => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await sluit();
  };
  return page;
}

/** Op een breed scherm staan de groepen al open; klik alleen een dichte groep open. */
async function openGroep(groep) {
  await groep.waitFor();
  if (await groep.getAttribute('aria-expanded') !== 'true') await groep.click();
}

/** Terug sluit het bovenste venster; tabblad en leespositie blijven staan. */
async function terugknop(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  const vind = selector => page.locator(selector).first();
  const venster = vind('dialog[open]');
  // De browser meldt teruggaan binnen dezelfde pagina niet als navigatie, dus zelf doen en op het venster wachten.
  const terug = () => page.evaluate(() => history.back());
  const plek = () => page.evaluate(() => [location.hash, Math.round(scrollY), document.querySelector('[data-huis][aria-selected=true]')?.dataset.huis]);
  await page.goto(basis + '/#vandaag');
  await page.goto(basis + '/#huis');
  await vind('.huis-details').waitFor();
  // Meet op het moment van de tik zelf: tekent de pagina net opnieuw, dan kan Playwright vóór de tik nog scrollen.
  await page.evaluate(() => addEventListener('click', () => { window.plekBijTik = Math.round(scrollY); }, true));
  let laagste = 0;
  for (const selector of ['#ruimtes .huis-details', '#ruimtes .tv-tegel button', '#ruimtes .led-kaart button']) {
    const knop = page.locator(selector).filter({ visible: true }).last();
    await knop.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const voor = await plek();
    await knop.click();
    await venster.waitFor();
    voor[1] = await page.evaluate(() => window.plekBijTik);
    laagste = Math.max(laagste, voor[1]);
    await terug();
    await venster.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => history.scrollRestoration === 'auto' && !history.state?.atlasVenster);
    assert.deepEqual(await plek(), voor, selector + ' houdt zijn plek');
  }
  if (width < 761) assert.ok(laagste > 0, 'er is echt gescrold');
  // Wisselen binnen Huis vervangt de stap en × laat niets achter: daarna gaat terug meteen van Huis af.
  await vind('[data-huis=apparaten]').click();
  await vind('#apparaten-zoek').waitFor();
  await openGroep(vind('.huis-groep'));
  await vind('#apparaten-lijst .huis-details').click();
  await venster.waitFor();
  await vind('#tegel-sluit').click();
  await venster.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !history.state?.atlasVenster);
  await terug();
  await page.waitForFunction(() => location.hash === '#vandaag');

  await page.locator('.g-tab[data-scherm=huis]').click();
  await vind('[data-huis=regels]').click();
  await page.getByText('+ Automatisering', { exact: true }).click();
  await venster.waitFor();
  await terug();
  await venster.waitFor({ state: 'hidden' });
  assert.equal((await plek())[2], 'regels');
  await page.getByText('+ Automatisering', { exact: true }).click();
  await vind('dialog[open] input[type=text]').fill('Leeslicht');
  await terug();
  const vraag = page.getByRole('alertdialog');
  await vraag.waitFor();
  await terug();
  await vraag.waitFor({ state: 'hidden' });
  assert.equal(await vind('dialog[open] input[type=text]').inputValue(), 'Leeslicht');
  await terug();
  await vraag.getByText('Wijzigingen weggooien', { exact: true }).click();
  await venster.waitFor({ state: 'hidden' });
  assert.equal((await plek())[2], 'regels');
  await page.waitForFunction(() => !history.state?.atlasVenster);
  await terug();
  await page.waitForFunction(() => location.hash === '#vandaag');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('terugknop', width, 'OK');
}

/** Elk veld dat nog niet klopt krijgt zijn eigen uitleg en het eerste krijgt de focus. */
async function editorvelden(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  const vind = selector => page.locator(selector).first();
  await page.goto(basis + '/#huis');
  await vind('[data-huis=regels]').click();
  await page.getByText('+ Automatisering', { exact: true }).click();
  const editor = page.locator('.hb-breed');
  if (width >= 760) {
    const links = await editor.locator('[data-deel=start]').boundingBox();
    const rechts = await editor.locator('[data-deel=dan]').boundingBox();
    assert.ok(links.x + links.width <= rechts.x && Math.abs(links.y - rechts.y) < 1, 'Acties naast Wanneer');
    assert.ok((await editor.boundingBox()).width >= Math.min(width * .94, 760));
  }
  const controleren = page.locator('dialog[open]').getByText('Controleren', { exact: true });
  await controleren.click();
  const naam = vind('dialog[open] input[type=text]');
  assert.ok(await naam.evaluate(el => document.activeElement === el), 'Naam krijgt de focus');
  assert.equal(await naam.getAttribute('aria-invalid'), 'true');
  assert.match(await naam.evaluate(el => document.getElementById(el.getAttribute('aria-describedby')).textContent), /een naam/);
  assert.equal(await page.locator('.hb-veldfout').count(), 3);
  await page.getByText('Er ontbreken nog 3 dingen.').waitFor();
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/licht-' + width + '-editorfout.png' });
  await naam.fill('Leeslicht');
  assert.equal(await naam.getAttribute('aria-invalid'), null);
  assert.equal(await page.locator('.hb-veldfout').count(), 2);
  await controleren.click();
  const tijd = vind('[data-stap="start:0"] input[type=time]');
  assert.ok(await tijd.evaluate(el => document.activeElement === el), 'Een lege tijd krijgt de focus');
  await tijd.fill('18:30');
  assert.equal(await page.locator('.hb-veldfout').count(), 1);
  await controleren.click();
  assert.ok(await vind('[data-voeg=dan]').evaluate(el => document.activeElement === el), 'Eerste lege deel krijgt de focus');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('editorvelden', width, 'OK');
}

/** Hele lange namen: twee regels, niets dat overloopt of wordt samengedrukt. */
async function langeNamen(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  const lang = 'De bijzonder lange naam van dit apparaat die per ongeluk helemaal is uitgeschreven';
  await page.route('**/api/apparaten', async route => {
    const antwoord = await route.fetch();
    const doe = x => {
      if (Array.isArray(x)) x.forEach(doe);
      else if (x && typeof x === 'object') {
        if (typeof x.naam === 'string') x.naam = lang;
        Object.values(x).forEach(doe);
      }
      return x;
    };
    await route.fulfill({ response: antwoord, json: doe(await antwoord.json()) });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .huis-details').first().waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const mis = await page.evaluate(() => [...document.querySelectorAll('#ruimtes .g-tegel')].filter(t => t.offsetParent).flatMap(t => {
    const naam = t.querySelector('.g-tegel-naam'), icoon = t.querySelector('.g-tegel-icoon');
    if (!naam || !icoon) return [];
    const fout = [];
    if (getComputedStyle(naam).overflow !== 'hidden') fout.push('naam loopt door');
    if (naam.getBoundingClientRect().height > 2.2 * parseFloat(getComputedStyle(naam).lineHeight)) fout.push('meer dan twee regels');
    if (Math.abs(icoon.offsetWidth - icoon.offsetHeight) > 1) fout.push('icoon samengedrukt');
    return fout;
  }));
  assert.deepEqual(mis, []);
  await page.locator('#ruimtes .huis-details').first().click();
  assert.ok((await page.locator('#tegel-sluit').boundingBox()).width >= 44, 'Kruisje houdt zijn maat');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('lange namen', width, 'OK');
}

/** Een lamp die uit is heeft geen helderheid; wel snelstanden. */
async function lampUit(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  const vind = selector => page.locator(selector).first();
  await page.route('**/api/apparaten', async route => {
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    const doe = x => {
      if (Array.isArray(x)) x.forEach(doe);
      else if (x && typeof x === 'object') {
        if (x.soort === 'light') {
          x.aan = false;
          if (x.lamp) x.lamp.helderheid = null;
        }
        Object.values(x).forEach(doe);
      }
    };
    doe(data);
    await route.fulfill({ response: antwoord, json: data });
  });
  await page.goto(basis + '/#huis');
  await vind('#ruimtes [data-soort=lamp] .huis-details').click();
  await vind('dialog[open]').waitFor();
  const tekst = await page.locator('dialog[open]').innerText();
  assert.match(tekst, /Uit/);
  assert.doesNotMatch(tekst, /\b[01]\s?%/);
  assert.deepEqual(await page.locator('.huis-snel button').allInnerTexts(), ['25%', '50%', '100%']);
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/donker-' + width + '-lampuit.png' });
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('lamp uit', width, 'OK');
}

/** Bediening zonder het voorbeeldhuis te veranderen: elke opdracht wordt vastgelegd en na `wacht` ms beantwoord. */
async function nepBediening(page, { wacht = 0, status = 200 } = {}) {
  const log = [];
  await page.route(/\/api\/(lamp|apparaat)\//, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const pad = new URL(route.request().url()).pathname;
    log.push({ pad, body: route.request().postDataJSON(), t: Date.now() });
    if (wacht) await new Promise(r => setTimeout(r, wacht));
    await route.fulfill(status === 200 ? { json: { ok: true } } : { status, json: { fout: 'Home Assistant reageert niet' } });
  });
  return log;
}

async function staatInBeeld(locator) {
  return locator.evaluate(el => {
    const vak = el.getBoundingClientRect();
    const nav = document.querySelector('.g-tabs');
    const dialoog = el.closest('dialog');
    const onder = dialoog?.getBoundingClientRect().bottom
      ?? (getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : innerHeight);
    const boven = dialoog?.getBoundingClientRect().top ?? 0;
    return vak.top >= boven && vak.bottom <= onder && vak.width > 0 && vak.height > 0
      && el.contains(document.elementFromPoint(vak.x + vak.width / 2, vak.y + vak.height / 2));
  });
}

/** Een fout op de tegel mag dezelfde fout in het geopende venster niet tegenhouden. */
async function foutInVenster(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  const vind = selector => page.locator(selector).first();
  const log = await nepBediening(page, { status: 502 });
  await page.goto(basis + '/#huis');
  const lamp = vind('#ruimtes [data-soort=lamp] .g-tegel');
  const begin = await lamp.locator('.g-tegel-staat').innerText();
  await lamp.click();
  const toast = vind('#toasts .toast.fout');
  await toast.waitFor();
  const eersteFout = await toast.locator('.toast-kop').innerText();
  await vind('#ruimtes [data-soort=lamp] .huis-details').click();
  const venster = vind('dialog[open]');
  await venster.waitFor();
  await venster.locator('.huis-snel button').first().click();
  const fout = venster.locator('.g-venster-fout[role=alert]');
  await fout.waitFor();
  assert.match(await fout.innerText(), /reageert niet/);
  assert.ok(await staatInBeeld(fout), 'foutmelding zichtbaar in het venster');
  assert.equal(await toast.count(), 0, 'de poging in het venster wist de vorige melding');
  assert.equal(eersteFout.replace(/\s+/g, ' '), (await fout.locator('span').first().innerText()).replace(/\s+/g, ' '), 'dezelfde fout heeft een eigen melding in het venster');
  assert.equal(await venster.getByRole('slider', { name: /^Helderheid/ }).inputValue(), begin.match(/(\d+)%/)[1]);
  const antwoord = page.waitForResponse(r => r.status() === 502 && r.request().method() === 'POST');
  await venster.locator('.huis-snel button').first().click();
  await antwoord;
  assert.equal(await fout.count(), 1, 'een herhaling in hetzelfde venster stapelt meldingen niet op');
  assert.equal(log.length, 3);
  const kleur = venster.getByRole('slider', { name: /^Lichtkleur/ });
  const kelvin = await kleur.inputValue();
  const mislukt = page.waitForResponse(r => r.status() === 502 && r.request().method() === 'POST');
  await kleur.press('ArrowRight');
  await mislukt;
  await page.waitForFunction(([el, stand]) => el.value === stand, [await kleur.elementHandle(), kelvin]);
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/donker-' + width + '-vensterfout.png' });
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('fout in venster', width, 'OK');
}

async function langIndrukken(browser, width, height) {
  const page = await open(browser, width, height, 'donker', { hasTouch: true, isMobile: true });
  const opdrachten = [];
  await page.route('**/api/**', route => {
    if (route.request().method() === 'GET') return route.fallback();
    opdrachten.push(route.request().url());
    return route.fulfill({ status: 502 });
  });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(basis + '/#huis');
  for (const [tab, sectie] of [['ruimtes', '#ruimtes'], ['apparaten', '#apparaten-lijst']]) {
    await page.locator('[data-huis=' + tab + ']').tap();
    if (tab === 'apparaten') await openGroep(page.locator('.huis-groep').first());
    const lamp = page.locator(sectie + ' [data-focus="light.woonkamer"]');
    await lamp.tap({ trial: true });
    const vak = await lamp.boundingBox();
    const punt = { x: vak.x + vak.width / 2, y: vak.y + vak.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punt] });
    await page.waitForTimeout(900);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.locator('#tegel-venster[open]').waitFor();
    await page.waitForTimeout(150);
    assert.deepEqual(opdrachten, [], 'loslaten mag geen lamp of profiel wijzigen');
    await page.locator('#tegel-sluit').tap();
    await page.locator('#tegel-venster').waitFor({ state: 'hidden' });
  }
  assert.deepEqual(page.fouten, []);
  await page.close();
  console.log('lang indrukken', width, 'OK');
}

async function nieuwePoging(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  let mislukt = true;
  let aantal = 0;
  await page.route('**/api/**', async route => {
    if (route.request().method() === 'GET') return route.fallback();
    aantal++;
    const faal = mislukt;
    await new Promise(klaar => setTimeout(klaar, 250));
    await route.fulfill(faal ? { status: 502, json: { fout: 'Home Assistant reageert niet.' } }
      : { json: route.request().method() === 'PUT' ? route.request().postDataJSON() : { ok: true } });
  });
  await page.goto(basis + '/#huis');
  const film = page.locator('#scenes [data-focus="scene.filmavond"]');
  const lamp = page.locator('#ruimtes [data-focus="light.woonkamer"]');
  const fout = page.locator('#toasts .toast.fout');
  // Lees in dezelfde browsertaak als de selectie. Verversen kan de tegel tussendoor vervangen.
  const y = () => page.evaluate(() => Math.round(document.querySelector('#ruimtes [data-focus="light.woonkamer"]').getBoundingClientRect().top + scrollY));
  await lamp.waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
  const begin = await y();
  await film.click();
  await fout.waitFor();
  assert.equal(await y(), begin);
  mislukt = false;
  await film.click();
  await film.getByText('Starten…').waitFor();
  assert.equal(await fout.count(), 0, 'oude fout verdwijnt zodra de nieuwe poging start');
  assert.equal(await y(), begin, 'geen verschuiving tijdens het starten');
  assert.ok(await film.getByText('Filmavond').isVisible());
  await film.getByText('Gestart').waitFor();
  assert.equal(await y(), begin, 'geen verschuiving na het starten');
  await page.locator('[data-huis=regels]').click();
  const start = page.getByRole('button', { name: 'Start Filmavond' });
  mislukt = true;
  await start.click();
  await fout.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  mislukt = false;
  await start.click();
  await page.locator('.hb-start').filter({ hasText: 'Gestart' }).waitFor();
  assert.equal(await fout.count(), 0);
  assert.equal(aantal, 4);
  const laatste = page.locator('#huis-regels [role=switch]').last();
  await laatste.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.locator('#huis-regels .hb-uitleg').last().filter({ hasText: '→' }).waitFor();
  const stand = await laatste.getAttribute('aria-checked');
  mislukt = true;
  await laatste.click();
  await fout.waitFor();
  assert.equal(await laatste.getAttribute('aria-checked'), stand);
  assert.match(await fout.innerText(), /is niet (aan|uit)gezet.*Home Assistant/);
  const vak = await fout.boundingBox();
  assert.ok(vak.y >= 0 && vak.y + vak.height <= (width < 761 ? (await page.locator('.g-tabs').boundingBox()).y : height));
  if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/r10-schakelfout-' + width + '.png'});
  mislukt = false;
  await laatste.click();
  assert.equal(await fout.count(), 0);
  await page.waitForFunction(([knop, oud]) => knop.getAttribute('aria-checked') !== oud, [await laatste.elementHandle(), stand]);
  await page.locator('[data-huis=ruimtes]').click();
  await page.locator('#ruimtes .huis-details').first().click();
  const pin = page.getByRole('switch', { name: 'Vastzetten op Vandaag' });
  const oud = await pin.getAttribute('aria-checked');
  const positie = await pin.boundingBox();
  mislukt = true;
  await pin.click();
  const alert = page.locator('#tegel-venster [role=alert]');
  await alert.waitFor();
  assert.ok(await staatInBeeld(alert));
  assert.equal(await pin.getAttribute('aria-checked'), oud);
  assert.deepEqual(await pin.boundingBox(), positie);
  mislukt = false;
  await pin.click();
  await page.locator('.huis-terugkoppeling').filter({ hasText: /Toegevoegd|Verwijderd/ }).waitFor();
  assert.equal(await alert.count(), 0);
  await page.keyboard.press('Escape');
  assert.deepEqual(page.fouten, []);
  await page.close();
  console.log('nieuwe poging', width, 'OK');
}

async function toestelHerhalen(browser) {
  const page = await open(browser, 390, 844, 'donker');
  await page.route('**/api/apparaten', async route => {
    const data = await (await route.fetch()).json();
    data.ruimtes[0].apparaten.push({ id: 'switch.proef', naam: 'Proefschakelaar', soort: 'switch',
      aan: false, tekst: 'Uit', bereikbaar: true, bediening: 'schakel' });
    await route.fulfill({ json: data });
  });
  const led = await (await page.request.get(basis + '/api/ledpaneel')).json();
  let fout = true;
  await page.route('**/api/**', async route => {
    if (route.request().method() === 'GET') return route.fallback();
    if (fout) return route.fulfill({ status: 502, json: { fout: 'Geen verbinding' } });
    const data = route.request().url().endsWith('/ledpaneel')
      ? led : { ok: true };
    await route.fulfill({ json: data });
  });
  await page.goto(basis + '/#huis');
  for (const [open, knop, melding] of [
    [null, '#ruimtes [data-focus="switch.proef"]', '.toast.fout'],
    ['#ruimtes .tv-tegel button', '.tv-scherm [data-focus=tv-afspelen]', '.tv-scherm-melding[data-fout=true]'],
    ['#ruimtes .led-kaart button', '.g-led [data-focus=led-stroom]', '.g-led-feedback[data-fout=true]'],
  ]) {
    if (open) await page.locator(open).first().click();
    const actie = page.locator(knop);
    const bericht = page.locator(melding);
    await actie.click({ trial: true });
    const positie = () => page.evaluate(selector => document.querySelector(selector).getBoundingClientRect().toJSON(), knop);
    const voor = await positie();
    assert.ok(voor.width > 0 && voor.height > 0);
    fout = true;
    await actie.click();
    await bericht.waitFor();
    assert.deepEqual(await positie(), voor, 'knop blijft op zijn plek ' + knop);
    if (open) assert.ok(await staatInBeeld(bericht));
    else assert.equal(await actie.getAttribute('aria-pressed'), 'false');
    fout = false;
    const klaar = page.waitForResponse(r => r.request().method() === 'POST' && r.ok());
    await bericht.getByRole('button', { name: 'Opnieuw' }).click();
    await klaar;
    await bericht.waitFor({ state: 'hidden' });
    if (open) await page.keyboard.press('Escape');
    else assert.equal(await actie.getAttribute('aria-pressed'), 'true');
  }
  assert.deepEqual(page.fouten, []);
  await page.close();
  console.log('schakelaar, tv en led opnieuw', 'OK');
}

async function herstelFout(browser) {
  const page = await open(browser, 390, 844, 'donker');
  await page.route('**/api/apparaat/**', route => route.fulfill({
    status: route.request().postDataJSON().aan || route.request().url().endsWith('light.bureau') ? 502 : 200,
  }));
  await page.goto(basis + '/#huis');
  await page.locator('#alles-uit').click();
  const terug = page.getByRole('button', { name: 'Ongedaan maken' });
  await terug.waitFor();
  await page.locator('.toast.fout').filter({ hasText: 'Bureau Vince reageerde niet' }).waitFor();
  await terug.click();
  const herstel = page.locator('.toast.fout').filter({ hasText: 'Herstellen mislukt' }).filter({ visible: true });
  await herstel.waitFor();
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/r10-herstel.png' });
  assert.deepEqual(page.fouten, []);
  await page.close();
  console.log('deels mislukt en herstellen', 'OK');
}

/** Een horizontale veeg over een kindelement houdt de capture tot het loslaten. */
async function veegDimmen(browser, width, height) {
  const page = await open(browser, width, height, 'licht', { hasTouch: true, isMobile: true });
  const log = await nepBediening(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y }],
  });
  for (const tab of ['ruimtes', 'apparaten']) {
    const sectie = tab === 'ruimtes' ? '#ruimtes' : '#apparaten-lijst';
    const tegel = page.locator(sectie + ' .g-tegel[data-focus="light.woonkamer"]');
    const tikken = log.length;
    for (const plek of ['.g-tegel-naam', '.g-tegel-staat', '.g-tegel-icoon', null]) {
      await page.goto(basis + '/?veeg=' + tab + '-' + plek + '#huis');
      await page.locator('[data-huis=' + tab + ']').click();
      if (tab === 'apparaten') await openGroep(page.locator('.huis-groep').first());
      await tegel.getByText('Aan · 80%', { exact: false }).waitFor();
      const { x, y, dx } = await tegel.evaluate((knop, selector) => {
        knop.scrollIntoView({ block: 'center', behavior: 'instant' });
        const vak = knop.getBoundingClientRect();
        const doel = selector && knop.querySelector(selector);
        const deel = doel?.getBoundingClientRect() ?? vak;
        const x = Math.floor(doel ? deel.right - Math.min(7, deel.width / 2) : vak.x + vak.width * 0.62);
        const y = Math.floor(doel ? deel.y + deel.height / 2 : vak.y + vak.height * 0.42);
        if (!knop.contains(document.elementFromPoint(x, y)) || (doel && !doel.contains(document.elementFromPoint(x, y))))
          throw new Error('Element op het startpunt: ' + selector + ' ' + document.elementFromPoint(x,y)?.outerHTML);
        const dx = Math.round(vak.width * 0.22);
        return { x, y, dx };
      }, plek);
      const voor = log.length;
      await touch('touchStart', x, y);
      for (let i = 1; i <= 8; i++) await touch('touchMove', x - Math.round(dx * i / 8), y);
      assert.equal(log.length, voor, tab + ' ' + plek + ' stuurt pas bij loslaten');
      assert.ok(await tegel.evaluate(knop => knop.parentElement.classList.contains('dimt')), tab + ' ' + plek + ' houdt het dimvoorbeeld');
      if (process.env.ATLAS_SHOTS && plek === '.g-tegel-naam')
        await page.screenshot({path: '.preview/review-r21/ronde9-veeg-' + tab + '-' + width + '.png'});
      const antwoord = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/(lamp|apparaat)\//.test(r.url()));
      await touch('touchEnd');
      await antwoord;
      assert.equal(log.length, voor + 1, tab + ' ' + plek + ' stuurt één opdracht');
      const eind = log[voor].body.helderheid;
      assert.ok(Math.abs(eind - 58) <= 1, tab + ' ' + plek + ' eindigt rond 58%, kreeg ' + eind);
      assert.deepEqual(log[voor].body, log[tikken].body, tab + ' alle startpunten eindigen op dezelfde stand');
    }
    const vak = await tegel.boundingBox();
    const x = Math.round(vak.x + vak.width / 2);
    const y = Math.round(vak.y + vak.height * 0.65);
    const scroll = await page.evaluate(() => scrollY);
    const voor = log.length;
    await touch('touchStart', x, y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, y - 10 * i);
    await touch('touchEnd');
    await page.waitForFunction(oud => scrollY > oud, scroll);
    assert.equal(log.length, voor, tab + ' verticaal vegen scrollt');
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('veeg dimmen', width, 'OK');
}

/** Dimmen en daarna uitzetten: de oude dimopdracht draait uit nooit terug (toetsen, vegen, Alle lampen uit). */
async function dimDanUit(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  const vind = selector => page.locator(selector).first();
  const log = await nepBediening(page, { wacht: 400 });
  await page.goto(basis + '/#huis');
  const tegel = () => vind('#ruimtes [data-soort=lamp] .g-tegel');
  const staat = () => vind('#ruimtes [data-soort=lamp] .g-tegel-staat').innerText();

  // 1. Pijl en meteen spatie: de dimopdracht wordt niet meer gestuurd.
  await tegel().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
  assert.deepEqual(log.map(l => l.body), [{ aan: false }], 'alleen uit, geen dimopdracht');
  assert.match(await staat(), /Uit/);

  // 2. Dimopdracht al onderweg (trage server), dan uit: uit gaat als laatste en blijft staan.
  log.length = 0;
  await tegel().focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(550);
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  assert.ok(log.length >= 1 && log.length <= 2, 'hooguit dim en uit: ' + JSON.stringify(log));
  assert.deepEqual(log.at(-1).body, { aan: false }, 'uit is de laatste opdracht');
  assert.match(await staat(), /Uit/);

  // 3. Vegen begonnen vóór Alle lampen uit: het loslaten zet de lamp niet weer aan.
  await page.evaluate(() => document.getElementById('alles-uit').click());
  await page.waitForTimeout(1200);
  await tegel().click();
  await page.waitForTimeout(1200);
  assert.match(await staat(), /Aan/, 'weer aan voor de veegproef');
  log.length = 0;
  const vak = await tegel().boundingBox();
  await page.mouse.move(vak.x + 20, vak.y + vak.height / 2);
  await page.mouse.down();
  await page.mouse.move(vak.x + 60, vak.y + vak.height / 2, { steps: 4 });
  await page.evaluate(() => document.getElementById('alles-uit').click());
  await page.mouse.move(vak.x + vak.width - 10, vak.y + vak.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  assert.ok(log.some(l => l.body.aan === false), 'Alle lampen uit is gestuurd');
  assert.ok(log.every(l => !l.body.helderheid), 'geen helderheid na Alle lampen uit: ' + JSON.stringify(log));
  assert.match(await staat(), /Uit/);
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('dim dan uit', width, 'OK');
}

/** Alle lampen uit: focus blijft in beeld, ongedaan maken blijft lang genoeg en wacht als je erop staat. */
async function allesUit(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  const vind = selector => page.locator(selector).first();
  const log = await nepBediening(page);
  await page.goto(basis + '/#huis');
  const knop = vind('#alles-uit');
  await knop.waitFor();
  await knop.focus();
  await page.keyboard.press('Enter');
  const melding = vind('#toasts .g-toast');
  await melding.waitFor();
  await page.waitForFunction(() => document.activeElement && document.activeElement !== document.body);
  const focus = await page.evaluate(() => document.activeElement.closest('#toasts') ? 'toast' : document.activeElement.id);
  assert.ok(['toast', 'lampen-aan'].includes(focus), 'focus na Alle lampen uit: ' + focus);
  assert.ok(log.length >= 1 && log.every(l => l.body.aan === false));
  if (width < 760) {
    const doos = await melding.boundingBox();
    const balk = await vind('.g-tabs').boundingBox();
    assert.ok(doos.y > height / 2, 'melding onderin');
    assert.ok(doos.y + doos.height <= balk.y, 'melding boven de navigatie');
  }
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/donker-' + width + '-allesuit.png' });
  // Met de muis erop blijft hij staan, ook na de gewone 10 seconden.
  await melding.hover();
  await page.waitForTimeout(10_800);
  assert.ok(await melding.isVisible(), 'blijft staan zolang je erop staat');
  await page.mouse.move(2, 2);
  await page.keyboard.press('Escape');
  await melding.waitFor({ state: 'detached', timeout: 3000 });
  assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true, 'focus niet kwijt na sluiten');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('alles uit', width, 'OK');
}

/** Opslaan zet de focus op de nieuwe regel; verwijderen vraagt eerst en haalt alleen die ene weg. */
async function opslaanEnVerwijderen(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  const vind = selector => page.locator(selector).first();
  const naam = 'Proef ' + width + ' ' + Date.now().toString(36);
  const mobiel = width <= 390;
  const maak = page.getByText(mobiel ? '+ Automatisering' : '+ Scène', { exact: true });
  const zoek = vind('.hb-zoek input');
  await page.goto(basis + '/#huis');
  await vind('[data-huis=regels]').click();
  await maak.click();
  const venster = vind('dialog[open]');
  await venster.locator('input[type=text]').first().fill(naam);
  if (mobiel) {
    await venster.locator('[data-stap="start:0"] input[type=time]').fill('18:30');
    await venster.locator('[data-voeg=dan]').click();
    const stap = venster.locator('[data-stap="dan:0"]');
    assert.ok(await staatInBeeld(stap.locator('[data-veld=id]')), 'apparaat zichtbaar na toevoegen');
    if (width === 390) assert.ok(await stap.evaluate(el => {
      const vak = el.getBoundingClientRect(), inhoud = el.closest('.hb-inhoud').getBoundingClientRect();
      return vak.top >= inhoud.top && vak.bottom <= inhoud.bottom;
    }), 'de hele stap staat boven de voetbalk');
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/r10-actie-' + width + '.png' });
    await venster.locator('[data-stap="dan:0"]').getByRole('combobox', { name: 'Apparaat', exact: true }).selectOption({ index: 1 });
  } else {
    await venster.getByText('+ Apparaat toevoegen', { exact: true }).click();
    await venster.locator('[data-veld=id]').first().selectOption('light.woonkamer');
    assert.ok(await venster.locator('[data-veld=id]').first().evaluate(kiezerPast));
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/r10-scene-' + width + '.png' });
  }
  await venster.getByText('Controleren', { exact: true }).click();
  await venster.getByText('Stap 2 van 2', { exact: true }).waitFor();
  const falen = route => route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet.' } });
  if (width === 390) {
    await page.route('**/api/huis/regels', falen, { times: 1 });
    const opslaan = venster.getByText('Opslaan', { exact: true });
    const voor = await opslaan.boundingBox();
    await opslaan.click();
    await venster.locator('[role=alert]').waitFor();
    assert.ok(await staatInBeeld(venster.locator('[role=alert]')));
    assert.deepEqual(await opslaan.boundingBox(), voor);
    assert.ok((await venster.innerText()).includes(naam));
    if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/r10-opslaanfout.png'});
  }
  await venster.getByText('Opslaan', { exact: true }).click();
  await venster.waitFor({ state: 'hidden' });
  const rij = page.locator('.hb-regel', { hasText: naam });
  await rij.waitFor();
  await page.waitForFunction(n => document.activeElement?.dataset.focus?.startsWith('bewerk:') && document.activeElement.closest('.hb-regel')?.textContent.includes(n), naam);
  assert.equal(await rij.evaluate(el => el.classList.contains('hb-net')), true, 'nieuwe regel licht op');
  await page.locator('#toasts').getByText(naam + ' opgeslagen').waitFor();
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/licht-' + width + '-opgeslagen.png' });
  const anderen = async () => (await page.locator('.hb-regel strong').allInnerTexts()).filter(t => !t.includes('Proef ')).join('|');
  const voor = await anderen();
  const gefilterd = width === 390;
  if (gefilterd) await zoek.fill(naam);
  const volgende = await rij.evaluate(el => {
    const rijen = [...el.parentElement.querySelectorAll('.hb-regel')];
    const index = rijen.indexOf(el);
    return (rijen[index + 1] ?? rijen[index - 1])?.dataset.id;
  });

  await rij.getByRole('button', { name: / bewerken$/ }).click();
  assert.ok(await venster.locator('header h2').evaluate(el => el === document.activeElement), 'bewerken begint op de titel');
  await venster.getByRole('button', { name: 'Regel verwijderen', exact: true }).click();
  const vraag = page.getByRole('alertdialog');
  await vraag.waitFor();
  assert.match(await vraag.innerText(), /voorbeeldhuis/);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Annuleren', 'veilige keuze heeft de focus');
  await page.keyboard.press('Escape');
  await vraag.waitFor({ state: 'hidden' });
  assert.ok(await venster.isVisible(), 'Escape sluit alleen de vraag');
  await venster.getByRole('button', { name: 'Regel verwijderen', exact: true }).click();
  if (width === 390) {
    await page.route('**/api/huis/regels/*?versie=*', falen, { times: 1 });
    const weg = vraag.getByRole('button', { name: 'Verwijderen' });
    const voor = await weg.boundingBox();
    await weg.click();
    await vraag.locator('[role=alert]').getByText(/^Regel niet verwijderd\./).waitFor();
    assert.ok(await staatInBeeld(vraag.locator('[role=alert]')));
    // Een browser rekent in stapjes van 1/64 px; een zichtbare verschuiving is veel groter.
    const na = await weg.boundingBox();
    for (const as of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(na[as] - voor[as]) < 0.1, `Verwijderen verschuift niet (${as}: ${voor[as]} > ${na[as]})`);
  }
  await vraag.getByRole('button', { name: 'Verwijderen' }).press('Enter');
  await rij.waitFor({ state: 'detached' });
  await page.waitForFunction(() => !history.state?.atlasVenster);
  const doel = volgende ? page.locator('[data-id="' + volgende + '"]').getByRole('button', { name: / bewerken$/ }) : maak;
  await page.waitForFunction(el => document.activeElement === el, await doel.elementHandle());
  assert.ok(await staatInBeeld(doel), 'focus blijft zichtbaar boven de navigatiebalk');
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/ronde9-verwijderd-' + width + '.png' });
  if (gefilterd) await zoek.fill('');
  assert.equal(await anderen(), voor, 'de andere regels blijven staan');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('opslaan en verwijderen', width, 'OK');
}

/** De kleinste vensters, inclusief onderdelen die pas na een actie zichtbaar worden. */
async function smalleVensters(browser, thema) {
  const page = await open(browser, 320, 640, thema);
  const klik = selector => page.locator(selector).first().click();
  const venster = () => page.getByRole('dialog').last();
  const fouten = [];
  const foto = async naam => {
    if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/ronde9-' + thema + '-' + naam + '.png'});
  };
  async function check(naam) {
    await foto(naam);
    const uitkomst = await page.evaluate(async () => ({
      overloop: [...document.querySelectorAll('dialog[open], dialog[open] :is(.hb-body, .tv-inhoud, .hb-inhoud, .paneel, .g-led-inhoud, #tv-bediening)')]
        .filter(el => el.clientWidth + 1 < el.scrollWidth)
        .map(el => [el.className || el.id, el.clientWidth, el.scrollWidth]),
      axe: (await axe.run()).violations.map(v => [v.id, v.nodes.map(n => n.target)]),
    }));
    if (uitkomst.overloop.length || uitkomst.axe.length) fouten.push([naam, uitkomst]);
  }
  await page.route('**/api/media/**', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: { fout: 'Tv onbereikbaar' } }) : route.fallback());
  await page.route('**/api/tv-remotes/**', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503 }) : route.fallback());
  await page.route('**/api/ledpaneel', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: { fout: 'Ledpaneel onbereikbaar' } }) : route.fallback());
  await page.route('**/api/instellingen', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 503 });
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    data.ledpaneel.berichten = [{ id: 'voorbeeldbericht', tekst: 'Eten is klaar', kleur: '#ffffff', lopend: true }];
    await route.fulfill({ response: antwoord, json: data });
  });
  await page.goto(basis + '/#huis');
  await page.addScriptTag({path: axe});
  assert.equal(await page.locator('html').getAttribute('data-thema'), thema);

  await klik('#ruimtes .huis-details');
  await check('lamp');
  await page.locator('#tegel-naam').fill('Mijn leeslamp');
  await klik('#tegel-venster button[type=submit]');
  const naamfout = page.getByText(/Naam niet opgeslagen/);
  await naamfout.waitFor();
  assert.ok(await staatInBeeld(naamfout), 'fout bij eigen naam staat in beeld');
  await check('lamp-naamfout');
  await page.keyboard.press('Escape');

  await klik('#ruimtes .tv-tegel button');
  const tv = page.locator('.tv-scherm');
  const titelPast = () => tv.locator('.hb-naam').evaluate(el => {
    const kop = el.getBoundingClientRect();
    const dicht = el.nextElementSibling.getBoundingClientRect();
    const acties = el.parentElement.querySelector('.hb-acties').getBoundingClientRect();
    return kop.right <= dicht.left && Math.abs(kop.y + kop.height / 2 - dicht.y - dicht.height / 2) <= 1
      && acties.y >= dicht.bottom && acties.y >= kop.bottom;
  });
  assert.ok(await titelPast(), 'titel en sluiten boven de tv-knoppen');
  assert.ok(await tv.locator('.hb-naam').evaluate(el => el.offsetHeight <= 1.2 * parseFloat(getComputedStyle(el).lineHeight)));
  await check('tv');
  await tv.getByRole('button', { name: /^Pauzeren op/ }).click();
  const tvFout = tv.locator('.tv-scherm-melding').getByText(/reageert niet/);
  await tvFout.waitFor();
  assert.ok(await staatInBeeld(tvFout), 'tv-fout meteen zichtbaar');
  await check('tv-fout');
  await tv.locator('.tv-inhoud').evaluate(el => el.scrollTop = el.scrollHeight);
  assert.ok(await staatInBeeld(tv.getByRole('button', {name:'Tv-bediening sluiten'})), 'sluiten blijft bereikbaar');
  assert.ok(await staatInBeeld(tvFout), 'tv-fout zichtbaar aan het eind van het venster');
  const volume = tv.getByRole('slider');
  const volumeVoor = await volume.inputValue();
  const volumefout = page.waitForResponse(r => r.status() === 503 && r.request().method() === 'POST'
    && r.request().postDataJSON()?.actie === 'volume');
  await volume.press('ArrowRight');
  await volumefout;
  await tv.locator('.g-venster-fout').filter({ hasText: 'Volume' }).waitFor();
  assert.equal(await tv.locator('.g-venster-fout:visible').count(), 2);
  assert.equal(await volume.inputValue(), volumeVoor);
  await tv.getByRole('button', { name: /^Details van/ }).click();
  await check('tv-details');
  await page.keyboard.press('Escape');
  await tv.getByRole('button', { name: /^Afstandsbediening/ }).click();
  const afstand = page.locator('#tv-dialog');
  await afstand.getByRole('button', { name: 'Volume −', exact: true }).waitFor();
  await check('tv-afstandsbediening');
  await afstand.getByRole('button', { name: 'Speel / pauze', exact: true }).click();
  const afstandFout = afstand.getByText(/reageert niet/);
  await afstandFout.waitFor();
  assert.ok(await staatInBeeld(afstandFout));
  await afstand.locator('summary').click();
  await check('tv-snelkoppelingen-open');
  await afstand.getByRole('checkbox', { name: 'Netflix' }).focus();
  assert.ok(await staatInBeeld(afstandFout), 'afstandsfout blijft zichtbaar bij de snelkoppelingen');
  await page.keyboard.press('Escape');
  await tv.getByRole('button', { name: 'Verder kijken' }).click();
  await venster().getByText(/Open Jellyfin op je tv of|Kies de actieve Jellyfin-speler/).waitFor();
  await check('tv-verder-kijken');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await klik('#ruimtes .led-kaart button');
  const led = page.locator('.g-led');
  await check('led-bericht');
  await led.getByRole('button', { name: 'Opties voor Eten is klaar' }).click();
  await led.getByRole('button', { name: 'Eten is klaar bewerken' }).click();
  assert.equal(await led.locator('#led-tekst').inputValue(), 'Eten is klaar');
  await led.getByRole('radio', { name: 'Wit' }).press('ArrowRight');
  const ijsblauw = led.getByRole('radio', { name: 'IJsblauw' });
  assert.equal(await ijsblauw.getAttribute('aria-checked'), 'true');
  assert.ok(await ijsblauw.evaluate(el => document.activeElement === el));
  await check('led-bewerk-bericht');
  await led.getByRole('button', { name: 'Op paneel zetten', exact: true }).click();
  const ledFout = led.getByText('Ledpaneel onbereikbaar');
  await ledFout.waitFor();
  assert.ok(await staatInBeeld(ledFout), 'ledfout staat ook bij verder scrollen in beeld');
  assert.ok(await led.getByRole('button', { name: 'Op paneel zetten', exact: true }).evaluate(el => document.activeElement === el));
  await check('led-fout');
  await led.getByRole('button', { name: 'Score', exact: true }).click();
  assert.deepEqual(await led.locator('.g-led-score-kant:visible').allInnerTexts(), ['Links', 'Rechts']);
  await led.getByRole('button', { name: 'Rechts plus één' }).click();
  assert.equal(await led.locator('.g-led-voorbeeld span').innerText(), '0 - 1');
  const wissel = led.getByRole('button', { name: 'Wissel kanten' });
  await wissel.press('Enter');
  assert.equal(await led.locator('.g-led-voorbeeld span').innerText(), '1 - 0');
  assert.ok(await wissel.evaluate(el => document.activeElement === el), 'focus blijft op Wissel kanten');
  await check('led-score');
  await led.getByRole('button', { name: 'Live', exact: true }).click();
  await check('led-live');
  await page.keyboard.press('Escape');

  await klik('[data-huis=regels]');
  await page.getByRole('searchbox', { name: 'Zoek regels' }).fill('licht');
  const regel = page.getByText('Licht bij zonsondergang', { exact: true });
  await regel.waitFor();
  assert.ok(await regel.evaluate(el => {
    const bereik = new Range();
    bereik.setStart(el.firstChild, el.textContent.lastIndexOf(' ') + 1);
    bereik.setEnd(el.firstChild, el.textContent.length);
    return bereik.getClientRects().length === 1;
  }), 'zonsondergang wordt niet binnen het woord afgebroken');
  await foto('regels-filter');
  await page.getByRole('button', { name: 'Licht bij zonsondergang bewerken' }).click();
  await venster().getByRole('button', { name: 'Regel verwijderen', exact: true }).click();
  const verwijdervraag = page.getByRole('alertdialog');
  await verwijdervraag.waitFor();
  await check('editor-verwijdervraag');
  await verwijdervraag.getByRole('button', { name: 'Annuleren' }).click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.getByText('+ Automatisering', {exact:true}).click();
  const editor = page.locator('.hb-breed');
  await check('editor-leeg');
  await editor.getByRole('button', { name: 'Controleren' }).click();
  await check('editor-velden-met-fout');
  await editor.locator('input[type=text]').first().fill('Avondlicht');
  const voeg = deel => editor.locator('[data-voeg=' + deel + ']').click();
  await voeg('start');
  await editor.locator('[data-stap="start:0"] input[type=time]').fill('18:30');
  await voeg('eisen');
  await editor.locator('[data-stap="eisen:0"]').getByRole('button', { name: 'Ma', exact: true }).click();
  await voeg('eisen');
  await voeg('dan');
  await voeg('anders');
  const anders = editor.locator('[data-stap="anders:0"] select').first();
  assert.ok(await anders.evaluate(el => document.activeElement === el), 'nieuwe stap krijgt focus');
  assert.ok(await staatInBeeld(anders), 'nieuwe stap krijgt focus in beeld');
  for (const [deel, soorten] of [
    ['start', ['sun', 'state', 'numeric_state', 'time']],
    ['eisen', ['sun', 'state', 'numeric_state', 'time']],
    ['dan', ['scene', 'volume', 'wacht', 'apparaat']],
  ]) {
    const soort = editor.locator('[data-stap="' + deel + ':0"] select').first();
    for (const waarde of soorten) {
      await soort.focus();
      await soort.selectOption(waarde);
      await check('editor-'+deel+'-'+waarde);
    }
  }
  const actie = editor.locator('[data-stap="dan:0"]');
  const apparaat = actie.getByRole('combobox', { name: 'Apparaat', exact: true });
  await apparaat.focus();
  await apparaat.selectOption('light.woonkamer');
  const licht = actie.getByRole('combobox', { name: 'Lichtkleur', exact: true });
  await licht.focus();
  await licht.selectOption('wit');
  assert.ok(await licht.evaluate(el => document.activeElement === el), 'uitklappen behoudt focus');
  await check('editor-uitgeklapt');
  await editor.locator('[data-stap="eisen:1"] .hb-weg').press('Enter');
  assert.ok(await editor.locator('[data-stap="eisen:0"] .hb-weg').evaluate(el => document.activeElement === el));
  await editor.locator('[data-stap="anders:0"]').getByRole('combobox', { name: 'Apparaat', exact: true }).selectOption({ index: 1 });
  for (const tijd of await editor.locator('input[type=time]:visible').all()) if (!await tijd.inputValue()) await tijd.fill('18:30');
  await editor.getByRole('button', { name: 'Controleren' }).click();
  await editor.getByText('Stap 2 van 2', { exact: true }).waitFor();
  assert.ok(await editor.locator('header h2').evaluate(el => el === document.activeElement), 'controlekop heeft focus');
  assert.equal(await editor.locator('header [role=status]').textContent(), 'Stap 2 van 2 · Controleren');
  await editor.getByRole('button', { name: 'Terug', exact: true }).press('Enter');
  assert.equal(await editor.locator('header [role=status]').textContent(), 'Stap 1 van 2 · Automatisering maken');
  assert.ok(await editor.getByRole('button', { name: 'Controleren' }).evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  await editor.getByText('Stap 2 van 2', { exact: true }).waitFor();
  await check('editor-controleren');
  // Sinds ronde 22 gaat Escape in stap 2 eerst terug naar stap 1.
  await page.keyboard.press('Escape');
  await editor.getByText('Stap 1 van 2', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const bevestig = page.getByRole('alertdialog');
  await bevestig.waitFor();
  await check('editor-bevestigen');
  await bevestig.getByRole('button', { name: 'Wijzigingen weggooien' }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.atlasVenster);

  const lang = 'Tv woonkamer bij de openslaande tuindeuren';
  await page.route('**/api/apparaten', async route => {
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    for (const ruimte of data.ruimtes) for (const apparaat of ruimte.apparaten)
      if (apparaat.id === 'media_player.tv_woonkamer') apparaat.naam = lang;
    await route.fulfill({ response: antwoord, json: data });
  });
  await page.reload();
  await page.addScriptTag({path: axe});
  await klik('[data-huis=ruimtes]');
  await klik('#ruimtes .tv-tegel button');
  await tv.getByRole('heading', { name: lang, exact: true }).waitFor();
  assert.ok(await titelPast(), 'ook een lange naam past boven de knoppen');
  await tv.getByRole('button', { name: /^Pauzeren op/ }).click();
  await tvFout.waitFor();
  assert.ok(await staatInBeeld(tvFout));
  await check('tv-lange-naam-en-fout');

  await page.close();
  assert.deepEqual(page.fouten, []);
  assert.deepEqual(fouten, []);
  console.log('smalle vensters', thema, 'OK');
}

async function controle(browser, width, height, thema) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  const fouten = [];
  page.on('pageerror', e => fouten.push(e.message));
  await page.addInitScript(t => {
    localStorage.setItem('atlas-thema', t);
    localStorage.setItem('atlas-donker-avond', JSON.stringify({ aan: false, van: '22:00', tot: '07:00' }));
  }, thema);
  let storing = false;
  await page.route('**/api/apparaten', route => storing ? route.fulfill({ status: 503 }) : route.continue());
  const vind = selector => page.locator(selector).first();
  const klik = selector => vind(selector).click();
  async function check(naam) {
    const id = thema + '-' + width + '-' + naam;
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, id);
    if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/' + id + '.png', fullPage: true});
    if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/' + id + '-scherm.png'});
    const buiten = await page.evaluate(() => {
      const open = [...document.querySelectorAll('dialog[open]')].at(-1);
      const vak = open?.getBoundingClientRect();
      if (vak && (vak.top < -1 || vak.bottom > innerHeight + 1)) return ['venster'];
      const gebied = open ?? document.querySelector('#scherm-huis');
      return [...gebied.querySelectorAll('button, input, select')].filter(el => {
        if (!el.getClientRects().length) return false;
        const r = el.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth + 1;
      }).map(el => el.getAttribute('aria-label') || el.textContent.trim());
    });
    assert.deepEqual(buiten, [], id + ' past in de breedte');
    const issues = await page.evaluate(async () => (await axe.run()).violations.map(v => [v.id, v.nodes[0].target]));
    if (issues.length) fouten.push([id, issues]);
  }
  await page.goto(basis + '/#huis');
  await vind('.huis-details').waitFor();
  await page.addScriptTag({path: axe});
  await check('huis');
  const tabs = page.getByRole('tablist');
  await tabs.getByRole('tab', { name: 'Ruimtes' }).press('ArrowRight');
  const apparatenTab = tabs.getByRole('tab', { name: 'Apparaten', selected: true });
  assert.ok(await apparatenTab.evaluate(el => document.activeElement === el));
  await apparatenTab.press('Home');
  assert.equal(await tabs.getByRole('tab', { selected: true }).innerText(), 'Ruimtes');
  // Verwijder de extra tabstappen uit de overige geschiedenisproeven door opnieuw op Huis te beginnen.
  await page.goto(basis + '/#huis');
  await vind('.huis-details').waitFor();
  if (width <= 600) {
    const laatste = page.locator('#ruimtes .g-tegel').last();
    await laatste.focus();
    await laatste.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }));
    assert.ok((await laatste.boundingBox()).y + (await laatste.boundingBox()).height <= (await vind('.g-tabs').boundingBox()).y);
    if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/' + thema + '-' + width + '-onder.png'});
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  assert.equal(await vind('#scenes').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, 'Scènes passen');
  for (const [selector, naam] of [['.huis-details', 'lamp'], ['#ruimtes .tv-tegel button', 'tv'], ['#ruimtes .led-kaart button', 'led']]) {
    await klik(selector);
    await vind('dialog[open]').waitFor();
    await check(naam);
    if (naam === 'led') {
      const tabs = await page.locator('.g-led-tabs').boundingBox();
      assert.ok(tabs.height <= 56, 'ledtabs rekken niet mee op ' + width);
      const loop = page.getByRole('switch', { name: 'Tekst laten lopen', exact: true });
      const veld = page.locator('#led-tekst');
      await veld.fill('Hallo');
      assert.ok((await loop.boundingBox()).height >= 44);
      await veld.fill('Een langer bericht');
      assert.equal(await loop.getAttribute('aria-checked'), 'true');
      assert.equal(await loop.getAttribute('aria-describedby'), 'led-loop-uitleg');
      assert.ok(await page.locator('#led-loop-uitleg').isVisible());
      await veld.fill('');
      await page.getByRole('button', { name: 'Ledpaneel sluiten' }).focus();
    }
    if (naam === 'lamp') {
      await page.route('**/api/instellingen', route => route.request().method() === 'PUT'
        ? route.fulfill({ status: 503 }) : route.continue());
      assert.ok(await vind('#tegel-venster button[type=submit]').isDisabled());
      await vind('#tegel-naam').fill('Mijn leeslamp');
      assert.ok(await vind('#tegel-venster button[type=submit]').isEnabled());
      await klik('#tegel-venster button[type=submit]');
      await page.getByText(/Naam niet opgeslagen/).waitFor();
      assert.equal(await vind('#tegel-naam').inputValue(), 'Mijn leeslamp');
      await page.unroute('**/api/instellingen');
      await vind('#tegel-sluit').focus();
    }
    await page.keyboard.press('Escape');
    await vind('dialog[open]').waitFor({ state: 'hidden' });
    assert.ok(await vind(selector).evaluate(el => document.activeElement === el), naam + ' geeft focus terug');
  }
  await page.route('**/api/apparaat/**', route => route.fulfill({ status: 503 }));
  const lamp = vind('#ruimtes [data-soort=lamp] .g-tegel');
  const begin = await lamp.getAttribute('aria-pressed');
  await lamp.click();
  await vind('.toast.fout').waitFor();
  assert.equal(await lamp.getAttribute('aria-pressed'), begin);
  await klik('[data-huis=apparaten]');
  await vind('.toast.fout').waitFor({state: 'visible', timeout: 500});
  await vind('.toast.fout').getByRole('button', { name: 'Sluiten' }).click();
  await vind('.toast.fout').waitFor({state: 'hidden'});

  await vind('.ruimte-kaart').waitFor();
  await check('apparaten');
  assert.equal(await page.locator('.huis-soort option[value=personen]').count(), 0, 'geen leeg personenfilter');
  if (width >= 700) assert.equal(await page.locator('.huis-groep[aria-expanded=false]').count(), 0, 'tablet en groter staan open');
  // Lampen zijn hier dezelfde tegels als bij Ruimtes: geen schuiven in de lijst.
  assert.equal(await page.locator('#apparaten-lijst input[type=range]').count(), 0);
  assert.ok(await page.locator('#apparaten-lijst [data-soort=lamp] .g-tegel').count() > 0);
  assert.ok(await vind('.huis-kamer').evaluate(kiezerPast), 'Ruimtefilter past');
  await vind('.huis-kamer').selectOption({ label: 'Keuken' });
  assert.equal(await page.locator('.ruimte-kaart').count(), 1);
  assert.equal(await vind('.ruimte-kaart h2').innerText(), 'Keuken');
  await vind('.huis-kamer').selectOption('');

  if (width <= 600) {
    const groep = page.getByRole('button', { name: /^Keuken .*apparaten/ });
    await groep.click();
    assert.equal(await groep.getAttribute('aria-expanded'), 'true');
    await groep.click();
    await vind('.huis-soort').selectOption('lampen');
    await vind('.huis-soort').selectOption('alles');
  }
  await vind('#apparaten-zoek').fill('zzxyz');
  await klik('.huis-leeg button');
  assert.equal(await vind('#apparaten-zoek').inputValue(), '');
  await klik('[data-huis=regels]');
  await vind('.hb-zoek').waitFor();
  await check('regels');
  const regel = vind('#huis-regels [role=switch]');
  const eerst = await regel.getAttribute('aria-checked');
  await page.route('**/actief', route => route.fulfill({ json: { ok: true } }));
  await regel.click();
  await vind(`#huis-regels [aria-checked="${eerst === 'false'}"]`).waitFor();
  assert.ok(await regel.evaluate(el => document.activeElement === el));
  const bevestigingSchakelaar = page.locator('.g-toast[role=status]');
  await bevestigingSchakelaar.getByText(eerst === 'true' ? /uitgezet/ : /aangezet/).waitFor();
  assert.equal(await regel.locator('xpath=ancestor::div[contains(@class,"hb-regel")][1]').getByText('Uit', { exact: true }).isVisible(), eerst === 'true');
  await bevestigingSchakelaar.getByRole('button', { name: 'Ongedaan maken' }).click();
  await page.waitForFunction(eerst => document.querySelector('#huis-regels [role=switch]').getAttribute('aria-checked') === eerst, eerst);
  await vind('.hb-zoek input').fill('zzxyz');
  await page.getByText('Alle regels tonen').click();
  await page.getByText('+ Automatisering', {exact:true}).click();
  await vind('dialog[open]').waitFor();
  await check('editor');
  const naam = vind('dialog[open] input[type=text]');
  assert.ok(await naam.evaluate(el => document.activeElement === el));
  await naam.fill('Leeslicht');
  await page.keyboard.press('Escape');
  const bevestig = page.getByRole('alertdialog');
  await bevestig.waitFor();
  await check('bevestigen');
  await page.keyboard.press('Escape');
  await bevestig.waitFor({state: 'hidden'});
  assert.equal(await naam.inputValue(), 'Leeslicht');
  await klik('dialog[open] [aria-label=Sluiten]');
  await bevestig.getByText('Verder bewerken').click();
  assert.equal(await naam.inputValue(), 'Leeslicht');
  await page.keyboard.press('Escape');
  await bevestig.getByText('Wijzigingen weggooien', {exact:true}).click();
  await vind('dialog[open]').waitFor({state:'hidden'});
  await page.getByText('+ Scène', {exact:true}).click();
  await page.keyboard.press('Escape');
  await vind('dialog[open]').waitFor({state:'hidden'});
  await page.getByRole('button', { name: 'Licht bij zonsondergang bewerken' }).click();
  const bestaand = page.locator('dialog.hb-breed[open]');
  await bestaand.waitFor();
  await check('editor-bestaand');
  await bestaand.getByRole('button', { name: 'Regel verwijderen' }).click();
  await bevestig.waitFor();
  await check('verwijderen');
  assert.equal(await bevestig.getByRole('button', { name: 'Annuleren' }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Escape');
  await bevestig.waitFor({state:'hidden'});
  await page.keyboard.press('Escape');
  await bestaand.waitFor({state:'hidden'});
  // Het venster ruimt net na het sluiten zijn plek in de geschiedenis op; herladen mag dat niet doorkruisen.
  await page.waitForFunction(() => !history.state?.atlasVenster);
  await page.reload();
  await vind('.hb-zoek').waitFor();
  // Terug loopt niet de tabbladen langs en er bleef geen stap van een venster achter.
  await page.goBack();
  await page.waitForFunction(() => !['#huis/regels', '#huis/apparaten'].includes(location.hash) && !history.state?.atlasVenster);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  storing = true;
  await page.goto(basis + '/#huis');
  await page.reload();
  await vind('#huis-herstel').waitFor();
  storing = false;
  await klik('#huis-herstel');
  await vind('.huis-details').waitFor();
  await page.close();
  assert.deepEqual(fouten, []);
  console.log(thema, width, 'OK');
}

/** Het ledpaneel bij weinig hoogte: niets over elkaar en de belangrijkste knop meteen in beeld. */
async function ledHoogte(browser) {
  for (const [w, h] of [[360, 640], [844, 390], [1024, 600], [1366, 650]]) {
    const page = await open(browser, w, h, 'donker', { hasTouch: h < 500, isMobile: h < 500 });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .led-kaart button').first().click();
    const led = page.locator('.g-led');
    await led.locator('#led-tekst').waitFor();
    const over = await led.locator('.g-led-inhoud').evaluate(vak => {
      const delen = [...vak.children].filter(el => el.offsetHeight).map(el => el.getBoundingClientRect());
      return delen.some((a, i) => delen.slice(i + 1).some(b => a.bottom > b.top + 1 && b.bottom > a.top + 1 && a.right > b.left + 1 && b.right > a.left + 1));
    });
    assert.equal(over, false, `onderdelen overlappen niet op ${w}x${h}`);
    assert.ok(await staatInBeeld(led.locator('#led-tekst')), `tekstveld in beeld op ${w}x${h}`);
    if (h >= 600) assert.ok(await staatInBeeld(led.getByRole('button', { name: 'Op paneel zetten', exact: true })), `verzendknop in beeld op ${w}x${h}`);
    assert.equal(await led.locator('.g-led-feedback').evaluate(el => el.offsetHeight), 0, 'een lege melding neemt geen ruimte in');
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  console.log('ledpaneel bij weinig hoogte', 'OK');
}

/** Berichten: leeg veld, opslaan na verzenden, verwijderen en terugzetten. Instellingen en paneel zijn nagebootst. */
async function ledBerichten(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  let berichten = [{ id: 'a', tekst: 'Welkom thuis', kleur: '#ffffff', lopend: false }, { id: 'b', tekst: 'Bel ging', kleur: '#ffffff', lopend: false }];
  const stand = await (await page.request.get(basis + '/api/ledpaneel')).json();
  await page.route('**/api/ledpaneel', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: stand });
    const { tekst } = route.request().postDataJSON();
    if (tekst) stand.tekst = tekst;
    return route.fulfill({ json: stand });
  });
  await page.route('**/api/instellingen', async route => {
    const antwoord = await page.request.get(basis + '/api/instellingen');
    const data = await antwoord.json();
    if (route.request().method() === 'PUT') berichten = route.request().postDataJSON().ledpaneel?.berichten ?? berichten;
    data.ledpaneel.berichten = berichten;
    await route.fulfill({ json: data });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .led-kaart button').first().click();
  const led = page.locator('.g-led');
  const knop = naam => led.getByRole('button', { name: naam, exact: true });
  const melding = tekst => led.locator('.g-led-feedback').getByText(tekst);
  const namen = () => led.locator('.g-led-bericht-tekst').allInnerTexts();

  await knop('Op paneel zetten').click();
  await led.locator('#led-tekst + #led-tekst-fout').getByText('Typ eerst een bericht').waitFor();
  assert.equal(await led.locator('#led-tekst').getAttribute('aria-invalid'), 'true');
  assert.ok(await led.locator('#led-tekst').evaluate(el => document.activeElement === el), 'leeg veld krijgt de focus');

  await led.locator('#led-tekst').fill('Eten is klaar');
  await knop('Op paneel zetten').click();
  // De melding staat kort op de plek van de statusregel; daarna staat daar wat het paneel toont.
  await led.locator('.g-led-feedback', { hasText: 'Bericht staat op het paneel' }).waitFor();
  await led.getByText('Toont “Eten is klaar”').waitFor();
  assert.equal(await led.locator('#led-tekst').inputValue(), 'Eten is klaar', 'de tekst blijft staan na verzenden');
  await knop('Opslaan als bericht').click();
  await melding('Bericht opgeslagen').waitFor();
  assert.deepEqual(await namen(), ['Welkom thuis', 'Bel ging', 'Eten is klaar']);

  await knop('Opties voor Welkom thuis').click();
  await knop('Welkom thuis verwijderen').click();
  await melding('Bericht verwijderd').waitFor();
  assert.deepEqual(await namen(), ['Bel ging', 'Eten is klaar']);
  assert.ok(await knop('Ongedaan maken').evaluate(el => document.activeElement === el), 'herstel heeft de focus');
  assert.ok(await staatInBeeld(knop('Ongedaan maken')));
  // Meldingen hebben een eigen plek buiten het voorbeeld.
  const kop = await led.locator('h2').first().boundingBox();
  assert.ok((await led.locator('.g-led-feedback').boundingBox()).y >= kop.y + kop.height, 'titel blijft vrij');
  assert.ok(await staatInBeeld(led.getByRole('button', { name: /sluiten/i }).first()), 'sluiten blijft vrij');
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/test-led-weg-' + width + '.png' });
  await knop('Ongedaan maken').click();
  await melding('Bericht teruggezet').waitFor();
  assert.deepEqual(await namen(), ['Welkom thuis', 'Bel ging', 'Eten is klaar'], 'op de oude plek terug');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('ledberichten', width, 'OK');
}

/** Aan/uit op de tv: eerst "uitzetten…", daarna pas "staat uit" als de tv dat zelf meldt. */
async function tvStroom(browser) {
  const page = await open(browser, 390, 844, 'donker');
  let uit = false;
  const posts = [];
  await page.route('**/api/**', async route => {
    const verzoek = route.request();
    if (verzoek.method() === 'GET') {
      if (!/\/api\/(apparaten|media)$/.test(verzoek.url()) || !uit) return route.fallback();
      const data = await (await page.request.get(verzoek.url())).json();
      const doe = x => {
        if (Array.isArray(x)) return x.forEach(doe);
        if (!x || typeof x !== 'object') return;
        if (String(x.id).startsWith('media_player.tv_woonkamer')) {
          if ('aan' in x) x.aan = false;
          if (x.media) x.media.staat = 'uit';
        }
        Object.values(x).forEach(doe);
      };
      doe(data);
      return route.fulfill({ json: data });
    }
    posts.push(verzoek.postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .tv-tegel button').first().click();
  const tv = page.locator('.tv-scherm');
  const melding = tv.locator('.tv-scherm-melding');
  assert.equal(await melding.evaluate(el => el.offsetHeight), 0, 'een lege melding neemt geen ruimte in');
  await tv.locator('.tv-power-knop').click();
  await melding.getByText('Tv uitzetten…').waitFor();
  assert.equal(await tv.locator('.tv-power-knop').getAttribute('aria-busy'), 'true');
  await tv.locator('.tv-power-knop').click({ force: true });
  assert.equal(posts.length, 1, 'een tweede tik stuurt niet nog een opdracht');
  await page.waitForTimeout(4300);
  assert.ok(await melding.getByText('Tv uitzetten…').isVisible(), 'blijft staan zolang de tv nog aan is');
  uit = true;
  await tv.getByRole('button', { name: 'Tv aanzetten', exact: true }).waitFor();
  assert.equal(await tv.locator('.tv-power-knop').getAttribute('aria-busy'), null);
  await page.waitForFunction(() => !document.querySelector('.tv-scherm-melding').textContent);
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('tv aan/uit met terugkoppeling', 'OK');
}

/** Meldingen blijven buiten de titel en het scrollvak. */
async function meldingOnderTitel(browser) {
  await Promise.all([[844, 390], [768, 1024], [1024, 768], [1440, 900]].map(async ([w, h]) => {
    const page = await open(browser, w, h, 'donker');
    await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: { ok: true } }));
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .tv-tegel button').filter({ visible: true }).first().click();
    const tv = page.locator('.tv-scherm');
    await tv.locator('.tv-volume button').first().click();
    // Meten op het moment dat de melding er staat: hij gaat na een paar tellen vanzelf weg.
    const m = await (await page.waitForFunction(() => {
      const el = document.querySelector('.tv-scherm');
      if (!el.querySelector('.tv-scherm-melding').textContent.startsWith('Geluid')) return false;
      const r = document.createRange();
      r.selectNodeContents(el.querySelector('h2'));
      const t = r.getBoundingClientRect(), b = el.querySelector('.tv-scherm-melding').getBoundingClientRect();
      return { over: b.top < t.bottom, vrij: b.bottom <= el.querySelector(".tv-inhoud").getBoundingClientRect().top + 5 };
    })).jsonValue();
    assert.deepEqual(m, { over: false, vrij: true }, `melding onder de titel op ${w}x${h}`);
    await page.close();
    assert.deepEqual(page.fouten, []);
  }));
  console.log('korte melding laat de titel vrij', 'OK');
}

/** Sensor hernoemen: zichtbaar opslaan, annuleren en ongedaan maken. */
async function sensorNaam(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  let deel = {};
  const puts = [];
  await page.route('**/api/instellingen', async route => {
    const data = await (await page.request.get(basis + '/api/instellingen')).json();
    if (route.request().method() === 'PUT') { puts.push(route.request().postDataJSON()); deel = { ...deel, ...puts.at(-1) }; }
    await route.fulfill({ json: { ...data, ...deel } });
  });
  await page.goto(basis + '/#huis');
  await page.locator('[data-huis=apparaten]').click();
  await page.locator('#apparaten-zoek').fill('temperatuur');
  const naamKnop = page.locator('#apparaten-lijst .apparaat > .icoon-knop').filter({ visible: true }).first();
  const veld = page.locator('.naam-bewerk input');
  await naamKnop.click();
  await veld.fill('Voeler');
  for (const naam of ['Naam opslaan', 'Annuleren']) {
    const vak = await page.getByRole('button', { name: naam }).boundingBox();
    assert.ok(vak.width >= 44 && vak.height >= 44, naam + ' is groot genoeg');
  }
  // Ergens anders tikken slaat niet stil op.
  await page.locator('.pagina-kop').click({ position: { x: 2, y: 2 } });
  assert.equal(await veld.inputValue(), 'Voeler');
  assert.equal(puts.length, 0);
  await page.getByRole('button', { name: 'Annuleren' }).click();
  await veld.waitFor({ state: 'detached' });
  assert.equal(puts.length, 0, 'annuleren bewaart niets');

  await naamKnop.click();
  await veld.fill('Voeler');
  await page.getByRole('button', { name: 'Naam opslaan' }).click();
  const toast = page.locator('#toasts');
  await toast.getByText('Naam opgeslagen').waitFor();
  assert.equal(puts.length, 1);
  await page.locator('#apparaten-zoek').fill('');
  await toast.getByRole('button', { name: 'Ongedaan maken' }).click();
  await toast.getByText('Naam teruggezet').waitFor();
  assert.ok(!JSON.stringify(puts.at(-1)).includes('Voeler'), 'de oude naam staat terug');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('sensor hernoemen', width, 'OK');
}

/** Alle keuzes van het regelsfilter zijn leesbaar en een leeg filter zegt wat er leeg is. */
async function regelfilter(browser) {
  for (const w of [320, 360, 390]) {
    const page = await open(browser, w, 740, 'licht');
    await page.goto(basis + '/#huis');
    await page.locator('[data-huis=regels]').click();
    const filter = page.locator('.hb-zoek select');
    for (const naam of await filter.locator('option').allInnerTexts()) {
      await filter.selectOption({ label: naam });
      assert.equal(await filter.evaluate(el => el.selectedOptions[0].text), naam);
      assert.ok((await filter.boundingBox()).width >= 44);
    }
    await page.locator('.hb-zoek input').fill('zzz');
    await page.getByText(/gevonden met “zzz”/).waitFor();
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  console.log('regelsfilter', 'OK');
}

/** Een grotere standaardletter (200%) werkt overal door, zonder overloop of gebroken scènenamen. */
async function groteLetter(browser) {
  const page = await open(browser, 390, 844, 'licht');
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .huis-details').first().waitFor();
  const maten = () => page.evaluate(() => ['.g-tab', '[data-huis=ruimtes]', '#ruimtes .g-tegel-naam', '#ruimtes .g-tegel-staat', '#ruimtes h2', '.g-scenes .g-tegel-naam', '#ruimtes .g-tegel-vak .g-tegel-naam']
    .map(s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize)));
  const voor = await maten();
  await page.addStyleTag({ content: 'html{font-size:200%}' });
  const na = await maten();
  voor.forEach((m, i) => assert.ok(na[i] >= m * 1.9, 'letter ' + i + ' groeit mee: ' + m + ' naar ' + na[i]));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'geen overloop bij 200%');
  assert.deepEqual(await page.locator('.g-scenes .g-tegel-naam').evaluateAll(namen => namen.filter(el => {
    const bereik = new Range();
    bereik.selectNodeContents(el);
    return new Set([...bereik.getClientRects()].map(r => Math.round(r.top))).size > el.textContent.trim().split(/\s+/).length;
  }).map(el => el.textContent)), [], 'scènenamen breken niet midden in een woord');
  for (const breedte of [390, 320]) {
    await page.setViewportSize({ width: breedte, height: 844 });
    for (const rij of ['.g-segment button', '.g-tabs .g-tab']) {
      const mis = await page.locator(rij).filter({ visible: true }).evaluateAll(knoppen => {
        const vakken = knoppen.map(knop => {
          const bereik = new Range();
          bereik.selectNodeContents(knop);
          const regels = [...bereik.getClientRects()].filter(r => r.width);
          return { links: Math.min(...regels.map(r => r.left)), rechts: Math.max(...regels.map(r => r.right)), hoog: knop.scrollWidth > knop.clientWidth + 1 };
        });
        return vakken.some((v, i) => v.hoog || v.links < 0 || v.rechts > innerWidth || (i && v.links < vakken[i - 1].rechts + 2));
      });
      assert.equal(mis, false, rij + ' blijft heel en los bij 200% op ' + breedte);
    }
    assert.ok(await page.locator('#lampen-aan').evaluate(el => {
      const bereik = new Range();
      bereik.selectNodeContents(el);
      return new Set([...bereik.getClientRects()].map(r => Math.round(r.top))).size <= el.textContent.trim().split(/\s+/).length;
    }), 'de lampentelling breekt niet midden in een woord op ' + breedte);
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/test-letter200-' + breedte + '.png' });
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('grote letter', 'OK');
}

/** Meerdere fouten op de telefoon: één melding met elke naam erin; Opnieuw herhaalt alles wat mislukte. */
async function foutenStapel(browser) {
  const page = await open(browser, 390, 844, 'donker');
  const log = await nepBediening(page, { status: 502 });
  await page.goto(basis + '/#huis');
  const lampen = page.locator('#ruimtes [data-soort=lamp] .g-tegel').filter({ visible: true });
  await lampen.first().waitFor();
  assert.equal(await lampen.first().evaluate(el => document.getElementById(el.getAttribute('aria-describedby'))?.textContent.includes('dimmen')), true, 'dimmen is aangekondigd');
  for (const i of [0, 1, 2]) {
    await lampen.nth(i).click();
    await page.waitForFunction(n => document.querySelectorAll('.toast.fout').length >= n, i + 1);
  }
  const melding = page.locator('#toasts .toast.fout').filter({ visible: true });
  assert.equal(await melding.count(), 2, 'hoogstens twee losse meldingen in beeld');
  assert.match(await melding.first().innerText(), /Keuken spots reageert niet/);
  const laatste = melding.filter({ hasText: 'Bureau Vince reageert niet' });
  assert.equal(await laatste.count(), 1);
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/test-foutstapel.png' });
  const voor = log.length;
  await laatste.getByRole('button', { name: 'Opnieuw proberen' }).press('Enter');
  await laatste.waitFor();
  assert.equal(log.length - voor, 1, 'alleen die lamp opnieuw geprobeerd');
  assert.equal(log.at(-1).pad, log[2].pad);
  await laatste.getByRole('button', { name: 'Sluiten' }).click();
  assert.equal(await melding.count(), 2, 'de wachtende melding komt vrij');
  assert.match(await melding.first().innerText(), /Plafondlamp reageert niet/);
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('foutenstapel', 'OK');
}

/** In "Uitgeschakeld" blijft een net aangezette regel staan. Zet hem daarna terug. */
async function filterBlijft(browser) {
  const page = await open(browser, 390, 844, 'licht');
  await page.goto(basis + '/#huis');
  await page.locator('[data-huis=regels]').click();
  const eerste = page.locator('.hb-regel:has(.schakelaar[aria-checked=true])').first();
  await eerste.waitFor();
  const regel = page.locator('.hb-regel[data-id="' + await eerste.getAttribute('data-id') + '"]');
  const schakel = regel.locator('.schakelaar');
  await schakel.click();
  await regel.locator('.schakelaar[aria-checked=false]').waitFor();
  await page.locator('.hb-zoek select').selectOption({ label: 'Uitgeschakeld' });
  await regel.waitFor();
  await schakel.click();
  await regel.locator('.schakelaar[aria-checked=true]').waitFor();
  await page.waitForTimeout(600);
  assert.ok(await regel.isVisible(), 'net aangezette regel blijft staan');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('filter houdt regel vast', 'OK');
}

/** Na elk gesloten venster, ook na een mislukte opdracht, staat de focus weer op de knop waar je vandaan kwam. */
async function focusNaVenster(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet' } }));
  await page.goto(basis + '/#huis');
  const staatOp = (wat, uitleg) => page.waitForFunction(s => document.activeElement?.matches(s), wat)
    .catch(() => assert.fail(`${uitleg} op ${width}x${height}`));
  const dicht = async () => {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.atlasVenster);
  };
  // Een opdracht geven en wachten tot de fout binnen is.
  const probeer = async knop => {
    await knop.press('Enter');
    await page.waitForTimeout(600);
  };

  const details = page.locator('#ruimtes [data-focus="details:light.woonkamer"]');
  for (const metKruis of [false, true]) {
    await details.press('Enter');
    await probeer(page.locator('dialog[open] .huis-snel button').first());
    if (metKruis) await page.locator('#tegel-sluit').click();
    else await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.atlasVenster);
    await staatOp('[data-focus="details:light.woonkamer"]', 'lampvenster: focus terug op Details');
    await page.keyboard.press('Tab');
    await staatOp('[data-focus="light.keuken"]', 'Tab gaat door naar de volgende tegel');
  }

  await page.locator('#ruimtes .tv-tegel button').first().press('Enter');
  await probeer(page.locator('.tv-scherm [data-focus=tv-afspelen]'));
  await dicht();
  await staatOp('#ruimtes .tv-tegel button', 'tv-venster: focus terug op de tegel');

  await page.locator('#ruimtes .led-kaart button').first().press('Enter');
  await probeer(page.locator('.g-led [data-focus=led-stroom]'));
  await dicht();
  await staatOp('#ruimtes .led-kaart button', 'ledpaneel: focus terug op de tegel');

  await probeer(page.locator('#alles-uit'));
  await staatOp('#alles-uit', 'alles uit mislukt: focus terug op de knop');

  await page.locator('[data-huis=regels]').click();
  const bewerk = page.locator('#huis-regels [data-focus="bewerk:scene.filmavond"]');
  const terugBijBewerk = uitleg => staatOp('[data-focus="bewerk:scene.filmavond"]', uitleg);
  await bewerk.press('Enter');
  await page.locator('dialog[open]').waitFor();
  await dicht();
  await terugBijBewerk('editor sluiten');

  await bewerk.press('Enter');
  await page.locator('dialog[open]').getByText('Controleren', { exact: true }).press('Enter');
  await probeer(page.locator('dialog[open]').getByText('Opslaan', { exact: true }));
  await page.keyboard.press('Escape'); // Van stap 2 terug naar stap 1.
  await dicht();
  await terugBijBewerk('mislukt opslaan');

  await bewerk.press('Enter');
  await page.getByRole('button', { name: 'Regel verwijderen', exact: true }).press('Enter');
  const vraag = page.getByRole('alertdialog');
  await probeer(vraag.getByText('Verwijderen', { exact: true }));
  await page.keyboard.press('Escape');
  await vraag.waitFor({ state: 'hidden' });
  await staatOp('dialog[open] button', 'na de vraag blijft de focus in de editor');
  await dicht();
  await terugBijBewerk('mislukt verwijderen');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('focus na vensters', width, 'OK');
}

/** Na "Alle lampen uit" springt de focus naar Ongedaan maken; Tab gaat daarna verder op de pagina. */
async function tabNaAllesUit(browser) {
  const page = await open(browser, 390, 844, 'licht');
  await nepBediening(page);
  await page.goto(basis + '/#huis');
  // De knop is verborgen tot de lampen geladen zijn; press wacht daar zelf niet op.
  await page.locator('#alles-uit').waitFor();
  await page.locator('#alles-uit').press('Enter');
  await page.waitForFunction(() => document.activeElement?.textContent === 'Ongedaan maken');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('#scherm-huis')), 'Tab valt niet uit de pagina');
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('tab na alles uit', 'OK');
}

/** Storing: status op twee regels, herstelknop houdt de focus, en de oude stand blijft goed leesbaar. */
async function storingHerstel(browser, width, height, thema) {
  const page = await open(browser, width, height, thema);
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .huis-details').first().waitFor();
  let stuk = true;
  await page.route(/\/api\/(apparaten|huis\/regels)(\?|$)/, route => stuk
    ? route.fulfill({ status: 503, json: { fout: 'weg' } }) : route.fallback());
  await page.reload();
  const herstel = page.locator('#huis-herstel');
  await herstel.waitFor();
  const status = page.locator('#lampen-aan');
  assert.match(await status.textContent(), /niet bereikbaar\.\n.*Atlas blijft het proberen\./);
  if (width < 600) {
    const [boven, knop] = [await status.boundingBox(), await herstel.boundingBox()];
    assert.ok(knop.y >= boven.y + boven.height - 1, 'herstelknop staat onder de melding op ' + width);
  }
  await page.addScriptTag({ path: axe });
  assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['color-contrast'] })).violations.map(v => v.nodes.map(n => n.target.join(' ')))), [], 'contrast tijdens storing, ' + thema);
  await herstel.press('Enter');
  await page.waitForTimeout(600);
  assert.ok(await herstel.evaluate(el => document.activeElement === el), 'mislukte poging houdt de focus (Ruimtes)');

  await page.locator('[data-huis=regels]').click();
  const opnieuw = page.locator('#huis-regels .huis-storing button');
  await opnieuw.press('Enter');
  await page.waitForTimeout(600);
  assert.ok(await opnieuw.evaluate(el => document.activeElement === el), 'mislukte poging houdt de focus (Regels)');
  stuk = false;
  await opnieuw.press('Enter');
  await page.locator('#huis-regels .huis-storing').waitFor({ state: 'detached' });
  await page.waitForFunction(() => !!document.activeElement.closest('#huis-regels'));
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('storing en herstel', width, thema, 'OK');
}

/** Wat nog ontbreekt staat bovenaan de editor, in de volgorde van het formulier, en springt naar het veld. */
async function nogNodig(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  await page.goto(basis + '/#huis');
  await page.locator('[data-huis=regels]').click();
  await page.getByText('+ Automatisering', { exact: true }).click();
  const venster = page.locator('dialog[open]');
  const chips = venster.locator('.hb-nodig button');
  await chips.first().waitFor();
  assert.deepEqual(await chips.allInnerTexts(), ['Naam', 'Tijd', 'Actie']);
  assert.ok(await staatInBeeld(chips.last()), 'wat nog nodig is staat meteen in beeld op ' + width);
  await chips.filter({ hasText: 'Actie' }).press('Enter');
  const toevoegen = venster.getByRole('button', { name: '+ Actie toevoegen', exact: true });
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === '+ Actie toevoegen');
  await page.waitForTimeout(400);
  assert.ok(await staatInBeeld(toevoegen), 'de ontbrekende actie staat in beeld op ' + width);
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('nog nodig', width, 'OK');
}

/** Tv uit: aanzetten staat voorop, afspelen en volume wachten; liggend blijven de appnamen leesbaar. */
async function tvUitEnLiggend(browser, width, height) {
  const page = await open(browser, width, height, 'licht');
  let uit = true;
  await page.route(/\/api\/(apparaten|media)$/, async route => {
    if (!uit) return route.fallback();
    const data = await (await route.fetch()).json();
    const doe = x => {
      if (Array.isArray(x)) return x.forEach(doe);
      if (!x || typeof x !== 'object') return;
      if (String(x.id).startsWith('media_player.tv_woonkamer')) {
        if ('aan' in x) x.aan = false;
        if (x.media) x.media.staat = 'uit';
      }
      Object.values(x).forEach(doe);
    };
    doe(data);
    return route.fulfill({ json: data });
  });
  const openTv = async () => {
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .tv-tegel button').first().click();
    await page.locator('.tv-scherm .tv-app').first().waitFor();
  };
  await openTv();
  const tv = page.locator('.tv-scherm');
  const aanzetten = tv.getByRole('button', { name: 'Tv aanzetten', exact: true });
  assert.ok(await staatInBeeld(aanzetten), 'aanzetten staat in beeld op ' + width);
  assert.equal(await tv.locator('.hb-transport, .tv-volume, select').count(), 0, 'afspelen, volume en bron wachten tot de tv aan is');
  await tv.getByText(/verschijnen zodra de tv aan is/).waitFor();
  if (height <= 500) {
    uit = false;
    await page.reload();
    await openTv();
    await tv.locator('.tv-volume').waitFor();
    for (const app of await tv.locator('.tv-app').all()) assert.ok(await staatInBeeld(app), 'app met naam in beeld liggend');
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('tv uit', width, 'OK');
}

/** Het eerste bewaarde bericht is zonder schuiven te bedienen, ook op een klein of laag scherm. */
async function ledBerichtZicht(browser, width, height) {
  const page = await open(browser, width, height, 'licht', { hasTouch: width < 500 || height < 500, isMobile: width < 500 || height < 500 });
  await page.route('**/api/instellingen', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const data = await (await route.fetch()).json();
    data.ledpaneel.berichten = [{ id: 'a', tekst: 'Eten is klaar', kleur: '#ffffff', lopend: false }];
    return route.fulfill({ json: data });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .led-kaart button').first().click();
  const knoppen = page.locator('.g-led .g-led-bericht > button');
  await knoppen.first().waitFor();
  await page.waitForTimeout(300);
  for (const knop of await knoppen.all()) assert.ok(await staatInBeeld(knop), `bewaard bericht in beeld op ${width}x${height}`);
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('ledbericht in beeld', width, height, 'OK');
}

/** Op een breed scherm staan de scènes met z'n drieën naast elkaar en beginnen de automatiseringen in beeld. */
async function regelsBreed(browser, width, height) {
  const page = await open(browser, width, height, 'donker');
  await page.goto(basis + '/#huis');
  await page.locator('[data-huis=regels]').click();
  const scenes = page.locator('#huis-regels .hb-regel:has(.hb-start)');
  await scenes.nth(2).waitFor();
  const boven = await scenes.evaluateAll(rijen => rijen.slice(0, 3).map(r => Math.round(r.getBoundingClientRect().top)));
  assert.equal(new Set(boven).size, 1, 'drie scènes naast elkaar op ' + width);
  assert.ok(await staatInBeeld(page.locator('#huis-regels .hb-regel:has(.schakelaar)').first()), 'eerste automatisering in beeld op ' + width);
  for (const knop of await scenes.first().locator('button').all()) {
    const vak = await knop.boundingBox();
    assert.ok(vak.width >= 44 && vak.height >= 44, 'Start en Bewerken houden hun maat op ' + width);
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('regels breed', width, 'OK');
}

/**
 * Ronde 14: de pagina blijft staan waar je was. Voor en na elke lampactie (tikken, vegen, spatie, scène, 50% in het
 * venster, Alle lampen uit en een verandering van elders) meten we scrollY, en ook het laagste punt ertussen.
 */
async function scrollBlijft(browser, width, height) {
  const aanraak = width < 1024;
  const page = await open(browser, width, height, 'donker', aanraak ? { hasTouch: true, isMobile: true } : {});
  const log = await nepBediening(page);
  let extern = false;
  await page.route('**/api/apparaten', async route => {
    if (!extern || route.request().method() !== 'GET') return route.fallback();
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    for (const a of [...data.ruimtes.flatMap(r => r.apparaten), ...data.overig])
      if (a.soort === 'light' && a.id !== 'light.woonkamer') a.aan = !a.aan;
    await route.fulfill({ response: antwoord, json: data });
  });
  const cdp = aanraak ? await page.context().newCDPSession(page) : null;
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .g-tegel[data-focus="light.woonkamer"]').waitFor();
  await page.evaluate(() => {
    window.__laagste = Infinity;
    addEventListener('scroll', () => { window.__laagste = Math.min(window.__laagste, scrollY); }, { passive: true });
  });
  const fouten = [];
  /** Zet het element op 30% van de hoogte (zo ver mogelijk naar beneden gescrold), doe de actie en meet. */
  async function meet(naam, locator, actie, { naSluiten = false } = {}) {
    await locator.waitFor();
    const voor = await locator.evaluate(el => {
      const top = el.getBoundingClientRect().top + scrollY;
      scrollTo({ top: Math.max(0, top - innerHeight * 0.3), behavior: 'instant' });
      window.__laagste = scrollY;
      return Math.round(scrollY);
    });
    await actie();
    if (naSluiten) await page.evaluate(() => { window.__laagste = scrollY; });
    // Na een opdracht tekent Atlas na 0,7 s en 2,5 s opnieuw (herlaadNaBedienen); wacht beide af.
    await page.waitForTimeout(2800);
    const [na, laagste] = await page.evaluate(() => [Math.round(scrollY), Math.round(window.__laagste)]);
    const tekst = `${width}x${height} ${naam}: ${voor} → ${na} (laagste ${laagste})`;
    if (Math.abs(na - voor) > 2 || laagste < voor - 2) fouten.push(tekst);
    return voor;
  }
  const veeg = async locator => {
    const { x, y, dx } = await locator.evaluate(knop => {
      const vak = knop.getBoundingClientRect();
      const x = Math.floor(vak.x + vak.width * 0.62), y = Math.floor(vak.y + vak.height * 0.42);
      const daar = document.elementFromPoint(x, y);
      if (!knop.contains(daar)) throw new Error('Iets ligt over de tegel: ' + daar?.outerHTML.slice(0, 160));
      return { x, y, dx: Math.round(vak.width * 0.22) };
    });
    const touch = (type, px, py) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: px === undefined ? [] : [{ x: px, y: py }] });
    const antwoord = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/lamp\//.test(r.url()));
    await touch('touchStart', x, y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', x - Math.round(dx * i / 8), y);
    await touch('touchEnd');
    await antwoord;
  };
  const venster = page.locator('#tegel-venster');
  for (const tab of ['ruimtes', 'apparaten']) {
    const sectie = tab === 'ruimtes' ? '#ruimtes' : '#apparaten-lijst';
    if (tab === 'apparaten') {
      await page.locator('[data-huis=apparaten]').click();
      await page.locator('.huis-groep').first().waitFor();
      const dicht = page.locator('.huis-groep[aria-expanded=false]');
      while (await dicht.count()) await dicht.first().click();
      await page.waitForTimeout(300);
    }
    const lampen = page.locator(sectie + ' [data-soort=lamp] .g-tegel').filter({ visible: true });
    const onderste = lampen.last();
    const woonkamer = page.locator(sectie + ' .g-tegel[data-focus="light.woonkamer"]');
    await meet(tab + ' tikken', onderste, () => onderste.click());
    await meet(tab + ' spatie', onderste, async () => {
      await onderste.focus({ preventScroll: true });
      await page.keyboard.press('Space');
    });
    if (aanraak) await meet(tab + ' vegen', woonkamer, () => veeg(woonkamer));
    const meer = page.locator(sectie + ' [data-focus="details:light.woonkamer"]');
    await meet(tab + ' 50% in het venster', meer, async () => {
      await meer.click();
      await venster.locator('.huis-snel button', { hasText: '50' }).first().click();
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
      await venster.waitFor({ state: 'hidden' });
    }, { naSluiten: true });
    const scene = tab === 'ruimtes' ? page.locator('#scenes .g-tegel').first()
      : page.locator('#apparaten-lijst .g-tegel[data-focus^="scene."]').first();
    await meet(tab + ' scène', scene, () => scene.click());
    await meet(tab + ' van elders', onderste, async () => {
      extern = true;
      await page.waitForResponse(r => r.url().endsWith('/api/apparaten') && r.request().method() === 'GET', { timeout: 8000 });
      extern = false;
    });
    if (tab === 'ruimtes') {
      const knop = page.locator('#alles-uit');
      if (await knop.isVisible()) await meet('alle lampen uit', knop, () => knop.click());
      else fouten.push('Alle lampen uit staat niet in beeld');
    }
  }
  if (process.env.ATLAS_SHOTS) await page.screenshot({ path: `.preview/review-r21/scroll-${width}x${height}.png` });
  await page.close();
  assert.deepEqual(fouten, [], 'pagina sprong:\n' + fouten.join('\n'));
  assert.ok(log.length >= 6, 'er is echt bediend (nagebootst): ' + log.length);
  assert.deepEqual(page.fouten, []);
  console.log('scroll blijft', width + 'x' + height, 'OK');
}

/** Ronde 14: Apparaten open op een groot scherm, namen in de fout van Alle lampen uit, Regels tijdens een storing, focus na terug. */
async function ronde14(browser) {
  // Apparaten: op 1366 staan de ruimtes open, en wat je dichtklapt blijft dicht na herladen.
  {
    const page = await open(browser, 1366, 650, 'licht');
    await page.goto(basis + '/#huis/apparaten');
    await page.locator('.huis-groep').first().waitFor();
    assert.equal(await page.locator('.huis-groep[aria-expanded=false]').count(), 0, 'open op 1366');
    assert.ok(await page.getByRole('button', { name: /^Scènes en scripts \d+ scènes$/ }).count(), 'scènes geteld als scènes');
    const eerste = page.locator('.huis-groep').first();
    const naam = await eerste.locator(':scope > span').innerText();
    await eerste.click();
    await page.reload();
    await page.locator('.huis-groep').first().waitFor();
    assert.equal(await page.locator('.huis-groep', { hasText: naam }).getAttribute('aria-expanded'), 'false', 'dichtgeklapt blijft dicht');
    await page.close();
  }
  // Alle lampen uit met één lamp die niet reageert: de naam staat erin en Opnieuw probeert alleen die lamp.
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const page = await open(browser, w, h, 'donker');
    const log = [];
    await page.route(/\/api\/(lamp|apparaat)\//, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      log.push(new URL(route.request().url()).pathname);
      await route.fulfill(/woonkamer/.test(route.request().url()) ? { status: 502, json: { fout: 'Home Assistant reageert niet' } } : { json: { ok: true } });
    });
    await page.goto(basis + '/#huis');
    await page.locator('#alles-uit').click();
    const fout = page.locator('#toasts .toast.fout').filter({ visible: true });
    await fout.getByText(/Plafondlamp reageerde niet/).waitFor();
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: `.preview/review-r21/donker-${w}-allesuit-fout.png` });
    const voor = log.length;
    await fout.getByRole('button', { name: 'Opnieuw' }).click();
    await page.waitForTimeout(400);
    assert.ok(log.slice(voor).length >= 1 && log.slice(voor).every(p => /woonkamer/.test(p)), 'Opnieuw alleen voor de lamp die niet reageerde: ' + log.slice(voor));
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // Op de telefoon: een eerdere fout blijft zichtbaar naast de nieuwe, met één knop voor beide.
  {
    const page = await open(browser, 390, 844, 'donker');
    const log = await nepBediening(page, { status: 502 });
    await page.goto(basis + '/#huis');
    const lampen = page.locator('#ruimtes [data-soort=lamp] .g-tegel').filter({ visible: true });
    await lampen.first().click();
    await page.waitForFunction(() => document.querySelectorAll('.toast.fout').length >= 1);
    await lampen.nth(1).click();
    const fout = page.locator('#toasts .toast.fout').filter({ visible: true });
    await fout.getByText('Keuken spots reageert niet').waitFor();
    assert.equal(await fout.count(), 2);
    const voor = log.length;
    await fout.filter({ hasText: 'Plafondlamp' }).getByRole('button', { name: 'Opnieuw' }).click();
    await fout.getByText('Plafondlamp reageert niet').waitFor();
    assert.equal(log.length - voor, 1, 'alleen de gekozen actie opnieuw');
    assert.equal(log.at(-1).pad, log[0].pad);
    await page.close();
  }
  // Regels tijdens een storing: de laatst bekende lijst staat er, gedimd en niet te bedienen.
  {
    const page = await open(browser, 390, 844, 'licht');
    await page.goto(basis + '/#huis/regels');
    await page.locator('.hb-regel .schakelaar').first().waitFor();
    const regelsAdres = /\/api\/huis\/regels(\?|$)/;
    await page.route(regelsAdres, route => route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet' } }));
    await page.reload();
    await page.locator('#huis-regels .huis-storing').waitFor();
    assert.ok(await page.locator('.hb-regel').count() > 3, 'laatst bekende regels zichtbaar');
    assert.equal(await page.locator('#huis-regels .hb-regellijst').evaluate(el => el.inert), true, 'niet te bedienen');
    assert.match(await page.locator('#huis-regels .huis-storing').innerText(), /Stand van/);
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/licht-390-regels-storing.png' });
    await page.unroute(regelsAdres);
    await page.locator('#huis-regels .huis-storing button').click();
    await page.locator('#huis-regels .huis-storing').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#huis-regels .hb-regellijst').evaluate(el => el.inert), false, 'weer te bedienen');
    // Leeg zoekresultaat op 320 en de statusregel tussen knoppen en zoekveld is weg.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('#huis-regels .hb-zoek input').fill('zzxyz');
    const gat = await page.evaluate(() => Math.round(document.querySelector('#huis-regels .hb-regellijst > *').getBoundingClientRect().top - document.querySelector('#huis-regels .hb-zoek').getBoundingClientRect().bottom));
    assert.ok(gat >= 12, 'ruimte onder het zoekveld: ' + gat);
    assert.equal(await page.locator('#huis-regels > p.hb-sub[role=status]').evaluate(el => el.getBoundingClientRect().height <= 1), true, 'statusregel alleen voor de schermlezer');
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/licht-320-regels-leeg.png' });
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // Terug verlaat Huis in één keer; vooruit komt op hetzelfde tabblad uit.
  {
    const page = await open(browser, 390, 844, 'donker');
    await page.goto(basis + '/#vandaag');
    await page.locator('.g-tab[data-scherm=huis]').click();
    await page.locator('[data-huis=apparaten]').click();
    await page.locator('[data-huis=regels]').click();
    await page.locator('.hb-regel').first().waitFor();
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.hash === '#vandaag');
    await page.evaluate(() => history.forward());
    await page.waitForFunction(() => location.hash === '#huis/regels');
    await page.locator('[data-huis=regels][aria-selected=true]').waitFor();
    await page.close();
  }
  // Tv uitzetten met het toetsenbord en de muis: de focus blijft op de aan/uit-knop (ook liggend).
  for (const [w, h] of [[844, 390], [1366, 650]]) {
    const page = await open(browser, w, h, 'donker');
    // Geen opdracht bereikt het voorbeeldhuis.
    await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: { ok: true } }));
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .tv-tegel button').first().click();
    const tv = page.locator('dialog.tv-scherm[open]');
    await tv.waitFor();
    const stroom = tv.locator('.tv-power-knop');
    // Liggend met het toetsenbord, op de laptop met de muis. Daarna wacht de knop op de tv, dus één keer per pagina.
    if (w < 1000) {
      await stroom.focus();
      await page.keyboard.press('Enter');
    } else await stroom.click();
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'tv-stroom', 'focus na tv uitzetten op ' + w);
    await page.close();
  }
  console.log('ronde 14', 'OK');
}

async function ronde13(browser) {
  const page = await open(browser, 320, 640, 'licht', { hasTouch: true });
  const lamp = page.locator('#ruimtes [data-focus="light.woonkamer"]');
  const log = [];
  await page.route('**/api/apparaat/**', route => {
    log.push(route.request().postDataJSON());
    return route.fulfill({ status: log.length === 1 ? 502 : 200, json: { ok: true } });
  });
  await page.route('**/api/ledpaneel', route => route.request().method() === 'POST'
    ? route.fulfill({ json: { ok: true } }) : route.continue());
  await page.goto(basis + '/#huis');
  await lamp.click();
  const herstel = page.locator('.toast.fout').getByText('Opnieuw');
  await herstel.waitFor();
  await page.waitForTimeout(6500);
  const herhaald = page.waitForRequest(r => r.url().includes('/api/apparaat/'));
  await herstel.press('Enter');
  await herhaald;
  await page.waitForFunction(() => !document.querySelector('.toast.fout'));
  assert.equal(log.length, 2);
  assert.deepEqual(log[0], log[1]);
  await page.locator('#ruimtes .led-kaart button').first().click();
  const tekst = page.locator('#led-tekst');
  await tekst.fill('Atlas');
  await tekst.press('Escape');
  assert.equal(await tekst.inputValue(), 'Atlas');
  assert.ok(await tekst.evaluate(el => document.activeElement !== el));
  await page.locator('.led-stuur').first().click();
  await page.getByText(/Geen volledige stand ontvangen/).waitFor();
  assert.ok(await page.locator('.g-led-loop [role=switch]').isVisible());
  const kop = await page.locator('.g-led .kop').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  for (const [type, dy] of [['touchStart', 0], ['touchMove', 95], ['touchEnd', 0]])
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 130, y: kop.y + 12 + dy }] });
  await page.locator('.g-led').waitFor({ state: 'hidden' });
  const namen = await page.locator('#scenes .g-tegel-naam').allInnerTexts();
  await page.locator('[data-huis=apparaten]').click();
  await page.locator('.huis-groep').first().waitFor();
  assert.equal(await page.locator('.huis-groep[aria-expanded=true]').count(), 1, 'op een telefoon begint één ruimte open');
  await page.locator('[data-huis=regels]').click();
  const eerste = page.locator('.hb-regel .schakelaar').first();
  await eerste.waitFor();
  assert.ok(await staatInBeeld(eerste));
  assert.deepEqual(await page.locator('.hb-regel:has(.hb-start) strong').allInnerTexts(), namen);
  await page.getByText('+ Automatisering', {exact:true}).click();
  assert.equal(await page.getByText('Stap verwijderen', {exact:true}).count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  await page.locator('[data-huis=ruimtes]').click();
  for (const [width, height] of [[1024,768],[1366,650]]) {
    await page.setViewportSize({width,height});
    const kamers = await page.locator('#ruimtes').boundingBox();
    const scenes = await page.locator('#scenes').boundingBox();
    assert.ok(kamers.x >= scenes.x + scenes.width - 4 && kamers.y < 250);
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
  console.log('ronde 13 OK');
}

async function ronde15(browser) {
  const page = await open(browser, 390, 844, 'licht');
  await page.route('**/api/apparaten', async route => {
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    for (const groep of data.ruimtes) {
      for (const lamp of groep.apparaten.filter(a => a.soort === 'light' && a.lamp?.dimbaar)) {
        lamp.aan = true;
        lamp.lamp.helderheid = 7;
      }
    }
    await route.fulfill({ response: antwoord, json: data });
  });
  const log = await nepBediening(page, { status: 502 });
  await page.goto(basis + '/#huis');
  const tip = page.getByRole('button', { name: 'Dimtip sluiten' });
  await tip.waitFor();
  await tip.press('Enter');
  assert.equal(await tip.isVisible(), false);
  await page.reload();
  const lamp = page.locator('#ruimtes .g-tegel[aria-describedby="dim-uitleg"]').first();
  await lamp.waitFor();
  assert.equal(await tip.isVisible(), false);
  const naDimmen = await lamp.evaluate(tegel => {
    tegel.focus();
    tegel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    const tekst = tegel.innerText;
    tegel.click();
    return tekst;
  });
  assert.match(naDimmen, /Uit/);
  await page.locator('.toast.fout').waitFor();
  assert.deepEqual(log.map(actie => actie.body), [{ aan: true }], 'spatie keert de getoonde stand bij nul om');
  const fout = page.locator('.toast.fout');
  const voor = await fout.boundingBox();
  await page.waitForTimeout(9400);
  assert.match(await fout.innerText(), /Plafondlamp reageert niet/);
  assert.deepEqual(await fout.boundingBox(), voor);
  assert.ok(await staatInBeeld(fout.getByRole('button', { name: 'Opnieuw' })));
  await page.close();
  assert.deepEqual(page.fouten, []);

  // Dimmen telt als gezien: de tip blijft staan tot je van tab wisselt, daarna komt hij niet meer terug.
  const veeg = await open(browser, 390, 844, 'donker', { hasTouch: true });
  await nepBediening(veeg);
  await veeg.goto(basis + '/#huis');
  const tegel = veeg.locator('#ruimtes .g-tegel[aria-describedby="dim-uitleg"]').first();
  await tegel.waitFor();
  assert.equal(await veeg.locator('#huis-ruimtes, #pagina-apparaten, #huis-regels').evaluateAll(p => p.filter(el => el.hasAttribute('tabindex')).length), 0, 'panelen zijn geen extra tabstop');
  assert.equal(await tegel.getAttribute('title'), null, 'geen dubbele naam bij een naam die past');
  const veegTip = veeg.locator('#huis-ruimtes .huis-dimtip');
  assert.ok(await veegTip.isVisible());
  const vak = await tegel.boundingBox();
  await veeg.mouse.move(vak.x + 30, vak.y + 80);
  await veeg.mouse.down();
  await veeg.mouse.move(vak.x + 80, vak.y + 80, { steps: 4 });
  await veeg.mouse.up();
  assert.ok(await veegTip.isVisible(), 'niets verspringt onder je vinger');
  await veeg.locator('[data-huis=apparaten]').click();
  assert.equal(await veeg.locator('#pagina-apparaten .huis-dimtip').isVisible(), false);
  const rand = sel => veeg.locator(sel).evaluate(el => getComputedStyle(el).borderTopColor);
  const randen = [await rand('#apparaten-zoek'), await rand('#pagina-apparaten .huis-kamer')];
  await veeg.locator('[data-huis=regels]').click();
  await veeg.locator('#huis-regels .hb-zoek input').waitFor();
  randen.push(await rand('#huis-regels .hb-zoek input'));
  assert.equal(new Set(randen).size, 1, 'zoekvelden hebben dezelfde rand: ' + randen);
  await veeg.locator('[data-huis=ruimtes]').click();
  assert.equal(await veegTip.isVisible(), false);
  await veeg.close();
  assert.deepEqual(veeg.fouten, []);

  // Een regel onderin het scherm blijft zichtbaar als de bevestiging verschijnt, met het label Uit.
  const regels = await open(browser, 320, 640, 'licht', { hasTouch: true, isMobile: true });
  await regels.route('**/api/huis/regels/*/actief', route => route.fulfill({ json: { ok: true } }));
  await regels.goto(basis + '/#huis');
  await regels.locator('[data-huis=regels]').click();
  const aanRij = regels.locator('#huis-regels .hb-regel:has(.schakelaar[aria-checked=true])').first();
  await aanRij.waitFor();
  const rij = regels.locator(`#huis-regels .hb-regel[data-id="${await aanRij.getAttribute('data-id')}"]`);
  const schakel = rij.locator('.schakelaar');
  await schakel.evaluate(el => scrollBy(0, el.getBoundingClientRect().bottom - (innerHeight - 90)));
  const rijHoogte = (await rij.boundingBox()).height;
  await schakel.click();
  await regels.locator('.g-toast').getByText(/uitgezet$/).waitFor();
  await regels.waitForTimeout(300);
  assert.ok(await staatInBeeld(schakel), 'de melding valt niet over de omgezette schakelaar');
  assert.equal((await rij.boundingBox()).height, rijHoogte, 'Uit verschuift geen regels');
  const uit = rij.getByText('Uit', { exact: true });
  assert.ok(await uit.isVisible());
  assert.ok((await uit.boundingBox()).width < 60, 'het label Uit blijft klein, ook na een lange naam');
  await regels.close();
  assert.deepEqual(regels.fouten, []);

  // Liggend op de telefoon staan de ledknoppen helemaal in beeld, zonder over het formulier te hangen.
  const led = await open(browser, 844, 390, 'donker', { hasTouch: true, isMobile: true });
  await led.goto(basis + '/#huis');
  await led.locator('#ruimtes .led-kaart button').first().click();
  const opPaneel = led.getByRole('button', { name: 'Op paneel zetten', exact: true });
  await opPaneel.waitFor();
  await led.waitForTimeout(300);
  assert.ok(await staatInBeeld(opPaneel), 'Op paneel zetten in beeld op 844x390');
  await led.close();
  console.log('ronde 15 OK');
}

/** De proeven van ronde 12, na elkaar zodat ze de andere niet verdringen. */
async function ronde16(browser) {
  for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1366, 650]]) {
    const page = await open(browser, width, height, 'licht', { hasTouch: true, isMobile: true });
    const foto = async naam => {
      if (process.env.ATLAS_SHOTS) await page.screenshot({path: `.preview/review-r21/r16-${width}-${naam}.png`});
    };
    await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback()
      : route.fulfill({ status: 502, json: { fout: 'Geen verbinding' } }));
    await page.goto(basis + '/#huis');
    const lampen = page.locator('#ruimtes [data-soort=lamp] .g-tegel').filter({ visible: true });
    await lampen.first().waitFor();
    if (height === 390) {
      assert.ok(await staatInBeeld(lampen.first()), 'eerste lamp liggend zichtbaar');
      assert.ok(!await page.locator('#huis-ruimtes .huis-dimtip').isVisible());
    }
    await foto('ruimtes');
    if (width < 400) {
      const fouten = page.locator('.toast.fout:visible');
      const plafond = fouten.filter({ hasText: 'Plafondlamp' });
      const keuken = fouten.filter({ hasText: 'Keuken spots' });
      await lampen.first().tap();
      await plafond.waitFor();
      const vlak = await plafond.boundingBox();
      await lampen.nth(1).tap();
      await keuken.waitFor();
      const tweede = await keuken.boundingBox();
      assert.ok(Math.abs((vlak.y + vlak.height) - (tweede.y + tweede.height)) <= 1, 'laatste fout blijft onderaan');
      assert.ok(tweede.height <= 120 && tweede.y + tweede.height <= (await page.locator('.g-tabs').boundingBox()).y, 'fout boven de tabs: ' + tweede.height);
      assert.ok(await staatInBeeld(keuken.getByRole('button', { name: 'Opnieuw' })));
      assert.ok(await staatInBeeld(keuken.getByRole('button', { name: 'Sluiten' })));
      await foto('fouten');
      await keuken.getByRole('button', { name: 'Sluiten' }).press('Enter');
      assert.equal(await fouten.count(), 1, 'sluiten ruimt alleen de gekozen fout op');
      assert.ok(await plafond.isVisible());
      await plafond.getByRole('button', { name: 'Sluiten' }).press('Enter');
      assert.equal(await fouten.count(), 0);
    }
    for (const [naam, open, selector] of [
      ['lamp', '.huis-details', '.huis-snel button'],
      ['tv', '.tv-tegel button', '[data-focus=tv-afspelen]'],
      ['led', '.led-kaart button', '[data-focus=led-stroom]'],
    ]) {
      await page.locator('#ruimtes ' + open).first().click();
      const dialoog = page.locator('dialog[open]');
      const actie = dialoog.locator(selector).first();
      await actie.waitFor();
      if (naam === 'lamp') assert.ok(await staatInBeeld(dialoog.locator('.huis-snel button').last()));
      if (naam === 'tv') {
        const kaart = await dialoog.locator('.tv-volume').boundingBox();
        const plus = await dialoog.locator('.tv-volume button').last().boundingBox();
        assert.ok(kaart.y + kaart.height - plus.y - plus.height >= 8);
        if (height === 390) assert.ok((await dialoog.getByRole('slider').boundingBox()).width >= 170);
        assert.ok(await staatInBeeld(dialoog.locator('.hb-hervat')));
      }
      if (naam === 'led') assert.ok(await staatInBeeld(dialoog.locator('[data-focus=led-verzend]')));
      const plek = await actie.boundingBox();
      await actie.click();
      const fout = dialoog.locator('[role=alert].g-venster-fout');
      await fout.waitFor();
      assert.deepEqual(await actie.boundingBox(), plek, naam + ' blijft staan');
      assert.ok(await staatInBeeld(fout.getByRole('button', {name:'Opnieuw'})));
      await foto(naam + '-fout');
      await fout.getByRole('button', { name: 'Sluiten' }).click();
      await fout.waitFor({state:'detached'});
      if (height === 390 && naam === 'led') {
        for (const [tab, knop] of [['Score', 'Op nul'], ['Live', 'Vernieuwen']]) {
          await dialoog.getByRole('button', { name: tab, exact: true }).click();
          assert.ok(await staatInBeeld(dialoog.getByRole('button', { name: knop, exact: true })));
          await foto('led-' + tab);
        }
      }
      if (height === 390 && naam === 'tv') {
        await dialoog.locator('.tv-afstand-knop').click();
        const afstand = page.locator('#tv-dialog');
        await afstand.locator('.tv-afstand').waitFor();
        assert.ok(await staatInBeeld(afstand.locator('[data-toets=DPAD_DOWN]')));
        assert.ok(await staatInBeeld(afstand.locator('.tv-snelkoppelingen summary')));
        await foto('afstand');
        await page.keyboard.press('Escape');
        await afstand.waitFor({state:'hidden'});
      }
      await page.keyboard.press('Escape');
      await dialoog.waitFor({state:'hidden'});
    }
    await page.locator('[data-huis=regels]').click();
    await page.getByText('+ Automatisering', {exact:true}).click();
    await page.getByRole('button', {name:'Controleren'}).click();
    await page.locator('dialog[open] .hb-veldfout').first().waitFor();
    await foto('editorfout');
    if (height === 390) {
      const veld = page.locator('dialog[open] input[type=time]');
      assert.ok(await staatInBeeld(veld), 'tijd invoeren blijft zichtbaar bij validatie');
      assert.ok((await veld.boundingBox()).y + (await veld.boundingBox()).height <= (await page.locator('dialog[open] footer').boundingBox()).y);
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.atlasVenster);
    if (width === 390) {
      await page.locator('#huis-regels .hb-uitleg').first().filter({hasText:'→'}).waitFor();
      const y = await page.evaluate(() => { scrollTo(0, 170); return scrollY; });
      assert.ok(y > 0);
      // Een echte tik. Locator.click scrolt zelfs een zichtbare sticky tab eerst naar zijn oorspronkelijke plaats.
      const tikTab = async tab => {
        const vak = await page.locator('[data-huis=' + tab + ']').boundingBox();
        await page.touchscreen.tap(vak.x + vak.width / 2, vak.y + vak.height / 2);
        await page.locator('[data-huis=' + tab + '][aria-selected=true]').waitFor();
      };
      await tikTab('ruimtes');
      await page.evaluate(() => scrollTo(0, 260));
      await tikTab('regels');
      assert.equal(await page.evaluate(() => scrollY), y, 'leespositie per tab');
      await tikTab('ruimtes');
      assert.equal(await page.evaluate(() => scrollY), 260, 'leespositie van de tegelkolommen');
      await tikTab('regels');
      await page.locator('.g-tab[data-scherm=media]').click();
      await page.locator('.g-tab[data-scherm=huis]').click();
      assert.equal(await page.evaluate(() => scrollY), y, 'leespositie na Media');
      await page.locator('.g-tab[data-scherm=huis]').click();
      assert.equal(await page.evaluate(() => scrollY), 0);
      await page.route('**/api/apparaten', route => route.fulfill({status:503}));
      await page.reload();
      await page.locator('#huis-regels .huis-storing').waitFor();
      await page.locator('#huis-regels .hb-regellijst[inert]').waitFor();
      await foto('storing');
    }
    await page.close();
    assert.deepEqual(page.fouten, []);
    console.log('ronde 16', width, 'OK');
  }
}

/** Ronde 17: storing op Apparaten, ledpaneel, liggende telefoon, vensters, tegels en brede schermen. */
async function ronde17(browser) {
  // Storing zonder gegevens: geen zoekveld met een lege ruimtekiezer.
  {
    const page = await open(browser, 390, 844, 'licht');
    await page.route('**/api/apparaten', route => route.fulfill({ status: 503 }));
    await page.goto(basis + '/#huis/apparaten');
    await page.locator('#pagina-apparaten .huis-storing').waitFor();
    assert.ok(!await page.locator('#pagina-apparaten .pagina-kop').isVisible(), 'geen filters zonder gegevens');
    await page.close();
  }
  // Een lege zoekuitslag noemt wat je typte.
  {
    const page = await open(browser, 390, 844, 'donker');
    await page.goto(basis + '/#huis/apparaten');
    await page.locator('.huis-groep').first().waitFor();
    await page.locator('#apparaten-zoek').fill('xyzbestaatniet');
    await page.getByText('Geen apparaten gevonden voor “xyzbestaatniet”.', { exact: true }).waitFor();
    await page.close();
  }
  // Telefoon staand: lamp van onderaf, het ledpaneel zegt wat er gebeurde en de tv die aan staat valt op.
  for (const [thema, blauw] of [['donker', 'rgb(36, 54, 80)'], ['licht', 'rgb(213, 233, 255)']]) {
    const page = await open(browser, 390, 844, thema, { hasTouch: true, isMobile: true });
    // Een nagebootst paneel: aan bij het openen, uit na de opdracht.
    const stand = { bron: 'voorbeeld', bereikbaar: true, modus: 'tekst', tekst: 'ATLAS', brug: true, fout: null, kan: { voetbal: true, darts: true, score: true } };
    await page.route('**/api/ledpaneel', route => route.fulfill({ json: { ...stand, aan: route.request().method() !== 'POST' } }));
    await page.goto(basis + '/#huis');
    const tv = page.locator('#ruimtes [data-soort=tv][data-aan=true] .g-tegel').first();
    await tv.waitFor();
    assert.equal(await tv.evaluate(el => getComputedStyle(el).backgroundColor), blauw, 'tv aan, ' + thema);
    await page.locator('#ruimtes .huis-details').first().click();
    const venster = page.locator('#tegel-venster');
    await venster.waitFor();
    const vak = await venster.boundingBox();
    assert.ok(Math.abs(vak.y + vak.height - 844) <= 1 && vak.y > 100, 'lampvenster staat onderaan: ' + JSON.stringify(vak));
    await page.keyboard.press('Escape');
    await venster.waitFor({ state: 'hidden' });
    await page.locator('#ruimtes .led-kaart button').first().click();
    const led = page.locator('dialog.g-led');
    const tempo = led.locator('.g-led-tempo input');
    assert.ok(await tempo.isDisabled(), 'snelheid doet niet mee zonder lopende tekst');
    await led.locator('#led-tekst').fill('Een langere tekst');
    assert.ok(await tempo.isEnabled(), 'snelheid doet mee bij lopende tekst');
    await led.locator('[data-focus=led-stroom]').click();
    await led.getByText('Paneel staat uit', { exact: true }).waitFor();
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // Liggend: na scrollen staan de tabbladen van Huis nog bovenaan.
  {
    const page = await open(browser, 844, 390, 'donker', { hasTouch: true, isMobile: true });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const tabs = await page.locator('#scherm-huis .g-segment').boundingBox();
    assert.ok(tabs.y >= 0 && tabs.y < 10, 'tabbladen blijven bovenaan: ' + tabs.y);
    assert.ok(await staatInBeeld(page.locator('[data-huis=regels]')));
    await page.close();
  }
  // Smal: de apps in de afstandsbediening hebben een pictogram en hun naam past op één regel.
  for (const width of [320, 390]) {
    const page = await open(browser, width, 640, 'donker', { hasTouch: true, isMobile: true });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .tv-tegel button').first().click();
    await page.locator('dialog[open] .tv-afstand-knop').click();
    const apps = page.locator('#tv-dialog .tv-snelkoppelingen .tv-app');
    await apps.first().waitFor();
    assert.equal(await apps.locator('.tv-app-icoon').count(), await apps.count());
    const regels = await apps.evaluateAll(els => els.map(el => {
      const bereik = document.createRange();
      bereik.selectNodeContents(el.lastElementChild);
      return [el.lastElementChild.textContent, bereik.getClientRects().length];
    }));
    assert.deepEqual(regels.filter(([, aantal]) => aantal !== 1), [], 'appnamen op één regel, ' + width);
    const stroom = page.locator('#tv-dialog .tv-toets[data-toets="POWER"]');
    assert.equal(await stroom.evaluate(el => {
      const bereik = document.createRange();
      bereik.selectNodeContents([...el.childNodes].find(n => n.textContent.includes('Aan / uit')));
      return new Set([...bereik.getClientRects()].map(r => Math.round(r.top))).size;
    }), 1, '"Aan / uit" op één regel, ' + width);
    await page.close();
  }
  // Breed: een kaart is zo breed als zijn tegels en "Zonder ruimte" staat open. Laag en breed: alle kamers in beeld.
  {
    const page = await open(browser, 1920, 1080, 'licht');
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    const kaarten = await page.locator('#ruimtes > .g-ruimte').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    const alle = await page.locator('#ruimtes > :is(.g-ruimte, .g-overig)').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
    assert.ok(alle.filter(y => y === alle[0]).length >= 3, 'meer korte kaarten passen naast elkaar: ' + alle);
    assert.ok(kaarten[0].width > kaarten[1].width * 1.6, 'twee tegels breder dan één');
    assert.ok(await page.getByRole('region', { name: 'Zonder ruimte', exact: true }).locator('.g-tegel').first().isVisible(), 'zonder ruimte meteen beschikbaar');
    assert.ok(await page.locator('#ruimtes > [data-breedte="1"] .g-sectie-kop .g-klein').evaluateAll(els => els.every(el => getComputedStyle(el).display !== 'none')),
      'ook een smalle kaart toont zijn stand');
    await page.setViewportSize({ width: 1366, height: 650 });
    for (const kaart of await page.locator('#ruimtes > .g-ruimte').all()) {
      const vak = await kaart.boundingBox();
      assert.ok(vak.y + vak.height <= 650, 'kamer in beeld op 1366x650');
    }
    await page.close();
  }
  // Regels: de uitleg net onder de vouw staat er al voordat je erheen scrolt.
  {
    const page = await open(browser, 320, 640, 'donker', { hasTouch: true, isMobile: true });
    await page.goto(basis + '/#huis/regels');
    await page.locator('#huis-regels .hb-regel').first().waitFor();
    const straks = () => page.locator('#huis-regels .hb-uitleg').evaluateAll(els => els
      .map(el => ({ y: el.getBoundingClientRect().top, hoog: el.getBoundingClientRect().height, tekst: el.textContent }))
      .filter(el => el.hoog && el.y > innerHeight && el.y < innerHeight * 1.8));
    assert.ok((await straks()).length, 'er staan regels net onder de vouw');
    await page.waitForFunction(() => [...document.querySelectorAll('#huis-regels .hb-uitleg')]
      .filter(el => el.getBoundingClientRect().height && el.getBoundingClientRect().top < innerHeight * 1.8)
      .every(el => el.textContent !== 'Details laden…'), null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => scrollY), 0, 'zonder te scrollen');
    await page.close();
  }
  // Ruimtekop op een smal scherm: aantal en stand samen op één regel.
  for (const width of [320, 390]) {
    const page = await open(browser, width, 640, 'licht', { hasTouch: true, isMobile: true });
    await page.goto(basis + '/#huis/apparaten');
    const kop = page.locator('.huis-groep small').filter({ has: page.locator('.huis-stand-kort') }).first();
    await kop.waitFor();
    assert.ok(await kop.locator('.huis-scheiding').isVisible(), 'punt op ' + width);
    assert.ok((await kop.boundingBox()).height < 30, 'één regel op ' + width);
    assert.match(await kop.textContent(), /^\d+ apparat(en)?\s·\s.+/);
    await page.close();
  }
  console.log('ronde 17', 'OK');
}

/** Ronde 18: het ledvenster met lange teksten en een volle lijst. Alles blijft in beeld, ook de focus. */
async function ledLang(browser, width, height) {
  const zin = 'Het eten staat over tien minuten op tafel, kom allemaal naar beneden en neem mee!'.slice(0, 80);
  const vast = 'W'.repeat(80);
  let berichten = Array.from({ length: 12 }, (_, i) => ({ id: 'b' + i, tekst: i % 2 ? vast.slice(i) : zin.slice(i), kleur: '#ffc98a', lopend: false, snelheid: 20 }));
  const page = await open(browser, width, height, width % 20 ? 'licht' : 'donker', width < 900 ? { hasTouch: true, isMobile: true } : {});
  await page.route('**/api/instellingen', async route => {
    const data = await (await page.request.get(basis + '/api/instellingen')).json();
    if (route.request().method() === 'PUT') berichten = route.request().postDataJSON().ledpaneel?.berichten ?? berichten;
    data.ledpaneel.berichten = berichten;
    await route.fulfill({ json: data });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .led-kaart button').first().click();
  const led = page.locator('dialog.g-led');
  const veld = led.locator('#led-tekst');
  const past = async wat => assert.deepEqual(await led.evaluate(el => {
    const inhoud = el.querySelector('.g-led-inhoud'), vak = inhoud.getBoundingClientRect(), uit = [];
    if (inhoud.scrollWidth > inhoud.clientWidth + 1) uit.push('inhoud ' + inhoud.scrollWidth + ' > ' + inhoud.clientWidth);
    for (const e of el.querySelectorAll('button, input, .g-led-bericht-tekst')) {
      const b = e.getBoundingClientRect();
      if (b.width && (b.left < -1 || b.right > innerWidth + 1 || (inhoud.contains(e) && b.right > vak.right + 1))) uit.push(e.ariaLabel || e.textContent || e.id);
    }
    return uit;
  }), [], `${wat} past op ${width}x${height}`);
  await veld.fill(vast);
  await past('lange tekst');
  assert.ok((await veld.boundingBox()).height < 70, 'tekstveld rekt niet mee');
  await led.getByRole('button', { name: 'Opslaan als bericht', exact: true }).click();
  await led.locator('.g-led-feedback', { hasText: 'Bericht opgeslagen' }).waitFor();
  await past('na bewaren');
  await led.getByRole('button', { name: /^Opties voor/ }).nth(1).click();
  await past('opties');
  for (const naam of [/bewerken$/, /verwijderen$/]) assert.ok(await staatInBeeld(led.getByRole('button', { name: naam }).first()), 'optie in beeld ' + naam);
  // Met Tab door het hele venster: wat de focus heeft, staat in beeld.
  await led.getByRole('button', { name: 'Paneel uitzetten', exact: true }).focus();
  let gezien = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const plek = await led.evaluate(el => {
      const e = document.activeElement;
      if (!el.contains(e) || e === el) return null;
      const b = e.getBoundingClientRect();
      return { naam: e.ariaLabel || e.textContent || e.id, goed: b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1 };
    });
    if (!plek) break;
    assert.ok(plek.goed, `focus in beeld op ${width}: ${plek.naam}`);
    gezien++;
  }
  assert.ok(gezien > 30, 'Tab komt langs alle berichten: ' + gezien);
  for (const tab of ['Score', 'Live']) {
    const knop = led.getByText(tab, { exact: true }).first();
    await knop.click();
    assert.ok(await staatInBeeld(knop), tab + ' in beeld');
    await past(tab);
  }
  await page.close();
  assert.deepEqual(page.fouten, []);
}

/** Ronde 18: een bewaard bericht houdt zijn snelheid; de schakelaar zegt wat er verstuurd wordt. */
async function ledSnelheid(browser) {
  let berichten = [{ id: 'oud', tekst: 'Bericht van vroeger', kleur: '#ffffff', lopend: false }];
  const opdrachten = [];
  const page = await open(browser, 390, 844, 'donker', { hasTouch: true, isMobile: true });
  const stand = await (await page.request.get(basis + '/api/ledpaneel')).json();
  await page.route('**/api/ledpaneel', route => {
    if (route.request().method() === 'POST') opdrachten.push(route.request().postDataJSON());
    return route.fulfill({ json: stand });
  });
  await page.route('**/api/instellingen', async route => {
    const data = await (await page.request.get(basis + '/api/instellingen')).json();
    if (route.request().method() === 'PUT') berichten = route.request().postDataJSON().ledpaneel?.berichten ?? berichten;
    data.ledpaneel.berichten = berichten;
    await route.fulfill({ json: data });
  });
  await page.goto(basis + '/#huis');
  await page.locator('#ruimtes .led-kaart button').first().click();
  const led = page.locator('dialog.g-led');
  const tempo = led.locator('.g-led-tempo input');
  const tekst = 'Eten is over tien minuten klaar';
  const stuur = async naam => {
    const vorig = opdrachten.length;
    await led.getByRole('button', { name: naam, exact: true }).click();
    for (let i = 0; i < 100 && opdrachten.length === vorig; i++) await page.waitForTimeout(20);
    assert.equal(opdrachten.length, vorig + 1, naam + ' stuurt één opdracht');
    await page.waitForFunction(() => !document.querySelector('dialog.g-led .led-stuur:disabled'));
    return opdrachten.at(-1);
  };
  await led.locator('#led-tekst').fill(tekst);
  await tempo.fill('25');
  const loopt = await led.locator('.g-led-loop [role=switch]').getAttribute('aria-checked');
  const los = await stuur('Op paneel zetten');
  assert.equal(los.snelheid, 25);
  assert.equal(String(los.lopend), loopt, 'schakelaar en opdracht zeggen hetzelfde');
  await led.getByRole('button', { name: 'Opslaan als bericht', exact: true }).click();
  await led.locator('.g-led-feedback', { hasText: 'Bericht opgeslagen' }).waitFor();
  assert.equal(berichten.at(-1).snelheid, 25, 'snelheid gaat mee naar de server');
  assert.deepEqual(await stuur(tekst + ' op paneel zetten'), los, 'bewaard bericht geeft dezelfde opdracht');
  assert.equal((await stuur('Bericht van vroeger op paneel zetten')).snelheid, 60, 'oud bericht op standaardsnelheid');
  await tempo.fill('90');
  await led.getByRole('button', { name: 'Opties voor ' + tekst, exact: true }).click();
  await led.getByRole('button', { name: tekst + ' bewerken', exact: true }).click();
  assert.equal(await tempo.inputValue(), '25', 'bewerken zet de bewaarde snelheid terug');
  assert.equal(await led.locator('#led-tekst').inputValue(), tekst);
  await page.close();
  assert.deepEqual(page.fouten, []);
}

/** Ronde 18: Apparaten opent met één ruimte, kaarten zijn zo breed als hun tegels en een fout is overal leesbaar. */
async function ronde18(browser) {
  for (const [width, height] of [[320, 640], [360, 640], [390, 844]]) {
    const page = await open(browser, width, height, 'licht', { hasTouch: true, isMobile: true });
    await page.goto(basis + '/#huis/apparaten');
    const groepen = page.locator('#apparaten-lijst .huis-groep');
    await groepen.first().waitFor();
    const open_ = page.locator('#apparaten-lijst .huis-groep[aria-expanded=true]');
    assert.equal(await open_.count(), 1, 'één ruimte open op ' + width);
    assert.ok(await staatInBeeld(page.locator('#apparaten-lijst .g-tegel').filter({ visible: true }).first()), 'meteen een apparaat in beeld op ' + width);
    // Eigen keuze wint, ook na een ander tabblad.
    await groepen.nth(0).click();
    await groepen.nth(1).click();
    const keuze = await groepen.evaluateAll(els => els.map(el => el.getAttribute('aria-expanded')));
    assert.deepEqual(keuze.slice(0, 2), ['false', 'true']);
    await page.locator('[data-huis=regels]').click();
    await page.locator('.hb-regel').first().waitFor();
    await page.locator('[data-huis=apparaten]').click();
    await groepen.first().waitFor();
    assert.deepEqual(await groepen.evaluateAll(els => els.map(el => el.getAttribute('aria-expanded'))), keuze, 'keuze onthouden');
    // Foutmelding op de pagina en in een venster: "Opnieuw proberen" op hooguit twee regels, naast de tekst.
    await page.route(/api\/(lamp|apparaat|ledpaneel)/, route => route.request().method() === 'POST'
      ? route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet' } }) : route.fallback());
    await page.locator('[data-huis=ruimtes]').click();
    await page.locator('#ruimtes [data-soort=lamp] .g-tegel').filter({ visible: true }).first().click();
    const leesbaar = async (vak, hoogte) => {
      const knop = vak.getByRole('button', { name: 'Opnieuw proberen', exact: true });
      await knop.waitFor();
      // Alleen de zichtbare tekst telt: in een venster is " proberen" op een smal scherm verborgen.
      const regels = await knop.evaluate(el => new Set([...el.childNodes]
        .filter(deel => deel.nodeType === 3 || deel.getBoundingClientRect().width > 1)
        .flatMap(deel => {
          const bereik = document.createRange();
          bereik.selectNodeContents(deel);
          return [...bereik.getClientRects()].map(r => Math.round(r.top));
        })).size);
      assert.ok(regels <= 2, `knop op ${regels} regels op ${width}`);
      const maat = await knop.boundingBox();
      assert.ok(maat.width >= 70 && maat.height >= 44, 'knop is goed te raken: ' + JSON.stringify(maat));
      assert.ok(await staatInBeeld(knop));
      assert.ok(await staatInBeeld(vak.getByRole('button', { name: 'Sluiten', exact: true })));
      assert.ok((await vak.boundingBox()).height <= hoogte, 'melding blijft laag op ' + width);
    };
    const toast = page.locator('.toast.fout:visible');
    await leesbaar(toast, 120);
    await toast.getByRole('button', { name: 'Sluiten', exact: true }).click();
    await page.locator('#ruimtes .led-kaart button').first().click();
    await page.locator('[data-focus=led-stroom]').click();
    await leesbaar(page.locator('dialog.g-led .g-venster-fout'), 72);
    await page.keyboard.press('Escape');
    await page.locator('dialog.g-led').waitFor({ state: 'hidden' });
    // Verwijderen lukt niet: eerst wat er misging, en de knoppen blijven op hun plek.
    await page.route('**/api/huis/regels/*?versie=*', route => route.request().method() === 'DELETE'
      ? route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet.' } }) : route.fallback());
    await page.locator('[data-huis=regels]').click();
    await page.locator('.hb-regel').first().getByRole('button', { name: / bewerken$/ }).click();
    await page.locator('dialog[open] .hb-verwijder').click();
    const vraag = page.getByRole('alertdialog');
    const weg = vraag.getByRole('button', { name: 'Verwijderen', exact: true });
    const voor = await weg.boundingBox();
    await weg.click();
    await leesbaar(vraag.locator('.g-venster-fout'), 130);
    assert.match(await vraag.locator('.g-venster-fout').innerText(), /^(Scène|Regel) niet verwijderd\./);
    assert.ok(Math.abs((await weg.boundingBox()).y - voor.y) < 0.1, 'Verwijderen blijft staan op ' + width);
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  for (const [width, height] of [[768, 1024], [1024, 768], [1366, 650], [1920, 1080]]) {
    const page = await open(browser, width, height, 'donker');
    await page.goto(basis + '/#huis/apparaten');
    await page.locator('#apparaten-lijst .g-tegel').first().waitFor();
    const kaarten = await page.locator('#apparaten-lijst > .ruimte-kaart').evaluateAll(els => els.map(el => {
      const regel = e => { const b = document.createRange(); b.selectNodeContents(e); return new Set([...b.getClientRects()].map(r => Math.round(r.bottom / 4))).size; };
      const tegels = [...el.querySelectorAll('.g-tegel')].map(t => t.getBoundingClientRect()).filter(b => b.width);
      const vak = el.getBoundingClientRect();
      return { breedte: el.dataset.breedte, alleen: el.hasAttribute('data-alleen') && getComputedStyle(el).gridColumnEnd === '-1', vak: Math.round(vak.width), leeg: Math.round(vak.right - Math.max(...tegels.map(t => t.right))),
        telling: regel(el.querySelector('.huis-groep small')), namen: [...el.querySelectorAll('.huis-rij-naam')].map(regel) };
    }));
    for (const maat of ['1', '2', '3']) {
      const gelijk = kaarten.filter(k => k.breedte === maat && !k.alleen).map(k => k.vak);
      assert.ok(gelijk.length && Math.max(...gelijk) - Math.min(...gelijk) <= 1, `kaarten met maat ${maat} even breed op ${width}: ${gelijk}`);
    }
    for (const kaart of kaarten) {
      // Een kaart alleen op de laatste rij loopt sinds ronde 22 door tot de rand; zijn tegel staat onder die erboven.
      assert.ok(kaart.alleen || kaart.leeg < 40, `geen lege tegelplek op ${width}: ${JSON.stringify(kaart)}`);
      assert.equal(kaart.telling, 1, `aantal en stand op één regel op ${width}`);
      assert.ok(kaart.namen.every(n => n === 1), `sensornaam op één regel op ${width}`);
    }
    await page.locator('[data-huis=ruimtes]').click();
    const overig = page.locator('#ruimtes .g-ruimte[aria-label="Zonder ruimte"]');
    if (width === 1920) {
      const vakken = await overig.evaluate(el => [el.getBoundingClientRect().width, el.parentElement.getBoundingClientRect().width]);
      assert.ok(vakken[0] < vakken[1] / 2, 'zonder ruimte zo breed als zijn tegel');
    }
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  console.log('ronde 18', 'OK');
}

async function ronde19(browser) {
  const page = await open(browser, 390, 844, 'licht', { serviceWorkers: 'block' });
  let verder;
  const vrij = new Promise(klaar => verder = klaar);
  await page.route('**/assets/index-*.js', async route => { await vrij; await route.continue(); });
  // Het moment waarop de eerste echte tegel er staat; de bediening mag pas daarna komen.
  await page.addInitScript(() => new MutationObserver((_, waarnemer) => {
    if (!document.querySelector('#ruimtes .g-tegel')) return;
    window.__tegels = performance.now();
    waarnemer.disconnect();
  }).observe(document, { childList: true, subtree: true }));
  await page.goto(basis + '/#huis', { waitUntil: 'commit' });
  await page.locator('#ruimtes .huis-laden .g-laden').first().waitFor();
  const top = (await page.locator('#ruimtes').boundingBox()).y;
  // Het skelet uit index.html heeft al zijn hoogte in de kolomindeling: de kaarten liggen niet over elkaar, zodat de
  // eerste echte indeling niets wegduwt (de verschuiving onder throttling).
  const skelet = await page.locator('#ruimtes > .huis-laden').evaluateAll(kaarten => kaarten.map(k => [k.getBoundingClientRect().top, k.getBoundingClientRect().bottom, k.style.gridRowEnd]));
  assert.equal(skelet.length, 4);
  assert.ok(skelet.every(([, , rijen]) => /^span \d+$/.test(rijen)), JSON.stringify(skelet));
  assert.ok(skelet.every(([boven], i) => !i || boven >= skelet[i - 1][1] - 1), 'skeletkaarten overlappen niet: ' + JSON.stringify(skelet));
  if (process.env.ATLAS_SHOTS) await page.screenshot({path: '.preview/review-r21/voor-script.png'});
  verder();
  await page.locator('#ruimtes .led-kaart button').first().waitFor();
  assert.ok(Math.abs((await page.locator('#ruimtes').boundingBox()).y - top) < 2, 'ruimte gereserveerd voor dimtip');
  // Niet in de eerste weergave, wel vooraf geladen zodra de browser rust heeft.
  await page.waitForFunction(() => performance.getEntriesByType('resource').filter(e => /assets\/(regeleditor|huistv|ledvenster|tv|instellingen)-/.test(e.name)).length === 5);
  const vroeg = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => /assets\/(regeleditor|huistv|ledvenster|tv|instellingen)-/.test(e.name) && e.startTime < window.__tegels).map(e => e.name));
  assert.deepEqual(vroeg, [], 'bediening niet in de eerste weergave');
  assert.ok((await page.locator('#merk').boundingBox()).width >= 44);
  // Het tandwiel staat in een eigen bestand en opent nog steeds met één tik.
  await page.locator('#tandwiel').press('Enter');
  await page.locator('dialog#instellingen[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog#instellingen').waitFor({ state: 'hidden' });
  await page.locator('#ruimtes .tv-tegel button').first().press('Enter');
  const netflix = page.getByRole('button', { name: 'Netflix', exact: true });
  await netflix.waitFor();
  assert.equal(await netflix.innerText(), 'Netflix');
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  await page.locator('#ruimtes .led-kaart button').first().press('Enter');
  await page.locator('dialog.g-led[open]').waitFor();
  const focus = async selector => assert.ok(await page.locator(selector).evaluate(el => el === document.activeElement), selector);
  await focus('.g-led [data-focus=led-stroom]');
  await page.keyboard.press('Tab');
  await focus('.g-led .tv-sluit');
  await page.keyboard.press('Tab');
  await focus('.g-led-tabs [aria-pressed=true]');
  await page.getByRole('button', { name: 'Snelknop maken op Vandaag' }).press('Enter');
  await page.getByRole('dialog', { name: 'Tegels toevoegen' }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Soort tegel' }).inputValue(), 'Ledpaneel');
  assert.ok(page.url().endsWith('#vandaag'));
  await page.goto(basis + '/?proef=regels#huis/regels');
  const bewerken = page.locator('[data-focus="bewerk:scene.filmavond"]');
  await bewerken.press('Enter');
  const venster = page.locator('dialog.hb-breed[open]');
  const naam = venster.locator('input[type=text]').first();
  const opslaan = venster.getByRole('button', {name:'Opslaan', exact:true});
  await venster.locator('select[data-veld=id] option').nth(1).waitFor({ state: 'attached' });
  const labels = await venster.locator('select[data-veld=id]').first().locator('option').allTextContents();
  assert.ok(labels.includes('Bureau Vince') && labels.includes('Ledpaneel') && !labels.some(t => /·|\)$/.test(t)), labels.join(', '));
  assert.deepEqual(await venster.locator('select[data-veld=id]').first().locator('optgroup').evaluateAll(els => els.map(el => el.label)),
    ['Bureau Vince', 'Centrale zolder', 'Keuken', 'Woonkamer', 'Zonder ruimte']);
  let opdracht;
  await page.route('**/api/huis/regels', r => {
    if (r.request().method() !== 'PUT') return r.fallback();
    opdracht = r.request().postDataJSON();
    return r.fulfill({ json: { ok: true } });
  });
  await naam.fill('');
  await opslaan.press('Enter');
  assert.equal(await naam.getAttribute('aria-invalid'), 'true');
  assert.equal(opdracht, undefined);
  await naam.fill('Filmavond gewijzigd');
  await opslaan.press('Enter');
  await venster.waitFor({state:'hidden'});
  assert.equal(opdracht.id, 'scene.filmavond');
  assert.ok(opdracht.versie);
  assert.equal(opdracht.regel.naam, 'Filmavond gewijzigd');
  await page.waitForFunction(() => document.activeElement.dataset.focus === 'bewerk:scene.filmavond');
  await page.locator('[data-huis=ruimtes]').click();
  await page.route('**/api/instellingen', async r => r.request().method() === 'PUT'
    ? r.fulfill({json: await (await page.request.get(basis + '/api/instellingen')).json()}) : r.fallback());
  await page.locator('#ruimtes [data-soort=lamp] .huis-details').first().click();
  await page.locator('#tegel-naam').fill('Leeshoek');
  await page.locator('#tegel-naam').press('Enter');
  await page.locator('#tegel-venster .huis-naam-melding').getByText(/Naam opgeslagen/).waitFor();
  assert.ok(await page.locator('#tegel-venster').isVisible());
  await page.close();
  assert.deepEqual(page.fouten, []);
  await laterLaden(browser);
  console.log('ronde 19 OK');
}

/** Ronde 19: wat er gebeurt als een deel van de bediening traag of niet binnenkomt. */
async function laterLaden(browser) {
  const deel = /\/assets\/(huistv|ledvenster|regeleditor|tv)-[\w-]+\.js$/;
  // 1. Mislukt: een nette melding, geen venster, geen scriptfout; Regels toont het storingsvak.
  {
    const page = await open(browser, 390, 844, 'licht', { serviceWorkers: 'block' });
    await page.route(deel, route => route.abort());
    await page.goto(basis + '/#huis');
    const tv = page.locator('#ruimtes .tv-tegel button').first();
    await tv.click();
    await page.locator('.toast.fout').getByText('Tv-bediening laden is mislukt. Vernieuw de pagina.').waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.locator('[data-huis=regels]').click();
    const storing = page.locator('#huis-regels .huis-storing');
    await storing.getByText(/Regels laden is mislukt/).waitFor();
    assert.equal(await storing.locator('[role=status]').count(), 1);
    assert.equal(await storing.getByRole('button', { name: 'Opnieuw proberen' }).count(), 1);
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r21/licht-390-laden-mislukt.png' });
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // 2. Traag: de tegel meldt dat hij bezig is; wie intussen van tabblad wisselt, krijgt geen venster achteraf.
  //    Komt het wel op tijd, dan opent het venster met de focus erin, en sluiten zet de focus terug op de tegel.
  {
    const page = await open(browser, 390, 844, 'donker', { serviceWorkers: 'block' });
    let vrij;
    const wacht = new Promise(klaar => vrij = klaar);
    await page.route(deel, async route => { await wacht; await route.continue(); });
    let afstandKlaar;
    const wachtAfstand = new Promise(klaar => afstandKlaar = klaar);
    await page.route('**/api/tv-remotes', async route => {
      await wachtAfstand;
      const antwoord = await route.fetch();
      const lijst = await antwoord.json();
      await route.fulfill({ json: [...lijst, { id: 'remote.ronde21', naam: 'Ronde 21', bereikbaar: true }] });
    });
    await page.goto(basis + '/#huis');
    const tv = page.locator('#ruimtes .tv-tegel button').first();
    const bron = await tv.elementHandle();
    await tv.click();
    afstandKlaar();
    await page.waitForFunction(knop => !knop.isConnected, bron);
    await page.waitForFunction(() => document.querySelector('#ruimtes .tv-tegel button')?.getAttribute('aria-busy') === 'true');
    await page.locator('[data-huis=apparaten]').click();
    vrij();
    await page.waitForFunction(() => !document.querySelector('[aria-busy=true].g-tegel'));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('dialog[open]').count(), 0, 'geen venster na wisselen');
    await page.locator('[data-huis=ruimtes]').click();
    await tv.click();
    const venster = page.locator('dialog[open]');
    await venster.waitFor();
    assert.ok(await venster.evaluate(v => v.contains(document.activeElement)), 'focus in het venster');
    await page.evaluate(() => history.back());
    await venster.waitFor({ state: 'hidden' });
    assert.ok(page.url().endsWith('#huis'), 'terug sluit alleen het venster');
    assert.ok(await tv.evaluate(el => el === document.activeElement), 'focus terug op de tegel');
    // De regeleditor opent de eerste keer meteen vanuit het toetsenbord, met de focus op het naamveld.
    await page.locator('[data-huis=regels]').click();
    await page.getByText('+ Automatisering', { exact: true }).press('Enter');
    await page.locator('dialog.hb-breed[open] input[type=text]').first().waitFor();
    assert.ok(await page.locator('dialog.hb-breed[open] input[type=text]').first().evaluate(el => el === document.activeElement));
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  console.log('later laden OK');
}

/** Tv uit, alleen in deze pagina: er wordt niets bediend. */
async function tvStaatUit(page) {
  await page.route(/\/api\/(apparaten|media)(\?.*)?$/, async route => {
    const antwoord = await route.fetch();
    const data = await antwoord.json();
    const doe = x => {
      if (Array.isArray(x)) return x.forEach(doe);
      if (!x || typeof x !== 'object') return;
      if (String(x.id).startsWith('media_player.tv_woonkamer')) {
        if ('aan' in x) x.aan = false;
        if (x.media) x.media.staat = 'uit';
      }
      Object.values(x).forEach(doe);
    };
    doe(data);
    await route.fulfill({ response: antwoord, json: data });
  });
}

/** Ronde 20: één systeem voor knoppen, kaartkoppen en vensters. Alle opdrachten worden hier onderschept. */
async function ronde20(browser) {
  const stil = async page => page.route('**/api/**', route => route.request().method() === 'GET'
    ? route.fallback() : route.fulfill({ json: { ok: true } }));
  const kleur = el => getComputedStyle(el).backgroundColor;
  for (const thema of ['licht', 'donker']) {
    const page = await open(browser, 1440, 900, thema, { serviceWorkers: 'block' });
    await stil(page);
    await page.goto(basis + '/#huis');
    // Ledpaneel: de gekozen weergave is te zien, de primaire knop heeft de ene primaire kleur.
    await page.locator('#ruimtes .led-kaart button').first().click();
    const led = page.locator('dialog.g-led[open]');
    const tabs = led.locator('.g-led-tabs button');
    await tabs.first().waitFor();
    const gekozen = await led.locator('.g-led-tabs [aria-pressed=true]').evaluate(kleur);
    assert.notEqual(gekozen, await led.locator('.g-led-tabs [aria-pressed=false]').first().evaluate(kleur), 'gekozen tab zichtbaar, ' + thema);
    const primair = await led.getByRole('button', { name: 'Op paneel zetten', exact: true }).evaluate(kleur);
    // Escape in de opties van een bericht sluit alleen de opties.
    const meer = led.locator('.g-led-bericht button[aria-expanded]').first();
    await meer.click();
    await page.keyboard.press('Escape');
    assert.equal(await meer.getAttribute('aria-expanded'), 'false');
    assert.ok(await led.isVisible(), 'venster blijft open');
    assert.ok(await meer.evaluate(el => el === document.activeElement), 'focus op de optieknop');
    await page.keyboard.press('Escape');
    await led.waitFor({ state: 'hidden' });
    // Sensoren verdelen de breedte; hun pictogram blijft staan.
    await page.locator('[data-huis=apparaten]').click();
    await page.locator('#apparaten-filters').getByRole('button', { name: 'Sensoren', exact: true }).click();
    const toppen = await page.locator('#apparaten-lijst > .ruimte-kaart').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
    assert.ok(toppen.filter(y => y === toppen[0]).length >= 3, 'sensorkaarten naast elkaar: ' + toppen);
    await page.locator('#apparaten-filters').getByRole('button', { name: 'Alles', exact: true }).click();
    // Regels en editor.
    await page.locator('[data-huis=regels]').click();
    const nieuw = page.getByText('+ Automatisering', { exact: true });
    assert.equal(await nieuw.evaluate(kleur), primair, 'primaire kleur op Regels, ' + thema);
    await page.locator('[data-focus^="bewerk:automation."]').first().click();
    const editor = page.locator('dialog.hb-breed[open]');
    await editor.locator('footer .hb-primair').waitFor();
    assert.equal(await editor.locator('footer .hb-primair').evaluate(kleur), primair, 'primaire kleur in de editor, ' + thema);
    assert.equal(await editor.getByRole('button', { name: 'Controleren' }).evaluate(kleur), 'rgba(0, 0, 0, 0)', 'Controleren is de stille knop');
    const modus = editor.getByRole('combobox', { name: 'Bij een nieuwe start terwijl de regel nog bezig is' });
    const vak = await modus.boundingBox();
    assert.ok(vak.x > (await editor.boundingBox()).x + (await editor.boundingBox()).width / 2, 'bij de acties');
    assert.ok(await editor.locator('.hb-inhoud').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'past zonder scrollen op 1440x900');
    // De kopieerknop staat op beide breedtes in de kop.
    await page.setViewportSize({ width: 1024, height: 768 });
    assert.ok(await editor.locator('.hb-inhoud').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'past zonder scrollen op 1024x768');
    const kopie = editor.getByRole('button', { name: 'Kopie maken', exact: true });
    assert.equal(await editor.locator('header').getByRole('button', { name: 'Kopie maken' }).count(), 1, 'in de vensterkop');
    assert.equal(await editor.locator('footer').getByRole('button').count(), 1, 'Opslaan staat alleen in de voet');
    assert.match(await modus.textContent(), /Nieuwe start overslaan.*Daarna nog eens uitvoeren/s);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('.hb-controle-link')?.getClientRects().length > 0);
    assert.equal(await kopie.count(), 1, 'ook smal in de kop, een keer');
    await page.close();
    assert.deepEqual(page.fouten, []);

    // Tv uit: aanzetten is de enige hoofdknop.
    const tv = await open(browser, 390, 844, thema, { serviceWorkers: 'block' });
    await stil(tv);
    await tvStaatUit(tv);
    await tv.goto(basis + '/#huis');
    await tv.locator('#ruimtes .tv-tegel button').first().click();
    const aan = tv.locator('.tv-scherm .tv-aanzetten');
    await aan.waitFor();
    assert.equal(await aan.evaluate(kleur), primair, 'aanzetten primair, ' + thema);
    assert.notEqual(await tv.locator('.tv-scherm .hb-hervat').evaluate(kleur), primair, 'Verder kijken rustig, ' + thema);
    await tv.close();
  }
  // Kaartkoppen op een rij: namen en tegels op één hoogte, met en zonder stand.
  for (const [width, height] of [[768, 1024], [1440, 900], [1920, 1080]]) {
    const page = await open(browser, width, height, 'licht', { serviceWorkers: 'block' });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes > .g-ruimte .g-tegel').first().waitFor();
    // Een kaart die alleen op de laatste rij staat, heeft zijn naam naast de tegel.
    const maten = await page.locator('#ruimtes > :is(.g-ruimte, .g-overig):not([data-alleen])').evaluateAll(els => els.map(el => {
      const boven = el.getBoundingClientRect().top;
      return [el.querySelector('h2, summary span'), el.querySelector('.g-tegel')].map(x => x.getBoundingClientRect().top - boven);
    }));
    for (const [i, naam] of ['namen', 'tegels'].entries()) {
      const waarden = maten.map(m => m[i]);
      assert.ok(Math.max(...waarden) - Math.min(...waarden) <= 1, `${naam} op een hoogte op ${width}: ${waarden.map(Math.round)}`);
    }
    await page.close();
  }
  // Telefoon: sensorregels, dimtip, volume, foutteksten.
  for (const width of [320, 360, 768]) {
    const page = await open(browser, width, 800, 'licht', { hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await page.goto(basis + '/#huis/apparaten');
    await page.locator('#apparaten-lijst .g-tegel').first().waitFor();
    for (const dicht = page.locator('#apparaten-lijst .huis-groep[aria-expanded=false]'); await dicht.count();) await dicht.first().click();
    const regels = await page.locator('#apparaten-lijst .apparaat').evaluateAll(els => els.filter(el => el.getBoundingClientRect().height).map(el => {
      const bereik = document.createRange();
      bereik.selectNodeContents(el.querySelector('.huis-rij-naam'));
      return { icoon: el.querySelector('.soort-icoon').getBoundingClientRect().width, regels: new Set([...bereik.getClientRects()].map(r => Math.round(r.top))).size };
    }));
    assert.ok(regels.length && regels.every(r => r.icoon >= 23 && r.regels === 1), `sensorregels op ${width}: ${JSON.stringify(regels)}`);
    const tip = page.locator('#pagina-apparaten .huis-dimtip-tik');
    assert.ok((await tip.boundingBox()).height < 24, 'dimtip op één regel, ' + width);
    await page.close();
  }
  {
    const page = await open(browser, 390, 844, 'donker', { serviceWorkers: 'block' });
    let vrij;
    const wacht = new Promise(klaar => vrij = klaar);
    await page.route('**/api/**', async route => {
      if (route.request().method() === 'GET') return route.fallback();
      await wacht;
      await route.fulfill({ status: 502, json: { fout: 'TypeError: fetch failed' } });
    });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .tv-tegel button').first().click();
    const tv = page.locator('.tv-scherm');
    const stand = tv.locator('.tv-volume output');
    await stand.waitFor();
    const voor = parseInt(await stand.textContent(), 10);
    await tv.getByRole('button', { name: /^Harder op/ }).click();
    assert.equal(await stand.textContent(), voor + 5 + '%', 'volume meteen bijgewerkt');
    vrij();
    await page.waitForFunction(v => document.querySelector('.tv-volume output').textContent === v + '%', voor);
    assert.ok(!/TypeError|fetch failed/.test(await page.locator('body').innerText()), 'geen servertekst in beeld');
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // Foutmeldingen: een korte blijft laag, en in de bevestiging houdt de tekst zijn breedte.
  for (const width of [390, 320]) {
    const page = await open(browser, width, 844, 'licht', { serviceWorkers: 'block' });
    await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback()
      : route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet.' } }));
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes [data-soort=lamp] .g-tegel').filter({ visible: true }).first().click();
    const melding = page.locator('.toast.fout:visible');
    await melding.getByRole('button', { name: 'Opnieuw proberen', exact: true }).waitFor();
    if (width === 390) assert.ok((await melding.boundingBox()).height <= 60, 'korte melding op één regel');
    await melding.getByRole('button', { name: 'Sluiten', exact: true }).click();
    await page.locator('[data-huis=regels]').click();
    await page.locator('.hb-regel').first().getByRole('button', { name: / bewerken$/ }).click();
    await page.locator('dialog[open] .hb-verwijder').click();
    const vraag = page.getByRole('alertdialog');
    await vraag.getByRole('button', { name: 'Verwijderen', exact: true }).click();
    const tekst = vraag.locator('.g-venster-fout > span').first();
    await tekst.waitFor();
    assert.ok((await tekst.boundingBox()).width >= 150, 'fouttekst niet samengeperst op ' + width);
    await page.close();
    assert.deepEqual(page.fouten, []);
  }
  // 200% tekst op 320: een naam breekt niet midden in een woord.
  {
    const page = await open(browser, 320, 640, 'licht', { serviceWorkers: 'block' });
    await page.goto(basis + '/#huis/regels');
    const naam = page.locator('#huis-regels .hb-regel strong').filter({ hasText: /^Filmavond$/ });
    await naam.waitFor();
    await page.addStyleTag({ content: 'html{font-size:200%!important}' });
    assert.equal(await naam.evaluate(el => {
      const bereik = document.createRange();
      bereik.selectNodeContents(el);
      return new Set([...bereik.getClientRects()].map(r => Math.round(r.top))).size;
    }), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await page.close();
  }
  console.log('ronde 20 OK');
}

/** Ronde 21: de bediening klopt ook voordat het apparaat antwoordt en Terug sluit alleen de bovenste laag. */
async function ronde21(browser) {
  const page = await open(browser, 390, 844, 'donker', {serviceWorkers: 'block'});
  let offline = false;
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (offline) return route.abort('internetdisconnected');
    if (route.request().method() !== 'POST') return route.fallback();
    if (pathname.startsWith('/api/apparaat/scene.')) return route.fulfill({ json: { ok: true } });
    if (/^\/api\/(lamp|media|ledpaneel)/.test(pathname)) {
      await new Promise(resolve => setTimeout(resolve, 900));
      return route.fulfill({ status: 502, json: { fout: 'Home Assistant reageert niet' } });
    }
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(basis + '/#vandaag');
  await page.locator('.g-tab[data-scherm=huis]').click();
  const tegel = page.locator('#ruimtes [data-soort=lamp]:has(.g-tegel[aria-pressed=false])').first();
  await tegel.locator('.huis-details').click();
  const lamp = page.locator('#tegel-venster');
  const schakelaar = lamp.getByRole('switch', { name: 'Lamp', exact: true });
  const helderheid = lamp.getByRole('slider', { name: /^Helderheid/ });
  assert.equal(await schakelaar.getAttribute('aria-checked'), 'false');
  await helderheid.press('ArrowRight');
  assert.equal(await schakelaar.getAttribute('aria-checked'), 'true', 'dimmen zet dezelfde stand meteen op Aan');
  assert.match(await lamp.locator('.g-details-kop p').innerText(), /Aan/);
  const lampfout = lamp.getByRole('alert');
  await lampfout.waitFor();
  assert.equal(await schakelaar.getAttribute('aria-checked'), 'false', 'mislukte dimactie zet de schakelaar terug');
  assert.equal(await page.locator('#toasts .toast.fout').count(), 0);
  assert.equal(await helderheid.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !history.state?.atlasVenster);

  await page.locator('#ruimtes .tv-tegel[data-aan=true] button').first().click();
  const tv = page.locator('.tv-scherm[open]');
  const afspelen = tv.locator('[data-focus=tv-afspelen]');
  const label = await afspelen.getAttribute('aria-label');
  const icoon = await afspelen.innerHTML();
  await afspelen.press('Enter');
  assert.notEqual(await afspelen.getAttribute('aria-label'), label, 'afspeelactie wijzigt meteen in de toegankelijke naam');
  assert.notEqual(await afspelen.innerHTML(), icoon, 'pictogram verandert tegelijk');
  const tvFout = tv.locator('.g-venster-fout');
  await tvFout.waitFor();
  assert.equal(await tvFout.count(), 1);
  assert.equal(await tvFout.locator('..').getAttribute('aria-live'), 'off');
  assert.equal(await page.locator('#toasts .toast.fout').count(), 0);
  await page.waitForFunction(naam => document.querySelector('[data-focus=tv-afspelen]').getAttribute('aria-label') === naam, label);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !history.state?.atlasVenster);

  await page.locator('.led-kaart button').first().click();
  const led = page.locator('dialog.g-led');
  assert.equal(await led.getByRole('slider', { name: 'Snelheid' }).isDisabled(), true);
  await led.getByRole('button', { name: 'Snelknop maken op Vandaag' }).getAttribute('aria-describedby')
    .then(id => assert.match(id, /led-vandaag-uitleg/));
  const opties = led.getByRole('button', { name: /^Opties voor/ }).first();
  await opties.click();
  await page.waitForFunction(() => history.state?.atlasVenster === 2);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => history.state?.atlasVenster === 1);
  assert.equal(await opties.getAttribute('aria-expanded'), 'false');
  assert.equal(await opties.evaluate(el => el === document.activeElement), true);
  assert.ok(await led.isVisible());
  await page.evaluate(() => history.back());
  await led.waitFor({state: 'hidden'});

  await page.locator('#scenes .g-tegel').first().click();
  await page.locator('.g-toast[role=status]').getByText(/gestart/).waitFor();
  offline = true;
  await page.locator('#ruimtes [data-soort=lamp] .g-tegel').first().click();
  await page.locator('#toasts .toast.fout').waitFor();
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  // Sinds ronde 22: de storing verdwijnt bij herstel, de mislukte actie blijft tot je sluit of opnieuw probeert.
  await page.waitForFunction(() => document.getElementById('scherm-huis').dataset.storing === 'false' && document.getElementById('huis-herstel').hidden);
  assert.equal(await page.locator('#toasts .toast.fout').count(), 1);
  await page.locator('#toasts .toast.fout').getByRole('button', { name: 'Sluiten' }).click();
  await page.locator('#toasts .toast.fout').waitFor({state: 'hidden'});

  await page.locator('#huis-tab-regels').click();
  await page.getByText('+ Automatisering', {exact:true}).click();
  const editor = page.locator('dialog.hb-breed[open]');
  const naam = editor.getByRole('textbox', { name: 'Naam', exact: true });
  await naam.fill('Ronde 21 concept');
  await page.evaluate(() => { location.hash = '#huis'; });
  const vraag = page.getByRole('alertdialog');
  await vraag.waitFor();
  assert.equal(new URL(page.url()).hash, '#huis/regels');
  await vraag.getByRole('button', { name: 'Verder bewerken' }).click();
  assert.equal(await naam.inputValue(), 'Ronde 21 concept');
  await page.waitForFunction(() => history.state?.atlasVenster === 1);
  await page.evaluate(() => { location.hash = '#huis'; });
  await vraag.getByRole('button', { name: 'Wijzigingen weggooien' }).click();
  await editor.waitFor({state: 'hidden'});
  await page.getByRole('tab', { name: 'Ruimtes', selected: true }).waitFor();
  await page.evaluate(() => history.back());
  await page.waitForURL('**/#vandaag');
  assert.deepEqual(page.fouten, []);
  await page.close();
  console.log('ronde 21 OK');
}

/** Eén regel voor fouten: een storing verdwijnt bij herstel, een mislukte actie pas door jou of doordat hij alsnog lukt. */
async function ronde22Fout(browser) {
  const WACHT = 10_500; // Langer dan elke melding die vanzelf verdwijnt (10 seconden).
  const proef = async (naam, doe) => {
    const page = await open(browser, 390, 844, 'donker', { serviceWorkers: 'block', hasTouch: true });
    const s = { stuk: true, post: 0, ververst: 0 };
    // Alleen de bediening valt uit; de standen blijven gewoon binnenkomen. Er gaat nooit iets naar het voorbeeldhuis.
    await page.route('**/api/**', async route => {
      if (route.request().method() === 'GET') return route.fallback();
      s.post++;
      if (s.stuk) return route.abort('internetdisconnected');
      // Het ledpaneel antwoordt met zijn stand.
      if (new URL(route.request().url()).pathname === '/api/ledpaneel') return route.fulfill({ response: await page.request.get(basis + '/api/ledpaneel') });
      return route.fulfill({ json: { ok: true } });
    });
    page.on('response', r => { if (new URL(r.url()).pathname === '/api/apparaten' && r.ok()) s.ververst++; });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    const blijft = async fout => {
      await fout.waitFor();
      const eerder = s.ververst;
      await page.waitForTimeout(WACHT);
      // Op een drukke computer duurt een verversing langer: wacht dan op de tweede, in plaats van op de klok.
      for (let n = 0; n < 60 && s.ververst - eerder < 2; n++) await page.waitForTimeout(250);
      assert.ok(s.ververst - eerder >= 2, `${naam}: er is intussen ververst (${s.ververst - eerder})`);
      assert.ok(await fout.isVisible(), `${naam}: fout staat er nog na ${s.ververst - eerder} geslaagde verversingen`);
      assert.equal(await page.locator('#scherm-huis').getAttribute('data-storing'), 'false', `${naam}: geen storing`);
      const knop = fout.getByRole('button', { name: /^Opnieuw/ });
      assert.ok(await staatInBeeld(knop), `${naam}: Opnieuw is te raken`);
      s.stuk = false;
      const post = s.post;
      await knop.click();
      await fout.waitFor({ state: 'hidden' });
      await page.waitForTimeout(300);
      assert.ok(s.post > post, `${naam}: Opnieuw stuurt dezelfde actie nog eens`);
    };
    await doe(page, blijft, s);
    assert.deepEqual(page.fouten, []);
    await page.close();
  };
  const toast = page => page.locator('#toasts .toast.fout').filter({ visible: true });
  const inVenster = page => page.locator('dialog[open] .g-venster-fout').filter({ visible: true });
  await Promise.all([
    proef('lamptegel', async (page, blijft, s) => {
      const tegel = page.locator('#ruimtes .g-tegel', { hasText: 'Keuken spots' });
      await tegel.click();
      await blijft(toast(page));
      // Lukt dezelfde actie later op de tegel zelf, dan is de fout ook van tafel.
      s.stuk = true;
      await tegel.click();
      await toast(page).waitFor();
      s.stuk = false;
      await tegel.click();
      await toast(page).waitFor({ state: 'hidden' });
      // En sluiten kan altijd.
      s.stuk = true;
      await tegel.click();
      await toast(page).getByRole('button', { name: 'Sluiten' }).click();
      await toast(page).waitFor({ state: 'hidden' });
    }),
    proef('lampvenster', async (page, blijft) => {
      await page.getByRole('button', { name: 'Details van Keuken spots' }).click();
      await page.locator('#tegel-venster').getByRole('switch', { name: 'Lamp', exact: true }).click();
      await blijft(inVenster(page));
    }),
    proef('scène op Ruimtes', async (page, blijft) => {
      await page.locator('#scenes .g-tegel').first().click();
      await blijft(toast(page));
    }),
    proef('scène bij Regels', async (page, blijft) => {
      await page.locator('[data-huis=regels]').click();
      await page.locator('#huis-regels .hb-start').first().click();
      await blijft(toast(page));
    }),
    proef('regel', async (page, blijft) => {
      await page.locator('[data-huis=regels]').click();
      await page.locator('#huis-regels').getByRole('switch').first().click();
      const fout = toast(page);
      await fout.waitFor();
      assert.match(await fout.innerText(), /Controleer je netwerk/);
      assert.doesNotMatch(await fout.innerText(), /aanmelding|Herlaad/, 'een netwerkfout stuurt niemand naar herladen');
      await blijft(fout);
    }),
    proef('tv', async (page, blijft) => {
      await page.locator('#ruimtes .tv-tegel[data-aan=true] button').first().click();
      await page.locator('.tv-scherm[open] [data-focus=tv-afspelen]').click();
      await blijft(inVenster(page));
    }),
    proef('ledpaneel', async (page, blijft) => {
      await page.locator('.led-kaart button').first().click();
      await page.locator('dialog.g-led').getByRole('button', { name: 'Paneel uitzetten', exact: true }).click();
      await blijft(inVenster(page));
    }),
  ]);
  // ‘Alles uit’ mislukt bij één lamp; doe je die lamp daarna zelf uit, dan klopt de melding niet meer en gaat hij weg.
  await proef('alles uit', async (page, blijft, s) => {
    await page.locator('#alles-uit').click();
    const vraag = page.getByRole('alertdialog');
    if (await vraag.count()) await vraag.getByRole('button').first().click();
    await toast(page).filter({ hasText: /reageer/ }).waitFor();
    s.stuk = false;
    const tegels = page.locator('#ruimtes [data-soort=lamp] .g-tegel[aria-pressed=true]');
    for (let n = await tegels.count(); n > 0; n--) { await tegels.first().click(); await page.waitForTimeout(200); }
    await toast(page).filter({ hasText: /reageer/ }).waitFor({ state: 'hidden' });
  });
  console.log('ronde 22 fouten OK');
}

/** De andere kant van de regel: de storing zelf verdwijnt vanzelf bij herstel, en neemt de mislukte actie niet mee. */
async function ronde22Storing(browser) {
  for (const [width, height, thema] of [[320, 640, 'donker'], [844, 390, 'licht'], [1440, 900, 'donker']]) {
    const page = await open(browser, width, height, thema, { serviceWorkers: 'block' });
    let offline = false;
    await page.route('**/api/**', route => offline ? route.abort('internetdisconnected')
      : route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: { ok: true } }));
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    const huis = page.locator('#scherm-huis');
    const wachtStoring = aan => page.waitForFunction(w => document.getElementById('scherm-huis').dataset.storing === w, String(aan));
    offline = true;
    await wachtStoring(true);
    assert.ok(await page.locator('#huis-herstel').isVisible());
    assert.ok(!await huis.locator('.huis-dimtip').filter({ visible: true }).count(), 'geen veegtip in het storingsvak');
    assert.equal(await page.locator('#toasts .toast.fout').count(), 0, 'een storing op zich is geen mislukte actie');
    if (process.env.ATLAS_SHOTS) await page.screenshot({ path: `.preview/review-r22/shots/storing-${width}.png` });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await wachtStoring(false);
    assert.ok(!await page.locator('#huis-herstel').isVisible(), 'storing weg na herstel');

    // Tijdens de storing toch getikt: na herstel blijft alleen de mislukte actie over.
    offline = true;
    await page.locator('#ruimtes .g-tegel', { hasText: 'Keuken spots' }).click();
    const fout = page.locator('#toasts .toast.fout').filter({ visible: true });
    await fout.waitFor();
    await wachtStoring(true);
    offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await wachtStoring(false);
    await page.waitForTimeout(1500);
    assert.ok(await fout.isVisible(), 'mislukte actie overleeft het herstel');
    await fout.getByRole('button', { name: /^Opnieuw/ }).click();
    await fout.waitFor({ state: 'hidden' });
    assert.deepEqual(page.fouten, []);
    await page.close();
  }
  console.log('ronde 22 storing OK');
}

/** Komt er een nieuwe stand binnen tussen indrukken en loslaten, dan gaat de tik niet verloren. */
async function ronde22Tik(browser) {
  const indrukken = async (page, knop, soort) => {
    let vak = null; // Even leeg als de tegel precies tijdens het meten wordt vervangen.
    for (let n = 0; n < 40 && !vak; n++) vak = await knop.boundingBox() ?? await page.waitForTimeout(100) ?? null;
    const punt = { x: Math.round(vak.x + Math.min(40, vak.width / 2)), y: Math.round(vak.y + vak.height / 2) };
    if (soort === 'spatie') {
      await knop.focus();
      await page.keyboard.down('Space');
      return () => page.keyboard.up('Space');
    }
    if (soort === 'muis') {
      await page.mouse.move(punt.x, punt.y);
      await page.mouse.down();
      return () => page.mouse.up();
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punt] });
    return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const nieuw = async () => {
    const page = await open(browser, 390, 844, 'donker', { serviceWorkers: 'block', hasTouch: true });
    page.log = [];
    page.helder = 80;
    await page.route('**/api/**', async route => {
      const pad = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') { page.log.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); }
      if (pad !== '/api/apparaten' || page.helder === 80) return route.fallback();
      const tekst = await (await page.request.get(basis + '/api/apparaten')).text();
      return route.fulfill({ contentType: 'application/json', body: tekst.replaceAll('"helderheid":80', `"helderheid":${page.helder}`) });
    });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    await page.waitForLoadState('networkidle'); // De eerste standen zijn binnen; daarna bepaalt de proef wat er verandert.
    return page;
  };
  /** Een andere helderheid van buiten, en wachten tot die verwerkt is. */
  const nieuweStand = async (page, helder) => {
    page.helder = helder;
    const antwoord = page.waitForResponse(r => new URL(r.url()).pathname === '/api/apparaten');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await (await antwoord).finished();
    await page.waitForTimeout(120);
  };
  await Promise.all([
    ...['muis', 'spatie', 'vinger'].map(async soort => {
      const page = await nieuw();
      for (const [tab, lijst] of [['ruimtes', '#ruimtes'], ['apparaten', '#apparaten-lijst']]) {
        await page.locator(`[data-huis=${tab}]`).click();
        const tegel = page.locator(lijst + ' .g-tegel', { hasText: 'Plafondlamp' }).first();
        for (let poging = 1, telt = false; !telt; poging++) {
          await nieuweStand(page, 80);
          await tegel.filter({ hasText: '80%' }).waitFor();
          page.log.length = 0;
          const begin = Date.now();
          const laatLos = await indrukken(page, tegel, soort);
          await nieuweStand(page, 40);
          await laatLos();
          // Een vinger die op een drukke computer te lang blijft liggen, opent terecht de details. Dan nog eens.
          telt = soort !== 'vinger' || Date.now() - begin < 500;
          if (telt) break;
          assert.ok(poging < 8, 'geen korte tik gelukt');
          await page.waitForTimeout(400);
          if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
          await page.locator('dialog[open]').waitFor({ state: 'hidden' });
        }
        for (let n = 0; n < 40 && !page.log.length; n++) await page.waitForTimeout(50);
        assert.deepEqual(page.log, [{ aan: false }], `${soort} op ${tab}: de tik komt aan`);
      }
      assert.deepEqual(page.fouten, []);
      await page.close();
    }),
    (async () => { // Naast de knop losgelaten: geen opdracht, en de nieuwe stand komt alsnog in beeld.
      const page = await nieuw();
      const tegel = page.locator('#ruimtes .g-tegel', { hasText: 'Plafondlamp' }).first();
      const laatLos = await indrukken(page, tegel, 'muis');
      await nieuweStand(page, 40);
      assert.match(await tegel.innerText(), /80%/, 'tijdens het indrukken blijft de tegel staan');
      const vak = await tegel.boundingBox();
      await page.mouse.move(vak.x + 40, vak.y - 60);
      await laatLos();
      await tegel.filter({ hasText: '40%' }).waitFor({ timeout: 2000 });
      assert.deepEqual(page.log, []);
      await page.close();
    })(),
    (async () => { // Regels: de lijst van de vorige keer staat er al; de verse lijst komt binnen terwijl je tikt.
      const page = await open(browser, 390, 844, 'licht', { serviceWorkers: 'block' });
      const s = { actief: null, opgehaald: 0, poort: null };
      await page.route('**/api/huis/regels**', async route => {
        const pad = new URL(route.request().url()).pathname;
        if (pad.endsWith('/actief')) { s.actief = route.request().postDataJSON().actief; return route.fulfill({ json: { ok: true } }); }
        if (pad !== '/api/huis/regels') return route.fallback();
        s.opgehaald++;
        const groep = await (await page.request.get(basis + '/api/huis/regels')).json();
        if (s.actief != null) groep.regels.find(r => r.id.startsWith('automation.')).actief = s.actief;
        await s.poort;
        return route.fulfill({ json: groep });
      });
      await page.goto(basis + '/#huis/regels');
      const schakelaar = page.locator('#huis-regels').getByRole('switch').first();
      await schakelaar.waitFor();
      const id = await schakelaar.getAttribute('data-regel');
      const regel = page.locator(`#huis-regels [data-regel="${id}"]`);
      const was = await regel.getAttribute('aria-checked') === 'true';
      let geefVrij;
      s.poort = new Promise(r => { geefVrij = r; });
      await page.reload();
      await regel.waitFor();
      await page.waitForTimeout(400);
      const laatLos = await indrukken(page, regel, 'muis');
      const eerder = s.opgehaald;
      const binnen = page.waitForResponse(r => new URL(r.url()).pathname === '/api/huis/regels');
      geefVrij();
      await (await binnen).finished();
      await page.waitForTimeout(250);
      await laatLos();
      for (let n = 0; n < 60 && (s.actief == null || s.opgehaald === eerder); n++) await page.waitForTimeout(50);
      assert.equal(s.actief, !was, 'de schakelaar is omgezet');
      assert.ok(s.opgehaald > eerder, 'de lijst van vóór de tik wordt opnieuw opgevraagd');
      await page.waitForTimeout(400);
      assert.equal(await regel.getAttribute('aria-checked'), String(!was), 'en toont de nieuwe stand');
      assert.deepEqual(page.fouten, []);
      await page.close();
    })(),
  ]);
  console.log('ronde 22 tik OK');
}

/** Bezig, namen, teksten en stap terug. */
async function ronde22Bediening(browser) {
  const nieuw = async (width, height, thema, opties = {}) => {
    const page = await open(browser, width, height, thema, { serviceWorkers: 'block', ...opties });
    page.s = { stuk: false, wacht: 0 };
    await page.route('**/api/**', async route => {
      if (route.request().method() === 'GET') return route.fallback();
      if (page.s.wacht) await new Promise(r => setTimeout(r, page.s.wacht));
      await page.s.poort;
      if (page.s.stuk) return route.abort('internetdisconnected');
      if (new URL(route.request().url()).pathname !== '/api/instellingen') return route.fulfill({ json: { ok: true } });
      const inst = await (await page.request.get(basis + '/api/instellingen')).json();
      return route.fulfill({ json: { ...inst, namen: { ...inst.namen, ...route.request().postDataJSON().namen } } });
    });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    return page;
  };
  const klaar = async page => { assert.deepEqual(page.fouten, []); await page.close(); };
  await Promise.all([
    (async () => { // Traag netwerk is te zien, maar pas als het echt traag is.
      const page = await nieuw(390, 844, 'donker');
      // Het antwoord komt pas als de ring gezien is. Met veel bladzijden in één browser lopen animaties traag; de klok zegt dan niets.
      let geefVrij;
      page.s.poort = new Promise(r => { geefVrij = r; });
      const ring = el => { const s = getComputedStyle(el.querySelector('.g-tegel-icoon'), '::after'); return s.content !== 'none' && s.display !== 'none' && s.borderTopStyle !== 'none' ? Number(s.opacity) : 0; };
      const tegel = page.locator('#ruimtes .g-tegel', { hasText: 'Keuken spots' });
      assert.equal(await tegel.evaluate(ring), 0);
      await tegel.click();
      await page.locator('#ruimtes .g-tegel[aria-busy=true]', { hasText: 'Keuken spots' }).waitFor();
      await tegel.evaluate(el => { el.dataset.proef = 'zelfde'; });
      let zicht = 0;
      for (const eind = Date.now() + 20_000; zicht !== 1 && Date.now() < eind;) { await page.waitForTimeout(100); zicht = await tegel.evaluate(ring); }
      const stand = await tegel.evaluate(el => JSON.stringify([el.dataset.proef, el.getAttribute('aria-busy'), el.getAnimations({ subtree: true }).map(a => [a.animationName, a.playState, a.currentTime])]));
      assert.equal(zicht, 1, 'bezig-ring op de lamptegel: ' + stand);
      assert.equal(await tegel.getAttribute('data-proef'), 'zelfde', 'de tegel wordt tijdens het wachten niet opnieuw getekend, anders begint de ring steeds opnieuw');
      assert.equal(await tegel.getAttribute('aria-busy'), 'true', 'de ring staat er terwijl de tegel nog bezig is');
      if (process.env.ATLAS_SHOTS) await page.screenshot({ path: '.preview/review-r22/shots/bezig-tegel.png' });
      geefVrij();
      await page.locator('#ruimtes .g-tegel:not([aria-busy=true])', { hasText: 'Keuken spots' }).waitFor();
      assert.equal(await tegel.evaluate(ring), 0);
      page.s.wacht = 2500;
      // Opslaan van een scène zegt ook wat er gebeurt.
      await page.locator('[data-huis=regels]').click();
      await page.locator('#huis-regels [data-focus="bewerk:scene.filmavond"]').click();
      const editor = page.locator('dialog.hb-venster[open]');
      const opslaan = editor.locator('footer').getByRole('button', { name: 'Opslaan', exact: true });
      await opslaan.click();
      const bezig = editor.locator('footer').getByRole('button', { name: 'Opslaan…', exact: true });
      await bezig.waitFor();
      assert.equal(await bezig.getAttribute('aria-busy'), 'true');
      await editor.waitFor({ state: 'hidden' });
      await klaar(page);
    })(),
    (async () => { // Naam wijzigen: Opnieuw, en nooit succes en mislukking tegelijk.
      const page = await nieuw(390, 844, 'licht');
      await page.locator('[data-huis=apparaten]').click();
      await openGroep(page.locator('.huis-groep').first());
      const potlood = page.locator('#apparaten-lijst').getByRole('button', { name: /^Naam van .* wijzigen$|hernoem|naam/i }).first();
      await potlood.click();
      const veld = page.locator('.naam-bewerk input');
      await veld.fill('Woonkamer warmte');
      await page.getByRole('button', { name: 'Naam opslaan' }).click();
      const gelukt = page.locator('.g-toast').filter({ hasText: 'Naam opgeslagen', visible: true });
      await gelukt.waitFor();
      await potlood.click();
      await veld.fill('Woonkamer warmte 2');
      page.s.stuk = true;
      await page.getByRole('button', { name: 'Naam opslaan' }).click();
      const fout = page.locator('#toasts .toast.fout').filter({ visible: true });
      await fout.waitFor();
      assert.equal(await gelukt.count(), 0, 'geen succes en mislukking tegelijk');
      assert.equal(await veld.inputValue(), 'Woonkamer warmte 2', 'invoer blijft staan');
      page.s.stuk = false;
      await fout.getByRole('button', { name: /^Opnieuw/ }).click();
      await fout.waitFor({ state: 'hidden' });
      await gelukt.waitFor();
      await klaar(page);
    })(),
    (async () => { // Stap 2: terug, Escape en de knop gaan allemaal eerst naar stap 1.
      const page = await nieuw(390, 844, 'donker');
      await page.locator('[data-huis=regels]').click();
      await page.locator('#huis-regels [data-focus="bewerk:scene.filmavond"]').click();
      const editor = page.locator('dialog.hb-venster[open]').first();
      const controle = editor.getByRole('button', { name: 'Controleren' });
      for (const terug of [() => page.goBack(), () => page.keyboard.press('Escape'), () => editor.getByRole('button', { name: 'Terug', exact: true }).click()]) {
        await controle.click();
        await controle.waitFor({ state: 'hidden' });
        await terug();
        await controle.waitFor();
        assert.equal(await page.getByRole('alertdialog').count(), 0, 'geen vraag over weggooien');
        await page.waitForFunction(() => history.state?.atlasVenster === 1);
      }
      await page.goBack();
      await editor.waitFor({ state: 'hidden' });
      assert.equal(new URL(page.url()).hash, '#huis/regels');
      await klaar(page);
    })(),
    (async () => { // Twee regels met dezelfde naam heten overal hetzelfde.
      const page = await open(browser, 390, 844, 'licht', { serviceWorkers: 'block' });
      await page.route('**/api/huis/regels', async route => {
        if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
        const antwoord = await route.fetch();
        const tekst = JSON.stringify(await antwoord.json()).replaceAll(/"naam":"Test \(\d\)"/g, '"naam":"Test"');
        await route.fulfill({ response: antwoord, body: tekst });
      });
      await page.goto(basis + '/#huis/regels');
      await page.locator('#huis-regels .hb-regel').first().waitFor();
      const dubbel = page.locator('#huis-regels .hb-regel').filter({ hasText: /\([12]\)/ });
      if (await dubbel.count()) {
        const nummer = (await dubbel.first().innerText()).match(/\(\d\)/)[0].slice(1, -1);
        await dubbel.first().getByRole('button', { name: /bewerken$/ }).click();
        const editor = page.locator('dialog.hb-venster[open]').first();
        assert.ok((await editor.locator('header').innerText()).includes(nummer), 'nummer in de titel van de editor');
        await editor.locator('.hb-verwijder').click();
        assert.ok((await page.getByRole('alertdialog').innerText()).includes(`(${nummer})`), 'nummer in de bevestiging');
      }
      await klaar(page);
    })(),
    (async () => { // Tv: uitzetten staat vooraan, niet naast Sluiten. Leeg tijdveld heeft een hint.
      const page = await nieuw(390, 844, 'licht', { hasTouch: true, isMobile: true });
      await page.locator('#ruimtes .tv-tegel[data-aan=true] button').first().tap();
      const tv = page.locator('.tv-scherm[open]');
      await tv.locator('.tv-power-knop').waitFor();
      const [stroom, sluit] = await Promise.all([tv.locator('.tv-power-knop'), tv.getByRole('button', { name: 'Sluiten' })].map(k => k.boundingBox()));
      assert.ok(sluit.x - (stroom.x + stroom.width) > 44 || Math.abs(sluit.y - stroom.y) > 40, 'minstens één knop tussen uitzetten en sluiten');
      await page.goBack();
      await page.locator('.led-kaart button').first().tap();
      await page.locator('dialog.g-led').getByRole('button', { name: 'Paneel uitzetten', exact: true }).waitFor();
      const omlijnd = await page.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return e.matches('button') && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0; });
      assert.equal(omlijnd, false, 'geen focusrand na een tik');
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; }), 'met het toetsenbord wel een focusrand');
      await page.goBack();
      await page.locator('[data-huis=regels]').tap();
      await page.getByText('+ Automatisering', { exact: true }).tap();
      const hint = page.locator('dialog[open] .hb-tijd').first();
      assert.ok(await hint.getByText('Kies een tijd').isVisible());
      await hint.locator('input').fill('18:30');
      assert.ok(!await hint.getByText('Kies een tijd').isVisible(), 'hint weg zodra er een tijd staat');
      await klaar(page);
    })(),
  ]);
  console.log('ronde 22 bediening OK');
}

/** Indeling: koppen, liggende telefoon, tablet en pc. */
async function ronde22Indeling(browser) {
  await Promise.all([[320, 640], [360, 640], [390, 664], [667, 375], [844, 390], [768, 1024], [1366, 650], [1440, 900], [1920, 1080]].map(async ([width, height]) => {
    const page = await open(browser, width, height, width % 4 ? 'licht' : 'donker', { serviceWorkers: 'block' });
    await page.goto(basis + '/#huis');
    await page.locator('#ruimtes .huis-details').first().waitFor();
    const op = `${width}x${height}`;
    const vak = s => page.locator(s).filter({ visible: true }).first().boundingBox();
    const kop = await vak('#scenes-sectie h2');
    assert.ok(kop && kop.height >= 14 && kop.width > 30, 'kop Scènes zichtbaar op ' + op);
    const zonder = page.locator('#ruimtes .g-ruimte[aria-label="Zonder ruimte"]');
    assert.match(await zonder.locator('.g-sectie-kop').innerText(), /1 apparaat/);
    if (width === 768) {
      const [a, b] = [await zonder.boundingBox(), await vak('#ruimtes')];
      assert.ok(Math.abs(a.width - b.width) <= 1, 'laatste kaart loopt door op ' + op);
    }
    if (width >= 1320) {
      const segment = await vak('#scherm-huis .g-segment');
      for (const tab of ['ruimtes', 'apparaten']) {
        await page.locator(`[data-huis=${tab}]`).click();
        const lijst = page.locator(tab === 'ruimtes' ? '#ruimtes' : '#apparaten-lijst');
        await lijst.locator('.g-tegel').first().waitFor();
        const rechts = await lijst.evaluate(el => Math.max(...[...el.children].map(k => k.getBoundingClientRect().right)));
        assert.ok(Math.abs(rechts - segment.x - segment.width) <= 1.5, `${tab} lijnt uit met de tabbladen op ${op}: ${rechts}`);
      }
    }
    if (height < 500) {
      const segment = await vak('#scherm-huis .g-segment');
      const opRij = async (s, naam) => {
        const b = await vak(s);
        assert.ok(b && b.y < segment.y + segment.height && b.x >= segment.x + segment.width, `${naam} naast de tabbladen op ${op}`);
      };
      await opRij('#lampen-aan', 'lampenstand');
      await page.locator('[data-huis=apparaten]').click();
      await opRij('#apparaten-zoek', 'zoekveld');
      await page.locator('[data-huis=regels]').click();
      await page.locator('#huis-regels .hb-regel').first().waitFor();
      await opRij('#huis-regels .hb-balk button', 'nieuwe regel');
      const uitleg = page.locator('#huis-regels .hb-regel', { hasText: 'Licht bij zonsondergang' }).locator('.hb-uitleg');
      await uitleg.filter({ hasText: /Plafondlamp aan op 60%/ }).waitFor(); // De details komen een tel later binnen.
      assert.ok(await uitleg.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), 'actie helemaal te lezen op ' + op);
      const zoek = page.locator('#huis-regels .hb-zoek input');
      assert.ok(await zoek.evaluate(el => { const c = document.createElement('canvas').getContext('2d'); const s = getComputedStyle(el); c.font = `${s.fontWeight} ${getComputedStyle(el, '::placeholder').fontSize} ${s.fontFamily}`; return c.measureText(el.placeholder).width <= el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); }), 'zoektekst past op ' + op);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'geen zijwaarts scrollen op ' + op);
    // Een tik tekent alleen de kaart van die lamp opnieuw.
    if (width === 390) {
      await page.locator('[data-huis=ruimtes]').click();
      await page.route('**/api/**', route => route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: { ok: true } }));
      await page.evaluate(() => document.querySelectorAll('#ruimtes > .g-ruimte').forEach(k => { k.dataset.proef = k.getAttribute('aria-label'); }));
      await page.locator('#ruimtes .g-tegel', { hasText: 'Keuken spots' }).click();
      await page.locator('#ruimtes .g-tegel[aria-pressed=true]', { hasText: 'Keuken spots' }).waitFor();
      const over = await page.evaluate(() => [...document.querySelectorAll('#ruimtes > .g-ruimte')].filter(k => !k.dataset.proef).map(k => k.getAttribute('aria-label')));
      assert.deepEqual(over, ['Keuken'], 'alleen de keuken is opnieuw getekend');
    }
    assert.deepEqual(page.fouten, []);
    await page.close();
  }));
  console.log('ronde 22 indeling OK');
}

async function ronde12(browser) {
  for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) await focusNaVenster(browser, w, h);
  await tabNaAllesUit(browser);
  for (const [w, h, thema] of [[320, 640, 'donker'], [390, 844, 'licht'], [1366, 650, 'donker']]) await storingHerstel(browser, w, h, thema);
  for (const [w, h] of [[320, 640], [360, 640], [1366, 650]]) await nogNodig(browser, w, h);
  for (const [w, h] of [[320, 640], [844, 390], [1366, 650]]) await tvUitEnLiggend(browser, w, h);
  for (const [w, h] of [[320, 640], [360, 640], [844, 390], [1366, 650]]) await ledBerichtZicht(browser, w, h);
  for (const [w, h] of [[1024, 768], [1366, 650]]) await regelsBreed(browser, w, h);
}

(async () => {
  const health = await (await fetch(basis + '/api/health')).json();
  assert.equal(health.versie, 'atlas-huis-voorbeeld');
  const browser = await chromium.launch({channel: process.env.ATLAS_BROWSER || 'msedge'});
  try {
    const extra = [[320, 640], [390, 844], [1440, 900]];
    const maten = [[320, 640], [360, 640], [390, 844], [844, 390], [768, 1024], [1024, 768], [1366, 650], [1440, 900], [1920, 1080]];
    const themaProeven = thema => [
      smalleVensters(browser, thema),
      ...[0, 1, 2].map(async start => {
        for (const [w, h] of maten.filter((_, index) => index % 3 === start)) await controle(browser, w, h, thema);
      }),
    ];
    const beperkt = async (taken, maximum = 5) => {
      const fouten = [];
      const wachtrij = [...taken];
      await Promise.all(Array.from({ length: maximum }, async () => {
        for (let taak; (taak = wachtrij.shift());) await taak().catch(fout => fouten.push(fout));
      }));
      if (fouten.length) throw new AggregateError(fouten, 'Browserproeven mislukt');
    };
    const delen = {
      donker: () => themaProeven('donker'),
      licht: () => themaProeven('licht'),
      // De langste proef begint als eerste, zodat hij niet alleen overblijft.
      proeven: () => [beperkt([() => ronde12(browser)].concat(extra.flatMap(([w, h]) => [terugknop, editorvelden, langeNamen, lampUit].map(proef => () => proef(browser, w, h))))
        .concat([ronde22Fout, ronde22Tik, ronde22Storing, ronde22Bediening, ronde22Indeling, ronde21, ronde20, ronde19, ronde18, ledSnelheid, ronde17, ronde16, ronde15, ronde14, ronde13, ledHoogte, tvStroom, meldingOnderTitel, regelfilter, groteLetter, foutenStapel].map(proef => () => proef(browser)))
        .concat([[320, 640], [390, 844], [1440, 900]].flatMap(([w, h]) => [ledBerichten, sensorNaam].map(proef => () => proef(browser, w, h))))
        .concat([[320, 640], [390, 844], [768, 1024], [844, 390], [1366, 650]].map(([w, h]) => () => scrollBlijft(browser, w, h)))
        .concat([[320, 640], [360, 640], [390, 844], [844, 390], [768, 1024], [1366, 650]].map(([w, h]) => () => ledLang(browser, w, h))))],
      // Eigen ronde omdat opslaan en verwijderen het voorbeeldhuis wijzigen.
      regressie: () => [
        (async () => {
          for (const [w, h] of extra) await opslaanEnVerwijderen(browser, w, h);
          await filterBlijft(browser);
        })(),
        ...extra.map(([w, h]) => foutInVenster(browser, w, h)),
        ...extra.map(async ([w, h]) => {
          await nieuwePoging(browser, w, h);
          if (w < 761) await langIndrukken(browser, w, h);
        }),
        herstelFout(browser),
        toestelHerhalen(browser),
        langIndrukken(browser, 768, 1024),
        ...extra.slice(0, 2).map(([w, h]) => veegDimmen(browser, w, h)),
        ...extra.slice(1).flatMap(([w, h]) => [dimDanUit, allesUit].map(proef => proef(browser, w, h))),
      ],
    };
    const deel = process.argv[2];
    assert.ok(!deel || delen[deel], 'Onbekend deel: ' + deel);
    for (const ronde of deel ? [deel] : Object.keys(delen)) {
      const resultaten = await Promise.allSettled(delen[ronde]());
      for (const r of resultaten) if (r.status === 'rejected') {
        console.error(r.reason);
        process.exitCode = 1;
      }
    }
  } finally { await browser.close(); }
})();
