// Live guided-scan analysis of ONE small preview frame (≈480 px long side). Runs in the short-lived quality
// worker (browser) or in Node tests. Pure: takes pixels, returns numbers; keeps nothing.
// Output: light / sharpness, the sheet outline (preview px), the camera pose relative to the foot (sector of the
// coverage ring), and whether the foot is on the sheet with the heel at the wall.
import { detectPaper, quadResidual } from './paper.js';
import { rectify, segmentFoot } from './segment.js';
import { cameraFromHomography } from './homography.js';
import { sectorOf } from './coverage.js';

export const LIVE_F_REL = 0.8; // assumed focal / long image side (iPhone 1x main camera, video crop)

function lightAndEdges(img) {
  const d = img.data, W = img.width, H = img.height; let light = 0, edges = 0, n = 0;
  for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) {
    const i = (y * W + x) * 4, v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, r = i + 4, b = i + W * 4;
    const vr = d[r] * 0.3 + d[r + 1] * 0.59 + d[r + 2] * 0.11, vb = d[b] * 0.3 + d[b + 1] * 0.59 + d[b + 2] * 0.11;
    light += v; edges += Math.abs(v - vr) + Math.abs(v - vb); n++;
  }
  return { light: light / n, edges: edges / n / 2 };
}
// Sharpness of the sheet border: per edge, the steepest 1-px luminance step relative to the full paper/floor step
// across ±6 px (sharp edge ≈ 0.5–1, blurred over n px ≈ 1/n). Minimum over the 4 edges, so motion blur in any
// direction counts. null if the sheet has too little contrast against the floor to judge.
function edgeSharpness(img, c) {
  const d = img.data, W = img.width, H = img.height, L = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return null; const i = (y * W + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
  const cx = c.reduce((s, p) => s + p[0], 0) / 4, cy = c.reduce((s, p) => s + p[1], 0) / 4; const per = [];
  for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4], ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy); let mx = -uy / l, my = ux / l;
    let s = 0, n = 0;
    for (let t = 0.12; t <= 0.88; t += 0.04) { const px = a[0] + ux * t, py = a[1] + uy * t; if ((cx - px) * mx + (cy - py) * my < 0) { mx = -mx; my = -my; }
      const fin = L(px + mx * 6, py + my * 6), fout = L(px - mx * 6, py - my * 6); if (fin === null || fout === null || fin - fout < 25) continue;
      let best = 0; for (let o = -5; o <= 5; o += 0.5) { const i1 = L(px + mx * (o + 0.5), py + my * (o + 0.5)), i0 = L(px + mx * (o - 0.5), py + my * (o - 0.5)); if (i1 !== null && i0 !== null) best = Math.max(best, i1 - i0); }
      s += Math.min(1, best / (fin - fout)); n++; }
    if (n >= 4) per.push(s / n); }
  return per.length >= 2 ? Math.min(...per) : null;
}

// opts: { paper:'A4', side:'R', fRel, prevCorners } -> result object (numbers + small arrays only)
export function analyzeLive(img, { paper = 'A4', side = 'R', fRel = LIVE_F_REL, prevCorners = null, mode = 'top' } = {}) {
  const W = img.width, H = img.height, { light, edges } = lightAndEdges(img);
  const out = { w: W, h: H, light: Math.round(light), edges: +edges.toFixed(2), paper: null, pose: null, foot: null };
  let P = null; try { P = detectPaper(img, mode === 'side' ? { paper, f: fRel * Math.max(W, H) } : { paper }); } catch { P = { ok: false, reason: 'no-paper' }; }
  if (!P.ok) { out.paper = { ok: false, reason: P.reason }; return out; }
  const corners = P.corners.map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]);
  const diag = Math.hypot(W, H);
  let motion = null; if (prevCorners && prevCorners.length === 4) { // mean corner shift (any corner order)
    let s = 0; for (const p of corners) { let m = Infinity; for (const q of prevCorners) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])); s += m; } motion = +(s / 4 / diag).toFixed(4); }
  const area = (() => { let s = 0; for (let i = 0; i < 4; i++) { const a = corners[i], b = corners[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2 / (W * H); })();
  // rectangle consistency (any plausible focal): a leg hiding an edge gives a wrong outline -> unreliable pose
  let rect = 0; try { rect = quadResidual(P.corners, W, H, paper, null); } catch { rect = 1; }
  out.paper = { ok: true, corners, area: +area.toFixed(3), rect: +rect.toExponential(2), sharp: (() => { const v = edgeSharpness(img, P.corners); return v === null ? null : +v.toFixed(3); })(), motion };
  if (mode === 'side') return out; // side profile: the sheet stands upright; framing + sharpness are enough live
  const cam = cameraFromHomography(P.H, W, H, fRel * Math.max(W, H), true), C = cam.C;
  // foot on the sheet (coarse 1 px/mm segmentation of the rectified sheet)
  let geom = null;
  try {
    const rect = rectify(img, P, 1), seg = segmentFoot(rect, { borderMm: 3 }), { mask, width: RW, height: RH } = seg; let n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, sy = 0;
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) if (mask[y * RW + x]) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); sy += y + 0.5; }
    const [Lp, Sp] = P.size;
    if (n > 0.12 * Lp * Sp * 0.25 && x1 - x0 > 120) {
      let dir, heelX, wall = true; if (x0 < 14 && x0 <= Lp - x1) { dir = 1; heelX = 0; } else if (Lp - x1 < 14) { dir = -1; heelX = Lp; } else { wall = false; dir = x0 < Lp - x1 ? 1 : -1; heelX = dir > 0 ? x0 : x1; }
      const toeGap = dir > 0 ? Lp - x1 : x0; // mm between toes and the far edge
      const ysgn = (side === 'R' ? 1 : -1) * dir, yc = sy / n;
      geom = { dir, heelX, ysgn, yc, len: x1 - x0 };
      out.foot = { ok: true, wall, toeGap: +toeGap.toFixed(1), sideGap: +Math.min(y0, Sp - y1).toFixed(1), len: Math.round(x1 - x0) };
    } else out.foot = { ok: false };
  } catch { out.foot = { ok: false }; }
  // camera position in the foot frame: u along heel->toe from the heel line, v lateral (+ = outer side)
  const [Lp, Sp] = P.size; const g = geom || { dir: 1, heelX: 0, ysgn: side === 'R' ? 1 : -1, yc: Sp / 2, len: 0.85 * Lp };
  const u = g.dir * (C[0] - g.heelX), v = g.ysgn * (C[1] - g.yc), uc = g.len / 2;
  const horiz = Math.hypot(u - uc, v), tilt = Math.atan2(horiz, C[2]) * 180 / Math.PI, az = Math.atan2(v, u - uc) * 180 / Math.PI;
  out.pose = { height: Math.round(C[2]), tilt: +tilt.toFixed(1), az: +az.toFixed(1), sector: sectorOf(tilt, az), known: !!geom };
  return out;
}
