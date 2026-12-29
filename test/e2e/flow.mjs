// Full user journey in headless Chromium (mobile viewport): profile -> 3D-scan import (OBJ) -> foot view -> design
// (preset, remix) -> build + validation + clearance -> downloads (3MF/STL checked) -> PLA fit test -> feedback ->
// revision history -> revert -> export/import profile -> delete all. Also asserts the privacy audit throughout.
import fs from 'node:fs'; import { unzipSync, strFromU8 } from 'fflate';
import { start } from '../../scripts/serve.mjs';
import { CI_MODE, outFile, originOf, launch, auditRequests, storageAudit } from './lib.mjs';
const base = process.argv[2] && process.argv[2] !== 'local' ? process.argv[2].replace(/\/$/, '') : null;
const srv = base ? null : await start(); const origin = base || originOf(srv);
const { browser, ctx, page, requests, errors } = await launch(); const R = {}; const tag = Date.now() % 1e5;
const shot = (n) => CI_MODE && !n.startsWith('fail') ? null : page.screenshot({ path: `scratch/shots/flow-${n}-${tag}.png`, fullPage: true });
const step = async (name, fn) => { const t = Date.now(); try { R[name] = { ok: true, ...(await fn() || {}) }; } catch (e) { R[name] = { ok: false, err: e.message.split('\n')[0] }; await shot('fail-' + name); } R[name].s = (Date.now() - t) / 1000; console.log(name, JSON.stringify(R[name])); };
const gt = JSON.parse(fs.readFileSync('test/fixtures/scan3d/gt.json', 'utf8'));
await step('profile', async () => { await page.goto(origin + '/'); await page.fill('input[name=name]', 'Flow'); await page.click('form button.primary'); await page.waitForSelector('.foot'); });
await step('import3d', async () => {
  await page.click('a[href="#/scan/R"]'); await page.click('#accept-privacy'); await page.click('#m-import');
  await page.setInputFiles('#mesh-file', 'test/fixtures/scan3d/foot_R.obj'); await page.waitForSelector('#scan-ok, #scan-error', { timeout: 120000 });
  if (await page.$('#scan-error')) throw new Error(await page.textContent('#scan-error'));
  const v = await page.evaluate(() => Object.fromEntries(['length', 'ballWidth', 'heelWidth', 'instepHeight'].map((k) => [k, +document.querySelector(`#measure-form input[name=f_${k}]`).value])));
  return { err: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, +(x - gt.measurements[k]).toFixed(1)])) };
});
await step('manualCorrection', async () => { await page.click('#measure-details summary'); await page.fill('input[name=f_ballWidth]', String((gt.measurements.ballWidth + 1).toFixed(1))); await page.click('#measure-form button'); await page.waitForTimeout(800); const v = +(await page.inputValue('input[name=f_ballWidth]')); return { ballWidthAfter: v, target: +(gt.measurements.ballWidth + 1).toFixed(1) }; });
await step('mirrorLeft', async () => { await page.goto(origin + '/#/profile'); await page.click('#mirror-L'); await page.waitForTimeout(300); return { leftScanned: !!(await page.$('a[href="#/foot/L"]')) }; });
await step('design', async () => {
  await page.goto(origin + '/#/pick'); await page.waitForSelector('.preset img'); await page.waitForTimeout(1500); const n = await page.$$eval('.preset img', (a) => a.filter((i) => i.complete && i.naturalWidth > 0).length);
  const all = await page.$$eval('.preset', (a) => a.length); await page.click('.filter button:has-text("Sneaker")'); const sn = await page.$$eval('.preset', (a) => a.length);
  await page.click('.preset[data-id="daily-sneaker"]'); await page.waitForSelector('#build'); if (CI_MODE) await page.evaluate(() => { Math.random = () => 0.4242; }); // deterministic design in CI
  await page.click('#remix'); await page.waitForTimeout(300); await shot('design'); return { thumbsLoaded: n, presets: all, sneakers: sn };
});
let files = {};
await step('build', async () => {
  await page.click('#build'); await page.waitForSelector('#validation', { state: 'attached', timeout: 300000 }); await page.waitForTimeout(1500); await shot('built');
  const val = await page.textContent('#validation'); const cl = await page.$$eval('#clearance-table tbody tr', (rs) => rs.map((r) => [...r.children].map((c) => c.textContent)));
  return { validation: val, clearance: cl };
});
await step('downloads', async () => {
  const btns = await page.$$('#downloads button'); const out = [];
  for (const b of btns) { const [d] = await Promise.all([page.waitForEvent('download'), b.click()]); const p = await d.path(); const buf = fs.readFileSync(p); const name = d.suggestedFilename();
    let info = { name, bytes: buf.length };
    if (name.endsWith('.3mf')) { const z = unzipSync(new Uint8Array(buf)); const xml = strFromU8(z['3D/3dmodel.model']); info.triangles = (xml.match(/<triangle /g) || []).length; info.objects = (xml.match(/<object /g) || []).length; info.bambuConfig = Object.keys(z).filter((k) => /Metadata\//.test(k)); }
    if (name.endsWith('.stl')) info.triangles = (buf.length - 84) / 50;
    out.push(info); files[name] = buf; }
  return { files: out };
});
await step('dudeBrief', async () => {
  await page.goto(origin + '/#/dude'); await page.fill('#dude-wishes', 'soft summer slide, breathable'); await page.click('.chips button:has-text("Slide")');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dude-brief')]); const txt = fs.readFileSync(await d.path(), 'utf8'); const j = JSON.parse(txt);
  const keys = new Set(); (function walk(o) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.add(k); walk(v); } })(j);
  const media = [...keys].filter((k) => /photo|image|video|frame|blob|pixel/i.test(k)); await shot('dude');
  return { file: d.suggestedFilename(), bytes: txt.length, format: j.format, type: j.request.type, wishes: j.request.wishes, feet: Object.keys(j.feet), mediaKeys: media, dataUrls: /data:(image|video)/.test(txt), notice: await page.isVisible('#brief-privacy') };
});
for (const [nm, file] of [['importDesignJson', 'samples/dude/dude_slide_R.footfit-design.json'], ['import3mf', 'samples/dude/dude_sneaker_R.3mf']]) await step(nm, async () => {
  if (!fs.existsSync(file)) throw new Error('missing ' + file);
  await page.goto(origin + '/#/import-design'); await page.click('.chips button:has-text("Right")').catch(() => {});
  await page.setInputFiles('#design-file', file); await page.waitForSelector('#validation', { state: 'attached', timeout: 400000 }); await page.waitForTimeout(1500); await shot(nm);
  const cl = await page.$$eval('#clearance-table tbody tr', (rs) => rs.map((r) => [...r.children].map((c) => c.textContent))); const st = await page.textContent('.status');
  return { status: st, clearance: cl, downloads: await page.$$eval('#downloads button', (b) => b.length) };
});
await step('fittest', async () => {
  await page.goto(origin + '/#/fittest'); await page.click('#make-fittest'); await page.waitForSelector('.viewer canvas', { timeout: 120000 }); await page.waitForTimeout(800);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("⬇ 3MF")')]); return { file: d.suggestedFilename(), bytes: fs.statSync(await d.path()).size };
});
await step('feedback', async () => {
  await page.click('#feedback button[data-z="toe"][data-v="tight"]'); await page.click('#feedback button[data-z="heel"][data-v="loose"]'); await page.click('#apply-feedback'); await page.waitForTimeout(600);
  const hist = await page.$$eval('#history li', (l) => l.map((x) => x.textContent.slice(0, 160))); await shot('feedback'); return { history: hist };
});
await step('revert', async () => { const b = await page.$$('#history li button'); await b[b.length - 1].click(); await page.waitForTimeout(500); return { entries: (await page.$$('#history li')).length }; });
await step('exportImport', async () => {
  await page.goto(origin + '/#/profile'); await page.click('details summary'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export")')]); const txt = fs.readFileSync(await d.path(), 'utf8');
  const j = JSON.parse(txt); await page.setInputFiles('input[type=file][accept*=json]', await d.path()); await page.waitForTimeout(800);
  return { bytes: txt.length, hasMedia: /data:image|base64/.test(txt), profiles: (await storageAudit(page)).lsBytes, format: j.format };
});
await step('privacy', async () => { const st = await storageAudit(page); const bad = auditRequests(requests, origin); return { bad: bad.length, badList: bad.slice(0, 3), mediaLike: st.mediaLike, idb: st.idb, caches: st.cacheKeys, opfs: st.opfs, live: st.live, totalRequests: requests.length, methods: [...new Set(requests.map((r) => r.method))], origins: [...new Set(requests.map((r) => new URL(r.url).origin))] }; });
await step('deleteAll', async () => { await page.goto(origin + '/#/privacy'); await page.click('#delete-all'); await page.waitForTimeout(800); const st = await storageAudit(page); return { lsKeys: st.lsKeys, idb: st.idb, caches: st.cacheKeys }; });
R.errors = errors; console.log('errors', errors);
await browser.close(); if (srv) srv.close();
fs.writeFileSync(outFile(`e2e-flow${base ? '-live' : ''}.json`), JSON.stringify({ date: new Date().toISOString(), origin, steps: R }, null, 1));
