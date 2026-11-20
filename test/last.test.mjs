import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footFromParams, measureFoot, setMeasurement, makeLast, measureLast, clearanceMap, footSectionsForMesh, applyFeedback, sizeLabels, euToFoot, footToEU, initManifold, loft } from '../src/core/index.js';
import { lastStations } from '../src/core/last.js';
import { polyPerimeter } from '../src/core/math.js';
import { VARIANTS, EU41 } from '../scripts/testfeet.mjs';

test('foot model reproduces measurement inputs (round trip)', () => {
  for (const [name, p] of Object.entries(VARIANTS)) {
    const m = measureFoot(footFromParams(p));
    assert.equal(m.length, p.length, name);
    assert.ok(Math.abs(m.ballWidth - p.ballWidth) < 0.8, `${name} ball ${m.ballWidth} vs ${p.ballWidth}`);
    assert.ok(Math.abs(m.heelWidth - p.heelWidth) < 0.8, `${name} heel ${m.heelWidth}`);
    assert.ok(Math.abs(m.archHeight - p.archHeight) < 0.6, `${name} arch ${m.archHeight}`);
    assert.ok(Math.abs(m.instepHeight - p.instepHeight) < 0.3, `${name} instep`);
    assert.equal(m.toeShape, p.toeShape, `${name} toe shape`);
  }
});

test('manual corrections hit their target and stay local', () => {
  const f = footFromParams(VARIANTS.eu41R), m0 = measureFoot(f);
  for (const [k, v] of [['ballWidth', 104], ['heelWidth', 62], ['archHeight', 18], ['instepHeight', 70], ['toeBoxHeight', 29], ['length', 265]]) {
    const g = setMeasurement(f, k, v), m = measureFoot(g);
    assert.ok(Math.abs(m[k] - v) < 0.3, `${k}: ${m[k]} vs ${v}`);
    if (k === 'ballWidth') assert.ok(Math.abs(m.heelWidth - m0.heelWidth) < 0.5, 'heel unchanged when ball edited');
  }
});

test('last allowances: toe room, girth ease per fit, heel', () => {
  const f = footFromParams(VARIANTS.eu41R), fm = measureFoot(f);
  for (const fit of ['snug', 'regular', 'roomy']) {
    const last = makeLast(f, { fit, toeRoom: 10, printableRoof: false });
    const lm = measureLast(last);
    assert.ok(Math.abs(lm.length - (fm.length + 10 + 0.5)) < 0.01, 'length = foot + toe room + heel allowance');
    const raw = polyPerimeter(last.section(0.72 * f.length));
    const pct = (raw / polyPerimeter(last.rawSection(0.72 * f.length)) - 1) * 100;
    assert.ok(Math.abs(pct - last.ease.ballEasePct) < 0.15, `${fit} ball girth ease ${pct} vs ${last.ease.ballEasePct}`);
  }
  const s = makeLast(f, { fit: 'snug' }), r = makeLast(f, { fit: 'roomy' });
  assert.ok(measureLast(r).ballGirth > measureLast(s).ballGirth + 8, 'roomy > snug by a real margin');
});

test('the last is built from the individual foot, not a scaled default', () => {
  const a = footFromParams({ ...VARIANTS.eu41R }), b = footFromParams({ ...VARIANTS.eu41R, ballWidth: 108, heelWidth: 62, archHeight: 20 });
  const la = makeLast(a, {}), lb = makeLast(b, {});
  const w = (l, x) => { const p = l.section(x); return Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])); };
  assert.ok(w(lb, 0.72 * 262) - w(la, 0.72 * 262) > 6.5, 'ball width follows the foot');
  assert.ok(w(lb, 0.12 * 262) < w(la, 0.12 * 262) - 3, 'heel width follows the foot independently');
  // left/right differences survive
  const L = makeLast(footFromParams(EU41.L), {}), R = makeLast(footFromParams(EU41.R), {});
  assert.ok(Math.abs((w(R, 0.72 * 262) - w(L, 0.72 * 259)) - (EU41.R.ballWidth - EU41.L.ballWidth)) < 0.8);
  assert.ok(Math.abs(measureLast(R).length - measureLast(L).length - 3) < 0.01);
});

test('clearance map: no pressure anywhere for regular fit, all test feet', () => {
  for (const [name, p] of Object.entries(VARIANTS)) {
    const f = footFromParams(p);
    for (const roof of [false, true]) {
      const c = clearanceMap(f, makeLast(f, { fit: 'regular', toeRoom: 10, printableRoof: roof }));
      for (const z of ['toe', 'ball', 'instep', 'arch', 'heel']) assert.ok(c.stats[z].min > -0.25, `${name} ${z} min ${c.stats[z].min}`);
      assert.ok(c.stats.heel.mean < 1.5 && c.stats.ball.mean < 3, `${name} not loose`);
      assert.equal(c.toeTip, 10);
    }
  }
});

test('snug fit compresses the ball slightly (foaming TPU stretches), roomy never presses', () => {
  const f = footFromParams(VARIANTS.eu41R);
  const s = clearanceMap(f, makeLast(f, { fit: 'snug', printableRoof: false })), r = clearanceMap(f, makeLast(f, { fit: 'roomy', printableRoof: false }));
  assert.ok(s.stats.ball.min < 0 && s.stats.ball.min > -1.5, `snug ${s.stats.ball.min}`);
  assert.ok(r.stats.ball.min > 0.4 && r.stats.ball.mean > s.stats.ball.mean + 1.5);
});

test('interference volume foot minus cavity is ~0 (manifold booleans)', async () => {
  await initManifold();
  const f = footFromParams(VARIANTS.eu41R), last = makeLast(f, {});
  const xs = lastStations(last), lm = loft(xs, xs.map(last.section));
  const fs = footSectionsForMesh(f), fmm = loft(fs.xs, fs.secs);
  const inter = fmm.subtract(lm).volume();
  assert.ok(inter / fmm.volume() < 1e-4, `interference ${inter} mm3`);
});

test('feedback loop adjusts the right parameters and clamps', () => {
  let a = applyFeedback({}, { toe: 'tight', arch: 'tight', heel: 'loose' });
  assert.ok(a.toeRoom > 0 && a.archSupport < 0 && a.heelEase < 0);
  for (let i = 0; i < 20; i++) a = applyFeedback(a, { toe: 'tight' });
  assert.ok(a.toeRoom <= 10);
  const f = footFromParams(VARIANTS.eu41R);
  const before = clearanceMap(f, makeLast(f, {})), after = clearanceMap(f, makeLast(f, { adjust: applyFeedback({}, { ball: 'tight' }) }));
  assert.ok(after.stats.ball.mean > before.stats.ball.mean + 0.3);
});

test('size conversions', () => {
  assert.equal(sizeLabels(262).eu, 41.5); assert.ok(Math.abs(footToEU(euToFoot(41)) - 41) < 1e-9);
  assert.equal(sizeLabels(262).uk, 7.5);
});
