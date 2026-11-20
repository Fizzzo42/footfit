// 3D scan import (higher-accuracy path): OBJ / PLY / STL from a phone scanning app (e.g. Polycam, Scaniverse,
// Luma; USDZ must first be exported as OBJ/STL/PLY in the app). Parsed in memory; only the fitted stations are kept.
// Steps: parse -> unit detection -> floor plane (RANSAC) -> plan axis (PCA) -> heel/toe + medial side -> stations.
import { parseSTL } from '../core/export.js';
import { stationTs, measureFoot } from '../core/foot.js';
import { rng, clamp } from '../core/math.js';

export function parseMeshFile(name, buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'stl') return parseSTL(u8);
  if (ext === 'obj') return parseOBJ(new TextDecoder().decode(u8));
  if (ext === 'ply') return parsePLY(u8);
  throw new Error('unsupported-format');
}
function parseOBJ(txt) {
  const pos = [], idx = [];
  for (const line of txt.split('\n')) {
    if (line.startsWith('v ')) { const p = line.trim().split(/\s+/); pos.push(+p[1], +p[2], +p[3]); }
    else if (line.startsWith('f ')) { const f = line.trim().split(/\s+/).slice(1).map((t) => { const i = parseInt(t, 10); return i < 0 ? pos.length / 3 + i : i - 1; }); for (let k = 1; k + 1 < f.length; k++) idx.push(f[0], f[k], f[k + 1]); }
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}
function parsePLY(u8) {
  let hEnd = 0; const head = new TextDecoder().decode(u8.slice(0, Math.min(u8.length, 4096)));
  const endTok = head.indexOf('end_header'); if (endTok < 0) throw new Error('bad-ply'); hEnd = head.indexOf('\n', endTok) + 1;
  const lines = head.slice(0, endTok).split('\n').map((l) => l.trim());
  const fmt = (lines.find((l) => l.startsWith('format')) || '').split(/\s+/)[1];
  const elems = []; let cur = null;
  for (const l of lines) { const p = l.split(/\s+/); if (p[0] === 'element') { cur = { name: p[1], n: +p[2], props: [] }; elems.push(cur); } else if (p[0] === 'property' && cur) cur.props.push(p[1] === 'list' ? { list: true, ct: p[2], it: p[3], name: p[4] } : { t: p[1], name: p[2] }); }
  const SZ = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  const pos = [], idx = [];
  if (fmt === 'ascii') {
    const rows = new TextDecoder().decode(u8.slice(hEnd)).split('\n'); let r = 0;
    for (const e of elems) for (let i = 0; i < e.n; i++, r++) { const v = rows[r].trim().split(/\s+/).map(Number);
      if (e.name === 'vertex') { const xi = e.props.findIndex((p) => p.name === 'x'); pos.push(v[xi], v[xi + 1], v[xi + 2]); }
      else if (e.name === 'face') { const n = v[0]; for (let k = 1; k + 1 < n; k++) idx.push(v[1], v[1 + k], v[2 + k]); } }
  } else {
    const le = fmt === 'binary_little_endian', dv = new DataView(u8.buffer, u8.byteOffset + hEnd); let o = 0;
    const rd = (t) => { let v; switch (t) { case 'char': case 'int8': v = dv.getInt8(o); break; case 'uchar': case 'uint8': v = dv.getUint8(o); break; case 'short': case 'int16': v = dv.getInt16(o, le); break; case 'ushort': case 'uint16': v = dv.getUint16(o, le); break; case 'int': case 'int32': v = dv.getInt32(o, le); break; case 'uint': case 'uint32': v = dv.getUint32(o, le); break; case 'float': case 'float32': v = dv.getFloat32(o, le); break; default: v = dv.getFloat64(o, le); } o += SZ[t]; return v; };
    for (const e of elems) for (let i = 0; i < e.n; i++) { const vals = {}; let list = null;
      for (const p of e.props) { if (p.list) { const n = rd(p.ct); list = []; for (let k = 0; k < n; k++) list.push(rd(p.it)); } else vals[p.name] = rd(p.t); }
      if (e.name === 'vertex') pos.push(vals.x, vals.y, vals.z); else if (e.name === 'face' && list) for (let k = 1; k + 1 < list.length; k++) idx.push(list[0], list[k], list[k + 1]); }
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

// Dense point sample of the surface (vertices + area-proportional triangle samples), in mm.
function samplePoints(mesh, scale, R, target = 1.0) {
  const P = mesh.pos, I = mesh.idx, out = [];
  for (let i = 0; i < P.length; i += 3) out.push([P[i] * scale, P[i + 1] * scale, P[i + 2] * scale]);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = (P[b] - P[a]) * scale, uy = (P[b + 1] - P[a + 1]) * scale, uz = (P[b + 2] - P[a + 2]) * scale, vx = (P[c] - P[a]) * scale, vy = (P[c + 1] - P[a + 1]) * scale, vz = (P[c + 2] - P[a + 2]) * scale;
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), n = Math.min(40, Math.floor(area / (target * target)));
    for (let k = 0; k < n; k++) { let r1 = R(), r2 = R(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; } out.push([P[a] * scale + ux * r1 + vx * r2, P[a + 1] * scale + uy * r1 + vy * r2, P[a + 2] * scale + uz * r1 + vz * r2]); }
  }
  return out;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
function eig3(C) { // power iteration for the 3 principal axes of a symmetric 3x3
  const mul = (M, v) => [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];
  const vs = []; let M = C.map((r) => r.slice());
  for (let k = 0; k < 3; k++) { let v = nrm([1, 0.3 + k, 0.7 - k]); let lam = 0; for (let it = 0; it < 100; it++) { const w = mul(M, v); lam = Math.hypot(...w); v = nrm(w); } vs.push({ v, lam }); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] -= lam * v[i] * v[j]; }
  return vs;
}

export function footFromMesh(mesh, { side = 'R', seed = 1 } = {}) {
  const R = rng(seed);
  // units: foot ~ 0.2-0.33 m long -> metres / centimetres / millimetres
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], mesh.pos[i + k]); mx[k] = Math.max(mx[k], mesh.pos[i + k]); }
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]), scale = ext < 3 ? 1000 : ext < 60 ? 10 : 1, units = { 1000: 'm', 10: 'cm', 1: 'mm' }[scale];
  let pts = samplePoints(mesh, scale, R);
  if (pts.length > 400000) { const k = pts.length / 400000; pts = pts.filter(() => R() < 1 / k); }
  // floor: RANSAC plane with most support (2 mm band); if weak -> no floor in the scan, use the sole's lowest band
  let best = null;
  for (let it = 0; it < 400; it++) {
    const a = pts[(R() * pts.length) | 0], b = pts[(R() * pts.length) | 0], c = pts[(R() * pts.length) | 0];
    const n = cross(sub(b, a), sub(c, a)); if (Math.hypot(...n) < 1e-6) continue; const nn = nrm(n), d0 = dot(nn, a);
    let cnt = 0; for (let i = 0; i < pts.length; i += 7) if (Math.abs(dot(nn, pts[i]) - d0) < 2) cnt++;
    if (!best || cnt > best.cnt) best = { n: nn, d0, cnt };
  }
  const hasFloor = best && best.cnt * 7 > 0.12 * pts.length;
  if (hasFloor) { // least-squares refinement of the floor plane on its inliers (twice, shrinking band)
    for (const band of [2, 1.2]) { const inl = []; for (let i = 0; i < pts.length; i += 2) if (Math.abs(dot(best.n, pts[i]) - best.d0) < band) inl.push(pts[i]);
      const c0 = inl.reduce((s0, p) => [s0[0] + p[0], s0[1] + p[1], s0[2] + p[2]], [0, 0, 0]).map((v) => v / inl.length);
      const Cm = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of inl) { const q = sub(p, c0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Cm[i][j] += q[i] * q[j]; }
      let n = eig3(Cm)[2].v; if (dot(n, best.n) < 0) n = n.map((v) => -v); best.n = n; best.d0 = dot(n, c0); }
  }
  if (hasFloor) { // a real floor has (almost) everything on one side of it
    let pos = 0, neg = 0; for (let i = 0; i < pts.length; i += 5) { const h = dot(best.n, pts[i]) - best.d0; if (h > 4) pos++; else if (h < -4) neg++; }
    if (Math.min(pos, neg) > 0.04 * (pos + neg)) throw new Error('floor-not-found'); }
  if (!hasFloor) throw new Error('floor-not-found'); // the floor around the foot defines 'down' and the sole level
  let up, h0;
  if (hasFloor) { up = best.n; h0 = best.d0; let above = 0, below = 0; for (let i = 0; i < pts.length; i += 5) { const h = dot(up, pts[i]) - h0; if (h > 5) above++; else if (h < -5) below++; } if (below > above) { up = up.map((v) => -v); h0 = -h0; } }
  else { // smallest principal axis of the whole scan ~ up (foot is long and flat-ish); sign: the leg/instep side has more spread
    const c = pts.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / pts.length);
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of pts) { const q = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += q[i] * q[j]; }
    up = eig3(C)[2].v; const hs = pts.map((p) => dot(up, p)).sort((x, y) => x - y); if (hs[hs.length - 1] - hs[Math.floor(hs.length / 2)] < hs[Math.floor(hs.length / 2)] - hs[0]) up = up.map((v) => -v);
    const hs2 = pts.map((p) => dot(up, p)).sort((x, y) => x - y); h0 = hs2[Math.floor(hs2.length * 0.002)];
  }
  // foot points: above the floor, below a provisional ankle cut
  const CUT = 1.6; // floor band (scan noise) removed; plantar elevations are measured relative to it
  let foot = pts.map((p) => [p, dot(up, p) - h0]).filter(([, h]) => h > CUT && h < 140);
  if (foot.length < 1000) throw new Error('foot-not-found');
  // plan axes: PCA of the low part (z < 35 mm) -> long axis
  const low = foot.filter(([, h]) => h < 35).map(([p]) => p);
  const e1 = nrm(sub(low[0], low[0])); void e1;
  const c = low.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / low.length);
  const proj = (p) => { const q = sub(p, c); const hz = dot(q, up); return [q[0] - up[0] * hz, q[1] - up[1] * hz, q[2] - up[2] * hz]; };
  const C2 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of low) { const q = proj(p); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C2[i][j] += q[i] * q[j]; }
  let ax = eig3(C2)[0].v; let ay = cross(up, ax);
  // keep connected foot: remove far-away clutter along the axis (> 200 mm from centre) and laterally (> 90 mm)
  let F = foot.map(([p, h]) => { const q = sub(p, c); return [dot(q, ax), dot(q, ay), h]; }).filter(([x, y]) => Math.abs(x) < 250 && Math.abs(y) < 150);
  { // keep the largest connected blob in plan (5 mm cells with real structure above the floor band)
    const cs = 5, key = (x, y) => `${Math.floor(x / cs)},${Math.floor(y / cs)}`, cnt = new Map();
    for (const [x, y, h] of F) if (h > CUT + 2) { const k = key(x, y); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const occ = new Set([...cnt].filter(([, n]) => n >= 3).map(([k]) => k)), seen = new Set(); let bestC = null;
    for (const k of occ) { if (seen.has(k)) continue; const comp = [k]; seen.add(k); for (let q = 0; q < comp.length; q++) { const [i, j] = comp[q].split(',').map(Number); for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const kk = `${i + di},${j + dj}`; if (occ.has(kk) && !seen.has(kk)) { seen.add(kk); comp.push(kk); } } } if (!bestC || comp.length > bestC.size) bestC = new Set(comp); }
    if (bestC) F = F.filter(([x, y]) => { const i = Math.floor(x / cs), j = Math.floor(y / cs); for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (bestC.has(`${i + di},${j + dj}`)) return true; return false; });
  }
  // heel end = end with the higher structure (ankle/leg) above it
  const xs = F.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), span = x1 - x0;
  const hiAt = (a, b) => { let m = 0; for (const [x, , h] of F) if (x >= a && x <= b) m = Math.max(m, h); return m; };
  if (hiAt(x1 - 0.25 * span, x1) > hiAt(x0, x0 + 0.25 * span)) { ax = ax.map((v) => -v); ay = cross(up, ax); F = F.map(([x, y, h]) => [-x, -y, h]); }
  // now x increases heel -> toe; ay = up x ax points to the LEFT of the walking direction.
  // Left foot: medial is on the right (-ay) -> canonical y (medial negative) = +ay coordinate... canonical frame is
  // the left-foot frame with medial negative: for a LEFT foot medial is to the right = negative ay -> y = ay coord.
  // For a RIGHT foot medial is to the left (+ay) -> mirror: y = -ay coord.
  if (side === 'R') F = F.map(([x, y, h]) => [x, -y, h]);
  // verify with the arch gap / big toe vote; if the user mislabelled, report it
  const xs2 = F.filter((p) => p[2] < 50).map((p) => p[0]).sort((a, b) => a - b), xh = xs2[Math.min(3, Math.floor(xs2.length * 0.0005))]; F = F.map(([x, y, h]) => [x - xh, y, h]);
  const xsL = F.filter((p) => p[2] < 50).map((p) => p[0]).sort((a, b) => a - b), L0 = xsL[xsL.length - 1 - Math.min(3, Math.floor(xsL.length * 0.0005))];
  // stations
  const ts = stationTs(), bin = (t, hw) => F.filter(([x]) => Math.abs(x - t * L0) <= hw);
  const A = 0.36 * L0, yM = [], yL = [], d = [], pm = [], pl = [], ok = [];
  for (const t of ts) {
    const hw0 = Math.min(1.5, 0.4 + Math.min(t, 1 - t) * L0 * 0.1); let S = bin(t, hw0); if (S.length < 30) S = bin(t, Math.max(hw0 * 2, 1.5));
    if (S.length < 10) { yM.push(NaN); yL.push(NaN); d.push(NaN); pm.push(NaN); pl.push(NaN); ok.push(false); continue; }
    const capH = t < 0.3 ? A : 999, Sc = S.filter((p) => p[2] <= capH), Sw = t < 0.35 ? Sc.filter((p) => p[2] < 42) : Sc; // heel: width below the malleoli
    const ys = Sw.map((p) => p[1]).sort((a, b) => a - b), q = Math.min(2, Math.floor(ys.length * 0.01)), lo = ys[q], hi = ys[ys.length - 1 - q], w = hi - lo;
    yM.push(lo); yL.push(hi); d.push(Math.min(capH, Math.max(...Sc.map((p) => p[2]))));
    const med = Sc.filter((p) => p[1] < lo + 0.06 * w), lat = Sc.filter((p) => p[1] > hi - 0.06 * w);
    const lowest = (A2) => { if (!A2.length) return 0; const z = A2.map((p) => p[2]).sort((a, b) => a - b)[Math.min(A2.length - 1, 1)]; return z < CUT + 1.0 ? 0 : z - 0.5; }; // conservative: too little arch support is safe, too much hurts
    const lz = lowest(lat); pm.push(lowest(med)); pl.push(lz > 4 ? lz - 2.5 : 0); ok.push(true); // lateral border: rounded corner hides the true contact line
  }
  // fill gaps + light smoothing
  const fill = (a) => { const out = a.slice(); for (let i = 0; i < out.length; i++) if (!isFinite(out[i])) { let j = i; while (j < out.length && !isFinite(out[j])) j++; const L = i ? out[i - 1] : out[j], Rr = j < out.length ? out[j] : L; for (let k = i; k < j; k++) out[k] = L + (Rr - L) * (k - i + 1) / (j - i + 1); } return out; };
  const smooth = (a, r = 1) => a.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) { s += a[j]; n++; } return s / n; });
  const f = { version: 1, side, length: L0, ts, yM: smooth(fill(yM)), yL: smooth(fill(yL)), d: smooth(fill(d)), pm: smooth(fill(pm)), pl: smooth(fill(pl)), shape: { e: 0.55, e2: 0.72, e3: 0.28 }, source: 'scan3d' };
  // the stored model has a rounded tip/heel: pin the ends to the closed profile
  f.yM[0] = f.yL[0] = (f.yM[1] + f.yL[1]) / 2; f.yM[ts.length - 1] = f.yL[ts.length - 1] = (f.yM[ts.length - 2] + f.yL[ts.length - 2]) / 2;
  // the rounded heel back / toe tip: points there sit above the floor band, so plantar lift is taken from the
  // standard model profile (never more than measured)
  const T86 = f.d[ts.findIndex((t) => t >= 0.86)];
  for (let i = 0; i < ts.length; i++) { const t = ts[i]; if (t < 0.05 || t > 0.93) { const lift = t < 0.04 ? 6 * (1 - t / 0.04) ** 2 : t > 0.93 ? 0.3 * T86 * ((t - 0.93) / 0.07) ** 2.2 : 0; f.pm[i] = Math.min(f.pm[i], lift); f.pl[i] = Math.min(f.pl[i], lift); } }
  for (let i = 0; i < ts.length; i++) { f.pm[i] = clamp(f.pm[i], 0, 35); f.pl[i] = clamp(f.pl[i], 0, 20); f.d[i] = Math.max(f.d[i], Math.max(f.pm[i], f.pl[i]) + 6); }
  // arch visibility: a standing scan rarely sees under the arch; flag if the medial border shows no elevation
  const m = measureFoot(f), archSeen = m.archHeight > 3;
  f.estimated = { archHeight: !archSeen, dorsal: false, heelWidth: false };
  // side sanity vote (big toe on the medial side): apex of the toe region should be medial (y < centre)
  const tip = F.filter(([x]) => x > 0.97 * L0), apexY = tip.length ? tip.reduce((s, p) => s + p[1], 0) / tip.length : 0, cen = (f.yM[Math.floor(ts.length * 0.7)] + f.yL[Math.floor(ts.length * 0.7)]) / 2;
  return { foot: f, units, hasFloor, points: pts.length, sideCheck: apexY < cen ? 'ok' : 'suspicious', measurements: m };
}
