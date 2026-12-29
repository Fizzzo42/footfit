// CI entry point for the browser tests: generates synthetic fixtures, runs every e2e script and asserts on the results.
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
import { EU41, foot } from '../../scripts/testfeet.mjs';
import { synthScan, toOBJ } from '../../scripts/import-accuracy.mjs';
import { measureFoot } from '../../src/core/foot.js';

const OUT = 'scratch/e2e';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync('scratch/shots', { recursive: true });
const env = { ...process.env, PORT: '0', FOOTFIT_E2E_OUT: OUT };
const run = (...args) => { console.log('\n=== node ' + args.join(' ')); execFileSync(process.execPath, args, { stdio: 'inherit', env, timeout: 20 * 60_000 }); };

// Synthetic fixtures only (never real foot data).
const g = foot(EU41.R);
fs.mkdirSync('test/fixtures/scan3d', { recursive: true });
fs.writeFileSync('test/fixtures/scan3d/foot_R.obj', toOBJ(synthScan(g, 'R', 9)));
fs.writeFileSync('test/fixtures/scan3d/gt.json', JSON.stringify({ side: 'R', measurements: measureFoot(g) }));
if (!fs.existsSync('test/fixtures/eu41R-1/gt.json')) run('scripts/gen-fixtures.mjs', 'eu41R:1');
if (!fs.existsSync('test/fixtures/orbit/gt.json')) run('scripts/gen-orbit.mjs');

const near = (err, limits, what) => { for (const [k, lim] of Object.entries(limits)) assert.ok(Math.abs(err[k]) <= lim, what + ': ' + k + ' off by ' + err[k] + ' mm'); };
const load = (n) => JSON.parse(fs.readFileSync(OUT + '/' + n, 'utf8'));

run('test/e2e/pages.mjs');

run('test/e2e/flow.mjs', 'local');
const S = load('e2e-flow.json').steps;
for (const [k, v] of Object.entries(S)) if (k !== 'errors') assert.ok(v.ok, 'flow step ' + k + ': ' + v.err);
assert.deepEqual(S.errors, []);
near(S.import3d.err, { length: 3, ballWidth: 3, heelWidth: 4, instepHeight: 4 }, 'import3d');
assert.equal(S.manualCorrection.ballWidthAfter, S.manualCorrection.target);
assert.ok(S.mirrorLeft.leftScanned);
assert.ok(S.design.presets >= 48 && S.design.sneakers > 0 && S.design.sneakers < S.design.presets && S.design.thumbsLoaded > 0);
assert.match(S.build.validation, /Watertight: ✓/);
assert.ok(S.build.clearance.length >= 4);
const files = S.downloads.files;
assert.ok(files.some((f) => f.name.endsWith('.3mf')) && files.some((f) => f.name.endsWith('.stl')), 'downloads include 3MF and STL');
for (const f of files) { assert.ok(f.bytes > 0); if (/\.(3mf|stl)$/.test(f.name)) assert.ok(f.triangles > 100, f.name); }
assert.equal(S.dudeBrief.format, 'footfit-brief'); assert.equal(S.dudeBrief.type, 'slide');
assert.deepEqual(S.dudeBrief.feet.sort(), ['L', 'R']); assert.deepEqual(S.dudeBrief.mediaKeys, []);
assert.equal(S.dudeBrief.dataUrls, false); assert.ok(S.dudeBrief.notice);
for (const k of ['importDesignJson', 'import3mf']) { assert.ok(S[k].clearance.length >= 4 && S[k].downloads > 0, k); assert.match(S[k].status, /✓/, k); }
assert.match(S.fittest.file, /\.3mf$/); assert.ok(S.fittest.bytes > 1000);
assert.ok(S.feedback.history.some((h) => /Feedback/.test(h)));
assert.ok(S.revert.entries >= S.feedback.history.length);
assert.equal(S.exportImport.format, 'footfit-profile'); assert.equal(S.exportImport.hasMedia, false);
assert.equal(S.privacy.bad, 0); assert.equal(S.privacy.mediaLike, false); assert.equal(S.privacy.live, 0);
for (const k of ['idb', 'caches', 'opfs']) assert.deepEqual(S.privacy[k], []);
for (const k of ['lsKeys', 'idb', 'caches']) assert.deepEqual(S.deleteAll[k], []);

run('test/e2e/scan.mjs', 'local', 'eu41R-1,orbit', 'video,photo,live');
const scan = load('e2e-scan.json');
const rows = scan.results.filter((r) => r.case);
assert.deepEqual(rows.map((r) => r.method).sort(), ['live', 'photo', 'video']);
for (const r of rows) {
  assert.ok(r.ok, r.method + ' scan: ' + r.reason);
  near(r.err, { length: 5, ballWidth: 4, instepHeight: 6 }, r.method);
  assert.ok(r.privacyOk, r.method + ' privacy');
  assert.deepEqual(r.afterDelete.lsKeys, []); assert.deepEqual(r.errors, []);
}
const sl = scan.results.find((r) => r.serverLog).serverLog;
assert.equal(sl.nonGet, 0); assert.equal(sl.withBody, 0);
console.log('\nAll e2e checks passed');
