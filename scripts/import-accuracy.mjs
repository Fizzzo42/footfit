// 3D-scan import accuracy: synthetic "phone scans" (GT foot mesh + floor patch + shin, noise, random pose,
// metres, Y-up) -> OBJ/PLY/STL bytes -> importer -> compare with ground truth.
import fs from 'node:fs';
import { VARIANTS, foot, perturb } from './testfeet.mjs';
import { footSectionsForMesh } from '../src/core/fit.js';
import { loftMesh } from '../src/core/geometry.js';
import { measureFoot } from '../src/core/foot.js';
import { parseMeshFile, footFromMesh } from '../src/scan/mesh-import.js';
import { makeLast } from '../src/core/last.js';
import { clearanceMap } from '../src/core/fit.js';
import { rng } from '../src/core/math.js';
import { toSTL } from '../src/core/export.js';

export function synthScan(g, side, seed, { floor = true, noise = 0.4 } = {}) {
  const R = rng(`scan-${seed}`); const ts2 = Array.from({ length: 161 }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / 160));
  const fm = footSectionsForMesh(g, ts2, 72); const m = loftMesh(fm.xs, fm.secs);
  const pos = Array.from(m.vertProperties), idx = Array.from(m.triVerts);
  // the loft is closed at the sole; a real standing scan has no plantar surface: drop near-floor downward faces
  const keep = []; for (let t = 0; t < idx.length; t += 3) { const zc = (pos[idx[t] * 3 + 2] + pos[idx[t + 1] * 3 + 2] + pos[idx[t + 2] * 3 + 2]) / 3; if (zc < 0.8) continue; keep.push(idx[t], idx[t + 1], idx[t + 2]); }
  let P = pos.slice(), I = keep;
  const add = (verts, tris) => { const o = P.length / 3; P.push(...verts); I.push(...tris.map((v) => v + o)); };
  if (floor) { const n = 30, verts = [], tris = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(-60 + (g.length + 120) * i / n, -110 + 220 * j / n, (R() - 0.5) * 0.6); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; tris.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); } add(verts, tris); }
  { const A = Math.max(...g.d), cx = 0.14 * g.length, rx = 0.13 * g.length, ry = 0.15 * g.length, verts = [], tris = [], nn = 32; for (const z of [A - 6, A + 60]) for (let k = 0; k < nn; k++) verts.push(cx + rx * Math.cos(2 * Math.PI * k / nn), ry * Math.sin(2 * Math.PI * k / nn) * 0.9, z); for (let k = 0; k < nn; k++) { const k2 = (k + 1) % nn; tris.push(k, k2, nn + k2, k, nn + k2, nn + k); } add(verts, tris); }
  for (let i = 0; i < P.length; i++) P[i] += (R() - 0.5) * 2 * noise;
  if (side === 'R') { for (let i = 1; i < P.length; i += 3) P[i] = -P[i]; for (let t = 0; t < I.length; t += 3) { const a = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = a; } }
  // random pose: yaw, small tilt, translation; then Y-up metres (z_world -> y_file)
  const yaw = R() * 6.28, tilt = (R() - 0.5) * 0.1, tx = (R() - 0.5) * 400, ty = (R() - 0.5) * 400, tz = (R() - 0.5) * 50;
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) { let [x, y, z] = [P[i], P[i + 1], P[i + 2]]; const y2 = y * Math.cos(tilt) - z * Math.sin(tilt), z2 = y * Math.sin(tilt) + z * Math.cos(tilt); y = y2; z = z2;
    const x3 = x * Math.cos(yaw) - y * Math.sin(yaw), y3 = x * Math.sin(yaw) + y * Math.cos(yaw); out[i] = (x3 + tx) / 1000; out[i + 1] = (z + tz) / 1000; out[i + 2] = -(y3 + ty) / 1000; }
  return { pos: out, idx: new Uint32Array(I) };
}
export const toOBJ = (m) => { const L = []; for (let i = 0; i < m.pos.length; i += 3) L.push(`v ${m.pos[i].toFixed(6)} ${m.pos[i + 1].toFixed(6)} ${m.pos[i + 2].toFixed(6)}`); for (let t = 0; t < m.idx.length; t += 3) L.push(`f ${m.idx[t] + 1} ${m.idx[t + 1] + 1} ${m.idx[t + 2] + 1}`); return new TextEncoder().encode(L.join('\n')); };
const toPLY = (m) => { const nv = m.pos.length / 3, nf = m.idx.length / 3; const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`);
  const buf = new ArrayBuffer(head.length + nv * 12 + nf * 13), u8 = new Uint8Array(buf), dv = new DataView(buf); u8.set(head); let o = head.length; for (let i = 0; i < m.pos.length; i++, o += 4) dv.setFloat32(o, m.pos[i], true); for (let t = 0; t < m.idx.length; t += 3) { dv.setUint8(o++, 3); for (let k = 0; k < 3; k++, o += 4) dv.setInt32(o, m.idx[t + k], true); } return u8; };

if (process.argv[1] && process.argv[1].endsWith('import-accuracy.mjs')) {
  const KEYS = ['length', 'ballWidth', 'heelWidth', 'instepHeight', 'toeBoxHeight', 'ballGirth', 'instepGirth', 'archHeight'];
  const rows = []; const fmts = ['obj', 'ply', 'stl'];
  for (const name of Object.keys(VARIANTS)) for (let seed = 1; seed <= 2; seed++) {
    const p = VARIANTS[name], g = perturb(foot(p), seed), gt = measureFoot(g), fmt = fmts[(seed + name.length) % 3], floor = !(seed === 2 && name === 'eu41R'); // one deliberate no-floor case: must be rejected cleanly
    const sm = synthScan(g, p.side, seed * 13 + name.length, { floor });
    const bytes = fmt === 'obj' ? toOBJ(sm) : fmt === 'ply' ? toPLY(sm) : toSTL(sm);
    let r; try { r = footFromMesh(parseMeshFile(`scan.${fmt}`, bytes), { side: p.side }); } catch (e) { console.log(name, seed, fmt, 'FAIL', e.message); rows.push({ name, seed, fmt, ok: false, reason: e.message }); continue; }
    const m = r.measurements, err = Object.fromEntries(KEYS.map((k) => [k, +(m[k] - gt[k]).toFixed(2)]));
    const last = makeLast(r.foot, { fit: 'regular' }); // align centre lines (frames differ by an offset)
    const cm = clearanceMap(g, alignTo(r.foot, g) && last);
    const zmin = Object.fromEntries(Object.entries(cm.stats).map(([z, v]) => [z, v.min]));
    rows.push({ name, seed, fmt, floor, ok: true, units: r.units, sideCheck: r.sideCheck, err, zoneMin: zmin });
    console.log(name, seed, fmt, floor ? 'floor' : 'nofloor', r.units, r.sideCheck, KEYS.map((k) => `${k} ${err[k]}`).join(' '), JSON.stringify(zmin));
  }
  const R = rows.filter((r) => r.ok), sum = { n: R.length, fails: rows.length - R.length };
  for (const k of KEYS) { const v = R.map((r) => r.err[k]); sum[k] = { meanAbs: +(v.reduce((a, b) => a + Math.abs(b), 0) / v.length).toFixed(2), max: +Math.max(...v.map(Math.abs)).toFixed(2), bias: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) }; }
  console.log(JSON.stringify(sum)); fs.writeFileSync('samples/import-accuracy.json', JSON.stringify({ summary: sum, rows }, null, 1));
}
// shift the scanned foot's lateral frame onto the GT frame (least squares on the centre line) - in-place
function alignTo(f, g) { let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0; for (let i = 0; i < g.ts.length; i++) { const t = g.ts[i]; if (t < 0.1 || t > 0.95) continue; const x = t * g.length, dc = (f.yM[i] + f.yL[i]) / 2 - (g.yM[i] + g.yL[i]) / 2; sx += x; sy += dc; sxx += x * x; sxy += x * dc; n++; }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n; for (let i = 0; i < f.ts.length; i++) { const o = a + b * f.ts[i] * f.length; f.yM[i] -= o; f.yL[i] -= o; } return g; }
