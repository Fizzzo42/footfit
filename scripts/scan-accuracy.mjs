// Scan accuracy against synthetic ground truth: renders top + side photos of perturbed test feet (wall protocol),
// runs the exact in-browser pipeline (pure JS) and reports errors in mm, plus the fit consequence: clearance of a
// last built from the SCANNED foot, evaluated against the TRUE foot.
import fs from 'node:fs';
import { synthTop, synthSide } from './synth.mjs';
import { VARIANTS, foot, perturb } from './testfeet.mjs';
import { scanPhotos } from '../src/scan/pipeline.js';
import { measureFoot } from '../src/core/foot.js';
import { makeLast } from '../src/core/last.js';
import { clearanceMap } from '../src/core/fit.js';
const seeds = +(process.argv[2] || 3), only = process.argv[3] ? process.argv[3].split(',') : Object.keys(VARIANTS);
const MODES = ['top+side+exif', 'top+side', 'top+exif', 'top'];
const KEYS = ['length', 'ballWidth', 'heelWidth', 'instepHeight', 'toeBoxHeight', 'ballGirth', 'instepGirth'];
const rows = [];
for (const name of only) for (let seed = 1; seed <= seeds; seed++) {
  const p = VARIANTS[name], gtF = perturb(foot(p), seed), side = p.side, gt = measureFoot(gtF);
  const paperName = gt.length > 280 ? 'Legal' : 'A4', paperMm = { A4: [297, 210], Legal: [355.6, 215.9] }[paperName];
  const st = synthTop(gtF, side, { seed: seed * 31 + 1, paper: paperMm }), ss = synthSide(gtF, side, { seed: seed * 31 + 2, paper: paperMm });
  for (const mode of MODES) {
    const exif = mode.endsWith('exif');
    const r = scanPhotos({ top: st.img, side: mode.startsWith('top+side') ? ss.img : null }, { foot: side, paper: paperName, f35Top: exif ? st.cam.f35 : null, f35Side: exif ? ss.cam.f35 : null });
    if (!r.ok) { rows.push({ name, seed, mode, ok: false, reason: r.reason, stage: r.stage }); console.log(name, seed, mode, 'FAIL', r.stage, r.reason); continue; }
    // the scan's plan frame (axis = sheet edge, origin = outline centre) differs from the GT frame by a small
    // rotation + offset; a real foot self-aligns in the shoe, so align the centre lines (least squares) first.
    { let sx = 0, sy = 0, sxx = 0, sxy = 0, n0 = 0; for (let i = 0; i < gtF.ts.length; i++) { const t = gtF.ts[i]; if (t < 0.36 || t > 0.95) continue; const x = t * gtF.length, dc = (r.foot.yM[i] + r.foot.yL[i]) / 2 - (gtF.yM[i] + gtF.yL[i]) / 2; sx += x; sy += dc; sxx += x * x; sxy += x * dc; n0++; }
      const b = (n0 * sxy - sx * sy) / (n0 * sxx - sx * sx), a = (sy - b * sx) / n0; for (let i = 0; i < r.foot.ts.length; i++) { const o = a + b * r.foot.ts[i] * r.foot.length; r.foot.yM[i] -= o; r.foot.yL[i] -= o; } }
    const m = r.measurements, err = Object.fromEntries(KEYS.map((k) => [k, +(m[k] - gt[k]).toFixed(2)]));
    let e = 0, n = 0, ed = 0, nd = 0; for (let i = 0; i < gtF.ts.length; i++) { const t = gtF.ts[i]; if (t < 0.3 || t > 0.97) continue; const j = i; e += (r.foot.yM[j] - gtF.yM[i]) ** 2 + (r.foot.yL[j] - gtF.yL[i]) ** 2; n += 2; ed += (r.foot.d[j] - gtF.d[i]) ** 2; nd++; }
    // fit consequence: last from scanned foot (regular fit), clearance vs the true foot
    const last = makeLast(r.foot, { fit: 'regular' }), cm = clearanceMap(gtF, last);
    const zmin = Object.fromEntries(Object.entries(cm.stats).map(([z, v]) => [z, v.min]));
    rows.push({ name, seed, mode, ok: true, sideOk: r.sideOk, err, outlineRms: +Math.sqrt(e / n).toFixed(2), dorsalRms: +Math.sqrt(ed / nd).toFixed(2), zoneMin: zmin, warnings: r.warnings });
    console.log(name, seed, mode, r.sideOk ? '' : `(side ${r.sideReason})`, KEYS.map((k) => `${k} ${err[k]}`).join(' '), 'outl', Math.sqrt(e / n).toFixed(2), 'dors', Math.sqrt(ed / nd).toFixed(2), 'zmin', JSON.stringify(zmin));
  }
}
const sum = {}; for (const mode of MODES) { const R = rows.filter((r) => r.ok && r.mode === mode); sum[mode] = { n: R.length, fails: rows.filter((r) => !r.ok && r.mode === mode).length };
  for (const k of KEYS) { const v = R.map((r) => r.err[k]); sum[mode][k] = { meanAbs: +(v.reduce((a, b) => a + Math.abs(b), 0) / v.length).toFixed(2), max: +Math.max(...v.map(Math.abs)).toFixed(2), bias: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) }; }
  sum[mode].outlineRms = +(R.reduce((a, r) => a + r.outlineRms, 0) / R.length).toFixed(2); sum[mode].dorsalRms = +(R.reduce((a, r) => a + r.dorsalRms, 0) / R.length).toFixed(2); }
console.log(JSON.stringify(sum, null, 1));
fs.mkdirSync('samples', { recursive: true }); fs.writeFileSync('samples/scan-accuracy.json', JSON.stringify({ date: new Date().toISOString(), summary: sum, rows }, null, 1));
