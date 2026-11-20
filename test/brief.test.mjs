import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBrief, parseBrief, makeDesignFile, parseDesignFile, assertNoMedia } from '../src/core/brief.js';
import { EU41, foot } from '../scripts/testfeet.mjs';
import { applyWishes, RECIPES } from '../scripts/dude_design/recipes.mjs';
const prof = { name: 'T', feet: { L: null, R: { ...foot(EU41.R), side: 'R', source: 'video-top+side' } }, adjust: { R: { ballEasePct: 1.5 } }, revisions: [{ side: 'R', ts: 1, feedback: { ball: 'tight' } }] };
test('brief carries numbers only and round-trips', () => {
  const b = makeBrief(prof, { type: 'slide', wishes: 'soft please', side: 'R', style: { upperPattern: 'waves', preset: 'x' } });
  assert.equal(b.format, 'footfit-brief'); assert.ok(b.feet.R && !b.feet.L); assert.equal(b.adjust.R.ballEasePct, 1.5);
  assert.deepEqual(b.feedback.R[0].zones, { ball: 'tight' }); assert.ok(!('preset' in b.request.style));
  assert.match(b.privacy, /No photos/); const txt = JSON.stringify(b); assert.ok(txt.length < 200000);
  assert.ok(!/data:image|data:video/.test(txt)); const p = parseBrief(txt); assert.equal(p.request.type, 'slide');
});
test('media is rejected', () => {
  assert.throws(() => assertNoMedia({ a: { photo: 'x' } })); assert.throws(() => assertNoMedia({ a: 'data:image/png;base64,AAA' }));
  assert.throws(() => assertNoMedia({ a: new Uint8Array(4) })); assert.throws(() => parseBrief({ format: 'nope' }));
});
test('design file + wishes', () => {
  const d = makeDesignFile({ name: 'n', side: 'R', design: RECIPES.sneaker.design });
  assert.equal(parseDesignFile(JSON.stringify(d)).design.type, 'sneaker'); assert.throws(() => parseDesignFile('{"format":"footfit-design","design":{"type":"rocket"}}'));
  const w = applyWishes(RECIPES.sneaker.design, 'bitte weich und mit Grip'); assert.equal(w.design.cushioning, 'soft'); assert.equal(w.design.tread, 'lugs'); assert.equal(w.notes.length, 2);
  assert.ok(w.design.premium.gyroid);
});
import { initManifold, meshOf, mirrorY } from '../src/core/geometry.js';
import { buildShoe, validateMesh, applyPlacement, to3MF, clearanceMap, X2D } from '../src/core/index.js';
import { parse3MF, makeFrame, unplace, posedFoot, meshClearance, zoneStats } from '../src/core/meshfit.js';
test('imported 3MF: frame round-trip + mesh clearance matches the last-based clearance', async () => {
  await initManifold(); const f = foot(EU41.R); const r = buildShoe(f, { type: 'slide' }); const m = mirrorY(meshOf(r.shoe)); const v = validateMesh(m, { selfCheck: false });
  let zmin = Infinity; for (let i = 2; i < m.pos.length; i += 3) zmin = Math.min(zmin, m.pos[i]);
  const u8 = to3MF({ objects: [{ name: 'x', mesh: applyPlacement(m, v.placement) }], meta: { 'footfit:frame': JSON.stringify(makeFrame({ ...v.placement, zmin }, X2D, 'R', r.sZ, r.LL, -12)) } });
  const p = parse3MF(u8); assert.equal(p.frame.side, 'R'); const back = unplace(p.mesh, p.frame);
  const pf = posedFoot(f, p.frame); const st = zoneStats(meshClearance(back, pf.pts), pf.zones); const ref = clearanceMap(f, r.last).stats;
  for (const z of ['toe', 'ball', 'heel']) assert.ok(Math.abs(st[z].min - ref[z].min) < 0.6, `${z} ${st[z].min} vs ${ref[z].min}`);
});
