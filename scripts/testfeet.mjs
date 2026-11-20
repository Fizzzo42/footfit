// Synthetic test feet with ground truth (used for samples, tests and scan validation).
import { defaultParams, footFromParams } from '../src/core/foot.js';
export const EU41 = {
  L: { ...defaultParams(259, 'L'), ballWidth: 98.5, heelWidth: 65, archHeight: 12, instepHeight: 65, toeBoxHeight: 26.5 },
  R: { ...defaultParams(262, 'R'), ballWidth: 100.5, heelWidth: 66.5, archHeight: 13.5, instepHeight: 66.5, toeBoxHeight: 27 },
};
export const VARIANTS = {
  eu41R: EU41.R,
  wide: { ...defaultParams(255, 'R'), ballWidth: 108, heelWidth: 70, toeShape: 'roman' },
  narrow: { ...defaultParams(268, 'L'), ballWidth: 92, heelWidth: 61, toeShape: 'greek' },
  highArch: { ...defaultParams(248, 'R'), archHeight: 22, instepHeight: 71, toeShape: 'greek' },
  flat: { ...defaultParams(275, 'L'), archHeight: 3.5, instepHeight: 62, ballWidth: 106 },
  small: { ...defaultParams(228, 'R'), ballWidth: 88, heelWidth: 58, archHeight: 11 },
  large: { ...defaultParams(298, 'L'), ballWidth: 112, heelWidth: 75, archHeight: 15, instepHeight: 76 },
};
export const foot = (p) => footFromParams(p);

// Smooth random deviations so ground-truth feet are NOT members of the parametric family the fitter uses
// (otherwise model-based fitting would be trivially exact). Amplitudes in mm.
import { rng } from '../src/core/math.js';
export function perturb(f0, seed = 1, { wAmp = 2.5, dAmp = 3.5 } = {}) {
  const R = rng(`perturb-${seed}-${f0.length.toFixed(1)}`), f = JSON.parse(JSON.stringify(f0)); for (let i = 0; i < 5; i++) R();
  const bumps = (n, amp) => Array.from({ length: n }, () => ({ c: R(), s: 0.06 + 0.12 * R(), a: (R() * 2 - 1) * amp }));
  const bM = bumps(5, wAmp), bL = bumps(5, wAmp), bD = bumps(6, dAmp);
  const ev = (B, t) => B.reduce((s, b) => s + b.a * Math.exp(-(((t - b.c) / b.s) ** 2)), 0);
  for (let i = 0; i < f.ts.length; i++) { const t = f.ts[i], taper = Math.min(1, t / 0.08, (1 - t) / 0.06);
    f.yM[i] -= ev(bM, t) * taper; f.yL[i] += ev(bL, t) * taper; f.d[i] = Math.max(Math.max(f.pm[i], f.pl[i]) + 6, f.d[i] + ev(bD, t) * taper); }
  f.shape = { ...f.shape, e: f.shape.e * (0.9 + 0.2 * R()), e2: f.shape.e2 * (0.9 + 0.2 * R()) };
  return f;
}
