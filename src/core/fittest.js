// PLA fit-check part: inner footprint of the personalised last + low heel/toe walls + ball line, arch pad and
// length ticks. Checks length, width and arch placement only (rigid PLA says nothing about comfort).
import { wasm } from './geometry.js';
import { makeLast, lastStations } from './last.js';
import { measureFoot } from './foot.js';
import { clamp, interpArr } from './math.js';
import { hexagon } from './patterns.js';

const SEG = { // tiny segment font (units of 1 = glyph height 1)
  L: [[0, 0, 0, 1], [0, 0, 0.6, 0]], R: [[0, 0, 0, 1], [0, 1, 0.5, 1], [0.5, 1, 0.62, 0.85], [0.62, 0.85, 0.62, 0.65], [0.62, 0.65, 0.5, 0.5], [0.5, 0.5, 0, 0.5], [0.25, 0.5, 0.65, 0]],
};
function glyph(ch, x, y, h, w = 0.12) {
  const out = [];
  for (const [ax, ay, bx, by] of SEG[ch] || []) {
    const X1 = x + ax * h, Y1 = y + ay * h, X2 = x + bx * h, Y2 = y + by * h, dx = X2 - X1, dy = Y2 - Y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w * h / 2, ny = dx / l * w * h / 2;
    const ex = dx / l * w * h / 2, ey = dy / l * w * h / 2;
    out.push([[X1 - ex + nx, Y1 - ey + ny], [X1 - ex - nx, Y1 - ey - ny], [X2 + ex - nx, Y2 + ey - ny], [X2 + ex + nx, Y2 + ey + ny]]);
  }
  return out;
}

export function buildFitTest(foot, design = {}, adjust = {}) {
  const { CrossSection } = wasm();
  const last = makeLast(foot, { toeRoom: design.toeRoom ?? 10, fit: design.fit || 'regular', printableRoof: false, archSupport: design.archSupport ?? 0.85, adjust });
  const xs = lastStations(last, 110), LL = last.xMax, L = foot.length, m = measureFoot(foot);
  const tab = xs.map((x) => { const p = last.section(x); let zmin = Infinity; for (const q of p) zmin = Math.min(zmin, q[1]); let y0 = Infinity, y1 = -Infinity; for (const q of p) if (q[1] <= zmin + 24) { y0 = Math.min(y0, q[0]); y1 = Math.max(y1, q[0]); }
    const M = p.length, bot = []; for (let k = M / 2; k <= M; k++) bot.push(p[k % M]); bot.sort((a, b) => a[0] - b[0]); return { y0, y1, zmin, botY: bot.map((q) => q[0]), botZ: bot.map((q) => q[1]) }; });
  const footprint = [...xs.map((x, i) => [x, tab[i].y0]), ...xs.map((x, i) => [x, tab[i].y1]).reverse()];
  const inner = new CrossSection([footprint], 'Positive');
  const T = 1.2, WALL = 1.6, WH = 9;
  const outer = inner.offset(WALL, 'Round', 2, 72);
  let plate = outer.extrude(T);
  // lightening windows (keep a 10 mm border, the ball band and the arch area solid)
  const win = []; let row = 0;
  for (let y = -60; y < 60; y += 17 * 0.866, row++) for (let x = 0; x < LL; x += 17) { const xx = x + (row % 2 ? 8.5 : 0); if (xx > 0.2 * LL && xx < 0.66 * LL && y < 10) continue; /* solid under the arch pad (no overhang) */ if (Math.abs(xx - 0.7 * L) < 16) continue; if (xx > L - 22) continue; win.push(hexagon(xx, y, 6.2)); }
  const windows = new CrossSection(win, 'Positive').intersect(inner.offset(-10, 'Round'));
  plate = plate.subtract(windows.extrude(T + 2).translate([0, 0, -1]));
  // walls at heel and toe
  const ring = outer.subtract(inner);
  const box = (x0, x1) => new CrossSection([[[x0, -200], [x1, -200], [x1, 200], [x0, 200]]]);
  const walls = ring.intersect(box(-20, 0.2 * LL).add(box(0.84 * LL, LL + 20))).extrude(WH);
  // ball line: oblique ridge from 1st MTP (medial) to 5th MTP (lateral), as raised 0.8 mm bar + side tabs
  const iOf = (x) => { let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++; return i; };
  const at = (x, k) => interpArr(xs, tab.map((t) => t[k]), x);
  const bm = (m.ballPos || 0.72) * L, bl = bm - 0.085 * L;
  const ym = at(bm, 'y0'), yl = at(bl, 'y1');
  const bar = (x1, y1, x2, y2, w) => { const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), nx = -dy / l * w / 2, ny = dx / l * w / 2; return [[x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x2 - nx, y2 - ny], [x2 + nx, y2 + ny]]; };
  const marks = [bar(bm, ym + 2, bl, yl - 2, 2.2)];
  // length ticks in the toe area: every 5 mm, long tick at foot length L
  for (let x = Math.floor((L - 15) / 5) * 5; x <= LL - 2; x += 5) { const c = (at(x, 'y0') + at(x, 'y1')) / 2, half = Math.abs(x - L) < 0.1 ? 14 : 5; marks.push(bar(x, c - half, x, c + half, Math.abs(x - L) < 0.1 ? 1.6 : 1.0)); }
  marks.push(bar(L, at(L, 'y0') + 1, L, at(L, 'y1') - 1, 1.2));
  // letter L/R at the heel
  for (const g of glyph(foot.side === 'R' ? 'R' : 'L', 0.09 * LL, -7, 14)) marks.push(g);
  let part = plate.add(walls).add(new CrossSection(marks, 'Positive').intersect(inner.offset(-1)).extrude(0.8).translate([0, 0, T]));
  // side tabs at the ball positions (stick out 6 mm, 6 mm high) so you can see the ball line from the side
  const tabs = new CrossSection([bar(bm, ym - 7, bm, ym + 0.5, 3), bar(bl, yl - 0.5, bl, yl + 7, 3)], 'Positive').extrude(6);
  part = part.add(tabs);
  // arch pad = real footbed contour in the medial arch region
  const archCS = new CrossSection([[...Array.from({ length: 30 }, (_, i) => { const x = 0.22 * L + i / 29 * 0.42 * L; return [x, at(x, 'y0') + 1]; }), ...Array.from({ length: 30 }, (_, i) => { const x = 0.64 * L - i / 29 * 0.42 * L; return [x, at(x, 'y0') * 0.15]; })]], 'Positive').intersect(inner.offset(-1));
  const fbZ = (x, y) => { const i = iOf(x); const z = interpArr(tab[i].botY, tab[i].botZ, y) - tab[i].zmin; return z; };
  const pad = archCS.extrude(1).refineToLength(2).warp((v) => { const z = clamp(fbZ(clamp(v[0], xs[0], LL), v[1]), 0, 30); v[2] = v[2] > 0.5 ? T + Math.max(0.4, z) : T - 0.2; });
  part = part.add(pad);
  return { part, last, info: { length: LL, footLength: L, ballMedialX: bm, ballLateralX: bl, wallHeight: WH } };
}
