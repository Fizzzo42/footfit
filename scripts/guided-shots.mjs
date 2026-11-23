// Guided live scan, end to end in headless Chromium with a fake camera (synthetic orbit clip):
// screenshots of every step -> screens/, plus a privacy audit. usage: node scripts/guided-shots.mjs [y4m] [lang]
import fs from 'node:fs';
import { start } from './serve.mjs';
import { launch, auditRequests, storageAudit } from '../test/e2e/lib.mjs';
const y4m = process.argv[2] || 'test/fixtures/orbit/orbit_R.y4m', lng = process.argv[3] || 'en', D = 'screens/'; fs.mkdirSync(D, { recursive: true });
const srv = await start(), o = 'http://127.0.0.1:8787';
const { browser, page, requests, errors } = await launch({ fakeVideo: y4m });
const shot = async (n) => { await page.screenshot({ path: `${D}${n}.png` }); console.log('shot', n); };
const res = { ok: false };
try {
  await page.goto(o + '/'); if (lng === 'de') await page.evaluate(() => { localStorage.setItem('footfit.v1', JSON.stringify({ v: 1, lang: 'de' })); });
  await page.goto(o + '/'); await page.fill('input[name=name]', 'Fizzzo'); await page.click('form button.primary'); await page.waitForSelector('.foot');
  await page.goto(o + '/#/scan/R'); await page.click('#accept-privacy'); await shot(`${lng}-01-methods`);
  await page.click('#m-guided'); await page.waitForTimeout(600); await shot(`${lng}-02-intro-sheet`);
  await page.click('#gs-next'); await page.waitForTimeout(600); await shot(`${lng}-03-intro-foot`);
  await page.click('#gs-next'); await page.waitForTimeout(1800); await shot(`${lng}-04-intro-ring`);
  await page.click('#gs-next'); await page.waitForTimeout(400); await shot(`${lng}-05-intro-permissions`);
  const scanStart = Date.now(); await page.click('#gs-start');
  const marks = [[0, 'first-hint'], [15, 'top-view'], [40, 'moving-around'], [70, 'toes'], [90, 'almost']]; let mi = 0; const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    const st = await page.evaluate(() => window.__footfitGuided ? { ...window.__footfitGuided } : null);
    if (!st) break;
    if (st.stage === 'topDone') { await page.waitForTimeout(1300); await shot(`${lng}-11-top-complete`); break; }
    if (mi < marks.length && st.hint && st.hint !== 'wait' && st.progress >= marks[mi][0]) { await page.waitForTimeout(200); await shot(`${lng}-${String(6 + mi).padStart(2, '0')}-${marks[mi][1]}-${st.progress}pct`); mi++; }
    await page.waitForTimeout(250);
  }
  res.state = await page.evaluate(() => window.__footfitGuided && { ...window.__footfitGuided }); res.seconds = (Date.now() - t0) / 1000;
  await page.click('#gs-skip-side');
  await page.waitForSelector('#scan-ok, #scan-error', { timeout: 300000 }); await page.waitForTimeout(1500); await shot(`${lng}-12-result`);
  res.ok = !!(await page.$('#scan-ok')); res.card = (await page.textContent(res.ok ? '#scan-ok' : '#scan-error')).trim().replace(/\s+/g, ' ');
  res.length = res.ok ? await page.evaluate(() => +document.querySelector('#measure-form input[name=f_length]').value) : null;
  const stg = await storageAudit(page), bad = auditRequests(requests, o, scanStart);
  res.privacy = { badRequests: bad.length, live: stg.live, idb: stg.idb.length, cache: stg.cacheKeys.length, opfs: stg.opfs.length, mediaLike: stg.mediaLike, lsKeys: stg.lsKeys };
} catch (e) { res.error = e.message.split('\n')[0]; await shot(`${lng}-fail`); }
res.errors = errors; console.log(JSON.stringify(res, null, 1)); await browser.close(); srv.close();
