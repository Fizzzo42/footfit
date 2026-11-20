// Live-camera quality worker. Lives only while the live camera screen is open (terminated on leave).
// Receives small preview frames (transferred, ~360 px), answers {paper, corners, light, blur}; keeps nothing.
import { detectPaper } from '../../src/scan/paper.js';
self.onmessage = (ev) => {
  const { id, width, height, buffer, paper } = ev.data; let img = { width, height, data: new Uint8ClampedArray(buffer) };
  let light = 0, edges = 0; const d = img.data, W = width;
  for (let y = 1; y < height - 1; y += 2) for (let x = 1; x < W - 1; x += 2) { const i = (y * W + x) * 4; const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; light += v; const r = (y * W + x + 1) * 4; edges += Math.abs(v - (d[r] * 0.3 + d[r + 1] * 0.59 + d[r + 2] * 0.11)); }
  const n = ((height - 2) / 2) * ((W - 2) / 2); light /= n; edges /= n;
  let p = null; try { p = detectPaper(img, { paper }); } catch { p = { ok: false }; }
  img = null;
  self.postMessage({ id, paper: !!(p && p.ok), cutOff: !!(p && p.reason === 'paper-cut-off'), light: Math.round(light), sharp: +edges.toFixed(1) });
};
