// In-memory scan pipeline (browser + Node). Raw pixels are never stored or sent anywhere; the caller drops the
// image buffers right after these functions return. Only the fitted foot model (numbers) leaves this module.
//
// Capture protocol (what the app asks for):
//  TOP:  A4/Letter flat on the floor, one SHORT edge against a wall. Heel touches the wall, foot parallel to the
//        long edge. Photo from above (phone roughly level, ~40-60 cm up), all paper corners visible.
//  SIDE: the sheet upright against the wall (long edge on the floor). Outer edge of the foot touches the sheet.
//        Phone on the floor, ~50-70 cm away, looking at the inner (medial) side.
import { detectPaper } from './paper.js';
import { rectify, segmentFoot } from './segment.js';
import { cameraFromHomography, apply } from './homography.js';
import { binsFromMask, fitTop, fitSide } from './fitmodel.js';
import { measureFoot, setMeasurement } from '../core/foot.js';
import { focalPxFrom35, DEFAULT_F35 } from './exif.js';

function topGeometry(seg, paper, side) {
  const { mask, width: W, height: H, pxPerMm: s } = seg, [Lp] = paper.size;
  let x0 = Infinity, x1 = -Infinity; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { x0 = Math.min(x0, x / s); x1 = Math.max(x1, (x + 1) / s); }
  let dir, heelX, protocol = 'wall';
  if (x0 < 12 && x0 <= Lp - x1) { dir = 1; heelX = 0; } else if (Lp - x1 < 12) { dir = -1; heelX = Lp; } else { protocol = 'free'; dir = x0 < Lp - x1 ? 1 : -1; heelX = dir > 0 ? x0 : x1; }
  const ysgn = (side === 'R' ? 1 : -1) * dir;
  // lateral origin: the sheet's centre line (a physical line, identical for every frame of a video)
  const y0 = paper.size[1] / 2; void H;
  const toPaper = (x, y) => [heelX + dir * x, y0 + ysgn * y], fromPaper = (Q) => [dir * (Q[0] - heelX), ysgn * (Q[1] - y0)];
  return { dir, heelX, y0, ysgn, toPaper, fromPaper, protocol, extent: [x0, x1] };
}

// focal: { f35 } from EXIF if known. Without EXIF the focal is estimated from the sheet's perspective when the
// view is tilted enough, else a typical phone value is assumed (documented accuracy impact).
function pickCamera(P, img, f35, allowEstimate) {
  const prior = focalPxFrom35(f35 || DEFAULT_F35, img.width, img.height);
  if (f35) return { ...cameraFromHomography(P.H, img.width, img.height, prior, true), fSource: 'exif' };
  const est = cameraFromHomography(P.H, img.width, img.height, prior, false);
  if (allowEstimate && est.fEstimated && est.f > 0.7 * prior && est.f < 1.45 * prior) return { ...est, fSource: 'estimated' };
  return { ...cameraFromHomography(P.H, img.width, img.height, prior, true), fSource: 'assumed' };
}

