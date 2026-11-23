// Synthetic phone photos of a known foot on A4 (top view on the floor, medial side view against the wall).
// Used to validate the scan pipeline against ground truth. Pinhole camera, random pose, lighting, noise, shadows.
import { footSectionsForMesh } from '../src/core/fit.js';
import { loftMesh } from '../src/core/geometry.js';
import { rng } from '../src/core/math.js';

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function raster(objs, cam, W, H, ss = 2) {
  const w = W * ss, h = H * ss, rgb = new Float32Array(w * h * 3), zb = new Float32Array(w * h).fill(Infinity), id = new Uint8Array(w * h);
  const f = norm(sub(cam.target, cam.eye)); let r = norm(cross(f, cam.up)); const u = cross(r, f); const fl = cam.f * ss;
  const light = norm([0.3, -0.4, 1]);
  for (const o of objs) {
    const P = o.pos, n = P.length / 3, sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = [P[i * 3] - cam.eye[0], P[i * 3 + 1] - cam.eye[1], P[i * 3 + 2] - cam.eye[2]]; const z = dot(p, f); sz[i] = z; sx[i] = w / 2 + dot(p, r) * fl / z; sy[i] = h / 2 - dot(p, u) * fl / z; }
    for (let t = 0; t < o.idx.length; t += 3) {
      const a = o.idx[t], b = o.idx[t + 1], c = o.idx[t + 2]; if (sz[a] < 1 || sz[b] < 1 || sz[c] < 1) continue;
      const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
      let nn = norm(cross(sub(pb, pa), sub(pc, pa))); if (dot(nn, sub(cam.eye, pa)) < 0) nn = nn.map((v) => -v);
      const lam = o.flat ? 1 : 0.45 + 0.55 * Math.max(0, dot(nn, light));
      const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c]))), x1 = Math.min(w - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
      const y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c]))), y1 = Math.min(h - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
      const den = (sy[b] - sy[c]) * (sx[a] - sx[c]) + (sx[c] - sx[b]) * (sy[a] - sy[c]); if (Math.abs(den) < 1e-12) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, w1 = ((sy[b] - sy[c]) * (px - sx[c]) + (sx[c] - sx[b]) * (py - sy[c])) / den, w2 = ((sy[c] - sy[a]) * (px - sx[c]) + (sx[a] - sx[c]) * (py - sy[c])) / den, w3 = 1 - w1 - w2;
        if (w1 < 0 || w2 < 0 || w3 < 0) continue;
        // perspective-correct depth
        const iz = w1 / sz[a] + w2 / sz[b] + w3 / sz[c], z = 1 / iz, k = y * w + x; if (z >= zb[k]) continue; zb[k] = z; id[k] = o.id;
        const wx = (w1 * pa[0] / sz[a] + w2 * pb[0] / sz[b] + w3 * pc[0] / sz[c]) * z, wy = (w1 * pa[1] / sz[a] + w2 * pb[1] / sz[b] + w3 * pc[1] / sz[c]) * z;
        const col = o.tex ? o.tex(wx, wy) : o.color; rgb[k * 3] = col[0] * lam; rgb[k * 3 + 1] = col[1] * lam; rgb[k * 3 + 2] = col[2] * lam;
      }
    }
  }
  return { rgb, id, w, h, zb };
}
const quad = (a, b, c, d, id, extra) => ({ id, pos: new Float32Array([...a, ...b, ...c, ...d]), idx: new Uint32Array([0, 1, 2, 0, 2, 3]), ...extra });
function grid(a, b, c, d, n, id, extra) { // subdivided quad (perspective-correct texture lookups need small tris only for depth; keep simple)
  const pos = [], idx = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const u = i / n, v = j / n; for (let k = 0; k < 3; k++) pos.push((a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const p = i * (n + 1) + j; idx.push(p, p + n + 1, p + n + 2, p, p + n + 2, p + 1); }
  return { id, pos: new Float32Array(pos), idx: new Uint32Array(idx), ...extra };
}
function legMesh(cx, cy, rx, ry, z0, z1, id) { const n = 40, pos = [], idx = []; for (const z of [z0, z1]) for (let k = 0; k < n; k++) pos.push(cx + rx * Math.cos(2 * Math.PI * k / n), cy + ry * Math.sin(2 * Math.PI * k / n), z);
  for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; idx.push(k, k2, n + k2, k, n + k2, n + k); } return { id, pos: new Float32Array(pos), idx: new Uint32Array(idx), color: [196, 142, 118] }; }

