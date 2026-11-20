// Analysis-by-synthesis refinement: project the current 3D foot model through the recovered camera onto the
// paper plane, compare with the observed silhouette, and correct the model until they agree. This removes the
// perspective error of a silhouette taken from ~50 cm (points at height z project outward by z/Cz).
import { footFromParams, defaultParams, stationTs, sectionPolygon, measureFoot } from '../core/foot.js';
import { interpArr, smoothstep } from '../core/math.js';

// Observed outline bins along the foot axis: u (mm from heel line) -> [medialMin, lateralMax] in canonical y.
export function binsFromMask(seg, map, binMm = 1) {
  const { mask, width: W, height: H, pxPerMm: s } = seg; const bins = new Map(); let uMax = -Infinity, uMin = Infinity;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) {
    const [u, v] = map([(x + 0.5) / s, (y + 0.5) / s]); const k = Math.round(u / binMm);
    let b = bins.get(k); if (!b) bins.set(k, (b = [Infinity, -Infinity])); b[0] = Math.min(b[0], v - 0.5 / s); b[1] = Math.max(b[1], v + 0.5 / s);
    uMax = Math.max(uMax, u + 0.5 / s); uMin = Math.min(uMin, u - 0.5 / s);
  }
  return { bins, uMax, uMin, binMm };
}
const project = (C, P, z) => [C[0] + (P[0] - C[0]) * C[2] / (C[2] - z), C[1] + (P[1] - C[1]) * C[2] / (C[2] - z)];

// Predicted top silhouette bins of a foot model: toPaper(x, y) maps canonical plan coords -> paper mm.
function predictTop(f, C, toPaper, fromPaper, binMm) {
  const bins = new Map(); let uMax = -Infinity;
  for (let i = 0; i < f.ts.length; i++) {
    const p = sectionPolygon({ yM: f.yM[i], yL: f.yL[i], d: f.d[i], pm: f.pm[i], pl: f.pl[i] }, f.shape, 40), x = f.ts[i] * f.length;
    for (const [y, z] of p) { const Q = C ? project(C, toPaper(x, y), z) : toPaper(x, y); const [u, v] = fromPaper(Q); const k = Math.round(u / binMm);
      let b = bins.get(k); if (!b) bins.set(k, (b = [Infinity, -Infinity])); b[0] = Math.min(b[0], v); b[1] = Math.max(b[1], v); uMax = Math.max(uMax, u); }
  }
  return { bins, uMax };
}
const binAt = (B, u, binMm) => { const k = Math.round(u / binMm); let lo = Infinity, hi = -Infinity; for (let j = k - 1; j <= k + 1; j++) { const b = B.get(j); if (b) { lo = Math.min(lo, b[0]); hi = Math.max(hi, b[1]); } } return isFinite(lo) ? [lo, hi] : null; };

