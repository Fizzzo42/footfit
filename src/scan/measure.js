// Turn segmented silhouettes into the station-based foot model.
import { stationTs, footFromParams, defaultParams, sectionPolygon, DEFAULT_SHAPE } from '../core/foot.js';
import { interpArr, smoothstep } from '../core/math.js';

const perspFix = (P, C, h) => (C && C[2] > 1 ? [P[0] + (C[0] - P[0]) * h / C[2], P[1] + (C[1] - P[1]) * h / C[2]] : P);

function smooth(a, r = 1) { const o = a.slice(); for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const j = i + k; if (j >= 0 && j < a.length && isFinite(a[j])) { s += a[j]; n++; } } o[i] = n ? s / n : a[i]; } return o; }

// Height (above floor) at which each station's silhouette extreme sits, from a reference foot of similar size.
function edgeHeights(ref) {
  const ts = stationTs(), hM = [], hL = [];
  for (let i = 0; i < ts.length; i++) {
    const p = sectionPolygon({ yM: ref.yM[i], yL: ref.yL[i], d: ref.d[i], pm: ref.pm[i], pl: ref.pl[i] }, ref.shape || DEFAULT_SHAPE, 56);
    let a = p[0], b = p[0]; for (const q of p) { if (q[0] < a[0]) a = q; if (q[0] > b[0]) b = q; } hM.push(a[1]); hL.push(b[1]);
  }
  return { hM, hL };
}

