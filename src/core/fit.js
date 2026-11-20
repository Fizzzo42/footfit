// Fit verification: signed clearance between the foot surface and the last (inner cavity), per zone, in mm.
// Positive = space between foot and shoe wall, negative = the shoe would press into the foot.
import { footSection, stationTs, SECTION_PTS } from './foot.js';
import { signedDistInside, polyNormals } from './math.js';

export const ZONES = ['toe', 'ball', 'instep', 'arch', 'heel'];

export function zoneOf(t, p, sec, f) {
  // p = [y,z] on the foot section; classify by position along the foot and around the section.
  let zmin = Infinity, zmax = -Infinity; for (const q of sec) { zmin = Math.min(zmin, q[1]); zmax = Math.max(zmax, q[1]); }
  const rel = (p[1] - zmin) / Math.max(1, zmax - zmin);
  if (t < 0.3 && p[1] > 0.62 * (f.ankleCut || 95)) return 'ankle';
  if (p[1] < zmin + 3 && !(p[0] < 0 && t > 0.25 && t < 0.62)) return 'sole';
  if (t >= 0.82) return 'toe';
  if (t >= 0.62) return 'ball';
  if (t < 0.25) return 'heel';
  if (p[0] < 0 && rel < 0.45) return 'arch';
  if (rel > 0.55) return 'instep';
  return t < 0.42 ? 'heel' : 'arch';
}

// Returns per-vertex clearance for the foot loft (same station/point order as footMeshSections) + zone stats.
export function clearanceMap(foot, last, { M = SECTION_PTS, ts = stationTs() } = {}) {
  const per = [], zones = {};
  for (const z of [...ZONES, 'ankle', 'sole']) zones[z] = { min: Infinity, max: -Infinity, sum: 0, n: 0 };
  const L = foot.length, A = Math.max(...foot.d);
  for (const t of ts) {
    const x = t * L, fs = footSection(foot, t, M), ls = last.section(x);
    for (const p of fs) {
      const c = signedDistInside(p, ls);
      const zn = zoneOf(t, p, fs, { ankleCut: A });
      per.push(c);
      const Z = zones[zn]; Z.min = Math.min(Z.min, c); Z.max = Math.max(Z.max, c); Z.sum += c; Z.n++;
    }
  }
  // Longitudinal clearance: toe tip and heel back, measured at the foot's tip/heel height band.
  const toeTip = last.xMax - L, heelBack = -last.xMin;
  const stats = {};
  for (const [k, Z] of Object.entries(zones)) if (Z.n) stats[k] = { min: +Z.min.toFixed(2), mean: +(Z.sum / Z.n).toFixed(2), max: +Z.max.toFixed(2) };
  return { per, stats, toeTip: +toeTip.toFixed(2), heelBack: +heelBack.toFixed(2), M, ts };
}

// Plantar (footbed) contact: gap between the foot sole and the footbed along the medial arch.
export function archSupportGap(foot, last) {
  let worst = 0, peak = 0; const L = foot.length;
  for (const t of stationTs()) {
    if (t < 0.25 || t > 0.62) continue;
    const fs = footSection(foot, t), ls = last.section(t * L);
    const fb = Math.min(...fs.map((p) => p[1])), lb = Math.min(...ls.map((p) => p[1]));
    peak = Math.max(peak, Math.max(...fs.map((p) => p[1]).filter((_, i) => i > fs.length / 2)) - 0);
    worst = Math.max(worst, fb - lb);
  }
  return worst;
}

export function footSectionsForMesh(foot, ts = stationTs(), M = SECTION_PTS) {
  return { xs: ts.map((t) => t * foot.length), secs: ts.map((t) => footSection(foot, t, M)) };
}

export function clearanceColor(c) {
  // red = pressure (<0), green = 1-4 mm, blue = loose (>8 mm)
  const stops = [[-3, [0.85, 0.1, 0.1]], [-0.5, [0.95, 0.45, 0.1]], [0.5, [0.95, 0.85, 0.2]], [2, [0.2, 0.75, 0.3]], [5, [0.2, 0.7, 0.6]], [10, [0.25, 0.4, 0.9]]];
  if (c <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (c <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], u = (c - a) / (b - a); return ca.map((v, j) => v + (cb[j] - v) * u); }
  return stops[stops.length - 1][1];
}
void polyNormals;