function footWorld(foot, tf) { // canonical (left-foot frame) -> world via tf(x,y,z)
  const ts2 = Array.from({ length: 241 }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / 240)); const fm = footSectionsForMesh(foot, ts2, 120); const m = loftMesh(fm.xs, fm.secs); const p = m.vertProperties.slice();
  for (let i = 0; i < p.length; i += 3) { const q = tf(p[i], p[i + 1], p[i + 2]); p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2]; }
  return { pos: p, idx: m.triVerts };
}
function finish(R, W, H, seed, shadowIds, paperId, opts = {}) {
  const rnd = rng(seed), { rgb, id, w, h } = R, ss = w / W, out = new Uint8ClampedArray(W * H * 4);
  // soft contact shadow on paper/floor near the foot (image-space blur of the foot mask)
  const fm = new Float32Array(w * h); for (let i = 0; i < w * h; i++) fm[i] = shadowIds.includes(id[i]) ? 1 : 0;
  const r = Math.round((opts.shadowPx || 9) * ss), tmp = new Float32Array(w * h), bl = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x < w + r; x++) { if (x + r < w && x + r >= 0) s += fm[y * w + x + r]; if (x - r - 1 >= 0 && x - r - 1 < w) s -= fm[y * w + x - r - 1]; if (x >= 0 && x < w) tmp[y * w + x] = s / (2 * r + 1); } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y < h + r; y++) { if (y + r < h && y + r >= 0) s += tmp[(y + r) * w + x]; if (y - r - 1 >= 0 && y - r - 1 < h) s -= tmp[(y - r - 1) * w + x]; if (y >= 0 && y < h) bl[y * w + x] = s / (2 * r + 1); } }
  const sh = opts.shadow ?? 0.28;
  for (let i = 0; i < w * h; i++) if (!shadowIds.includes(id[i])) { const k = 1 - sh * Math.min(1, bl[i] * 1.6); rgb[i * 3] *= k; rgb[i * 3 + 1] *= k; rgb[i * 3 + 2] *= k; }
  // vignetting + downsample + noise
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = [0, 0, 0]; for (let yy = 0; yy < ss; yy++) for (let xx = 0; xx < ss; xx++) { const k = (y * ss + yy) * w + x * ss + xx; c[0] += rgb[k * 3]; c[1] += rgb[k * 3 + 1]; c[2] += rgb[k * 3 + 2]; }
    const vig = 1 - 0.18 * (((x - W / 2) / W) ** 2 + ((y - H / 2) / H) ** 2) * 2;
    const g = () => (rnd() + rnd() + rnd() - 1.5) * (opts.noise ?? 6);
    const o = (y * W + x) * 4; out[o] = c[0] / (ss * ss) * vig + g(); out[o + 1] = c[1] / (ss * ss) * vig + g(); out[o + 2] = c[2] / (ss * ss) * vig + g(); out[o + 3] = 255;
  }
  return { width: W, height: H, data: out };
}
const wood = (s) => (x, y) => { const v = 0.5 + 0.5 * Math.sin(x * 0.05 + 3 * Math.sin(y * 0.004 + s)); return [120 + 40 * v, 86 + 26 * v, 60 + 14 * v]; };
const tiles = (s) => (x, y) => { const g = (Math.abs(((x + s) % 300 + 300) % 300) < 3 || Math.abs(((y + s) % 300 + 300) % 300) < 3) ? 0.7 : 1; return [150 * g, 152 * g, 158 * g]; };

