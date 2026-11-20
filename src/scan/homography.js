// Homography (DLT from 4+ correspondences), application, inverse, and camera pose from a plane homography.
function solve(A, b) { // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r, i) => r[n] / r[i]);
}
// src -> dst, H as 3x3 row-major array of 9
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
  const h = solve(A, b); return [...h, 1];
}
export const apply = (H, [x, y]) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
export function invert(H) {
  const [a, b, c, d, e, f, g, h, i] = H, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
// Camera centre (in plane mm coords, z up) from H: plane(mm) -> image(px). Principal point assumed at the image centre.
export function cameraFromHomography(H, W, Hgt, fGuess = null, preferGuess = false) {
  const cx = W / 2, cy = Hgt / 2;
  // shift principal point to origin: H' = T^-1 H
  const Hs = [H[0] - cx * H[6], H[1] - cx * H[7], H[2] - cx * H[8], H[3] - cy * H[6], H[4] - cy * H[7], H[5] - cy * H[8], H[6], H[7], H[8]];
  const h1 = [Hs[0], Hs[3], Hs[6]], h2 = [Hs[1], Hs[4], Hs[7]], h3 = [Hs[2], Hs[5], Hs[8]];
  let f2 = -(h1[0] * h2[0] + h1[1] * h2[1]) / (h1[2] * h2[2]);
  const f2b = (h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2) / (h2[2] ** 2 - h1[2] ** 2);
  let f = null; const cands = [f2, f2b].filter((v) => isFinite(v) && v > 0).map(Math.sqrt).filter((v) => v > 0.3 * W && v < 3 * W);
  if (cands.length) f = cands.reduce((a, b) => a + b) / cands.length;
  const fUsed = (preferGuess && fGuess) ? fGuess : f || fGuess || 0.82 * Math.max(W, Hgt);
  const Ki = (v) => [v[0] / fUsed, v[1] / fUsed, v[2]];
  let r1 = Ki(h1), r2 = Ki(h2), t = Ki(h3); const lam = 1 / Math.hypot(...r1);
  r1 = r1.map((x) => x * lam); r2 = r2.map((x) => x * lam); t = t.map((x) => x * lam);
  if (t[2] < 0) { r1 = r1.map((x) => -x); r2 = r2.map((x) => -x); t = t.map((x) => -x); }
  const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  // C = -R^T t, columns of R are r1 r2 r3
  const C = [-(r1[0] * t[0] + r1[1] * t[1] + r1[2] * t[2]), -(r2[0] * t[0] + r2[1] * t[1] + r2[2] * t[2]), -(r3[0] * t[0] + r3[1] * t[1] + r3[2] * t[2])];
  if (C[2] < 0) C[2] = -C[2];
  return { f: fUsed, fEstimated: !!f, C };
}