// seg: output of segmentFoot on the rectified TOP view; paper frame y-down (same handedness as the image).
export function measureTop(seg, { side = 'R', camera = null, ref = null } = {}) {
  const { mask, width: W, height: H, pxPerMm: s } = seg, margin = seg.margin || 0;
  const pts = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) pts.push([(x + 0.5) / s - margin, (y + 0.5) / s - margin]);
  if (pts.length < 500) return { ok: false, reason: 'no-foot' };
  let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); let a = [Math.cos(th), Math.sin(th)];
  const proj = (p) => [(p[0] - mx) * a[0] + (p[1] - my) * a[1], (p[0] - mx) * -a[1] + (p[1] - my) * a[0]];
  // heel vs toe: the ball (widest part) sits ~70 % from the heel
  let u0 = Infinity, u1 = -Infinity; for (const p of pts) { const u = proj(p)[0]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  const band = (f0, f1) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const [u, v] = proj(p); const f = (u - u0) / (u1 - u0); if (f >= f0 && f <= f1) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } return hi - lo; };
  if (band(0.2, 0.38) > band(0.62, 0.8)) a = [-a[0], -a[1]];
  // medial direction (image y-down frame): right foot -> left of travel direction
  const med = side === 'R' ? [a[1], -a[0]] : [-a[1], a[0]];
  const toCanon = (p) => [(p[0] - mx) * a[0] + (p[1] - my) * a[1], -((p[0] - mx) * med[0] + (p[1] - my) * med[1])];
  const fromCanon = (u, y) => [mx + a[0] * u - med[0] * y, my + a[1] * u - med[1] * y];
  const build = (heights) => {
    const C = pts.map((p) => toCanon(p));
    let umin = Infinity, umax = -Infinity; for (const [u] of C) { umin = Math.min(umin, u); umax = Math.max(umax, u); }
    // perspective-corrected extremes: heel back and toe tip
    const fixU = (u, yy, h) => { const P = fromCanon(u, yy), Q = perspFix(P, camera && camera.C, h); return toCanon(Q)[0]; };
    const ext = (sel) => { let best = null; for (const c of C) if (!best || sel(c, best)) best = c; return best; };
    const heel = ext((c, b) => c[0] < b[0]), toe = ext((c, b) => c[0] > b[0]);
    const uh = fixU(heel[0], heel[1], heights ? heights.heelBack : 25), ut = fixU(toe[0], toe[1], heights ? heights.toeTip : 10);
    const L = ut - uh, ts = stationTs(), n = ts.length, yM = new Array(n).fill(NaN), yL = new Array(n).fill(NaN);
    const binW = Math.max(0.6, 1.2 / s), bins = new Map();
    for (const c of C) { const k = Math.round((c[0] - uh) / binW); let b = bins.get(k); if (!b) bins.set(k, (b = [Infinity, -Infinity])); b[0] = Math.min(b[0], c[1]); b[1] = Math.max(b[1], c[1]); }
    for (let i = 0; i < n; i++) {
      const u = ts[i] * L; const k0 = Math.round(u / binW); let lo = Infinity, hi = -Infinity;
      for (let k = k0 - 1; k <= k0 + 1; k++) { const b = bins.get(k); if (b) { lo = Math.min(lo, b[0]); hi = Math.max(hi, b[1]); } }
      if (!isFinite(lo)) continue;
      const hm = heights ? heights.hM[i] : 12, hl = heights ? heights.hL[i] : 12;
      const pM = toCanon(perspFix(fromCanon(u + uh, lo), camera && camera.C, hm)), pL = toCanon(perspFix(fromCanon(u + uh, hi), camera && camera.C, hl));
      yM[i] = pM[1] - 0.5 / s; yL[i] = pL[1] + 0.5 / s;
    }
    // ends: converge to the apex (toe) and centre (heel)
    for (let i = 0; i < n; i++) if (!isFinite(yM[i])) { let j = i; while (j < n && !isFinite(yM[j])) j++; let k = i; while (k >= 0 && !isFinite(yM[k])) k--; const src = j < n ? j : k; yM[i] = yL[i] = (yM[src] + yL[src]) / 2; }
    yM[0] = yL[0] = (yM[1] + yL[1]) / 2; yM[n - 1] = yL[n - 1] = (yM[n - 2] + yL[n - 2]) / 2;
    return { L, ts, yM: smooth(yM, 1), yL: smooth(yL, 1), axis: a, center: [mx, my], heelPt: fromCanon(uh, 0) };
  };
  let r = build(null);
  const refFoot = ref || footFromParams({ ...defaultParams(r.L, side), ballWidth: Math.max(...r.yL.map((v, i) => v - r.yM[i])) });
  const eh = edgeHeights(refFoot);
  const heelBackH = 0.11 * r.L, toeTipH = 0.36 * (refFoot.d[refFoot.d.length - 1] || 10);
  if (camera) r = build({ ...eh, heelBack: heelBackH, toeTip: toeTipH });
  // toe shape from apex position relative to ball width
  return { ok: true, ...r, pixels: pts.length };
}

