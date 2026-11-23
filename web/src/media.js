// Media handling. HARD RULE: raw photos/videos exist only in memory for the duration of one measurement.
// Never written to localStorage/IndexedDB/Cache/OPFS, never sent over the network, never logged.
// Every function releases what it created: object URLs revoked, canvases shrunk to 0x0, video elements emptied,
// camera tracks stopped. Callers drop the returned pixel buffers by transferring them to the (terminated) worker.
import { exifFocal } from '../../src/scan/exif.js';

const live = new Set(); // everything currently holding media, for releaseAll()
function canvas(w, h) { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }); live.add(c); return c; }
function freeCanvas(c) { try { c.width = 0; c.height = 0; } catch { /* */ } live.delete(c); }
function grab(source, sw, sh, maxLong) {
  const k = Math.min(1, maxLong / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h); freeCanvas(c);
  return { width: w, height: h, buffer: d.data.buffer };
}

// Photo file -> pixels (+ lens focal from EXIF; nothing else is read from EXIF).
export async function decodePhoto(file, maxLong = 2400) {
  let f35 = null;
  try { const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()); const e = exifFocal(head); f35 = e && e.f35 ? e.f35 : null; } catch { /* no exif */ }
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try { return { ...grab(bmp, bmp.width, bmp.height, maxLong), f35 }; } finally { bmp.close(); }
}

// Video file -> N frames spread over the clip (decoded in memory via a detached <video> element).
export async function decodeVideo(file, { n = 14, maxLong = 1600, onFrame = null } = {}) {
  const url = URL.createObjectURL(file); live.add(url);
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; live.add(v);
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video-decode-failed')); setTimeout(() => rej(new Error('video-decode-timeout')), 20000); });
    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 3; const frames = [];
    for (let i = 0; i < n; i++) {
      const tt = Math.min(dur - 0.05, dur * (0.08 + 0.84 * i / Math.max(1, n - 1)));
      await new Promise((res) => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = tt; setTimeout(done, 3000); });
      frames.push(grab(v, v.videoWidth, v.videoHeight, maxLong)); onFrame && onFrame(i + 1, n);
    }
    return frames;
  } finally { releaseVideo(v); URL.revokeObjectURL(url); live.delete(url); }
}
function releaseVideo(v) { try { v.pause(); const s = v.srcObject; if (s && s.getTracks) s.getTracks().forEach((tr) => tr.stop()); v.srcObject = null; v.removeAttribute('src'); v.load(); } catch { /* */ } live.delete(v); }

// Live camera (guided capture). Returns a controller; frames are grabbed into memory while capturing.
// iPhone: Safari's default "environment" camera can be a virtual multi-lens device ("Back Dual Wide Camera") that
// silently switches to the ultra-wide lens up close (macro). A lens switch mid-scan changes the focal length the
// measurement relies on, so we prefer the plain main lens ("Back Camera") when the browser exposes it.
const LENS_BACK = /back|rear|rück|arrière|trasera|posteriore|environment|facing back/i;
const LENS_AVOID = /ultra|tele|dual|triple|weit|wide|grand|macro|depth|tof|infra|desk/i;
export function pickMainLens(devices, currentLabel = '') {
  const cams = devices.filter((d) => d.kind === 'videoinput' && d.label);
  if (currentLabel && LENS_BACK.test(currentLabel) && !LENS_AVOID.test(currentLabel)) return null; // already the main lens
  const main = cams.find((d) => LENS_BACK.test(d.label) && !LENS_AVOID.test(d.label));
  return main ? main.deviceId : null;
}
const VIDEO_C = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
export async function openCamera(videoEl) {
  let stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...VIDEO_C } });
  live.add(stream);
  try { // switch to the main 1x lens if we got a virtual/ultra-wide device (labels are only readable after permission)
    const cur = stream.getVideoTracks()[0], id = pickMainLens(await navigator.mediaDevices.enumerateDevices(), cur && cur.label);
    if (id && cur && cur.getSettings().deviceId !== id) { // iOS allows one camera at a time: stop first, then reopen
      stream.getTracks().forEach((tr) => tr.stop()); live.delete(stream);
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: id }, ...VIDEO_C } }); }
      catch { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...VIDEO_C } }); }
      live.add(stream);
    }
  } catch { /* keep the first stream */ }
  const track = stream.getVideoTracks()[0]; let caps = {}; try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch { /* */ }
  try { const adv = []; if (caps.zoom) adv.push({ zoom: Math.max(caps.zoom.min || 1, 1) }); if (caps.focusMode && caps.focusMode.includes('continuous')) adv.push({ focusMode: 'continuous' }); if (adv.length) await track.applyConstraints({ advanced: adv }); } catch { /* optional */ }
  videoEl.srcObject = stream; videoEl.muted = true; videoEl.playsInline = true; videoEl.setAttribute('playsinline', ''); live.add(videoEl); await videoEl.play();
  let timer = null; const frames = [];
  return {
    frames, lens: track ? track.label : '', hasTorch: !!caps.torch,
    async torch(on) { try { await track.applyConstraints({ advanced: [{ torch: !!on }] }); return true; } catch { return false; } },
    start(n = 14, every = 330, onFrame) { this.stopCapture(); frames.length = 0; let k = 0; timer = setInterval(() => { if (k >= n || !videoEl.videoWidth) return; frames.push(grab(videoEl, videoEl.videoWidth, videoEl.videoHeight, 1600)); k++; if (k >= n) this.stopCapture(); onFrame && onFrame(k, n); }, every); },
    peek(maxLong = 360) { return videoEl.videoWidth ? grab(videoEl, videoEl.videoWidth, videoEl.videoHeight, maxLong) : null; }, // small preview for the quality check (transferred away, never kept)
    // the same video instant at two sizes: a small preview for the live check and the full frame for measuring
    // (the caller keeps the full frame only if the live check accepts it; otherwise it is dropped right away)
    grabPair(fullLong = 1600, smallLong = 480) {
      const vw = videoEl.videoWidth, vh = videoEl.videoHeight; if (!vw) return null;
      const k = Math.min(1, fullLong / Math.max(vw, vh)), w = Math.round(vw * k), hh = Math.round(vh * k);
      const c = canvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(videoEl, 0, 0, w, hh);
      const full = g.getImageData(0, 0, w, hh);
      const ks = Math.min(1, smallLong / Math.max(w, hh)), sw = Math.round(w * ks), sh = Math.round(hh * ks), c2 = canvas(sw, sh), g2 = c2.getContext('2d', { willReadFrequently: true });
      g2.drawImage(c, 0, 0, sw, sh); const small = g2.getImageData(0, 0, sw, sh); freeCanvas(c2); freeCanvas(c);
      return { full: { width: w, height: hh, buffer: full.data.buffer }, small: { width: sw, height: sh, buffer: small.data.buffer } };
    },
    stopCapture() { if (timer) clearInterval(timer); timer = null; },
    close() { this.stopCapture(); stream.getTracks().forEach((tr) => tr.stop()); live.delete(stream); releaseVideo(videoEl); },
  };
}

// Emergency release of everything (navigation away, errors, "delete all").
export function releaseAll() {
  for (const x of [...live]) {
    if (typeof x === 'string') URL.revokeObjectURL(x);
    else if (x && x.getTracks) x.getTracks().forEach((tr) => tr.stop());
    else if (x && x.tagName === 'VIDEO') releaseVideo(x);
    else if (x && 'width' in x) freeCanvas(x);
    live.delete(x);
  }
}
export const liveCount = () => live.size;
