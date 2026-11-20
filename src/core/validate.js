// Independent mesh validation (does not trust the generator): manifold edges, shells/voids, degenerate faces,
// triangle-triangle self-intersections (spatial hash + exact-ish tests), overhangs, X2D build-volume placement.
import { convexHull2 } from './math.js';
export const X2D = { x: 256, y: 256, z: 260, name: 'Bambu Lab X2D (main nozzle)' };

export function edgeCheck(mesh) {
  const { idx } = mesh, map = new Map(); let bad = 0;
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3]; const k = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    const v = map.get(k) || [0, 0]; if (a < b) v[0]++; else v[1]++; map.set(k, v);
  }
  for (const v of map.values()) if (v[0] !== 1 || v[1] !== 1) bad++;
  return { edges: map.size, nonManifoldEdges: bad };
}

export function shells(mesh) {
  const { pos, idx } = mesh, nT = idx.length / 3, parent = new Int32Array(pos.length / 3).map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); parent[b] = a; parent[find(c)] = a; }
  const vol = new Map();
  for (let t = 0; t < nT; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const v = (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) / 6;
    const r = find(idx[t * 3]); vol.set(r, (vol.get(r) || 0) + v);
  }
  const vs = [...vol.values()];
  return { solids: vs.filter((v) => v > 0).length, voids: vs.filter((v) => v < 0).length, volume: vs.reduce((a, b) => a + b, 0), root: find, vols: vol };
}

function triTri(p, q) { // Moller-style separating axis test for two triangles (arrays of 3 points)
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const axes = []; const e1 = [sub(p[1], p[0]), sub(p[2], p[1]), sub(p[0], p[2])], e2 = [sub(q[1], q[0]), sub(q[2], q[1]), sub(q[0], q[2])];
  axes.push(cr(e1[0], e1[1]), cr(e2[0], e2[1])); for (const a of e1) for (const b of e2) axes.push(cr(a, b));
  for (const ax of axes) {
    const l = Math.hypot(...ax); if (l < 1e-12) continue;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of p) { const d = dt(v, ax) / l; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const v of q) { const d = dt(v, ax) / l; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 + 1e-5 || b1 < a0 + 1e-5) return false;
  }
  return true;
}
export function selfIntersections(mesh, { cell = 4, maxReport = 20 } = {}) {
  const { pos, idx } = mesh, nT = idx.length / 3;
  // weld identical positions so seam-duplicated vertices count as shared
  const key = new Map(), canon = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pos.length / 3; i++) { const k = `${pos[i * 3]},${pos[i * 3 + 1]},${pos[i * 3 + 2]}`; let c = key.get(k); if (c === undefined) { c = i; key.set(k, i); } canon[i] = c; }
  const tri = (t) => [0, 1, 2].map((k) => { const v = idx[t * 3 + k] * 3; return [pos[v], pos[v + 1], pos[v + 2]]; });
  const boxes = new Float64Array(nT * 6), grid = new Map(), live = new Uint8Array(nT);
  for (let t = 0; t < nT; t++) {
    const T = tri(t); const u = [T[1][0] - T[0][0], T[1][1] - T[0][1], T[1][2] - T[0][2]], v = [T[2][0] - T[0][0], T[2][1] - T[0][1], T[2][2] - T[0][2]];
    if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-7) continue; live[t] = 1;
    for (let a = 0; a < 3; a++) { boxes[t * 6 + a] = Math.min(T[0][a], T[1][a], T[2][a]); boxes[t * 6 + 3 + a] = Math.max(T[0][a], T[1][a], T[2][a]); }
    const mn = [0, 1, 2].map((a) => Math.floor(boxes[t * 6 + a] / cell)), mx = [0, 1, 2].map((a) => Math.floor(boxes[t * 6 + 3 + a] / cell));
    for (let x = mn[0]; x <= mx[0]; x++) for (let y = mn[1]; y <= mx[1]; y++) for (let z = mn[2]; z <= mx[2]; z++) { const k = (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(t); }
  }
  let hits = 0; const examples = [];
  for (const [k, l] of grid) {
    const cx = Math.floor(k / 1048576) - 512, cy = Math.floor((k % 1048576) / 1024) - 512, cz = (k % 1024) - 512;
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = l[i], b = l[j];
      // test each pair once: in the cell holding the min corner of the bbox overlap
      let sep = false; const o = [0, 0, 0];
      for (let ax = 0; ax < 3; ax++) { const lo = Math.max(boxes[a * 6 + ax], boxes[b * 6 + ax]), hi = Math.min(boxes[a * 6 + 3 + ax], boxes[b * 6 + 3 + ax]); if (lo > hi) { sep = true; break; } o[ax] = Math.floor(lo / cell); }
      if (sep || o[0] !== cx || o[1] !== cy || o[2] !== cz) continue;
      const va = [canon[idx[a * 3]], canon[idx[a * 3 + 1]], canon[idx[a * 3 + 2]]], vb = [canon[idx[b * 3]], canon[idx[b * 3 + 1]], canon[idx[b * 3 + 2]]];
      if (va.some((v) => vb.includes(v))) continue;
      if (triTri(tri(a), tri(b))) { hits++; if (examples.length < maxReport) examples.push(tri(a)[0]); }
    }
  }
  return { intersectingPairs: hits, examples };
}

