// Individual foot shape model.
// Canonical frame (mm): x = heel(0) -> toe tip (L) along the foot axis (heel centre -> 2nd toe),
// y = across, medial side NEGATIVE, z = up, floor at z = 0.
// A foot is a set of stations t in [0,1] (x = t*L) with per-station outline and profile data, so a
// scanned outline is kept exactly as measured (no "size -> default shape" scaling).
import { pchip, interpArr, clamp, smoothstep, polyPerimeter } from './math.js';

export const NS = 97;
export const stationTs = () => Array.from({ length: NS }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / (NS - 1)));
export const SECTION_PTS = 56;

export const DEFAULT_SHAPE = { e: 0.55, e2: 0.72, e3: 0.28 };

// Typical-adult proportions; every value can be overridden by measurement.
export function defaultParams(lengthMm = 262, side = 'R') {
  const L = lengthMm;
  return { side, length: L, ballWidth: 0.382 * L, heelWidth: 0.252 * L, archHeight: 13, archPos: 0.41,
    instepHeight: 0.252 * L, toeBoxHeight: 0.103 * L, ankleHeight: 0.36 * L, toeShape: 'egyptian', ballPos: 0.72 };
}

const TOE = {
  egyptian: { apex: -0.27, tsM: 0.915, tsL: 0.83, pM: 2.2, pL: 1.7 },
  greek: { apex: -0.13, tsM: 0.885, tsL: 0.85, pM: 1.9, pL: 1.9 },
  roman: { apex: -0.09, tsM: 0.91, tsL: 0.895, pM: 3.0, pL: 2.6 },
};

// Build a foot from measurement parameters (used for manual entry, defaults and synthetic ground truth).
export function footFromParams(p) {
  const L = p.length, B = p.ballWidth, Hh = p.heelWidth / 2, I = p.instepHeight, T = p.toeBoxHeight, A = p.ankleHeight || 0.36 * L;
  const toe = TOE[p.toeShape] || TOE.egyptian;
  const bp = p.ballPos ?? 0.72;
  const tc = clamp(Hh / L * 0.95, 0.06, 0.16);
  const latCtl = pchip([tc, 0.3, 0.47, bp - 0.07, bp + 0.03, 0.86, 0.95], [Hh, Hh * 1.03, (Hh * 1.03 + 0.56 * B) / 2 * 0.97, 0.56 * B, 0.555 * B, 0.5 * B, 0.36 * B]);
  const medCtl = pchip([tc, 0.3, 0.47, bp, 0.86, 0.95], [Hh, Hh * 0.96, 0.4 * B, 0.44 * B, 0.43 * B, 0.37 * B]);
  const apex = toe.apex * B;
  const edge = (ctl, ts, pw, sgn) => (t) => {
    if (t < tc) { const u = 1 - t / tc; return sgn * ctl(tc) * Math.sqrt(Math.max(0, 1 - u * u)); }
    if (t > ts) { const v0 = sgn * ctl(ts), u = (t - ts) / (1 - ts); return apex + (v0 - apex) * Math.pow(Math.max(0, 1 - Math.pow(u, pw)), 1 / pw); }
    return sgn * ctl(t);
  };
  const yLf = edge(latCtl, toe.tsL, toe.pL, 1), yMf = edge(medCtl, toe.tsM, toe.pM, -1);
  const ballH = 0.6 * I;
  const dor = pchip([0, 0.22, 0.31, 0.4, 0.5, 0.62, bp, 0.86, 0.95, 0.985, 1], [A, A, Math.min(A, I * 1.34), I * 1.1, I, I * 0.8, ballH, T, T * 0.84, T * 0.66, T * 0.42]);
  const ts = stationTs();
  const f = { version: 1, side: p.side || 'R', length: L, ts, yM: [], yL: [], d: [], pm: [], pl: [], shape: { ...DEFAULT_SHAPE }, source: 'params' };
  for (const t of ts) {
    const toeLift = t > 0.93 ? 0.3 * T * Math.pow((t - 0.93) / 0.07, 2.2) : 0;
    const heelLift = t < 0.04 ? 6 * Math.pow(1 - t / 0.04, 2) : 0;
    f.yM.push(yMf(t)); f.yL.push(yLf(t)); f.d.push(dor(t));
    f.pm.push(p.archHeight * Math.exp(-Math.pow((t - p.archPos) / 0.12, 2)) * (1 - smoothstep(bp - 0.08, bp + 0.02, t)) + toeLift + heelLift);
    f.pl.push(0.18 * p.archHeight * Math.exp(-Math.pow((t - 0.45) / 0.1, 2)) + toeLift + heelLift);
  }
  return f;
}

export function stationAt(f, t) {
  const g = (a) => interpArr(f.ts, a, t);
  return { yM: g(f.yM), yL: g(f.yL), d: g(f.d), pm: g(f.pm), pl: g(f.pl) };
}

