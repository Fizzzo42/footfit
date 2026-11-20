// Personalised last: the shoe's inner volume, derived from the individual foot + allowances.
// Allowances are applied per zone (heel, arch, instep, ball, toe) so the cavity follows the foot's own shape.
import { stationAt, sectionPolygon, measureFoot, SECTION_PTS } from './foot.js';
import { pchip, clamp, smoothstep, polyNormals, polyPerimeter } from './math.js';

export const FIT_PRESETS = {
  snug: { ballEasePct: -1.0, instepEasePct: -0.5, heelEase: 0.0, toeEase: 0.8 },
  regular: { ballEasePct: 0.8, instepEasePct: 1.2, heelEase: 0.6, toeEase: 1.5 },
  roomy: { ballEasePct: 3.0, instepEasePct: 3.5, heelEase: 1.4, toeEase: 2.5 },
};

export function defaultLastOptions(over = {}) {
  return { toeRoom: 10, fit: 'regular', ballEasePct: null, instepEasePct: null, heelEase: null, toeEase: null,
    toeBoxExtra: 2.5, archSupport: 0.85, printableRoof: true, roofAngle: 58, heelBack: 0.5, adjust: {}, ...over };
}

// Offset polygon outward by per-vertex distance; bottom-half vertices move only sideways so the footbed stays put.
function offsetSection(poly, dist, keepBottom = true) {
  const n = polyNormals(poly), M = poly.length, out = new Array(M);
  for (let k = 0; k < M; k++) {
    const dk = typeof dist === 'function' ? dist(poly[k], k) : dist;
    const bottom = keepBottom && k > M / 2;
    out[k] = [poly[k][0] + n[k][0] * dk, poly[k][1] + (bottom ? Math.min(0, n[k][1]) * 0 : n[k][1] * dk)];
  }
  return out;
}
export { offsetSection };

// Raise the roof so no ceiling is flatter than (90 - roofAngle) degrees from horizontal: support-free printing.
function printableRoof(poly, roofAngle) {
  const M = poly.length, k = Math.tan((90 - roofAngle) * Math.PI / 180);
  const top = []; for (let i = 0; i <= M / 2; i++) top.push(i); // phi in [0, pi]: y goes from lateral (+) to medial (-)
  const ys = top.map((i) => poly[i][0]), zs = top.map((i) => poly[i][1]);
  const n = ys.length, R = new Array(n), Lf = new Array(n);
  // ys decreasing along index. "Right" side = larger y = smaller index.
  for (let i = 0; i < n; i++) { let m = -Infinity; for (let j = 0; j <= i; j++) m = Math.max(m, zs[j] + k * (ys[j] - ys[i])); R[i] = m; }
  for (let i = 0; i < n; i++) { let m = -Infinity; for (let j = i; j < n; j++) m = Math.max(m, zs[j] + k * (ys[i] - ys[j])); Lf[i] = m; }
  const out = poly.map((p) => p.slice());
  for (let i = 0; i < n; i++) out[top[i]][1] = Math.max(zs[i], Math.min(R[i], Lf[i]));
  return out;
}

