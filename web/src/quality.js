// Live guided-scan worker. Lives only while the camera screen is open (terminated on leave). Receives small
// preview frames (transferred, ≈480 px), answers with numbers only (sheet outline, pose sector, foot checks,
// light, sharpness, motion); the pixels are dropped right after the analysis. Nothing is stored or sent.
import { analyzeLive } from '../../src/scan/live.js';
let prev = null;
self.onmessage = (ev) => {
  const { id, width, height, buffer, paper, side, mode, reset } = ev.data; if (reset) { prev = null; return; }
  let img = { width, height, data: new Uint8ClampedArray(buffer) }, r;
  try { r = analyzeLive(img, { paper, side, mode, prevCorners: prev }); } catch (e) { r = { w: width, h: height, light: 0, paper: { ok: false, reason: 'error' }, error: String(e && e.message || e) }; }
  img = null; prev = r.paper && r.paper.ok ? r.paper.corners : null;
  self.postMessage({ id, r });
};
