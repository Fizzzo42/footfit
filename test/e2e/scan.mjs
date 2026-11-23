// Headless end-to-end scan test in Chromium: real UI, real files (synthetic JPEG photos with EXIF, H.264 videos,
// Y4M fake camera), the exact in-browser pipeline; measurements read back from the UI and compared to ground truth.
// Simultaneously audits privacy: every request (page + worker) and the server's own log, plus browser storage.
// usage: node test/e2e/scan.mjs [baseURL] [cases] [methods]
import fs from 'node:fs'; import path from 'node:path';
import { start, log as serverLog } from '../../scripts/serve.mjs';
import { launch, auditRequests, storageAudit } from './lib.mjs';
const base = process.argv[2] && process.argv[2] !== 'local' ? process.argv[2].replace(/\/$/, '') : null;
const cases = (process.argv[3] || fs.readdirSync('test/fixtures').filter((c) => fs.existsSync(`test/fixtures/${c}/top.jpg`) || fs.existsSync(`test/fixtures/${c}/orbit_R.y4m`)).join(',')).split(',');
const methods = (process.argv[4] || 'video,photo,live').split(',');
const srv = base ? null : await start(); const origin = base || 'http://127.0.0.1:8787';
const KEYS = ['length', 'ballWidth', 'heelWidth', 'instepHeight', 'toeBoxHeight', 'archHeight'];
const results = []; let allBad = [];
for (const cs of cases) for (const method of methods) {
  const isOrbit = fs.existsSync(`test/fixtures/${cs}/orbit_R.y4m`); if (isOrbit !== (method === 'live')) continue; // guided live scan: orbit clip (circles the foot like a user)
  const dir = path.resolve('test/fixtures', cs), gt = JSON.parse(fs.readFileSync(dir + '/gt.json', 'utf8'));
  const { browser, page, requests, errors } = await launch({ fakeVideo: method === 'live' ? dir + '/orbit_R.y4m' : null });
  const row = { case: cs, method, ok: false };
  try {
    await page.goto(origin + '/#/'); await page.fill('input[name=name]', 'E2E'); await page.click('form button.primary'); await page.waitForSelector('.foot');
    await page.click(`a[href="#/scan/${gt.side}"]`); await page.click('#accept-privacy');
    const scanStart = Date.now(); const t0 = Date.now();
    if (method === 'video') { await page.click('#m-video'); await page.setInputFiles('#video-top', dir + '/top.mp4'); await page.setInputFiles('#video-side', dir + '/side.mp4'); await page.click('#analyse'); }
    if (method === 'photo') { await page.click('#m-photo'); await page.setInputFiles('#photo-top', dir + '/top.jpg'); await page.setInputFiles('#photo-side', dir + '/side.jpg'); await page.click('#analyse'); }
    if (method === 'live') { await page.click('#m-guided'); await page.click('.gs-link'); await page.click('#gs-start');
      await page.waitForFunction(() => window.__footfitGuided && window.__footfitGuided.stage === 'topDone' || document.querySelector('#gs-finish-now'), null, { timeout: 120000 });
      if (await page.$('#gs-finish-now')) await page.click('#gs-finish-now'); await page.waitForSelector('#gs-skip-side', { timeout: 10000 }); await page.click('#gs-skip-side'); }
    await page.waitForSelector('#scan-ok, #scan-error', { timeout: 300000 }); row.seconds = (Date.now() - t0) / 1000;
    if (await page.$('#scan-error')) { row.reason = await page.textContent('#scan-error'); }
    else {
      row.ok = true; row.note = (await page.textContent('#scan-ok')).trim();
      const vals = await page.evaluate((K) => Object.fromEntries(K.map((k) => [k, +document.querySelector(`#measure-form input[name=f_${k}]`).value])), KEYS);
      row.err = Object.fromEntries(KEYS.map((k) => [k, +(vals[k] - gt.measurements[k]).toFixed(1)]));
      row.estimated = await page.evaluate(() => [...document.querySelectorAll('#measure-form tr')].filter((tr) => tr.querySelector('.badge.warn')).map((tr) => tr.querySelector('input')?.name));
    }
    await page.waitForTimeout(500);
    row.storage = await storageAudit(page);
    const bad = auditRequests(requests, origin, scanStart); row.badRequests = bad.length; allBad.push(...bad);
    row.requestsDuringScan = requests.filter((r) => r.t >= scanStart && !r.url.startsWith('blob:') && !r.url.startsWith('data:')).map((r) => `${r.method} ${new URL(r.url).pathname}`);
    row.privacyOk = bad.length === 0 && !row.storage.mediaLike && row.storage.idb.length === 0 && row.storage.cacheKeys.length === 0 && row.storage.opfs.length === 0 && row.storage.live === 0;
    // delete all
    await page.goto(origin + '/#/privacy'); await page.click('#delete-all'); await page.waitForTimeout(800);
    row.afterDelete = await storageAudit(page);
  } catch (e) { row.reason = 'TEST: ' + e.message.split('\n')[0]; await page.screenshot({ path: `scratch/shots/e2e-fail-${cs}-${method}-${Date.now() % 1e5}.png` }); }
  row.errors = errors.filter((e) => !/favicon/.test(e)); await browser.close();
  results.push(row); console.log(JSON.stringify({ case: row.case, method, ok: row.ok, s: row.seconds, err: row.err, reason: row.reason, est: row.estimated, privacyOk: row.privacyOk, bad: row.badRequests, during: row.requestsDuringScan, lsAfterDelete: row.afterDelete && row.afterDelete.lsKeys, errors: row.errors }));
}
if (srv) { const nonGet = serverLog.filter((r) => r.method !== 'GET' && r.method !== 'HEAD'), bodies = serverLog.filter((r) => r.bodyBytes > 0); console.log('server log:', serverLog.length, 'requests; non-GET', nonGet.length, '; with body', bodies.length); srv.close(); results.push({ serverLog: { n: serverLog.length, nonGet: nonGet.length, withBody: bodies.length } }); }
fs.mkdirSync('samples', { recursive: true }); fs.writeFileSync(`samples/e2e-scan${base ? '-live' : ''}.json`, JSON.stringify({ date: new Date().toISOString(), origin, results, badRequests: allBad }, null, 1));
