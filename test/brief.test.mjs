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
