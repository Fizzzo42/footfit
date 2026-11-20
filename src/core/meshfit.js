// Imported shoe meshes (3MF/STL from Dude or elsewhere): parse, undo the bed placement using FootFit's frame
// metadata, and estimate the foot-to-shoe clearance directly against the mesh (signed: negative = foot inside
// shoe material). Approximate (mesh-based) — the exact check is rebuilding from footfit-design.json.
import { unzipSync, strFromU8 } from 'fflate';
import { footSection, stationTs, SECTION_PTS } from './foot.js';
import { zoneOf, ZONES } from './fit.js';
import { parseSTL } from './export.js';

export function parse3MF(u8) {
  const files = unzipSync(u8); const key = Object.keys(files).find((k) => /3dmodel\.model$/i.test(k)); if (!key) throw new Error('3mf-no-model');
  const xml = strFromU8(files[key]);
  let frame = null; const fm = xml.match(/<metadata name="footfit:frame">([^<]*)<\/metadata>/); if (fm) try { frame = JSON.parse(fm[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')); } catch { /* */ }
  // first object that has a mesh = the printed part (FootFit writes modifiers after it)
  const om = xml.match(/<object[^>]*>\s*<mesh>([\s\S]*?)<\/mesh>/); if (!om) throw new Error('3mf-no-mesh');
  const body = om[1], pos = [], idx = [];
  for (const m of body.matchAll(/<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/g)) pos.push(+m[1], +m[2], +m[3]);
  for (const m of body.matchAll(/<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/g)) idx.push(+m[1], +m[2], +m[3]);
  const unit = (xml.match(/<model[^>]*unit="([a-z]+)"/) || [])[1] || 'millimeter'; const k = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }[unit] || 1;
  if (k !== 1) for (let i = 0; i < pos.length; i++) pos[i] *= k;
  return { mesh: { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) }, frame };
}
export function parseShoeFile(name, u8) {
  if (/\.3mf$/i.test(name)) return parse3MF(u8);
  if (/\.stl$/i.test(name)) { const m = parseSTL(u8); return { mesh: m, frame: null }; }
  throw new Error('unsupported-file');
}

// Frame metadata written into FootFit 3MFs: bed placement + the sole lift s(x) used to pose the foot.
export function makeFrame(placement, bed, side, sZ, LL, x0 = 0) {
  const xsamp = []; for (let i = 0; i <= 48; i++) { const x = x0 + (LL - x0) * i / 48; xsamp.push([+x.toFixed(2), +sZ(x).toFixed(3)]); }
  return { v: 1, deg: placement.deg, cx: placement.cx, cy: placement.cy, zmin: placement.zmin ?? 0, bedX: bed.x, bedY: bed.y, side, s: xsamp };
}
export function unplace(mesh, fr) {
  const a = -fr.deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), pos = mesh.pos.slice();
  for (let i = 0; i < pos.length; i += 3) { const x = pos[i] - fr.bedX / 2 + fr.cx, y = pos[i + 1] - fr.bedY / 2 + fr.cy; pos[i] = x * c - y * s; pos[i + 1] = x * s + y * c; pos[i + 2] += fr.zmin; }
  return { pos, idx: mesh.idx };
}
const interpS = (tab, x) => { if (x <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [x0, a] = tab[i - 1], [x1, b] = tab[i]; return a + (b - a) * (x - x0) / (x1 - x0 || 1); } return tab.at(-1)[1]; };

// Foot surface points (station-major, same order as the app's foot mesh) posed in the shoe frame.
export function posedFoot(foot, frame, { M = SECTION_PTS, ts = stationTs() } = {}) {
  const pts = [], meta = []; const A = Math.max(...foot.d), mir = frame.side === 'R' ? -1 : 1;
  for (const t of ts) { const x = t * foot.length, sec = footSection(foot, t, M), lift = interpS(frame.s, x); for (const p of sec) { pts.push([x, mir * p[0], p[1] + lift]); meta.push(zoneOf(t, p, sec, { ankleCut: A })); } }
  return { pts, zones: meta };
}