export function synthTop(foot, side, { seed = 1, W = 1600, H = 1200, paper = [297, 210], sweep = null, fRel = null, pose = null } = {}) {
  const R = rng(seed), [Lp, Sp] = paper, yaw = (R() - 0.5) * 0.08, heelX = -Lp / 2 + 0.6, yOff = (R() - 0.5) * 14;
  const sgn = side === 'R' ? -1 : 1; // world: x heel->toe, y left; right foot = mirrored canonical frame
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const tf = (x, y, z) => { const X = x, Y = sgn * y; return [heelX + X * c - Y * s, yOff + X * s + Y * c, z]; };
  const footM = { id: 3, ...footWorld(foot, tf), color: [204, 150, 126].map((v) => v * (0.85 + 0.25 * R())) };
  const A = Math.max(...foot.d), ap = 0.27 * foot.length, ml = Math.max(...foot.yL.map((v, i) => (foot.ts[i] < 0.3 ? v - foot.yM[i] : 0)));
  const hc = 420 + R() * 200, lean = (R() - 0.5) * 0.2, lc = tf(ap / 2 + 1, 0, 0);
  // shin: elliptic tube leaning forward (knee over the forefoot), slightly wider than the ankle cut (malleoli)
  const legPos = [], legIdx = [], nn = 40, zs = [A - 8, A + 40, 0.72 * hc];
  for (const z of zs) for (let k = 0; k < nn; k++) { const g = z < A + 20 ? 1.08 : 1.0; legPos.push(lc[0] + (z - A) * Math.tan(lean) + (ap / 2) * g * Math.cos(2 * Math.PI * k / nn), lc[1] + (ml / 2 + 3) * g * Math.sin(2 * Math.PI * k / nn), z); }
  for (let r = 0; r < zs.length - 1; r++) for (let k = 0; k < nn; k++) { const k2 = (k + 1) % nn, a = r * nn; legIdx.push(a + k, a + k2, a + nn + k2, a + k, a + nn + k2, a + nn + k); }
  const leg = { id: 4, pos: new Float32Array(legPos), idx: new Uint32Array(legIdx), color: footM.color };
  const tex = R() < 0.5 ? wood(R() * 10) : tiles(R() * 100);
  const floor = grid([-Lp / 2, -900, 0], [900, -900, 0], [900, 900, 0], [-Lp / 2, 900, 0], 8, 1, { tex });
  const wall = grid([-Lp / 2, -900, 0], [-Lp / 2, 900, 0], [-Lp / 2, 900, 900], [-Lp / 2, -900, 900], 6, 5, { color: [140 + 30 * R(), 150, 165], flat: true });
  const pc = [236, 234, 228].map((v) => v * (0.9 + 0.1 * R()));
  const paperM = grid([-Lp / 2, -Sp / 2, 0.15], [Lp / 2, -Sp / 2, 0.15], [Lp / 2, Sp / 2, 0.15], [-Lp / 2, Sp / 2, 0.15], 4, 2, { color: pc });
  let eye = [-20 + R() * 120, (R() - 0.5) * 80, hc], target = [eye[0] + (R() - 0.5) * 60 - 10, eye[1] + (R() - 0.5) * 60, 0];
  if (sweep !== null) { const ang = sweep * 0.55, rr = hc; eye = [10 + 30 * Math.cos(sweep * 1.3), rr * Math.sin(ang) * 0.8, rr * Math.cos(ang)]; target = [0, 0, 0]; }
  if (pose) { eye = pose.eye; target = pose.target || [0, 0, 0]; } // explicit camera (guided-scan demo/tests)
  const roll = (R() - 0.5) * 0.5; const up = norm([Math.cos(roll), Math.sin(roll), 0]);
  const f35 = 23 + R() * 5, cam = { eye, target, up, f: fRel ? fRel * Math.max(W, H) : f35 / 43.27 * Math.hypot(W, H), f35 };
  const img = finish(raster([floor, wall, paperM, footM, leg], cam, W, H, 2), W, H, seed, [3, 4], 2, { shadowPx: 10, shadow: 0.22 });
  return { img, cam, meta: { yaw, hc, lean } };
}

