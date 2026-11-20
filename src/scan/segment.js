// Rectify the paper region and segment the foot (anything on the paper that is not paper-coloured).
import { sampleRGB, largest, fillHoles, open, close, lum, otsu } from './image.js';
import { apply } from './homography.js';

export function rectify(img, paper, pxPerMm = 2, margin = 0) {
  const [Lp, Sp] = paper.size, W = Math.round((Lp + 2 * margin) * pxPerMm), H = Math.round((Sp + 2 * margin) * pxPerMm), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = apply(paper.H, [x / pxPerMm - margin, y / pxPerMm - margin]), c = sampleRGB(img, p[0], p[1]), o = (y * W + x) * 4;
    if (c) { out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; }
  }
  return { width: W, height: H, data: out, pxPerMm, margin };
}

// Returns a binary mask (1 = foot) on the rectified image.
export function segmentFoot(rect, { borderMm = 2.5 } = {}) {
  const { width: W, height: H, data: d, pxPerMm: s } = rect, b = Math.round(borderMm * s);
  // paper reference colour: median over a ring 3..12 mm inside the edges
  const ring = []; const r0 = Math.round(3 * s), r1 = Math.round(12 * s);
  for (let y = r0; y < H - r0; y += 2) for (let x = r0; x < W - r0; x += 2) { const e = Math.min(x, y, W - 1 - x, H - 1 - y); if (e > r1) continue; const i = (y * W + x) * 4; ring.push([d[i], d[i + 1], d[i + 2]]); }
  const L = ring.map((c) => lum(...c)).sort((a, b) => a - b), Lp = L[Math.floor(L.length * 0.6)];
  // local paper brightness (handles light gradients): coarse grid of high percentiles
  const G = Math.round(20 * s), gw = Math.ceil(W / G), gh = Math.ceil(H / G), loc = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const v = []; for (let y = gy * G; y < Math.min(H, (gy + 1) * G); y += 2) for (let x = gx * G; x < Math.min(W, (gx + 1) * G); x += 2) { const i = (y * W + x) * 4; v.push(lum(d[i], d[i + 1], d[i + 2])); } v.sort((a, b) => a - b); loc[gy * gw + gx] = Math.max(v[Math.floor(v.length * 0.9)] || Lp, 0.6 * Lp); }
  const locAt = (x, y) => { const fx = Math.min(gw - 1.001, Math.max(0, x / G - 0.5)), fy = Math.min(gh - 1.001, Math.max(0, y / G - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    const g = (i, j) => loc[Math.min(gh - 1, j) * gw + Math.min(gw - 1, i)]; return (g(x0, y0) * (1 - ax) + g(x0 + 1, y0) * ax) * (1 - ay) + (g(x0, y0 + 1) * (1 - ax) + g(x0 + 1, y0 + 1) * ax) * ay; };
  const pc = ring.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]).map((v) => v / ring.length);
  const ps = pc[0] + pc[1] + pc[2], pr = pc[0] / ps, pg = pc[1] / ps;
  const score = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = d[i], g = d[i + 1], bl = d[i + 2], sum = r + g + bl + 1e-6;
    const chroma = Math.hypot(r / sum - pr, g / sum - pg), lr = lum(r, g, bl) / locAt(x, y);
    // shadows keep chroma and lose brightness moderately -> low score; skin = chroma; dark sock = low lr
    score[y * W + x] = Math.max(chroma / 0.035, (1 - lr) / 0.5);
  }
  const vals = []; for (let i = 0; i < W * H; i += 3) vals.push(Math.min(4, score[i]));
  const th = Math.min(1.25, Math.max(0.8, otsu(vals, 200, 0, 4)));
  let m = new Uint8Array(W * H);
  for (let y = b; y < H - b; y++) for (let x = b; x < W - b; x++) m[y * W + x] = score[y * W + x] > th ? 1 : 0;
  m = open(m, W, H, 1); m = close(m, W, H, 2);
  const { mask } = largest(m, W, H);
  return { mask: fillHoles(mask, W, H), width: W, height: H, pxPerMm: s, threshold: th, score };
}