// Fit plan outline (and length) of a model to observed top-view bins. heelFixed: u=0 is the true heel (wall protocol).
// obsOrViews: one observation (with opts.C/toPaper/fromPaper) or an array of views [{obs, C, toPaper, fromPaper, w}]
// (several video frames from different camera positions are fitted jointly -> less noise, perspective averaged).
export function fitTop(obsOrViews, opts = {}) {
  const views = Array.isArray(obsOrViews) ? obsOrViews : [{ obs: obsOrViews, C: opts.C, toPaper: opts.toPaper, fromPaper: opts.fromPaper, w: 1 }];
  // pass 1 with the raw (perspective-inflated) ball width, pass 2 seeded with the fitted ball width so the
  // model-only heel region (hidden by the leg) gets a sensible population-ratio width
  const f1 = fitTopOnce(views, opts); if (opts.heelWidth) return f1;
  const bw = measureFoot(f1).ballWidth; return fitTopOnce(views, { ...opts, ballWidth: bw, heelWidth: HEEL_RATIO * bw });
}
export const HEEL_RATIO = 0.66;
function fitTopOnce(views, { side = 'R', dorsal = null, heelWidth = null, ballWidth = null, iters = 5, trustHeelFrom = 0.36 } = {}) {
  const obs = views[0].obs, L0 = views.map((v) => v.obs.uMax).sort((a, b) => a - b)[Math.floor(views.length / 2)]; const ts = stationTs();
  const bw = ballWidth || Math.max(...[...obs.bins.entries()].filter(([k]) => k * obs.binMm > 0.6 * L0 && k * obs.binMm < 0.84 * L0).map(([, b]) => b[1] - b[0]));
  let f = footFromParams({ ...defaultParams(L0, side), ballWidth: bw, heelWidth: heelWidth || HEEL_RATIO * bw });
  if (dorsal) f.d = dorsal.slice();
  { // rigid-ish placement: align the model's centre line with the observed one over the visible mid/forefoot, so
    // the model-only heel (hidden by the leg) sits where this foot's heel actually is relative to its forefoot
    let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
    for (let i = 0; i < ts.length; i++) { const t = ts[i]; if (t < 0.4 || t > 0.9) continue; const b = obs.bins.get(Math.round(t * L0 / obs.binMm)); if (!b) continue;
      const x = t * L0, dc = (b[0] + b[1]) / 2 - (f.yM[i] + f.yL[i]) / 2; sx += x; sy += dc; sxx += x * x; sxy += x * dc; n++; }
    if (n > 5) { const bb = (n * sxy - sx * sy) / (n * sxx - sx * sx), aa = (sy - bb * sx) / n; for (let i = 0; i < ts.length; i++) { const o = aa + bb * ts[i] * L0; f.yM[i] += o; f.yL[i] += o; } }
  }
  const obsAt = (o, u, j) => { const k0 = Math.floor(u / o.binMm), fr = u / o.binMm - k0, a = o.bins.get(k0), b = o.bins.get(k0 + 1);
    if (a && b) return a[j] * (1 - fr) + b[j] * fr; return (a || b) ? (a || b)[j] : null; };
  for (let it = 0; it < iters + 3; it++) {
    let dL = 0, wL = 0;
    const cM = new Float64Array(ts.length), cL = new Float64Array(ts.length), wt = new Float64Array(ts.length);
    for (const V of views) {
      const { C, toPaper, fromPaper } = V, vw = V.w ?? 1;
      const pred = predictTop(f, C, toPaper, fromPaper, V.obs.binMm); dL += (V.obs.uMax - pred.uMax) * vw; wL += vw;
      // per station: where do its medial/lateral extremes land on the paper, and how far off are they?
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i]; if (t < trustHeelFrom * 0.85 || t > 0.995) continue;
        const x = t * f.length, sec = sectionPolygon({ yM: f.yM[i], yL: f.yL[i], d: f.d[i], pm: f.pm[i], pl: f.pl[i] }, f.shape, 40);
        let bm = null, bl = null;
        for (const [y, z] of sec) { const Q = C ? project(C, toPaper(x, y), z) : toPaper(x, y), [u, v] = fromPaper(Q), k = C ? C[2] / (C[2] - z) : 1;
          if (!bm || v < bm.v) bm = { u, v, k }; if (!bl || v > bl.v) bl = { u, v, k }; }
        const om = obsAt(V.obs, bm.u, 0), ol = obsAt(V.obs, bl.u, 1); if (om === null || ol === null) continue;
        const w = smoothstep(trustHeelFrom * 0.85, trustHeelFrom, t) * (t > 0.985 ? 0.4 : 1) * vw;
        cM[i] += (om - bm.v) / bm.k * w; cL[i] += (ol - bl.v) / bl.k * w; wt[i] += w;
      }
    }
    f.length += dL / wL;
    for (let i = 0; i < ts.length; i++) if (wt[i]) { const tw = smoothstep(trustHeelFrom * 0.85, trustHeelFrom, ts[i]) * (ts[i] > 0.985 ? 0.4 : 1); cM[i] = cM[i] / wt[i] * tw; cL[i] = cL[i] / wt[i] * tw; }
    { // rigid part of the correction (centre-line offset + small rotation, fitted on the visible part) moves the WHOLE
      // foot including the model-only heel, so the hidden heel stays attached to this foot's measured forefoot
      let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
      for (let i = 0; i < ts.length; i++) { const t = ts[i]; if (!wt[i] || t < trustHeelFrom || t > 0.9) continue; const x = t * f.length, c = (cM[i] + cL[i]) / 2; sx += x; sy += c; sxx += x * x; sxy += x * c; n++; }
      if (n > 5) { const bb = (n * sxy - sx * sy) / (n * sxx - sx * sx), aa = (sy - bb * sx) / n, rel = it < 2 ? 0.8 : 1;
        for (let i = 0; i < ts.length; i++) { const o = aa + bb * ts[i] * f.length; f.yM[i] += o * rel; f.yL[i] += o * rel; if (wt[i]) { const tw = smoothstep(trustHeelFrom * 0.85, trustHeelFrom, ts[i]) * (ts[i] > 0.985 ? 0.4 : 1); cM[i] -= o * tw; cL[i] -= o * tw; } } }
    }
    // smooth corrections along the foot (Gaussian, sigma ~4 mm) to avoid station-to-station oscillation
    const sm = (c) => ts.map((t, i) => { if (!wt[i]) return 0; let s0 = 0, s1 = 0; for (let j = 0; j < ts.length; j++) { if (!wt[j]) continue; const dx = (ts[j] - t) * f.length; if (Math.abs(dx) > 12) continue; const g = Math.exp(-(dx * dx) / (2 * 16)); s0 += g * c[j]; s1 += g; } return s1 ? s0 / s1 : 0; });
    const sM = sm(cM), sL = sm(cL), relax = it < 2 ? 0.8 : 1;
    for (let i = 0; i < ts.length; i++) { if (!wt[i]) continue; f.yM[i] += sM[i] * relax; f.yL[i] += sL[i] * relax; if (f.yL[i] - f.yM[i] < 8) { const c = (f.yL[i] + f.yM[i]) / 2; f.yM[i] = c - 4; f.yL[i] = c + 4; } }
  }
  return f;
}