export function synthSide(foot, side, { seed = 1, W = 1600, H = 1200, paper = [297, 210], jitter = 0, fRel = null } = {}) {
  const R = rng(seed + 99), [Lp, Sp] = paper, RJ = rng(seed * 1000 + jitter * 17 + 5);
  const yl = Math.max(...foot.yL), heelX = -(Lp / 2 - 40) + (R() - 0.5) * 12, dir = side === 'R' ? -1 : 1;
  const tf = (x, y, z) => [dir * (heelX + x), y - yl - 0.5, z]; // lateral edge touches the wall (y=0), medial toward camera (y<0)
  const footM = { id: 3, ...footWorld(foot, tf), color: [204, 150, 126] };
  const A = Math.max(...foot.d), ap = 0.27 * foot.length, ml = Math.max(...foot.yL.map((v, i) => (foot.ts[i] < 0.3 ? v - foot.yM[i] : 0)));
  const lc = tf(ap / 2 + 1, (foot.yM[5] + foot.yL[5]) / 2, 0); const leg = legMesh(lc[0], lc[1], ap / 2 - 2, ml / 2 - 4, A - 6, 900, 4);
  const floor = grid([-900, -1200, 0], [900, -1200, 0], [900, 0, 0], [-900, 0, 0], 8, 1, { tex: wood(R() * 10) });
  const wall = grid([-900, 0, 0], [900, 0, 0], [900, 0, 900], [-900, 0, 900], 6, 5, { color: [150 + 20 * R(), 160, 175], flat: true });
  const paperM = grid([-Lp / 2, -0.4, 0], [Lp / 2, -0.4, 0], [Lp / 2, -0.4, Sp], [-Lp / 2, -0.4, Sp], 4, 2, { color: [236, 234, 228], flat: true });
  const Dp = 600 + R() * 300, camH = 25 + R() * 50;
  const eye = [(R() - 0.5) * 60, -Dp, camH], target = [(R() - 0.5) * 30, 0, 60 + R() * 30];
  if (jitter) { eye[0] += (RJ() - 0.5) * 40; eye[1] += (RJ() - 0.5) * 60; eye[2] = Math.max(15, eye[2] + (RJ() - 0.5) * 20); target[2] += (RJ() - 0.5) * 20; }
  const roll = (R() - 0.5) * 0.08; const up = norm([Math.sin(roll), 0, Math.cos(roll)]);
  const f35 = 23 + R() * 5, cam = { eye, target, up, f: fRel ? fRel * Math.max(W, H) : f35 / 43.27 * Math.hypot(W, H), f35 };
  const img = finish(raster([floor, wall, paperM, footM, leg], cam, W, H, 2), W, H, seed + 5, [3, 4], 2, { shadowPx: 6, shadow: 0.15 });
  return { img, cam };
}
export function projectPoint(cam, p, W = 1600, H = 1200) {
  const f = norm(sub(cam.target, cam.eye)); const r = norm(cross(f, cam.up)); const u = cross(r, f);
  const q = sub(p, cam.eye), z = dot(q, f); return [W / 2 + dot(q, r) * cam.f / z - 0.5, H / 2 - dot(q, u) * cam.f / z - 0.5];
}

// Synthetic guided video: a camera sweep over the foot (top clip) and a short hand-held side clip.
// Returns frames (ImageData-like) and the per-frame cameras. Same scene per clip, only the camera moves.
export function synthVideo(foot, side, { seed = 1, nTop = 14, nSide = 6, long = 1600, short = 900 } = {}) {
  const top = [], sideF = [], R = rng(seed * 77 + 3), fRel = 0.76 + R() * 0.08;
  for (let k = 0; k < nTop; k++) { const a = -0.9 + 1.8 * k / (nTop - 1); top.push(synthTop(foot, side, { seed, W: short, H: long, sweep: a, fRel }).img); } // portrait
  for (let k = 0; k < nSide; k++) sideF.push(synthSide(foot, side, { seed, W: long, H: short, jitter: k + 1, fRel }).img); // landscape
  return { top, side: sideF, fRel };
}
