// Minimal software rasterizer for preview PNGs (Node). Flat-ish Lambert shading with z-buffer, 2x supersampled.
import sharp from 'sharp';
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export async function renderPNG(objects, file, { width = 1000, height = 750, az = -50, el = 22, fov = 30, bg = [246, 244, 240], ss = 2, dist = null, target = null, label = null } = {}) {
  const W = width * ss, H = height * ss;
  const img = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(Infinity);
  for (let i = 0; i < W * H; i++) { const y = Math.floor(i / W) / H; img[i * 3] = bg[0] - 18 * y; img[i * 3 + 1] = bg[1] - 18 * y; img[i * 3 + 2] = bg[2] - 14 * y; }
  // bounds
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const o of objects) for (let i = 0; i < o.pos.length; i += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], o.pos[i + a]); mx[a] = Math.max(mx[a], o.pos[i + a]); }
  const c = target || mn.map((v, i) => (v + mx[i]) / 2), R = Math.hypot(...sub(mx, mn)) / 2;
  const d = dist || R / Math.tan(fov * Math.PI / 360) * 0.72;
  const A = az * Math.PI / 180, E = el * Math.PI / 180;
  const eye = [c[0] + d * Math.cos(E) * Math.cos(A), c[1] + d * Math.cos(E) * Math.sin(A), c[2] + d * Math.sin(E)];
  const f = norm(sub(c, eye)), r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
  const fl = (H / 2) / Math.tan(fov * Math.PI / 360);
  const light = norm([0.4, -0.5, 0.85]), light2 = norm([-0.6, 0.6, 0.3]);
  for (const o of objects) {
    const P = o.pos, I = o.idx, n = P.length / 3, sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = [P[i * 3] - eye[0], P[i * 3 + 1] - eye[1], P[i * 3 + 2] - eye[2]]; const z = dot(p, f); sz[i] = z; sx[i] = W / 2 + dot(p, r) * fl / z; sy[i] = H / 2 - dot(p, u) * fl / z; }
    const base = o.color || [200, 200, 205];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], cc = I[t + 2];
      const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc = [P[cc * 3], P[cc * 3 + 1], P[cc * 3 + 2]];
      let nn = norm(cross(sub(pb, pa), sub(pc, pa)));
      const view = norm(sub(eye, pa)); let back = dot(nn, view) < 0; if (back) { if (!o.twoSided) continue; nn = nn.map((v) => -v); }
      const lam = 0.32 + 0.55 * Math.max(0, dot(nn, light)) + 0.18 * Math.max(0, dot(nn, light2));
      const spec = Math.pow(Math.max(0, dot(norm([light[0] + view[0], light[1] + view[1], light[2] + view[2]]), nn)), 40) * 0.25;
      let col = base;
      if (o.vcol) { col = [0, 1, 2].map((k) => (o.vcol[a * 3 + k] + o.vcol[b * 3 + k] + o.vcol[cc * 3 + k]) / 3 * 255); }
      const shade = col.map((v) => Math.min(255, v * lam + 255 * spec));
      const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[cc]))), x1 = Math.min(W - 1, Math.ceil(Math.max(sx[a], sx[b], sx[cc])));
      const y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[cc]))), y1 = Math.min(H - 1, Math.ceil(Math.max(sy[a], sy[b], sy[cc])));
      const den = (sy[b] - sy[cc]) * (sx[a] - sx[cc]) + (sx[cc] - sx[b]) * (sy[a] - sy[cc]); if (Math.abs(den) < 1e-9) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w1 = ((sy[b] - sy[cc]) * (px - sx[cc]) + (sx[cc] - sx[b]) * (py - sy[cc])) / den, w2 = ((sy[cc] - sy[a]) * (px - sx[cc]) + (sx[a] - sx[cc]) * (py - sy[cc])) / den, w3 = 1 - w1 - w2;
        if (w1 < 0 || w2 < 0 || w3 < 0) continue;
        const z = w1 * sz[a] + w2 * sz[b] + w3 * sz[cc], k = y * W + x;
        if (z < zb[k]) { zb[k] = z; img[k * 3] = shade[0]; img[k * 3 + 1] = shade[1]; img[k * 3 + 2] = shade[2]; }
      }
    }
  }
  // edge darkening (depth discontinuities) for readability
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; let e = 0;
    if (x > 0 && y > 0 && x < W - 1 && y < H - 1 && zb[k] < Infinity) { const z = zb[k]; for (const kk of [k - 1, k + 1, k - W, k + W]) { const dz = Math.abs((zb[kk] === Infinity ? z + 1e3 : zb[kk]) - z); if (dz > 3) e = 1; } }
    for (let ch = 0; ch < 3; ch++) out[k * 3 + ch] = Math.max(0, Math.min(255, img[k * 3 + ch] * (e ? 0.55 : 1)));
  }
  let pipe = sharp(out, { raw: { width: W, height: H, channels: 3 } }).resize(width, height);
  if (label) {
    const svg = Buffer.from(`<svg width="${width}" height="${height}"><style>text{font-family:DejaVu Sans,Arial,sans-serif}</style><text x="24" y="44" font-size="26" font-weight="700" fill="#22302a">${label.title || ''}</text><text x="24" y="76" font-size="17" fill="#4d5b55">${label.sub || ''}</text></svg>`);
    pipe = sharp(await pipe.png().toBuffer()).composite([{ input: svg }]);
  }
  await pipe.png().toFile(file);
  return file;
}