// One top-view frame -> observation (silhouette bins in the sheet frame) + camera. No fitting yet.
export function analyzeTop(img, { side = 'R', paper = 'A4', f35 = null, fpx = null, allowEstimate = true } = {}) {
  const P = detectPaper(img, { paper }); if (!P.ok) return { ok: false, stage: 'paper', reason: P.reason };
  const cam = fpx ? { ...cameraFromHomography(P.H, img.width, img.height, fpx, true), fSource: 'given' } : pickCamera(P, img, f35, allowEstimate);
  const rect = rectify(img, P, 2); const seg = segmentFoot(rect);
  const g = topGeometry(seg, P, side);
  const obs = binsFromMask(seg, g.fromPaper, 1);
  if (obs.uMax < 150 || obs.uMax > P.size[0] + 5) return { ok: false, stage: 'foot', reason: 'foot-not-found' };
  // toes reaching the far edge: the foot is (nearly) longer than the sheet -> cannot measure length
  if (obs.uMax > P.size[0] - 4) return { ok: false, stage: 'foot', reason: 'foot-longer-than-sheet' };
  const C = cam.C, tiltDeg = Math.atan2(Math.hypot(C[0] - P.size[0] / 2, C[1] - P.size[1] / 2), C[2]) * 180 / Math.PI;
  const warnings = [];
  if (g.protocol !== 'wall') warnings.push('heel-not-at-wall');
  if (tiltDeg > 30) warnings.push('camera-tilted');
  if (C[2] < 250) warnings.push('camera-too-close');
  const est = cameraFromHomography(P.H, img.width, img.height, null, false);
  return { ok: true, obs, geom: g, paper: P, camera: cam, fEst: est.fEstimated ? est.f : null, tiltDeg, warnings, sharpness: sharpness(rect), rect, mask: seg.mask, size: [img.width, img.height] };
}
export function viewOf(a) { return { obs: a.obs, C: a.camera.C, toPaper: a.geom.toPaper, fromPaper: a.geom.fromPaper, w: 1 }; }
export function withFocal(a, fpx) { const cam = { ...cameraFromHomography(a.paper.H, a.size[0], a.size[1], fpx, true), fSource: 'video' }; const C = cam.C;
  return { ...a, camera: cam, tiltDeg: Math.atan2(Math.hypot(C[0] - a.paper.size[0] / 2, C[1] - a.paper.size[1] / 2), C[2]) * 180 / Math.PI }; }
// variance of the Laplacian on the rectified sheet (motion blur / defocus -> low)
export function sharpness(rect) { const { width: W, height: H, data: d } = rect; let s = 0, s2 = 0, n = 0; const L = (x, y) => { const i = (y * W + x) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
  for (let y = 2; y < H - 2; y += 2) for (let x = 2; x < W - 2; x += 2) { const v = 4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1); s += v; s2 += v * v; n++; } return n ? s2 / n - (s / n) ** 2 : 0; }

export function scanTop(img, { side = 'R', paper = 'A4', dorsal = null, heelWidth = null, f35 = null } = {}) {
  const a = analyzeTop(img, { side, paper, f35 }); if (!a.ok) return a;
  const foot = fitTop(a.obs, { side, C: a.camera.C, toPaper: a.geom.toPaper, fromPaper: a.geom.fromPaper, dorsal, heelWidth, trustHeelFrom: a.geom.protocol === 'wall' ? 0.36 : 0.12 });
  return { ok: true, foot, obs: a.obs, geom: a.geom, paper: a.paper, camera: a.camera, tiltDeg: a.tiltDeg, warnings: a.warnings, preview: { rect: a.rect, mask: a.mask } };
}

