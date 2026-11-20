// Detect the sheet of paper (A4 / Letter) and its 4 corners with sub-pixel edge refinement.
import { downscale, otsu, components, close, lum } from './image.js';
import { homography } from './homography.js';
import { convexHull2 } from '../core/math.js';
export const PAPERS = { A4: [297, 210], Letter: [279.4, 215.9], Legal: [355.6, 215.9], A3: [420, 297] };

function quadFromHull(h) {
  // choose 4 hull points maximising quadrilateral area (iterative improvement from diagonal extremes)
  const ext = (fx) => h.reduce((a, b) => (fx(b) > fx(a) ? b : a));
  let q = [ext((p) => -p[0] - p[1]), ext((p) => p[0] - p[1]), ext((p) => p[0] + p[1]), ext((p) => -p[0] + p[1])];
  const area = (Q) => { let s = 0; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
  for (let it = 0; it < 6; it++) { let improved = false;
    for (let k = 0; k < 4; k++) { let best = area(q), bp = q[k]; for (const p of h) { const Q = q.slice(); Q[k] = p; const a = area(Q); if (a > best + 1e-9) { best = a; bp = p; } } if (bp !== q[k]) { q[k] = bp; improved = true; } }
    if (!improved) break; }
  return q;
}
function fitLine(pts) { // total least squares; returns {p, d}
  let mx = 0, my = 0; for (const [x, y] of pts) { mx += x; my += y; } mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { p: [mx, my], d: [Math.cos(th), Math.sin(th)] };
}
// One edge mostly hidden (e.g. the bottom edge of the side-view sheet behind the foot): keep the visible samples
// as an anchor and choose the edge angle that makes the sheet a rectangle of the right aspect for a pinhole camera
// with square pixels and a centred principal point.
// How well a quad (image px, any order around) matches a sheet of the given aspect seen by a pinhole camera with
// square pixels and centred principal point. 0 = perfect. f unknown -> best over a plausible range.
export function quadResidual(q, W, H, paper, fKnown = null) {
  const cx0 = q.reduce((t, p) => t + p[0], 0) / 4, cy0 = q.reduce((t, p) => t + p[1], 0) / 4;
  const c = q.slice().sort((a, b) => Math.atan2(a[1] - cy0, a[0] - cx0) - Math.atan2(b[1] - cy0, b[0] - cx0));
  const sd = (i) => Math.hypot(c[(i + 1) % 4][0] - c[i][0], c[(i + 1) % 4][1] - c[i][1]);
  const cc = sd(0) + sd(2) < sd(1) + sd(3) ? [c[1], c[2], c[3], c[0]] : c;
  const [Lp0, Sp0] = PAPERS[paper] || PAPERS.A4;
  const Hm = homography([[0, 0], [Lp0, 0], [Lp0, Sp0], [0, Sp0]], cc), cx = W / 2, cy = H / 2;
  const res = (fx) => { const h1 = [(Hm[0] - cx * Hm[6]) / fx, (Hm[3] - cy * Hm[6]) / fx, Hm[6]], h2 = [(Hm[1] - cx * Hm[7]) / fx, (Hm[4] - cy * Hm[7]) / fx, Hm[7]];
    const n1 = Math.hypot(...h1), n2 = Math.hypot(...h2), dot = (h1[0] * h2[0] + h1[1] * h2[1] + h1[2] * h2[2]) / (n1 * n2); return ((n1 - n2) / (n1 + n2)) ** 2 + dot * dot; };
  if (fKnown) return res(fKnown);
  let b = Infinity; const M = Math.max(W, H); for (let fx = 0.5 * M; fx <= 2.2 * M; fx *= 1.04) b = Math.min(b, res(fx)); return b;
}
function recoverOccludedEdge(lines, cover, samp, Q, img, paper, fKnown) {
  const order = cover.map((c, i) => [c, i]).sort((a, b) => a[0] - b[0]); const [cw, k] = order[0];
  const sideMode = !!fKnown;
  if (cw >= (sideMode ? 0.9 : 0.55) || order[1][0] < 0.6) return;
  // both ends of the edge seen -> the partial line fit is well determined (e.g. heel covering the middle)
  if (!sideMode && samp[k].filter((p) => p.t < 0.3).length >= 3 && samp[k].filter((p) => p.t > 0.7).length >= 3) return;
  const cur = lines[k];
  const vis = samp[k], a = Q[k], b = Q[(k + 1) % 4];
  const anchor = vis.length >= 3 ? [vis.reduce((t, p) => t + p[0], 0) / vis.length, vis.reduce((t, p) => t + p[1], 0) / vis.length] : null;
  const base = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const [Lp0, Sp0] = PAPERS[paper] || PAPERS.A4;
  const resid = (ln) => { const L2 = lines.slice(); L2[k] = ln; return quadResidual([0, 1, 2, 3].map((i) => intersect(L2[(i + 3) % 4], L2[i])), img.width, img.height, paper, fKnown || 0.85 * Math.max(img.width, img.height)); };
  // anchor: the visible samples, else the hull edge itself (offset unknown -> also searched)
  let best = null;
  const p0 = anchor || [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nrm = [-Math.sin(base), Math.cos(base)];
  const search = (o0, o1, os, t0, t1, ts) => { for (let o = o0; o <= o1; o += os) for (let dth = t0; dth <= t1; dth += ts) { const th = base + dth, ln = { p: [p0[0] + nrm[0] * o, p0[1] + nrm[1] * o], d: [Math.cos(th), Math.sin(th)] }; const r = resid(ln); if (!best || r < best.r) best = { r, ln, o, dth }; } };
  search(-60, 60, 2, -0.2, 0.2, 0.01);
  const { o, dth } = best; search(o - 2, o + 2, 0.25, dth - 0.01, dth + 0.01, 0.001);
  lines[k] = best.ln;
  if (sideMode && cur && cw >= 0.55) { const L2 = lines.slice(); L2[k] = cur; const rc = quadResidual([0, 1, 2, 3].map((i) => intersect(L2[(i + 3) % 4], L2[i])), img.width, img.height, paper, fKnown); if (rc < best.r * 1.5 + 1e-5) lines[k] = cur; }
}
const intersect = (a, b) => { const det = a.d[0] * -b.d[1] - a.d[1] * -b.d[0]; const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1]; const t = (dx * -b.d[1] - dy * -b.d[0]) / det; return [a.p[0] + a.d[0] * t, a.p[1] + a.d[1] * t]; };

export function detectPaper(img, { paper = 'A4', f = null } = {}) {
  const { img: sm, k } = downscale(img, 720); const W = sm.width, H = sm.height, d = sm.data;
  const V = new Float32Array(W * H), S = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); V[i] = lum(r, g, b); S[i] = mx ? (mx - mn) / mx : 0; }
  // candidate thresholds: Otsu, Otsu of the bright part (paper brighter than a light wall), high percentiles
  const sorted = Float32Array.from(V).sort(), pct = (q) => sorted[Math.floor(q * (sorted.length - 1))];
  const t1 = otsu(V), bright = V.filter((v) => v > t1), t2 = bright.length > 100 ? otsu(bright) : t1;
  const lo = pct(0.3), hi = pct(0.995), sweep = []; for (let i = 0; i <= 14; i++) sweep.push(lo + (hi - lo) * i / 15);
  const cands = [...new Set([t1, t2, ...sweep].map((v) => Math.round(v)))];
  let best = null;
  for (const th of cands) {
    let mask = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) mask[i] = V[i] > th && S[i] < 0.28 ? 1 : 0;
    mask = close(mask, W, H, 2);
    const { lab, comps } = components(mask, W, H); if (!comps.length) continue;
    const big = comps.reduce((a, b) => (b.n > a.n ? b : a));
    // a leg or foot can split the sheet into pieces: also try the largest piece + nearby large pieces
    const gap = (a, b) => Math.max(0, Math.max(a.minx, b.minx) - Math.min(a.maxx, b.maxx), Math.max(a.miny, b.miny) - Math.min(a.maxy, b.maxy));
    const ext = Math.max(big.maxx - big.minx, big.maxy - big.miny);
    const ov = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(1, Math.min(a1 - a0, b1 - b0));
    const near = comps.filter((c) => c !== big && c.n > 0.02 * big.n && gap(c, big) < 0.6 * ext && Math.max(ov(c.miny, c.maxy, big.miny, big.maxy), ov(c.minx, c.maxx, big.minx, big.maxx)) > 0.5);
    if (globalThis.__dbgPaper && th > 180 && th < 195) console.log("comps", th, big, comps.filter((c) => c.n > 200 && c !== big).map((c) => JSON.stringify(c)).join(" "));
    const sets = [[big]]; if (near.length) sets.push([big, ...near]);
    for (const set of sets) {
    const ids = new Set(set.map((c) => c.id)), pm = new Uint8Array(W * H); let nn = 0; for (let i = 0; i < W * H; i++) if (ids.has(lab[i])) { pm[i] = 1; nn++; }
    const comp = { n: nn }; if (nn < 0.015 * W * H) continue;
    const pts = []; for (let y = 0; y < H; y++) { let a = -1, b = -1; for (let x = 0; x < W; x++) if (pm[y * W + x]) { if (a < 0) a = x; b = x; } if (a >= 0) { pts.push([a, y]); pts.push([b + 1, y]); } }
    const hull = convexHull2(pts), q = quadFromHull(hull);
    let qa = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; qa += a[0] * b[1] - b[0] * a[1]; } qa = Math.abs(qa) / 2;
    const onBorder = q.filter(([x, y]) => x <= 2 || y <= 2 || x >= W - 2 || y >= H - 2).length;
    // fraction of the bright component inside its best quad (a real sheet ~1; wall/floor blobs are not quads)
    const cr = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const ccx = q.reduce((t, p) => t + p[0], 0) / 4, ccy = q.reduce((t, p) => t + p[1], 0) / 4, sg = q.map((a, i) => Math.sign(cr(a, q[(i + 1) % 4], ccx, ccy)));
    let inside = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (pm[y * W + x]) { let ok = true; for (let i = 0; i < 4 && ok; i++) if (cr(q[i], q[(i + 1) % 4], x + 0.5, y + 0.5) * sg[i] < -1.5 * Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1])) ok = false; if (ok) inside++; }
    const inFrac = inside / comp.n, fill = Math.min(1, comp.n / qa);
    const qres = quadResidual(q, W, H, paper, f ? f / k : null);
    const score = inFrac ** 20 * Math.sqrt(fill) * (comp.n / (W * H)) ** 0.25 * (onBorder ? 0.15 : 1) * Math.exp(-qres / 0.01);
    if (globalThis.__dbgPaper) console.log("cand", th, comp.n, inFrac.toFixed(3), qres.toFixed(4), qa.toFixed(0), onBorder, score.toFixed(3), q.map((p) => p.map((v) => v.toFixed(0)).join(",")).join(" "));
    if (!best || score > best.score) best = { score, q, onBorder };
    }
  }
  if (!best) return { ok: false, reason: 'no-paper' };
  if (best.onBorder) return { ok: false, reason: 'paper-cut-off' };
  let q = best.q;
  // order clockwise (image y down)
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  // fill ratio of the quad = how rectangular the bright region is
  // refine each side on the full-resolution image using luminance gradients
  const fullL = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null; const i = (y * img.width + x) * 4; return lum(img.data[i], img.data[i + 1], img.data[i + 2]); };
  const Q = q.map(([x, y]) => [x * k, y * k]);
  const lines = [], cover = [], sampAll = [];
  for (let s = 0; s < 4; s++) {
    const a = Q[s], b = Q[(s + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
    const cxq = Q.reduce((t, p) => t + p[0], 0) / 4, cyq = Q.reduce((t, p) => t + p[1], 0) / 4;
    const inward = ((cxq - a[0]) * nx + (cyq - a[1]) * ny) > 0 ? 1 : -1;
    const R = Math.max(6, 3 * k), samples = [];
    for (let i = 0; i < 60; i++) { const t = 0.08 + 0.84 * i / 59, px = a[0] + ux * L * t, py = a[1] + uy * L * t; let best = 0, bo = null;
      for (let o = -R; o <= R; o += 0.5) { const l1 = fullL(px + nx * (o + inward), py + ny * (o + inward)), l0 = fullL(px + nx * (o - inward), py + ny * (o - inward)); if (l1 === null || l0 === null) continue; const g = l1 - l0; if (g > best) { best = g; bo = o; } }
      if (bo !== null && best > 12) { const sp = [px + nx * bo, py + ny * bo]; sp.t = t; samples.push(sp); } }
    let fit = samples.length >= 6 ? fitLine(samples) : { p: a, d: [ux, uy] };
    for (let it = 0; it < 3 && samples.length >= 8; it++) { const res = samples.map((p) => Math.abs((p[0] - fit.p[0]) * -fit.d[1] + (p[1] - fit.p[1]) * fit.d[0])); const sorted = res.slice().sort((x, y) => x - y); const lim = Math.max(1, sorted[Math.floor(sorted.length * 0.7)] * 2.5); const keep = samples.filter((_, i) => res[i] <= lim); if (keep.length < 8) break; fit = fitLine(keep); }
    lines.push(fit); cover.push(samples.length / 60); sampAll.push(samples);
  }
  if (globalThis.__dbgPaper) console.log("cover", cover.map((c) => c.toFixed(2)).join(" "), "Q", Q.map((p) => p.map((v) => v.toFixed(0)).join(",")).join(" "));
  recoverOccludedEdge(lines, cover, sampAll, Q, img, paper, f);
  const corners = [0, 1, 2, 3].map((i) => intersect(lines[(i + 3) % 4], lines[i]));
  const side = (i) => Math.hypot(corners[(i + 1) % 4][0] - corners[i][0], corners[(i + 1) % 4][1] - corners[i][1]);
  if (corners.some(([x, y]) => !(x > 4 && y > 4 && x < img.width - 4 && y < img.height - 4))) return { ok: false, reason: 'paper-cut-off' };
  const [Lp, Sp] = PAPERS[paper] || PAPERS.A4;
  let c = corners; if (side(0) + side(2) < side(1) + side(3)) c = [corners[1], corners[2], corners[3], corners[0]];
  const Hm = homography([[0, 0], [Lp, 0], [Lp, Sp], [0, Sp]], c); // paper mm -> image px
  return { ok: true, cornersOnBorder: best.onBorder, occludedEdge: Math.min(...cover) < 0.55, cover, corners: c, H: Hm, size: [Lp, Sp], paper, aspectInImage: (side(0) + side(2)) / (side(1) + side(3)) };
}
