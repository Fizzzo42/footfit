// Image helpers on ImageData-like objects {width, height, data: Uint8ClampedArray RGBA}. Pure JS (browser + Node).
export function downscale(img, maxSide) {
  const k = Math.max(1, Math.max(img.width, img.height) / maxSide); if (k <= 1) return { img, k: 1 };
  const W = Math.round(img.width / k), H = Math.round(img.height / k), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor(x * k), y0 = Math.floor(y * k), x1 = Math.min(img.width, Math.floor((x + 1) * k)), y1 = Math.min(img.height, Math.floor((y + 1) * k));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * img.width + xx) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++; }
    const o = (y * W + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  return { img: { width: W, height: H, data: out }, k };
}
export function sampleRGB(img, x, y) { // bilinear
  const W = img.width, H = img.height; if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return null;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = x - x0, fy = y - y0, d = img.data, out = [0, 0, 0];
  for (let c = 0; c < 3; c++) { const a = d[(y0 * W + x0) * 4 + c], b = d[(y0 * W + x1) * 4 + c], e = d[(y1 * W + x0) * 4 + c], f = d[(y1 * W + x1) * 4 + c]; out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy; }
  return out;
}
export const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
export function otsu(values, bins = 256, lo = 0, hi = 255) {
  const h = new Float64Array(bins); let n = 0; for (const v of values) { const b = Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / (hi - lo) * bins))); h[b]++; n++; }
  let sum = 0; for (let i = 0; i < bins; i++) sum += i * h[i];
  let sB = 0, wB = 0, best = 0, th = 0;
  for (let i = 0; i < bins; i++) { wB += h[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * h[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = i; } }
  return lo + (th + 0.5) / bins * (hi - lo);
}
// Connected components on a binary mask (Uint8Array W*H); returns label array and component stats.
export function components(mask, W, H) {
  const lab = new Int32Array(W * H).fill(-1), comps = [], stack = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || lab[i] >= 0) continue;
    const id = comps.length; let sp = 0, n = 0, minx = W, maxx = 0, miny = H, maxy = 0; stack[sp++] = i; lab[i] = id;
    while (sp) { const j = stack[--sp]; n++; const x = j % W, y = (j / W) | 0; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x > 0 && mask[j - 1] && lab[j - 1] < 0) { lab[j - 1] = id; stack[sp++] = j - 1; }
      if (x < W - 1 && mask[j + 1] && lab[j + 1] < 0) { lab[j + 1] = id; stack[sp++] = j + 1; }
      if (y > 0 && mask[j - W] && lab[j - W] < 0) { lab[j - W] = id; stack[sp++] = j - W; }
      if (y < H - 1 && mask[j + W] && lab[j + W] < 0) { lab[j + W] = id; stack[sp++] = j + W; } }
    comps.push({ id, n, minx, maxx, miny, maxy });
  }
  return { lab, comps };
}
export function largest(mask, W, H) {
  const { lab, comps } = components(mask, W, H); if (!comps.length) return { mask: new Uint8Array(W * H), comp: null };
  const c = comps.reduce((a, b) => (b.n > a.n ? b : a)); const out = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) out[i] = lab[i] === c.id ? 1 : 0; return { mask: out, comp: c };
}
export function fillHoles(mask, W, H) { // flood background from the border
  const inv = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) inv[i] = mask[i] ? 0 : 1;
  const { lab, comps } = components(inv, W, H); const border = new Set();
  for (let x = 0; x < W; x++) { border.add(lab[x]); border.add(lab[(H - 1) * W + x]); } for (let y = 0; y < H; y++) { border.add(lab[y * W]); border.add(lab[y * W + W - 1]); }
  const out = mask.slice(); for (let i = 0; i < W * H; i++) if (inv[i] && !border.has(lab[i])) out[i] = 1; void comps; return out;
}
export function morph(mask, W, H, r, dilate) {
  // separable square structuring element
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = dilate ? 0 : 1; for (let k = -r; k <= r; k++) { const xx = x + k; const m = xx < 0 || xx >= W ? (dilate ? 0 : 1) : mask[y * W + xx]; if (dilate ? m : !m) { v = dilate ? 1 : 0; break; } } tmp[y * W + x] = v; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = dilate ? 0 : 1; for (let k = -r; k <= r; k++) { const yy = y + k; const m = yy < 0 || yy >= H ? (dilate ? 0 : 1) : tmp[yy * W + x]; if (dilate ? m : !m) { v = dilate ? 1 : 0; break; } } out[y * W + x] = v; }
  return out;
}
export const open = (m, W, H, r) => morph(morph(m, W, H, r, false), W, H, r, true);
export const close = (m, W, H, r) => morph(morph(m, W, H, r, true), W, H, r, false);