export function overhangs(mesh, { limitDeg = 55, bedZ = 0.4 } = {}) {
  const { pos, idx } = mesh, sh = shells(mesh); let area = 0, over = 0, bridges = 0; const s = Math.sin(limitDeg * Math.PI / 180);
  let zmin = Infinity; for (let i = 2; i < pos.length; i += 3) zmin = Math.min(zmin, pos[i]);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], A = Math.hypot(...n) / 2; if (A < 1e-9) continue;
    area += A; const nz = n[2] / (2 * A), zc = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    if (-nz > s && zc > zmin + bedZ) { const isVoid = sh.vols.get(sh.root(idx[t])) < 0; if (isVoid) bridges += A; else over += A; }
  }
  return { surfaceCm2: area / 100, overhangCm2: over / 100, internalBridgeCm2: bridges / 100, limitDeg };
}

// Best yaw on the bed (plan hull rotated so its axis-aligned bbox fits the build plate).
export function placeOnBed(mesh, bed = X2D, margin = 3) {
  const pts = []; let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) { pts.push([mesh.pos[i], mesh.pos[i + 1]]); zmin = Math.min(zmin, mesh.pos[i + 2]); zmax = Math.max(zmax, mesh.pos[i + 2]); }
  const h = convexHull2(pts); let best = null;
  for (let deg = 0; deg < 180; deg += 0.5) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of h) { const X = x * c - y * s, Y = x * s + y * c; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    const m = Math.min(bed.x - (x1 - x0), bed.y - (y1 - y0)) / 2;
    if (!best || m > best.margin) best = { deg, margin: m, w: x1 - x0, d: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }
  const height = zmax - zmin;
  return { ...best, height, fits: best.margin >= margin && height <= bed.z, bed: bed.name };
}
export function applyPlacement(mesh, pl, bed = X2D) {
  const a = pl.deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), pos = mesh.pos.slice();
  let zmin = Infinity; for (let i = 2; i < pos.length; i += 3) zmin = Math.min(zmin, pos[i]);
  for (let i = 0; i < pos.length; i += 3) { const x = pos[i], y = pos[i + 1]; pos[i] = x * c - y * s - pl.cx + bed.x / 2; pos[i + 1] = x * s + y * c - pl.cy + bed.y / 2; pos[i + 2] -= zmin; }
  return { pos, idx: mesh.idx };
}

export function validateMesh(mesh, { selfCheck = true } = {}) {
  const e = edgeCheck(mesh), sh = shells(mesh), ov = overhangs(mesh), pl = placeOnBed(mesh);
  let degenerate = 0; const { pos, idx } = mesh;
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3; const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]]; if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-8) degenerate++; }
  const si = selfCheck ? selfIntersections(mesh) : null;
  const ok = e.nonManifoldEdges === 0 && sh.solids === 1 && (!si || si.intersectingPairs === 0) && pl.fits;
  return { ok, triangles: idx.length / 3, ...e, solids: sh.solids, internalVoids: sh.voids, volumeCm3: +(sh.volume / 1000).toFixed(1), degenerate, selfIntersections: si ? si.intersectingPairs : null, overhang: ov, placement: pl };
}
