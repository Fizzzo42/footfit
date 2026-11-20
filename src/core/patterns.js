// 2D pattern generators (original designs). All return arrays of CCW polygons [[x,y],...] in a given rect.
// Holes cut through walls sideways get pointed (<=45 deg) tops so they print without supports.
import { rng, convexHull2 } from './math.js';

const rot = (p, a, cx, cy) => { const c = Math.cos(a), s = Math.sin(a); return p.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]); };
const ccw = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s < 0 ? p.slice().reverse() : p; };
export const diamond = (cx, cy, w, h) => [[cx, cy - h / 2], [cx + w / 2, cy], [cx, cy + h / 2], [cx - w / 2, cy]];
export const hexagon = (cx, cy, r, a0 = 0) => Array.from({ length: 6 }, (_, k) => [cx + r * Math.cos(a0 + k * Math.PI / 3), cy + r * Math.sin(a0 + k * Math.PI / 3)]);
// Make a hole printable when cut sideways through a vertical wall: clip its top under a 45-degree tent.
export function roofify(poly) {
  const h = convexHull2(poly); let minx = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [x, y] of h) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); }
  const cx = (minx + maxx) / 2, tent = (x) => maxy - Math.abs(x - cx);
  const pts = h.map(([x, y]) => [x, Math.min(y, tent(x))]); pts.push([cx, maxy]);
  return ccw(convexHull2(pts));
}