// Side (medial) view: paper upright against the wall, its long edge on the floor, outer foot edge touching the paper.
export function measureSide(seg, paper, { Ltop, top = null, camera = null, floorAtY0 = null } = {}) {
  const { mask, width: W, height: H, pxPerMm: s } = seg, [Lp, Sp] = paper.size;
  const floorY0 = floorAtY0 ?? true; // true: paper y=0 edge is on the floor
  const hOf = (y) => (floorY0 ? y : Sp - y);
  const cols = new Map();
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) if (mask[py * W + px]) { const x = (px + 0.5) / s, h = hOf((py + 0.5) / s); let c = cols.get(px); if (!c) cols.set(px, (c = [Infinity, -Infinity])); c[0] = Math.min(c[0], h); c[1] = Math.max(c[1], h); void x; }
  const xsCols = [...cols.keys()].sort((a, b) => a - b);
  const contact = xsCols.filter((px) => cols.get(px)[0] < 6);
  if (contact.length < 50) return { ok: false, reason: 'foot-not-on-floor-line' };
  const x0 = contact[0] / s, x1 = contact[contact.length - 1] / s;
  // toe end has the lower profile
  const meanTop = (a, b) => { let t = 0, n = 0; for (const px of xsCols) { const x = px / s; if (x >= a && x <= b) { t += cols.get(px)[1]; n++; } } return n ? t / n : 0; };
  const span = x1 - x0, toeAtX1 = meanTop(x0 + 0.75 * span, x1) < meanTop(x0, x0 + 0.25 * span);
  // depth of silhouette parts in front of the wall (outer edge touching paper): from the top-view outline
  const depthAt = (t) => { if (!top) return 40; const yl = Math.max(...top.yL); const yc = (interpArr(top.ts, top.yM, t) + interpArr(top.ts, top.yL, t)) / 2; return Math.max(5, yl - Math.min(yc, 0)); };
  const fix = (x, h, depth) => { if (!camera) return [x, h]; const P = [x, floorY0 ? h : Sp - h]; const Q = perspFix(P, camera.C, depth); return [Q[0], hOf(Q[1])]; };
  const heelX = fix(toeAtX1 ? x0 : x1, 20, depthAt(0))[0], toeX = fix(toeAtX1 ? x1 : x0, 8, top ? Math.max(...top.yL) - interpArr(top.ts, top.yM, 1) : 60)[0];
  const Lside = Math.abs(toeX - heelX), k = Ltop ? Ltop / Lside : 1;
  const ts = stationTs(), d = [];
  for (const t of ts) {
    const xr = heelX + (toeAtX1 ? 1 : -1) * t * Lside / 1; // raw x along the paper
    // find the column whose corrected x is nearest
    let best = null;
    for (let dx = -3; dx <= 3; dx++) { const px = Math.round(xr * s) + dx; const c = cols.get(px); if (!c) continue; const q = fix(px / s, c[1], depthAt(t)); if (!best || c[1] > best[1]) best = [q[0], q[1]]; }
    d.push(best ? best[1] * k : NaN);
  }
  for (let i = 0; i < d.length; i++) if (!isFinite(d[i])) d[i] = d[i - 1] ?? 30;
  const capped = Sp - 4; // profile is cut where the leg leaves the paper
  return { ok: true, d: smooth(d.map((v) => Math.min(v, capped * k)), 1), Lside, scale: k, toeAtX1 };
}

// Combine top (+ optional side) measurements into a foot model; unknowns come from population ratios.
export function assembleFoot(top, side, { footSide = 'R', archHeight = null } = {}) {
  const L = top.L, ts = stationTs();
  const p = { ...defaultParams(L, footSide) };
  p.ballWidth = Math.max(...top.yL.map((v, i) => (ts[i] > 0.6 && ts[i] < 0.84 ? v - top.yM[i] : 0)));
  p.heelWidth = Math.max(...top.yL.map((v, i) => (ts[i] > 0.04 && ts[i] < 0.3 ? v - top.yM[i] : 0)));
  if (archHeight) p.archHeight = archHeight;
  const apexRel = ((top.yM[ts.length - 1] + top.yL[ts.length - 1]) / 2) / p.ballWidth;
  p.toeShape = apexRel < -0.2 ? 'egyptian' : apexRel < -0.11 ? 'greek' : 'roman';
  if (side && side.ok) { p.instepHeight = interpArr(ts, side.d, 0.5); p.toeBoxHeight = interpArr(ts, side.d, 0.86); }
  const base = footFromParams(p);
  const f = { ...base, source: side && side.ok ? 'photo-top+side' : 'photo-top', yM: top.yM.slice(), yL: top.yL.slice() };
  if (side && side.ok) {
    const A = 0.36 * L;
    f.d = side.d.map((v, i) => { const t = ts[i]; const lo = Math.max(f.pm[i], f.pl[i]) + 4; const cap = t < 0.3 ? A : Infinity; return Math.max(lo, Math.min(cap, isFinite(v) ? v : base.d[i])); });
    // blend into the model ankle cut where the leg was occluded
    for (let i = 0; i < ts.length; i++) { const w = 1 - smoothstep(0.24, 0.32, ts[i]); f.d[i] = f.d[i] * (1 - w) + base.d[i] * w; }
  }
  f.estimated = { archHeight: !archHeight, dorsal: !(side && side.ok) };
  return f;
}
