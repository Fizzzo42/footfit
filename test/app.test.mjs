// Node tests: every shoe type builds a valid, printable mesh; exports round-trip; scan pipeline accuracy bounds;
// mesh import; derived-data sanitising. Run: node --test test/
import test from 'node:test'; import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { initManifold, meshOf } from '../src/core/geometry.js';
import { buildShoe, buildFitTest, SHOE_TYPES, validateMesh, applyPlacement, to3MF, toSTL, clearanceMap, measureFoot } from '../src/core/index.js';
import { EU41, VARIANTS, foot, perturb } from '../scripts/testfeet.mjs';
import { synthTop, synthSide, synthVideo } from '../scripts/synth.mjs';
import { scanPhotos } from '../src/scan/pipeline.js';
import { scanVideo } from '../src/scan/video.js';
import { parseMeshFile, footFromMesh } from '../src/scan/mesh-import.js';
import { synthScan, toOBJ } from '../scripts/import-accuracy.mjs';
await initManifold();
const F = foot(EU41.R);
for (const type of Object.keys(SHOE_TYPES)) test(`shoe ${type}: watertight, single solid, fits X2D, toe room`, () => {
  const r = buildShoe(F, { type }); const m = meshOf(r.shoe); const v = validateMesh(m, { selfCheck: false });
  assert.equal(v.nonManifoldEdges, 0); assert.equal(v.solids, 1); assert.ok(v.placement.fits);
  const c = clearanceMap(F, r.last); assert.ok(c.toeTip >= 7.5 && c.toeTip <= 13, `toe room ${c.toeTip}`);
  for (const z of ['ball', 'instep', 'heel']) assert.ok(c.stats[z].min > -0.6, `${z} min ${c.stats[z].min}`);
});
test('3MF and STL exports are well-formed', () => {
  const r = buildShoe(F, { type: 'slide' }); const m = meshOf(r.shoe), v = validateMesh(m, { selfCheck: false }), p = applyPlacement(m, v.placement);
  const z = unzipSync(to3MF({ objects: [{ name: 'x', mesh: p }], title: 'x' })); const xml = strFromU8(z['3D/3dmodel.model']);
  assert.ok(z['[Content_Types].xml'] && z['_rels/.rels']); assert.equal((xml.match(/<triangle /g) || []).length, p.idx.length / 3);
  const stl = toSTL(p, 'x'); const n = (stl.byteLength ?? stl.length); assert.equal(n, 84 + 50 * p.idx.length / 3);
});
test('PLA fit test part valid', () => { const ft = buildFitTest(F, { toeRoom: 10 }); const v = validateMesh(meshOf(ft.part), { selfCheck: false }); assert.equal(v.solids, 1); assert.equal(v.nonManifoldEdges, 0); assert.ok(v.placement.fits); });
test('photo scan accuracy (synthetic, perturbed foot)', () => {
  const g = perturb(foot(VARIANTS.narrow), 4), gt = measureFoot(g); const st = synthTop(g, 'L', { seed: 77 }), ss = synthSide(g, 'L', { seed: 78 });
  const r = scanPhotos({ top: st.img, side: ss.img }, { foot: 'L', paper: 'A4', f35Top: st.cam.f35, f35Side: ss.cam.f35 }); assert.ok(r.ok, r.reason);
  assert.ok(Math.abs(r.measurements.length - gt.length) < 2, 'length'); assert.ok(Math.abs(r.measurements.ballWidth - gt.ballWidth) < 2, 'ball');
  assert.ok(Math.abs(r.measurements.instepHeight - gt.instepHeight) < 3.5, 'instep');
});
test('video scan accuracy (synthetic clip, no EXIF)', () => {
  const g = perturb(foot(VARIANTS.eu41R), 5), gt = measureFoot(g); const v = synthVideo(g, 'R', { seed: 5, nTop: 10, nSide: 4 });
  const r = scanVideo({ topFrames: v.top, sideFrames: v.side }, { foot: 'R', paper: 'A4' }); assert.ok(r.ok, r.reason);
  assert.ok(Math.abs(r.measurements.length - gt.length) < 2.5, `length ${r.measurements.length - gt.length}`); assert.ok(Math.abs(r.measurements.ballWidth - gt.ballWidth) < 2.5, 'ball');
});
test('3D scan import (OBJ, metres, Y-up, noisy)', () => {
  const g = perturb(foot(VARIANTS.wide), 2), gt = measureFoot(g); const s = synthScan(g, 'R', 9);
  const mesh = parseMeshFile('x.obj', toOBJ(s)); const r = footFromMesh(mesh, { side: 'R' }); assert.ok(r.foot);
  const m = measureFoot(r.foot); assert.ok(Math.abs(m.length - gt.length) < 1.5); assert.ok(Math.abs(m.ballWidth - gt.ballWidth) < 1.5);
});
test('photo of a blank floor is rejected', () => {
  const img = { width: 800, height: 600, data: new Uint8ClampedArray(800 * 600 * 4).fill(120) }; const r = scanPhotos({ top: img }, { foot: 'R', paper: 'A4' }); assert.equal(r.ok, false);
});
