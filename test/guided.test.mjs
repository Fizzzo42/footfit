// Guided live scan: coverage ring, quality gates, hints, live analysis of synthetic camera poses, lens choice.
import test from 'node:test'; import assert from 'node:assert/strict';
import { SECTORS, Coverage, assess, hint, sectorOf, nextTarget, screenAngle } from '../src/scan/coverage.js';
import { analyzeLive } from '../src/scan/live.js';
import { pickMainLens } from '../web/src/media.js';
import { synthTop } from '../scripts/synth.mjs';
import { EU41, foot } from '../scripts/testfeet.mjs';

const good = (sector = 'top', extra = {}) => ({ w: 270, h: 480, light: 120, paper: { ok: true, corners: [[0, 0], [1, 0], [1, 1], [0, 1]], area: 0.4, sharp: 0.6, motion: 0.01 }, pose: { height: 450, tilt: sector === 'top' ? 3 : 25, az: { top: 0, inner: -100, innerToe: -45, toe: 0, outerToe: 45, outer: 100 }[sector] ?? 0, sector }, foot: { ok: true, wall: true, toeGap: 30 }, ...extra });

test('sector classification from tilt/azimuth', () => {
  assert.equal(sectorOf(5, 0), 'top'); assert.equal(sectorOf(25, 0), 'toe'); assert.equal(sectorOf(25, 40), 'outerToe'); assert.equal(sectorOf(25, -40), 'innerToe');
  assert.equal(sectorOf(25, 100), 'outer'); assert.equal(sectorOf(25, -100), 'inner'); assert.equal(sectorOf(25, 170), 'heel'); assert.equal(sectorOf(60, 0), 'low');
});
test('coverage tracker: needs per sector, min spacing, progress, completion', () => {
  const c = new Coverage({ minGapMs: 300 }); assert.equal(c.progress(), 0);
  assert.deepEqual(c.offer('top', 0), { accepted: true, completed: false });
  assert.equal(c.offer('top', 100).accepted, false, 'too soon after the previous frame');
  c.offer('top', 400); assert.deepEqual(c.offer('top', 800), { accepted: true, completed: true }); assert.equal(c.offer('top', 1200).accepted, false, 'sector full');
  assert.equal(c.offer('heel', 0).accepted, false); assert.equal(c.offer('low', 0).accepted, false);
  let t = 2000; for (const s of SECTORS) while (!c.full(s.id)) { c.offer(s.id, t); t += 400; }
  assert.ok(c.done()); assert.equal(c.progress(), 1); assert.deepEqual(c.summary().done, SECTORS.length);
});
test('quality gates: dark, sheet missing/cut, blur, moving, foot checks, framing', () => {
  assert.ok(assess(good()).ok);
  assert.deepEqual(assess(good('top', { light: 30 })).issues.includes('dark'), true);
  assert.deepEqual(assess({ light: 120, paper: { ok: false, reason: 'no-paper' } }).issues, ['noPaper']);
  assert.deepEqual(assess({ light: 120, paper: { ok: false, reason: 'paper-cut-off' } }).issues, ['cut']);
  const g = good(); g.paper.sharp = 0.1; assert.ok(assess(g).issues.includes('blur'));
  const m = good(); m.paper.motion = 0.2; assert.ok(assess(m).issues.includes('moving'));
  assert.ok(assess(good(), { rotationRate: 120 }).issues.includes('moving'));
  assert.ok(assess(good('top', { foot: { ok: false } })).issues.includes('noFoot'));
  assert.ok(assess(good('top', { foot: { ok: true, wall: false, toeGap: 30 } })).issues.includes('heelWall'));
  assert.ok(assess(good('top', { foot: { ok: true, wall: true, toeGap: 1 } })).issues.includes('toesOff'));
  const close = good(); close.pose.height = 150; assert.ok(assess(close).issues.includes('tooClose'));
  const low = good('toe'); low.pose.sector = 'low'; assert.ok(assess(low).issues.includes('tooLow'));
});
test('hints: issue first, then overhead, then nearest missing ring sector with screen direction', () => {
  const c = new Coverage({ minGapMs: 0 });
  assert.equal(hint(c, good('top', { light: 20 }), assess(good('top', { light: 20 }))).key, 'dark');
  assert.deepEqual(hint(c, good('top'), assess(good('top'))), { key: 'hold', target: 'top' });
  for (let i = 0; i < 3; i++) c.offer('top', i);
  assert.equal(hint(c, good('top'), assess(good('top'))).key, 'tiltTo');
  const r = good('toe'); assert.equal(hint(c, r, assess(r)).key, 'hold');
  c.offer('toe', 10); c.offer('toe', 20);
  const hR = hint(c, r, assess(r), { side: 'R' }), hL = hint(c, r, assess(r), { side: 'L' });
  assert.equal(hR.key, 'moveTo'); assert.ok(['innerToe', 'outerToe'].includes(hR.target)); assert.notEqual(hR.dir, hL.dir, 'ring is mirrored for the left foot');
  assert.equal(nextTarget(c, good('outer').pose), 'outer');
  assert.ok(Math.abs(screenAngle(90, 'R') - Math.PI / 2) < 1e-9 && Math.abs(screenAngle(90, 'L') + Math.PI / 2) < 1e-9);
});
function down(img, k) { const W = Math.round(img.width / k), H = Math.round(img.height / k), o = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) s += img.data[((y * k + dy) * img.width + x * k + dx) * 4 + c]; o[(y * W + x) * 4 + c] = s / k / k; } return { width: W, height: H, data: o }; }
for (const side of ['R', 'L']) test(`live analysis puts synthetic camera poses in the right sector (${side} foot)`, () => {
  const F = foot(EU41[side]), sg = side === 'R' ? -1 : 1;
  for (const [tilt, az, h, want] of [[2, 0, 450, 'top'], [20, -80, 560, 'inner'], [25, -45, 470, 'innerToe'], [25, 0, 460, 'toe'], [25, 45, 470, 'outerToe'], [20, 80, 560, 'outer']]) {
    const r0 = h * Math.tan(tilt * Math.PI / 180), a = az * Math.PI / 180;
    const s = synthTop(F, side, { seed: 3, W: 540, H: 960, pose: { eye: [-20 + r0 * Math.cos(a), sg * r0 * Math.sin(a), h], target: [-15, 0, 0] }, fRel: 0.8 });
    const r = analyzeLive(down(s.img, 2), { side });
    assert.ok(r.paper.ok, `${want}: sheet`); assert.equal(r.pose.sector, want, `${tilt}/${az} -> ${JSON.stringify(r.pose)}`);
    const a2 = assess(r); assert.ok(a2.ok, `${want}: ${a2.issues}`);
  }
});
test('live analysis flags an outline hidden by the leg (unreliable pose)', () => {
  const F = foot(EU41.L), h = 540, r0 = h * Math.tan(25 * Math.PI / 180), a = -100 * Math.PI / 180;
  const s = synthTop(F, 'L', { seed: 3, W: 540, H: 960, pose: { eye: [-20 + r0 * Math.cos(a), r0 * Math.sin(a), h], target: [-15, 0, 0] }, fRel: 0.8 });
  const r = analyzeLive(down(s.img, 2), { side: 'L' }); assert.ok(r.paper.ok); assert.deepEqual(assess(r).issues, ['occluded']);
});
test('live analysis rejects a blank floor and a dark/blurred view', () => {
  const blank = { width: 270, height: 480, data: new Uint8ClampedArray(270 * 480 * 4).fill(110) };
  assert.equal(assess(analyzeLive(blank)).ok, false);
  const s = synthTop(foot(EU41.R), 'R', { seed: 3, W: 270, H: 480, pose: { eye: [-20, 0, 450], target: [-10, 0, 0] }, fRel: 0.8 }).img;
  const { width: W, height: H, data } = s, b = new Uint8ClampedArray(data.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { let t = 0; for (let k = -4; k <= 4; k++) t += data[(y * W + Math.min(W - 1, Math.max(0, x + k))) * 4 + c]; b[(y * W + x) * 4 + c] = t / 9; }
  assert.ok(assess(analyzeLive({ width: W, height: H, data: b })).issues.includes('blur'));
  const dark = { width: W, height: H, data: data.map((v, i) => (i % 4 === 3 ? v : v * 0.3)) };
  assert.ok(assess(analyzeLive(dark)).issues.includes('dark'));
});
test('camera lens choice prefers the plain main lens (iPhone labels)', () => {
  const dev = (label, id) => ({ kind: 'videoinput', label, deviceId: id });
  const ios = [dev('Front Camera', 'f'), dev('Back Dual Wide Camera', 'dw'), dev('Back Ultra Wide Camera', 'uw'), dev('Back Camera', 'main')];
  assert.equal(pickMainLens(ios, 'Back Dual Wide Camera'), 'main'); assert.equal(pickMainLens(ios, 'Back Camera'), null);
  assert.equal(pickMainLens([dev('Rückseitige Dual-Weitwinkelkamera', 'dw'), dev('Rückkamera', 'm')], 'Rückseitige Dual-Weitwinkelkamera'), 'm');
  assert.equal(pickMainLens([dev('fake_device_0', 'x')], 'fake_device_0'), null);
});