// Side (medial) view: paper on the wall, lateral foot edge touching the paper; dorsal profile d(t).
// toWall(x, h, depth) -> wall-paper coords of a point at canonical x, height h, depth in front of the wall.
export function fitSide(obs, f0, { C = null, toWall, fromWall, iters = 5, cap = 200 } = {}) {
  const f = JSON.parse(JSON.stringify(f0)), ts = f.ts, yl = Math.max(...f.yL);
  const predict = () => { const bins = new Map(); let u0 = Infinity, u1 = -Infinity, hu = Infinity;
    for (let i = 0; i < ts.length; i++) { const p = sectionPolygon({ yM: f.yM[i], yL: f.yL[i], d: f.d[i], pm: f.pm[i], pl: f.pl[i] }, f.shape, 40), x = ts[i] * f.length;
      for (const [y, z] of p) { const P = toWall(x, z), Q = C ? project(C, P, yl - y) : P; const [u, h] = fromWall(Q); const k = Math.round(u / obs.binMm); const b = bins.get(k); bins.set(k, Math.max(b ?? -Infinity, h)); if (z < 6) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); } if (z > 5 && z < 40 && x < 0.3 * f.length) hu = Math.min(hu, u); } }
    return { bins, u0, u1, hu }; };
  // heel placement on the wall from the heel-back silhouette; length comes from the top view (toes may hang over)
  const obsAt = (u) => { const k0 = Math.floor(u / obs.binMm), fr = u / obs.binMm - k0, a = obs.bins.get(k0), b = obs.bins.get(k0 + 1);
    if (a !== undefined && b !== undefined) return a * (1 - fr) + b * fr; return a ?? b ?? null; };
  let off = 0;
  for (let it = 0; it < iters + 4; it++) {
    const pr = predict(); off = obs.heelU - pr.hu;
    const corr = new Float64Array(ts.length), wt = new Float64Array(ts.length);
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i]; if (t < 0.2 || t > 0.995) continue;
      const x = t * f.length, sec = sectionPolygon({ yM: f.yM[i], yL: f.yL[i], d: f.d[i], pm: f.pm[i], pl: f.pl[i] }, f.shape, 40);
      let top = null; for (const [y, z] of sec) { const P = toWall(x, z), dep = yl - y, Q = C ? project(C, P, dep) : P, [u, h] = fromWall(Q), k = C ? C[2] / (C[2] - dep) : 1; if (!top || h > top.h) top = { u: u + off, h, k }; }
      const ho = obsAt(top.u); if (ho === null || !isFinite(ho) || ho > cap - 3) continue;
      corr[i] = (ho - top.h) / top.k; wt[i] = 1;
    }
    const sm = ts.map((t, i) => { if (!wt[i]) return 0; let s0 = 0, s1 = 0; for (let j = 0; j < ts.length; j++) { if (!wt[j]) continue; const dx = (ts[j] - t) * f.length; if (Math.abs(dx) > 10) continue; const g = Math.exp(-(dx * dx) / (2 * 9)); s0 += g * corr[j]; s1 += g; } return s1 ? s0 / s1 : 0; });
    for (let i = 0; i < ts.length; i++) if (wt[i]) f.d[i] = Math.max(Math.max(f.pm[i], f.pl[i]) + 4, f.d[i] + sm[i] * (it < 2 ? 0.8 : 1));
  }
  return f;
}
export { interpArr };
