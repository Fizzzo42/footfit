// Guided video scan (primary method). Frames arrive as in-memory ImageData-like objects (decoded from a <video>
// element or the live camera); nothing is stored. Two short clips, same set-up as the photo protocol:
//  1. TOP sweep (~5 s): sheet on the floor, short edge against a wall, heel touching the wall. Hold the phone
//     ~45 cm above the foot and slowly move it in an arc from the inner side, over the toes, to the outer side.
//  2. SIDE clip (~3 s): sheet upright against the wall, outer foot edge touching it, phone on the floor ~60 cm away.
// Benefits over single photos: automatic best-frame selection, focal length self-calibrated from many tilted
// views (videos carry no EXIF), several camera positions fitted jointly (averages perspective + segmentation noise).
import { analyzeTop, viewOf, withFocal, scanSide } from './pipeline.js';
import { fitTop } from './fitmodel.js';
import { measureFoot, setMeasurement } from '../core/foot.js';

const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
export const VIDEO_DEFAULT_F_LONG = 0.8; // iPhone 1x video: focal ~0.8 x long image side (incl. stabilisation crop)

export function scanVideo({ topFrames = [], sideFrames = [] }, { foot = 'R', paper = 'A4', heelWidth = null, archHeight = null, maxViews = 8, onProgress = null } = {}) {
  const prog = (s, k, n) => onProgress && onProgress({ stage: s, k, n });
  // 1) analyse every top frame (paper, segmentation, silhouette) with a provisional focal
  const ana = [];
  topFrames.forEach((img, k) => { prog('top', k, topFrames.length); const a = analyzeTop(img, { side: foot, paper, allowEstimate: false, fpx: VIDEO_DEFAULT_F_LONG * Math.max(img.width, img.height) }); if (a.ok) ana.push(a); });
  if (ana.length < 2) return { ok: false, stage: 'top', reason: ana.length ? 'too-few-good-frames' : 'paper-or-foot-not-found', framesUsed: ana.length };
  // 2) self-calibrate focal: per-frame estimates from clearly tilted views (in units of the long image side)
  const ests = ana.filter((a) => a.fEst && a.tiltDeg > 12).map((a) => a.fEst / Math.max(...a.size)).filter((r) => r > 0.5 && r < 1.4);
  const fRel = ests.length >= 3 ? median(ests) : VIDEO_DEFAULT_F_LONG, fSource = ests.length >= 3 ? 'self-calibrated' : 'assumed';
  let good = ana.map((a) => withFocal(a, fRel * Math.max(...a.size)));
  // 3) quality filter: wall protocol, sane camera, sharp; then pick diverse camera positions
  good = good.filter((a) => a.geom.protocol === 'wall' && a.tiltDeg < 40 && a.camera.C[2] > 200);
  if (good.length < 2) return { ok: false, stage: 'top', reason: 'heel-not-at-wall-or-bad-angle', framesUsed: good.length };
  const sh = median(good.map((a) => a.sharpness)); good = good.filter((a) => a.sharpness > 0.45 * sh);
  const lens = good.map((a) => a.obs.uMax), mL = median(lens); good = good.filter((a) => Math.abs(a.obs.uMax - mL) < 6); // outlier frames (foot moved, mis-segmented)
  const picked = []; const rest = good.slice().sort((a, b) => b.sharpness - a.sharpness);
  while (picked.length < maxViews && rest.length) { // farthest-point sampling on camera position
    let bi = 0, bd = -1; rest.forEach((a, i) => { const d = picked.length ? Math.min(...picked.map((p) => Math.hypot(p.camera.C[0] - a.camera.C[0], p.camera.C[1] - a.camera.C[1], p.camera.C[2] - a.camera.C[2]))) : a.sharpness; if (d > bd) { bd = d; bi = i; } });
    picked.push(rest.splice(bi, 1)[0]);
  }
  const views = picked.map(viewOf);
  let f = fitTop(views, { side: foot, heelWidth });
  // 4) side clip: every usable frame gives a dorsal profile; per-station median
  let sideUsed = 0, sideReason = null;
  if (sideFrames.length) {
    const profiles = [];
    sideFrames.forEach((img, k) => { prog('side', k, sideFrames.length); const f35 = fRel * Math.max(img.width, img.height) / Math.hypot(img.width, img.height) * 43.27; const r = scanSide(img, f, { paper, f35 }); if (r.ok) profiles.push(r.foot.d); else sideReason = r.reason; });
    if (profiles.length) {
      sideUsed = profiles.length; const d = f.d.map((_, i) => median(profiles.map((p) => p[i])));
      f = fitTop(views, { side: foot, heelWidth, dorsal: d }); f.d = d;
    }
  }
  if (archHeight) f = setMeasurement(f, 'archHeight', archHeight);
  f.source = sideUsed ? 'video-top+side' : 'video-top';
  f.estimated = { archHeight: !archHeight, dorsal: !sideUsed, heelWidth: !heelWidth };
  // spread of the per-frame length estimates = a cheap internal consistency check shown to the user
  const spread = { length: +(Math.max(...picked.map((a) => a.obs.uMax)) - Math.min(...picked.map((a) => a.obs.uMax))).toFixed(1) };
  return { ok: true, foot: f, measurements: measureFoot(f), framesAnalysed: topFrames.length, framesUsed: picked.length, sideFramesUsed: sideUsed, sideReason: sideUsed ? null : sideReason, focal: { rel: +fRel.toFixed(3), source: fSource }, spread };
}