export function makeLast(foot, opts = {}) {
  const o = defaultLastOptions(opts);
  const fp = FIT_PRESETS[o.fit] || FIT_PRESETS.regular;
  const adj = o.adjust || {};
  const ease = {
    ballEasePct: (o.ballEasePct ?? fp.ballEasePct) + (adj.ballEasePct || 0),
    instepEasePct: (o.instepEasePct ?? fp.instepEasePct) + (adj.instepEasePct || 0),
    heelEase: (o.heelEase ?? fp.heelEase) + (adj.heelEase || 0),
    toeEase: (o.toeEase ?? fp.toeEase) + (adj.toeEase || 0),
  };
  // Uncertainty-aware allowances: quantities the scan could not observe (population estimates) get extra room,
  // and an unobserved arch is supported conservatively (too high an arch support hurts; too low only supports less).
  const est = foot.estimated || {};
  if (est.heelWidth && o.uncertaintyEase !== false) ease.heelEase += 2.0; // calibrated on the synthetic validation (heel hidden by the leg from above)
  if (est.dorsal && o.uncertaintyEase !== false) ease.instepEasePct += 1.0;
  // camera scans: silhouettes/side profiles measured ~1 mm low on heights and ~1.5 mm low on girths in the synthetic
  // validation (pixel quantisation + section-shape model) -> calibrated extra girth room
  if (/^(photo|video)/.test(foot.source || '') && o.uncertaintyEase !== false) { ease.ballEasePct += 0.8; ease.instepEasePct += 0.8; }
  let archCap = Infinity;
  if (est.archHeight && o.uncertaintyEase !== false) { const pmMax = Math.max(...foot.pm.filter((_, i) => foot.ts[i] > 0.25 && foot.ts[i] < 0.62)); if (pmMax > 0) archCap = 4.5 / pmMax; } // unseen arch: max 4.5 mm support (a flat foot must not be pushed up)
  const L = foot.length, toeRoom = Math.max(2, o.toeRoom + (adj.toeRoom || 0)), LL = L + toeRoom, xa = 0.74 * L;
  const archSupport = clamp(Math.min(o.archSupport, archCap) + (adj.archSupport || 0), 0, 1.15);
  const toeBoxExtra = Math.max(0, o.toeBoxExtra + (adj.toeBoxExtra || 0));
  const xMin = -o.heelBack;
  const tOf = (x) => (x <= xMin ? 0 : x <= xa ? (x - xMin) / (xa - xMin) * 0.74 : Math.min(1, 0.74 + (x - xa) / (LL - xa) * 0.26));
  const rawSection = (x, d = 0) => {
    const st = stationAt(foot, tOf(x));
    st.pm *= archSupport; st.pl *= Math.min(1, archSupport + 0.1);
    st.d += toeBoxExtra * smoothstep(0.66, 0.86, x / LL);
    return sectionPolygon(st, foot.shape, SECTION_PTS);
  };
  // Solve per-zone outward offsets (mm) that produce the requested girth ease at ball and instep.
  const girthDelta = (x, pct) => {
    const p0 = rawSection(x), g0 = polyPerimeter(p0), target = g0 * (1 + pct / 100);
    let lo = -6, hi = 12;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (polyPerimeter(offsetSection(p0, mid)) < target) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const dBall = girthDelta(0.72 * L, ease.ballEasePct), dInstep = girthDelta(0.5 * L, ease.instepEasePct);
  const dHeel = ease.heelEase, dToe = ease.toeEase;
  const dArch = (dHeel + dInstep) / 2;
  const deltaOf = pchip([0, 0.18 * L, 0.38 * L, 0.5 * L, 0.72 * L, 0.86 * L, LL], [dHeel, dHeel, dArch, dInstep, dBall, dToe, dToe]);
  const section = (x) => {
    let p = offsetSection(rawSection(x), deltaOf(Math.max(0, x)));
    if (o.printableRoof) p = printableRoof(p, o.roofAngle);
    return p;
  };
  return { foot, L, LL, toeRoom, xMin, xMax: LL, ease, deltas: { heel: dHeel, arch: dArch, instep: dInstep, ball: dBall, toe: dToe },
    archSupport, toeBoxExtra, options: o, tOf, section, rawSection, deltaOf };
}

// Station positions along the last (dense at the ends).
export function lastStations(last, n = 120) {
  const out = [];
  for (let i = 0; i < n; i++) { const u = i / (n - 1); out.push(last.xMin + (last.xMax - last.xMin) * (0.55 * (0.5 - 0.5 * Math.cos(Math.PI * u)) + 0.45 * u)); }
  return out;
}

export function measureLast(last) {
  const per = (x) => polyPerimeter(last.section(x));
  const sec = last.section(0.72 * last.L);
  let w = 0; { let a = Infinity, b = -Infinity; for (const p of sec) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); } w = b - a; }
  return { length: last.xMax - last.xMin, ballGirth: per(0.72 * last.L), instepGirth: per(0.5 * last.L), ballWidth: w, foot: measureFoot(last.foot) };
}
