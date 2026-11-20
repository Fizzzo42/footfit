// Video-scan accuracy vs synthetic ground truth (perturbed feet, synthetic guided clips, no EXIF, self-calibrated focal).
import fs from 'node:fs';
import { synthVideo } from './synth.mjs';
import { VARIANTS, foot, perturb } from './testfeet.mjs';
import { scanVideo } from '../src/scan/video.js';
import { measureFoot } from '../src/core/foot.js';
import { makeLast } from '../src/core/last.js';
import { clearanceMap } from '../src/core/fit.js';
const seeds = +(process.argv[2] || 2), only = process.argv[3] ? process.argv[3].split(',') : Object.keys(VARIANTS).filter((k) => k !== 'large');
const KEYS = ['length', 'ballWidth', 'heelWidth', 'instepHeight', 'toeBoxHeight', 'ballGirth', 'instepGirth'];
const rows = [];
for (const name of only) for (let seed = 1; seed <= seeds; seed++) for (const withSide of [true, false]) {
  const p = VARIANTS[name], g = perturb(foot(p), seed + 10), gt = measureFoot(g);
  const v = synthVideo(g, p.side, { seed: seed + 10 });
  const r = scanVideo({ topFrames: v.top, sideFrames: withSide ? v.side : [] }, { foot: p.side, paper: 'A4' });
  if (!r.ok) { rows.push({ name, seed, withSide, ok: false, reason: r.reason }); console.log(name, seed, withSide, 'FAIL', r.reason); continue; }
  { let sx = 0, sy = 0, sxx = 0, sxy = 0, n0 = 0; for (let i = 0; i < g.ts.length; i++) { const t = g.ts[i]; if (t < 0.02 || t > 0.98) continue; const x = t * g.length, dc = (r.foot.yM[i] + r.foot.yL[i]) / 2 - (g.yM[i] + g.yL[i]) / 2; sx += x; sy += dc; sxx += x * x; sxy += x * dc; n0++; }
    const b = (n0 * sxy - sx * sy) / (n0 * sxx - sx * sx), a = (sy - b * sx) / n0; for (let i = 0; i < r.foot.ts.length; i++) { const o = a + b * r.foot.ts[i] * r.foot.length; r.foot.yM[i] -= o; r.foot.yL[i] -= o; } }
  const m = measureFoot(r.foot), err = Object.fromEntries(KEYS.map((k) => [k, +(m[k] - gt[k]).toFixed(2)]));
  const cm = clearanceMap(g, makeLast(r.foot, { fit: 'regular' })); const zmin = Object.fromEntries(Object.entries(cm.stats).map(([z, s]) => [z, s.min]));
  rows.push({ name, seed, withSide, ok: true, framesUsed: r.framesUsed, sideFramesUsed: r.sideFramesUsed, focal: r.focal, err, zoneMin: zmin, toeTip: cm.toeTip });
  console.log(name, seed, withSide ? 'top+side' : 'top', KEYS.map((k) => `${k} ${err[k]}`).join(' '), 'zmin', JSON.stringify(zmin), 'toe', cm.toeTip.toFixed(1));
}
const sum = {}; for (const ws of [true, false]) { const R = rows.filter((r) => r.ok && r.withSide === ws), key = ws ? 'top+side' : 'top'; sum[key] = { n: R.length, fails: rows.filter((r) => !r.ok && r.withSide === ws).length };
  for (const k of KEYS) { const v = R.map((r) => r.err[k]); sum[key][k] = { meanAbs: +(v.reduce((a, b) => a + Math.abs(b), 0) / v.length).toFixed(2), max: +Math.max(...v.map(Math.abs)).toFixed(2), bias: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) }; }
  sum[key].worstZoneMin = Object.fromEntries(['toes', 'ball', 'instep', 'heel', 'arch'].map((z) => [z, +Math.min(...R.map((r) => r.zoneMin[z] ?? 99)).toFixed(2)])); }
console.log(JSON.stringify(sum, null, 1));
fs.writeFileSync('samples/video-accuracy.json', JSON.stringify({ date: new Date().toISOString(), summary: sum, rows }, null, 1));