function ptTri(p, a, b, c) { // squared distance point-triangle (Ericson)
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const d = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; const q = (o, u, s, v, t2) => [o[0] + u[0] * s + v[0] * t2, o[1] + u[1] * s + v[1] * t2, o[2] + u[2] * s + v[2] * t2];
  const d1 = d(ab, ap), d2 = d(ac, ap); if (d1 <= 0 && d2 <= 0) return d(ap, ap);
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]], d3 = d(ab, bp), d4 = d(ac, bp); if (d3 >= 0 && d4 <= d3) return d(bp, bp);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3), r = q(a, ab, v, ac, 0); return (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2; }
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], d5 = d(ab, cp), d6 = d(ac, cp); if (d6 >= 0 && d5 <= d6) return d(cp, cp);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6), r = q(a, ab, 0, ac, w); return (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)), r = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; return (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den, r = q(a, ab, v, ac, w); return (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2;
}

// Signed clearance of each point against a closed mesh. cap: distances beyond are reported as cap.
export function meshClearance(mesh, pts, { cell = 3, cap = 9 } = {}) {
  const { pos, idx } = mesh, nt = idx.length / 3;
  let mn = [Infinity, Infinity, Infinity]; for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) mn[a] = Math.min(mn[a], pos[i + a]);
  const V = (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
  // 1) triangle hash for distances
  const grid = new Map(), key = (i, j, k) => (i * 4096 + j) * 4096 + k;
  for (let t = 0; t < nt; t++) {
    const a = V(idx[3 * t]), b = V(idx[3 * t + 1]), c = V(idx[3 * t + 2]); const lo = [0, 1, 2].map((d) => Math.floor((Math.min(a[d], b[d], c[d]) - mn[d]) / cell)), hi = [0, 1, 2].map((d) => Math.floor((Math.max(a[d], b[d], c[d]) - mn[d]) / cell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const K = key(i + 8, j + 8, k + 8); let L = grid.get(K); if (!L) grid.set(K, (L = [])); L.push(t); }
  }
  // 2) vertical ray columns (0.5 mm) for inside/outside parity — built lazily for the columns we need
  const colRes = 0.5, cols = new Map();
  const column = (x, y) => {
    const ci = Math.round((x - mn[0]) / colRes), cj = Math.round((y - mn[1]) / colRes), K = ci * 100000 + cj; let C = cols.get(K); if (C) return C;
    const X = mn[0] + ci * colRes + 1e-4, Y = mn[1] + cj * colRes + 1.3e-4; C = [];
    const gi = Math.floor((X - mn[0]) / cell) + 8, gj = Math.floor((Y - mn[1]) / cell) + 8, seen = new Set();
    for (let k = 0; k < 400; k++) { const L = grid.get(key(gi, gj, k)); if (!L) continue; for (const t of L) { if (seen.has(t)) continue; seen.add(t);
      const a = V(idx[3 * t]), b = V(idx[3 * t + 1]), c = V(idx[3 * t + 2]); const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d, l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d, l3 = 1 - l1 - l2;
      if (l1 >= 0 && l2 >= 0 && l3 >= 0) C.push(l1 * a[2] + l2 * b[2] + l3 * c[2]); } }
    C.sort((p, q) => p - q); cols.set(K, C); return C;
  };
  const out = new Float32Array(pts.length);
  for (let n = 0; n < pts.length; n++) {
    const p = pts[n]; const gi = Math.floor((p[0] - mn[0]) / cell) + 8, gj = Math.floor((p[1] - mn[1]) / cell) + 8, gk = Math.floor((p[2] - mn[2]) / cell) + 8;
    let best = Infinity; const seen = new Set();
    for (let r = 1; r <= Math.ceil(cap / cell) && best > ((r - 1) * cell) ** 2; r++) for (let i = gi - r; i <= gi + r; i++) for (let j = gj - r; j <= gj + r; j++) for (let k = gk - r; k <= gk + r; k++) {
      const L = grid.get(key(i, j, k)); if (!L) continue; for (const t of L) { if (seen.has(t)) continue; seen.add(t); const d2 = ptTri(p, V(idx[3 * t]), V(idx[3 * t + 1]), V(idx[3 * t + 2])); if (d2 < best) best = d2; } }
    let d = Math.min(cap, Math.sqrt(best));
    const C = column(p[0], p[1]); let below = 0; for (const z of C) if (z < p[2]) below++;
    if (below % 2 === 1) d = -d; out[n] = d;
  }
  return out;
}
export function zoneStats(per, zones) {
  const Z = {}; for (const z of [...ZONES, 'ankle', 'sole']) Z[z] = { min: Infinity, max: -Infinity, sum: 0, n: 0 };
  for (let i = 0; i < per.length; i++) { const s = Z[zones[i]]; s.min = Math.min(s.min, per[i]); s.max = Math.max(s.max, per[i]); s.sum += per[i]; s.n++; }
  const out = {}; for (const [k, s] of Object.entries(Z)) if (s.n) out[k] = { min: +s.min.toFixed(2), mean: +(s.sum / s.n).toFixed(2), max: +s.max.toFixed(2) }; return out;
}
