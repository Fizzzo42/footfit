// Worker policy, profile storage, translations, presets, STL/PLY parsing, EXIF and homography.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import sharp from 'sharp';
import worker from '../worker/index.js';
import { HEADERS, CSP } from '../worker/headers.js';
import { PRESETS, randomDesign, resolveDesign, SHOE_TYPES, OPTIONS, toSTL, parseSTL, measureFoot } from '../src/core/index.js';
import { parseMeshFile } from '../src/scan/mesh-import.js';
import { exifFocal, focalPxFrom35 } from '../src/scan/exif.js';
import { homography, apply, invert } from '../src/scan/homography.js';
import { STR, setLang, lang, t } from '../web/src/i18n.js';
import { EU41, foot } from '../scripts/testfeet.mjs';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = { documentElement: {} };
const store = await import('../web/src/store.js');

test('worker serves static files with security headers and strips query strings', async () => {
  const seen = []; const env = { ASSETS: { fetch: async (r) => { seen.push(r.url); return new Response('ok'); } } };
  const r = await worker.fetch(new Request('https://x.test/app.js?leak=1'), env);
  assert.deepEqual(seen, ['https://x.test/app.js']);
  for (const [k, v] of Object.entries(HEADERS)) assert.equal(r.headers.get(k), v);
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  assert.match((await worker.fetch(new Request('https://x.test/manifold.wasm'), env)).headers.get('cache-control'), /max-age=86400/);
  assert.match(CSP, /connect-src 'self'/); assert.match(CSP, /form-action 'none'/);
});
test('worker rejects every write method', async () => {
  const env = { ASSETS: { fetch: () => assert.fail('must not reach assets') } };
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await worker.fetch(new Request('https://x.test/', { method, body: 'x' }), env);
    assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET, HEAD');
  }
});
test('profiles: create, persist, cap revisions, delete, wipe', async () => {
  const a = store.newProfile('A'), b = store.newProfile('');
  assert.equal(b.name, 'Me'); assert.equal(store.active().id, b.id);
  assert.ok(JSON.parse(mem.get('footfit.v1')).profiles[a.id]);
  for (let i = 0; i < 55; i++) store.addRevision(a, 'R', 'n' + i);
  assert.equal(a.revisions.length, 50); assert.equal(a.revisions[0].note, 'n54');
  store.deleteProfile(b.id); assert.equal(store.active().id, a.id);
  await store.deleteAll(); assert.equal(mem.size, 0); assert.equal(store.active(), null);
});
test('profile import round-trips and drops unknown or media fields', () => {
  const p = store.newProfile('Round'); p.feet.R = { ...foot(EU41.R), photo: 'data:image/png;base64,AAAA' }; p.adjust.R = { toeRoom: 2, junk: 'x' }; p.extra = 'secret';
  const q = store.importProfile(store.exportProfile(p));
  assert.notEqual(q.id, p.id); assert.equal(q.name, 'Round'); assert.equal(q.extra, undefined); assert.equal(q.feet.R.photo, undefined);
  assert.deepEqual(q.adjust.R, { toeRoom: 2 });
  assert.ok(Math.abs(measureFoot(q.feet.R).length - measureFoot(p.feet.R).length) < 0.01);
  const bad = store.importProfile(JSON.stringify({ format: 'footfit-profile', profile: { feet: { L: { ...foot(EU41.L), length: 9000 } } } }));
  assert.equal(bad.feet.L, null);
  assert.throws(() => store.importProfile('{"format":"other"}'));
});
test('i18n: German covers English keys and falls back', () => {
  const missing = Object.keys(STR.en).filter((k) => !(k in STR.de));
  assert.deepEqual(missing, []);
  setLang('de'); assert.equal(lang(), 'de'); assert.equal(t('exportProfile'), 'Profil exportieren');
  setLang('xx'); assert.equal(lang(), 'en'); assert.equal(t('exportProfile'), 'Export profile');
});
test('every preset is unique, valid and has a thumbnail', () => {
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
  for (const type of Object.keys(SHOE_TYPES)) assert.ok(PRESETS.some((p) => p.type === type), type);
  for (const p of PRESETS) {
    assert.ok(SHOE_TYPES[p.type], p.id); assert.ok(fs.existsSync('web/thumbs/' + p.id + '.png'), 'thumbnail ' + p.id);
    for (const [k, v] of Object.entries(p)) if (Array.isArray(OPTIONS[k])) assert.ok(OPTIONS[k].includes(v), p.id + '.' + k + '=' + v);
  }
});
test('random designs are deterministic per seed; unknown types fall back', () => {
  for (const type of Object.keys(SHOE_TYPES)) { assert.deepEqual(randomDesign(type, 42), randomDesign(type, 42)); assert.equal(resolveDesign(randomDesign(type, 7)).type, type); }
  assert.equal(resolveDesign({ type: 'nope' }).type, 'sneaker');
});
test('mesh parsers: binary STL, ASCII STL, OBJ, PLY', () => {
  const tri = { pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx: new Uint32Array([0, 1, 2]) };
  const enc = (s) => new TextEncoder().encode(s);
  const meshes = [parseSTL(new Uint8Array(toSTL(tri, 't'))),
    parseMeshFile('a.stl', enc('solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n')),
    parseMeshFile('a.obj', enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')),
    parseMeshFile('a.ply', enc('ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n'))];
  for (const m of meshes) { assert.equal(m.pos.length, 9); assert.equal(m.idx.length, 3); }
  assert.throws(() => parseMeshFile('a.usdz', enc('')), /unsupported-format/);
});
test('EXIF focal length is read from JPEG', async () => {
  const img = sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } });
  const jpg = await img.clone().withExif({ IFD0: { Make: 'T' }, IFD2: { FocalLengthIn35mmFilm: '26' } }).jpeg().toBuffer();
  assert.equal(exifFocal(jpg).f35, 26);
  assert.equal(exifFocal(await img.clone().png().toBuffer()), null);
  assert.ok(Math.abs(focalPxFrom35(43.27, 300, 400) - 500) < 1e-6);
});
test('homography maps and inverts', () => {
  const src = [[0, 0], [210, 0], [210, 297], [0, 297]], dst = [[100, 80], [400, 100], [450, 500], [60, 480]];
  const H = homography(src, dst), I = invert(H);
  src.forEach((s, i) => { const d = apply(H, s), back = apply(I, d); for (let k = 0; k < 2; k++) { assert.ok(Math.abs(d[k] - dst[i][k]) < 1e-6); assert.ok(Math.abs(back[k] - s[k]) < 1e-6); } });
});
