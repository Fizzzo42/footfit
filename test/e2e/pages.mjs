// Desktop + mobile walk through every route: manual entry, units, language, filters, customising, error states, persistence.
import assert from 'node:assert/strict';
import { start } from '../../scripts/serve.mjs';
import { launch, auditRequests, originOf } from './lib.mjs';
import { PRESETS, SHOE_TYPES } from '../../src/core/index.js';

const srv = await start(); const origin = originOf(srv);
try {
  for (const mobile of [false, true]) {
    const { browser, page, requests, errors } = await launch({ mobile });
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('footfit.v1')));
    const prof = async () => { const s = await state(); return s.profiles[s.active]; };
    const visit = async (r) => { await page.goto(origin + '/#/' + r); await page.waitForSelector('main h1'); const txt = await page.textContent('main'); assert.ok(txt.length > 20, r); assert.doesNotMatch(txt, /undefined|\[object Object\]|NaN/, r); return txt; };
    try {
      await page.goto(origin + '/#/profile');
      await page.waitForSelector('input[name=name]'); // guarded route falls back to home
      for (const r of ['privacy', 'print', 'accuracy']) await visit(r);
      await page.goto(origin + '/#/');
      await page.fill('input[name=name]', 'Walker'); await page.click('form button.primary'); await page.waitForSelector('.foot');
      await visit('pick'); assert.equal(await page.locator('.preset').count(), 0, 'no presets before a foot exists');
      await visit('scan/R'); await page.click('#accept-privacy');
      for (const m of ['guided', 'video', 'photo', 'import', 'manual']) await page.waitForSelector('#m-' + m);
      await page.selectOption('main select', 'Letter'); assert.equal((await prof()).paper, 'Letter');
      for (const [m, sel] of [['guided', '.gs-link'], ['video', '#video-top'], ['photo', '#photo-top'], ['import', '#mesh-file']]) {
        await page.click('#m-' + m); await page.waitForSelector(sel, { state: 'attached' });
        await page.reload(); if (await page.$('#accept-privacy')) await page.click('#accept-privacy'); await page.waitForSelector('#m-manual');
      }
      await page.click('#m-manual'); await page.fill('input[name=f_length]', '262'); await page.fill('input[name=f_ballWidth]', '101'); await page.click('form button.primary');
      await page.waitForSelector('#foot-viewer canvas', { timeout: 60000 });
      assert.ok(Math.abs((await prof()).feet.R.length - 262) < 1);
      const eu = await page.textContent('main');
      await page.selectOption('header select >> nth=0', 'UK'); assert.equal((await state()).unit, 'UK');
      assert.notEqual(await page.textContent('main'), eu, 'unit switch changes the labels');
      await page.click('#foot-next'); await page.waitForSelector('.preset');
      assert.equal(await page.locator('.preset').count(), PRESETS.length);
      const chips = page.locator('.filter button');
      assert.equal(await chips.count(), Object.keys(SHOE_TYPES).length + 1);
      for (const [i, k] of Object.keys(SHOE_TYPES).entries()) { await chips.nth(i + 1).click(); assert.equal(await page.locator('.preset').count(), PRESETS.filter((p) => p.type === k).length, k); }
      await chips.nth(0).click();
      await page.click('.preset[data-id="glide-slide"]'); await page.waitForSelector('#build');
      assert.equal((await prof()).design.preset, 'glide-slide');
      await page.locator('.opts .chips button:not(.on)').first().click(); assert.equal((await prof()).design.preset, null);
      await page.locator('.opts input[type=range]').first().fill('12'); assert.equal((await prof()).design.toeRoom, 12);
      await page.click('#advanced summary'); assert.ok(await page.locator('#advanced select').count() >= 4);
      await page.click('#remix'); assert.equal(typeof (await prof()).design.remixSeed, 'number');
      for (const r of ['make', 'dude', 'fittest', 'design', 'nope']) await visit(r);
      await visit('import-design');
      await page.setInputFiles('#design-file', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"nope"}') });
      await page.waitForSelector('#import-error');
      await page.selectOption('header select >> nth=1', 'de');
      assert.equal(await page.getAttribute('html', 'lang'), 'de');
      await page.reload(); assert.match(await visit('accuracy'), /Genauigkeit/);
      await page.goto(origin + '/#/'); await page.waitForSelector('.list button:has-text("Walker")');
      await page.click('.list button:has-text("Walker")'); await page.waitForSelector('.foot');
      if (mobile) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'no horizontal overflow');
      await page.click('main details summary'); await page.click('main button.danger');
      await page.waitForSelector('input[name=name]'); assert.deepEqual((await state()).profiles, {});
      assert.deepEqual(auditRequests(requests, origin), []);
      assert.deepEqual(errors, []);
      console.log((mobile ? 'mobile' : 'desktop') + ' pages ok');
    } finally { await browser.close(); }
  }
} finally { srv.close(); }
