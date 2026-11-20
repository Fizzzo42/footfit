// Mesh helpers around manifold-3d (robust booleans, guaranteed manifold output).
let _wasm = null;
export function setWasm(w) { _wasm = w; }
export function wasm() { if (!_wasm) throw new Error('manifold wasm not initialised'); return _wasm; }

export async function initManifold(loader) {
  if (_wasm) return _wasm;
  const Module = loader ? await loader() : (await import('manifold-3d')).default;
  const w = await Module(); w.setup(); _wasm = w; return w;
}

// Loft closed sections (same vertex count, CCW in y-z seen from +x) at ascending x into a closed manifold.
export function loftMesh(xs, sections) {
  const N = xs.length, M = sections[0].length;
  const pos = new Float32Array((N * M + 2) * 3);
  let v = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { pos[v++] = xs[i]; pos[v++] = sections[i][k][0]; pos[v++] = sections[i][k][1]; }
  const c0 = N * M, c1 = N * M + 1;
  const cen = (s) => { let y = 0, z = 0; for (const p of s) { y += p[0]; z += p[1]; } return [y / s.length, z / s.length]; };
  const a = cen(sections[0]), b = cen(sections[N - 1]);
  pos.set([xs[0], a[0], a[1]], c0 * 3); pos.set([xs[N - 1], b[0], b[1]], c1 * 3);
  const tri = [];
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < M; k++) {
    const k2 = (k + 1) % M, p00 = i * M + k, p01 = i * M + k2, p10 = (i + 1) * M + k, p11 = (i + 1) * M + k2;
    tri.push(p00, p10, p11, p00, p11, p01);
  }
  for (let k = 0; k < M; k++) { const k2 = (k + 1) % M; tri.push(c0, k, k2); tri.push(c1, (N - 1) * M + k2, (N - 1) * M + k); }
  return { vertProperties: pos, triVerts: new Uint32Array(tri) };
}

export function toManifold(mesh) {
  const w = wasm();
  const m = new w.Mesh({ numProp: 3, vertProperties: mesh.vertProperties, triVerts: mesh.triVerts });

  let man = new w.Manifold(m);
  if (man.volume() < 0 || man.status() !== 'NoError') {
    // flip winding
    const t = mesh.triVerts.slice(); for (let i = 0; i < t.length; i += 3) { const s = t[i + 1]; t[i + 1] = t[i + 2]; t[i + 2] = s; }
    const m2 = new w.Mesh({ numProp: 3, vertProperties: mesh.vertProperties, triVerts: t }); man = new w.Manifold(m2);
  }
  if (man.status() !== 'NoError') throw new Error('loft not manifold: ' + man.status());
  return man;
}
export const loft = (xs, secs) => toManifold(loftMesh(xs, secs));

// Convex hull of point list.
export const hull = (pts) => wasm().Manifold.hull(pts);

// 2D polygons (array of [x,y] rings) -> CrossSection.
export const cross = (polys, fill = 'NonZero') => new (wasm().CrossSection)(polys, fill);

export function unionAll(list) { const w = wasm(); const l = list.filter(Boolean); if (!l.length) return null; return l.length === 1 ? l[0] : w.Manifold.union(l); }
export function composeAll(list) { const w = wasm(); const l = list.filter(Boolean); if (!l.length) return null; return w.Manifold.compose(l); }

// Extract plain mesh {pos: Float32Array, idx: Uint32Array}.
export function meshOf(man) {
  const m = man.getMesh();
  const np = m.numProp, n = m.vertProperties.length / np;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = m.vertProperties[i * np]; pos[i * 3 + 1] = m.vertProperties[i * np + 1]; pos[i * 3 + 2] = m.vertProperties[i * np + 2]; }
  return { pos, idx: new Uint32Array(m.triVerts) };
}

export function mirrorY(mesh) {
  const pos = mesh.pos.slice(); for (let i = 1; i < pos.length; i += 3) pos[i] = -pos[i];
  const idx = mesh.idx.slice(); for (let i = 0; i < idx.length; i += 3) { const s = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = s; }
  return { pos, idx };
}
export function bbox(mesh) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.pos.length; i += 3) for (let a = 0; a < 3; a++) { const v = mesh.pos[i + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  return { min: mn, max: mx, size: mx.map((v, i) => v - mn[i]) };
}

// Loft from a full 3D grid: grid[i][k] = [x,y,z]; rings closed in k, fan caps at both ends.
export function loftGridMesh(grid) {
  const N = grid.length, M = grid[0].length;
  const pos = new Float32Array((N * M + 2) * 3); let v = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { const p = grid[i][k]; pos[v++] = p[0]; pos[v++] = p[1]; pos[v++] = p[2]; }
  const cen = (r) => { const c = [0, 0, 0]; for (const p of r) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return c.map((x) => x / r.length); };
  pos.set(cen(grid[0]), N * M * 3); pos.set(cen(grid[N - 1]), (N * M + 1) * 3);
  const c0 = N * M, c1 = N * M + 1, tri = [];
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < M; k++) { const k2 = (k + 1) % M, p00 = i * M + k, p01 = i * M + k2, p10 = (i + 1) * M + k, p11 = (i + 1) * M + k2; tri.push(p00, p10, p11, p00, p11, p01); }
  for (let k = 0; k < M; k++) { const k2 = (k + 1) % M; tri.push(c0, k, k2); tri.push(c1, (N - 1) * M + k2, (N - 1) * M + k); }
  return { vertProperties: pos, triVerts: new Uint32Array(tri) };
}
export const loftGrid = (grid) => toManifold(loftGridMesh(grid));
export const sectionsToGrid = (xs, secs) => secs.map((s, i) => s.map(([y, z]) => [xs[i], y, z]));

// Outward unit normals of a loft grid (rings CCW seen from +x).
export function gridNormals(grid) {
  const N = grid.length, M = grid[0].length, out = [];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  for (let i = 0; i < N; i++) {
    const row = [];
    for (let k = 0; k < M; k++) {
      if (i === 0) { row.push([-1, 0, 0]); continue; }
      if (i === N - 1) { row.push([1, 0, 0]); continue; }
      const ta = sub(grid[i + 1][k], grid[i - 1][k]), tb = sub(grid[i][(k + 1) % M], grid[i][(k - 1 + M) % M]);
      // ring is CCW in (y,z) seen from +x, so outward = tb x ta
      let n = [tb[1] * ta[2] - tb[2] * ta[1], tb[2] * ta[0] - tb[0] * ta[2], tb[0] * ta[1] - tb[1] * ta[0]];
      const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
      row.push(n);
    }
    out.push(row);
  }
  // end rings: blend with the neighbour so the cap rounds smoothly
  for (const [e, nb] of [[0, 1], [N - 1, N - 2]]) for (let k = 0; k < M; k++) { const a = out[e][k], b = out[nb][k]; const n = [a[0] * 0.6 + b[0] * 0.4, a[1] * 0.6 + b[1] * 0.4, a[2] * 0.6 + b[2] * 0.4]; const l = Math.hypot(...n) || 1; out[e][k] = n.map((x) => x / l); }
  return out;
}