export function scanSide(img, footTop, { paper = 'A4', f35 = null, debugGT = null } = {}) {
  const fpx = focalPxFrom35(f35 || DEFAULT_F35, img.width, img.height);
  const P = detectPaper(img, { paper, f: fpx }); if (!P.ok) return { ok: false, stage: 'paper', reason: P.reason };
  const cam = { ...cameraFromHomography(P.H, img.width, img.height, fpx, true), fSource: f35 ? 'exif' : 'assumed' };
  const [Lp, Sp] = P.size;
  const lo = apply(P.H, [Lp / 2, 0])[1], hi = apply(P.H, [Lp / 2, Sp])[1], floorAtY0 = lo > hi;
  const hOf = (y) => (floorAtY0 ? y : Sp - y), yOf = (h) => (floorAtY0 ? h : Sp - h);
  const rect = rectify(img, P, 2); const seg = segmentFoot(rect, { borderMm: 1.0 });
  // contact extent + toe direction
  const { mask, width: W, height: H, pxPerMm: s } = seg; const cols = new Map();
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) if (mask[py * W + px]) { const x = (px + 0.5) / s, h = hOf((py + 0.5) / s); const k = Math.round(x); const c = cols.get(k) || [Infinity, -Infinity]; c[0] = Math.min(c[0], h); c[1] = Math.max(c[1], h); cols.set(k, c); }
  const contact = [...cols.entries()].filter(([, c]) => c[0] < 6).map(([k]) => k).sort((a, b) => a - b);
  if (contact.length < 120) return { ok: false, stage: 'foot', reason: 'foot-not-on-floor-line' };
  const cx0 = contact[0], cx1 = contact[contact.length - 1], mean = (a, b) => { let t = 0, n = 0; for (const [k, c] of cols) if (k >= a && k <= b) { t += c[1]; n++; } return n ? t / n : 0; };
  const span = cx1 - cx0, toeAtX1 = mean(cx0 + 0.75 * span, cx1) < mean(cx0, cx0 + 0.25 * span), dir = toeAtX1 ? 1 : -1, Xh = toeAtX1 ? cx0 : cx1;
  const fromWall = (Q) => [dir * (Q[0] - Xh), hOf(Q[1])], toWall = (x, h) => [Xh + dir * x, yOf(h)];
  const obs = { bins: new Map(), binMm: 1, u0: Infinity, u1: -Infinity, heelU: Infinity };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) if (mask[py * W + px]) { const [u, h] = fromWall([(px + 0.5) / s, (py + 0.5) / s]); const k = Math.round(u); obs.bins.set(k, Math.max(obs.bins.get(k) ?? -Infinity, h)); if (h < 6) { obs.u0 = Math.min(obs.u0, u); obs.u1 = Math.max(obs.u1, u); } if (h > 5 && h < 40) obs.heelU = Math.min(obs.heelU, u); }
  const heelEdgeGap = dir > 0 ? Xh : Lp - Xh;
  if (heelEdgeGap < 4) return { ok: false, stage: 'side', reason: 'heel-at-paper-edge' };
  const foot = fitSide(obs, footTop, { C: cam.C, toWall, fromWall, cap: Sp, debugGT });
  return { ok: true, foot, camera: cam, paper: P, preview: { rect, mask: seg.mask } };
}

// Full photo scan: top -> side -> top again with the measured dorsal profile (better perspective correction).
export function scanPhotos({ top, side = null }, { foot = 'R', paper = 'A4', heelWidth = null, archHeight = null, f35Top = null, f35Side = null } = {}) {
  const t1 = scanTop(top, { side: foot, paper, heelWidth, f35: f35Top }); if (!t1.ok) return t1;
  let f = t1.foot, s1 = null;
  if (side) { // same phone & lens: an estimated top focal is the best guess for the side photo too
    const f35S = f35Side || (t1.camera.fSource !== 'assumed' ? t1.camera.f / Math.hypot(top.width, top.height) * 43.27 : null);
    s1 = scanSide(side, f, { paper, f35: f35S }); if (s1.ok) { const t2 = scanTop(top, { side: foot, paper, dorsal: s1.foot.d, heelWidth, f35: f35Top }); if (t2.ok) { f = t2.foot; f.d = s1.foot.d.slice(); } } }
  if (archHeight) f = setMeasurement(f, 'archHeight', archHeight);
  f.source = side && s1 && s1.ok ? 'photo-top+side' : 'photo-top';
  f.estimated = { archHeight: !archHeight, dorsal: !(s1 && s1.ok), heelWidth: !heelWidth && t1.geom.protocol === 'wall' };
  return { ok: true, foot: f, measurements: measureFoot(f), warnings: t1.warnings, sideOk: !!(s1 && s1.ok), sideReason: s1 && !s1.ok ? s1.reason : null, tiltDeg: t1.tiltDeg, focal: { top: t1.camera.fSource, side: s1 && s1.ok ? s1.camera.fSource : null }, previews: { top: t1.preview, side: s1 && s1.ok ? s1.preview : null } };
}