// Pattern functions: (rect {x0,x1,y0,y1}, scale, seed, density(x,y)->0..1) => polygons
export const PATTERNS = {
  solid: () => [],
  diamonds(r, s = 1, seed, dens = () => 0.5) {
    const out = [], dx = 9 * s, dy = 9 * s; let row = 0;
    for (let y = r.y0 + dy / 2; y < r.y1; y += dy * 0.5, row++) for (let x = r.x0 + (row % 2 ? dx / 2 : 0); x < r.x1; x += dx) {
      const k = 0.35 + 0.4 * dens(x, y); out.push(diamond(x, y, dx * k, dy * k * 1.15));
    }
    return out;
  },
  knit(r, s = 1, seed, dens = () => 0.5) { // staggered chevron slits, knit-like
    const out = [], dx = 5.2 * s, dy = 7 * s; let row = 0;
    for (let y = r.y0 + dy / 2; y < r.y1; y += dy, row++) for (let x = r.x0 + dx / 2; x < r.x1; x += dx) {
      const k = 0.55 + 0.35 * dens(x, y), sgn = (Math.round((x - r.x0) / dx) + row) % 2 ? 1 : -1;
      const w = 1.3 * s * k + 0.3, h = dy * 0.78 * k;
      out.push(roofify(rot(diamond(x, y, w * 1.6, h), sgn * 0.42, x, y)));
    }
    return out;
  },
  ribs(r, s = 1, seed, dens = () => 0.5) {
    const out = [], dx = 6.5 * s;
    for (let x = r.x0 + dx / 2; x < r.x1; x += dx) { const k = 0.4 + 0.35 * dens(x, (r.y0 + r.y1) / 2), w = dx * k;
      out.push([[x - w / 2, r.y0 - 2], [x + w / 2, r.y0 - 2], [x + w / 2, r.y1 - w / 2], [x, r.y1], [x - w / 2, r.y1 - w / 2]]); }
    return out;
  },
  dots(r, s = 1, seed, dens = () => 0.5) { // teardrop perforations
    const out = [], d = 7 * s; let row = 0;
    for (let y = r.y0 + d / 2; y < r.y1; y += d * 0.866, row++) for (let x = r.x0 + (row % 2 ? d / 2 : 0); x < r.x1; x += d) {
      const rr = d * (0.18 + 0.16 * dens(x, y)); const c = Array.from({ length: 12 }, (_, k) => [x + rr * Math.cos(k * Math.PI / 6), y + rr * Math.sin(k * Math.PI / 6)]);
      out.push(roofify(c));
    }
    return out;
  },
  voronoi(r, s = 1, seed = 1, dens = () => 0.5) {
    const R = rng(seed), sp = 11 * s, pts = [];
    for (let y = r.y0 - sp; y < r.y1 + sp; y += sp * 0.87) for (let x = r.x0 - sp; x < r.x1 + sp; x += sp) pts.push([x + (R() - 0.5) * sp * 0.8, y + (R() - 0.5) * sp * 0.7]);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i]; if (px < r.x0 || px > r.x1 || py < r.y0 || py > r.y1) continue;
      let cell = [[px - sp * 2, py - sp * 2], [px + sp * 2, py - sp * 2], [px + sp * 2, py + sp * 2], [px - sp * 2, py + sp * 2]];
      for (let j = 0; j < pts.length; j++) { if (i === j) continue; const [qx, qy] = pts[j]; if (Math.hypot(qx - px, qy - py) > sp * 2.6) continue;
        cell = clipHalf(cell, (px + qx) / 2, (py + qy) / 2, qx - px, qy - py); if (cell.length < 3) break; }
      if (cell.length < 3) continue;
      const strut = 1.6 + 1.6 * (1 - dens(px, py));
      const shrunk = shrink(cell, px, py, strut);
      if (shrunk) out.push(roofify(shrunk));
    }
    return out;
  },
  cage(r, s = 1, seed, dens = () => 0.5) { // large windows between diagonal straps
    const out = [], sp = 26 * s, band = 5.5 * s;
    for (let x = r.x0 - 2 * sp; x < r.x1 + sp; x += sp) {
      const win = [[x + band, r.y0 - 3], [x + sp, r.y0 - 3], [x + sp + (r.y1 - r.y0) * 0.55, r.y1], [x + band + (r.y1 - r.y0) * 0.55, r.y1]];
      out.push(roofify(win)); void dens;
    }
    return out;
  },
  scales(r, s = 1, seed, dens = () => 0.5) { // overlapping fish-scale arcs
    const out = [], d = 10 * s; let row = 0;
    for (let y = r.y0 + d * 0.4; y < r.y1; y += d * 0.55, row++) for (let x = r.x0 + (row % 2 ? d / 2 : 0); x < r.x1; x += d) {
      const k = 0.3 + 0.15 * dens(x, y), arc = [];
      for (let a = 0; a <= 8; a++) { const t = Math.PI + a / 8 * Math.PI; arc.push([x + d * 0.5 * Math.cos(t), y + d * 0.5 * Math.sin(t)]); }
      for (let a = 8; a >= 0; a--) { const t = Math.PI + a / 8 * Math.PI; arc.push([x + d * (0.5 - k) * Math.cos(t), y + d * 0.5 * Math.sin(t) * (1 - k * 1.4) + d * k * 0.2]); }
      out.push(roofify(arc));
    }
    return out;
  },
  waves(r, s = 1, seed, dens = () => 0.5) { // slanted wave slots (narrow, bridgeable)
    const out = [], dy = 6 * s;
    for (let y = r.y0 + dy / 2; y < r.y1; y += dy) for (let x = r.x0; x < r.x1; x += 14 * s) {
      const k = 0.3 + 0.25 * dens(x, y); out.push(roofify(rot([[x, y - 1], [x + 10 * s, y - 1], [x + 10 * s, y + dy * k], [x, y + dy * k]], -0.35, x + 5 * s, y)));
    }
    return out;
  },
};
function clipHalf(poly, mx, my, nx, ny) { // keep side where (p-m).n <= 0
  const out = []; const f = (p) => (p[0] - mx) * nx + (p[1] - my) * ny;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa <= 0) out.push(a); if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
  return out;
}
function shrink(cell, px, py, d) { // inset convex polygon by d
  let c = cell; const n = cell.length;
  for (let i = 0; i < n; i++) { const a = cell[i], b = cell[(i + 1) % n]; let ex = b[0] - a[0], ey = b[1] - a[1]; const l = Math.hypot(ex, ey); if (l < 1e-6) continue;
    // inward normal (toward seed)
    let nx = ey / l, ny = -ex / l; if ((px - a[0]) * nx + (py - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
    c = clipHalf(c, a[0] + nx * d / 2, a[1] + ny * d / 2, -nx, -ny); if (c.length < 3) return null; }
  let area = 0; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length]; area += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(area) > 8 ? c : null;
}

// Tread patterns (plan view, grooves). Return polygons of grooves.
export const TREADS = {
  none: () => [],
  flex(r, s = 1) { const out = []; for (let x = r.x0; x < r.x1; x += 9 * s) out.push([[x, r.y0], [x + 2.2, r.y0], [x + 2.2, r.y1], [x, r.y1]]); return out; },
  herringbone(r, s = 1) { const out = [], dx = 7 * s, w = 2.0;
    for (let x = r.x0 - 60; x < r.x1 + 60; x += dx) { const ym = (r.y0 + r.y1) / 2;
      out.push([[x, r.y0], [x + w, r.y0], [x + w + 18 * s, ym], [x + 18 * s, ym]]);
      out.push([[x + 18 * s, ym], [x + w + 18 * s, ym], [x + w, r.y1], [x, r.y1]]); }
    return out; },
  lugs(r, s = 1) { const out = [], sp = 14 * s; let row = 0;
    for (let y = r.y0; y < r.y1; y += sp * 0.8, row++) for (let x = r.x0 + (row % 2 ? sp / 2 : 0); x < r.x1; x += sp) {
      const g = 2.6; out.push([[x - sp / 2, y - g / 2], [x + sp / 2, y - g / 2], [x + sp / 2, y + g / 2], [x - sp / 2, y + g / 2]]);
      out.push(rot([[x - g / 2, y], [x + g / 2, y], [x + g / 2, y + sp * 0.8], [x - g / 2, y + sp * 0.8]], 0.5, x, y)); }
    return out; },
  waves(r, s = 1) { const out = [], dy = 8 * s; for (let y = r.y0; y < r.y1; y += dy) { const pts = [], pts2 = [];
      for (let x = r.x0; x <= r.x1; x += 4) { const yy = y + 3 * s * Math.sin(x / (9 * s)); pts.push([x, yy]); pts2.push([x, yy + 2]); }
      out.push([...pts, ...pts2.reverse()]); } return out; },
  hexstud(r, s = 1) { const out = [], sp = 9 * s; let row = 0; // grooves = hex lattice lines (thin hex rings)
    for (let y = r.y0; y < r.y1 + sp; y += sp * 0.866, row++) for (let x = r.x0 + (row % 2 ? sp / 2 : 0); x < r.x1 + sp; x += sp) {
      const o = hexagon(x, y, sp * 0.58, Math.PI / 6), i = hexagon(x, y, sp * 0.58 - 1.8, Math.PI / 6); out.push(o, i.reverse()); }
    return out; },
  pods(r, s = 1) { const out = [], w = 3; // large islands separated by grooves
    for (const xf of [0.22, 0.4, 0.58, 0.72, 0.86]) { const x = r.x0 + (r.x1 - r.x0) * xf; out.push([[x, r.y0], [x + w, r.y0], [x + w + 6, r.y1], [x + 6, r.y1]]); }
    const ym = (r.y0 + r.y1) / 2; out.push([[r.x0, ym - w / 2], [r.x1, ym - w / 2], [r.x1, ym + w / 2], [r.x0, ym + w / 2]]); return out; },
};