// Cross-section polygon (CCW in the y-z plane) of a station.
export function sectionPolygon(st, shape = DEFAULT_SHAPE, M = SECTION_PTS) {
  const { e, e2, e3 } = shape;
  let yM = st.yM, yL = st.yL; if (yL - yM < 0.8) { const c = (yM + yL) / 2; yM = c - 0.4; yL = c + 0.4; }
  const pm = st.pm, pl = st.pl, d = Math.max(st.d, Math.max(pm, pl) + 3);
  const rM = clamp(0.32 * (d - pm), 1, 11), rL = clamp(0.32 * (d - pl), 1, 11);
  const bM = pm + rM, bL = pl + rL;
  const cy0 = clamp(0, yM + 0.35 * (yL - yM), yL - 0.35 * (yL - yM));
  const bottom = (y) => { const u = clamp((y - yM) / (yL - yM), 0, 1); return pl + (pm - pl) * (1 - u) * (1 - u); };
  const out = [];
  for (let k = 0; k < M; k++) {
    const phi = 2 * Math.PI * k / M, c = Math.cos(phi), s = Math.sin(phi);
    const y = c >= 0 ? cy0 + (yL - cy0) * Math.pow(c, e) : cy0 - (cy0 - yM) * Math.pow(-c, e);
    const zmid = bL * (1 + c) / 2 + bM * (1 - c) / 2;
    const z = s >= 0 ? zmid + (d - zmid) * Math.pow(s, e2) : zmid - (zmid - bottom(y)) * Math.pow(-s, e3);
    out.push([y, z]);
  }
  return out;
}

export const footSection = (f, t, M) => sectionPolygon(stationAt(f, t), f.shape, M);

// ---- Measurements (identical definitions for scans, params and lasts) ----
function maxIn(f, arr, a, b) { let best = -Infinity, bt = a; for (let i = 0; i < f.ts.length; i++) { const t = f.ts[i]; if (t >= a && t <= b && arr(i) > best) { best = arr(i); bt = t; } } return [best, bt]; }
export function measureFoot(f) {
  const L = f.length;
  const [ballWidth, ballT] = maxIn(f, (i) => f.yL[i] - f.yM[i], 0.6, 0.84);
  const [heelWidth] = maxIn(f, (i) => f.yL[i] - f.yM[i], 0.04, 0.3);
  const [archHeight, archT] = maxIn(f, (i) => f.pm[i], 0.25, 0.62);
  const st = (t) => stationAt(f, t);
  const instepHeight = st(0.5).d, toeBoxHeight = st(0.86).d;
  const ballGirth = polyPerimeter(footSection(f, 0.72, 160));
  const instepGirth = polyPerimeter(footSection(f, 0.5, 160));
  const tip = st(0.995), apexRel = ((tip.yM + tip.yL) / 2) / ballWidth;
  const toeShape = apexRel < -0.2 ? 'egyptian' : apexRel < -0.11 ? 'greek' : 'roman';
  return { length: L, ballWidth, heelWidth, archHeight, archPos: archT, ballPos: ballT, instepHeight, toeBoxHeight, ballGirth, instepGirth, toeShape };
}

// ---- Manual correction: warp the measured shape so one measurement hits a target, keeping individual detail. ----
export function cloneFoot(f) { return JSON.parse(JSON.stringify(f)); }
export function setMeasurement(f0, key, value) {
  const f = cloneFoot(f0), m = measureFoot(f);
  const n = f.ts.length;
  if (key === 'length') { f.length = value; }
  else if (key === 'ballWidth' || key === 'heelWidth') {
    // width change localized: weight 1 in the zone, smooth falloff
    const zone = key === 'ballWidth' ? [0.56, 0.88] : [0.0, 0.34];
    const cur = m[key];
    for (let it = 0; it < 6; it++) {
      const now = measureFoot(f)[key], k = value / now; if (Math.abs(k - 1) < 1e-5) break;
      for (let i = 0; i < n; i++) {
        const t = f.ts[i], w = smoothstep(zone[0] - 0.12, zone[0], t) * (1 - smoothstep(zone[1], zone[1] + 0.12, t));
        const s = 1 + (k - 1) * w; f.yM[i] *= s; f.yL[i] *= s;
      }
    }
    void cur;
  } else if (key === 'archHeight') {
    const k = m.archHeight > 0.5 ? value / m.archHeight : 1;
    for (let i = 0; i < n; i++) { const t = f.ts[i]; if (t > 0.15 && t < 0.8) { f.pm[i] *= k; f.pl[i] *= Math.sqrt(k); } }
    if (m.archHeight <= 0.5) { for (let i = 0; i < n; i++) f.pm[i] += value * Math.exp(-Math.pow((f.ts[i] - 0.41) / 0.12, 2)); }
  } else if (key === 'instepHeight' || key === 'toeBoxHeight') {
    const tc = key === 'instepHeight' ? 0.5 : 0.86, half = key === 'instepHeight' ? 0.16 : 0.1;
    for (let it = 0; it < 6; it++) {
      const now = measureFoot(f)[key], k = value / now; if (Math.abs(k - 1) < 1e-5) break;
      for (let i = 0; i < n; i++) { const t = f.ts[i], w = Math.exp(-Math.pow((t - tc) / half, 2)); const base = Math.max(f.pm[i], f.pl[i]); f.d[i] = base + (f.d[i] - base) * (1 + (k - 1) * w); }
    }
  } else throw new Error('unknown measurement ' + key);
  return f;
}

export function validateFoot(f) {
  const errs = [];
  if (!(f && f.ts && f.ts.length >= 10)) errs.push('missing stations');
  const m = f && f.ts ? measureFoot(f) : null;
  if (m) {
    if (m.length < 120 || m.length > 360) errs.push('length out of range');
    const r = m.ballWidth / m.length; if (r < 0.28 || r > 0.5) errs.push('ball width ratio implausible');
    if (m.instepHeight < 30 || m.instepHeight > 120) errs.push('instep height implausible');
  }
  return errs;
}
