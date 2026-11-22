// Shoe generator: personalised last + zone-structured sole + type-specific upper, as one watertight solid.
import { wasm, loft, loftGrid, sectionsToGrid, gridNormals, hull, unionAll, meshOf, mirrorY, bbox } from './geometry.js';
import { makeLast, lastStations, offsetSection } from './last.js';
import { SHOE_TYPES } from './types.js';
import { PATTERNS, TREADS, hexagon, diamond } from './patterns.js';
import { smoothstep, clamp, interpArr, polyNormals, lerp } from './math.js';

export const CUSHION = { soft: { wMin: 0.9, wMax: 1.5, sp: 7.5 }, medium: { wMin: 1.0, wMax: 1.9, sp: 7.0 }, firm: { wMin: 1.3, wMax: 2.4, sp: 6.5 } };
const SKIN = { outsole: 1.6, mid: 0.9, fbCells: 2.4, top: 1.2 };

export function resolveDesign(d = {}) {
  const type = SHOE_TYPES[d.type] ? d.type : 'sneaker';
  return { lattice: 'hex', patternScale: 1, seed: 1, archSupport: 0.85, roofPattern: true, ...SHOE_TYPES[type].defaults, ...d, type };
}

export function buildShoe(foot, design = {}, adjust = {}, { withModifiers = false, log = () => {} } = {}) {
  const w = wasm(); const { Manifold, CrossSection } = w;
  const D = resolveDesign(design), T = SHOE_TYPES[D.type];
  const last = makeLast(foot, { toeRoom: D.toeRoom, fit: D.fit, printableRoof: D.roof === 'ridge', archSupport: D.archSupport, adjust });
  const LL = last.xMax, L = foot.length;
  const xs = lastStations(last, 110);
  const loc = xs.map((x) => last.section(x));
  const t0 = Date.now(); const tick = (s) => log(`${s} ${Date.now() - t0}ms`);

  // ---- stack heights ----
  const blockHeel = D.heel === 'block';
  const drop = D.heelDrop + (blockHeel ? 4 : 0);
  const thick = (x) => D.soleThickness + drop * (1 - (blockHeel ? smoothstep(0.3 * LL, 0.4 * LL, x) : smoothstep(0.26 * LL, 0.66 * LL, x)));
  const rocker = D.silhouette === 'rocker';
  const toeSpring = D.toeSpring + (rocker ? 6 : 0);
  const bevel = D.heel === 'rounded' ? 5 : rocker ? 8 : 0;
  const zb = (x) => toeSpring * Math.pow(smoothstep(0.68 * LL, LL + 8, x), 2) + bevel * Math.pow(clamp((0.13 * LL - x) / (0.13 * LL + 8), 0, 1), 2);
  const s = (x) => zb(x) + thick(x);

  // ---- per-station tables of the local last ----
  const M = loc[0].length;
  const tab = loc.map((p) => {
    let zmin = Infinity, zmax = -Infinity; for (const q of p) { zmin = Math.min(zmin, q[1]); zmax = Math.max(zmax, q[1]); }
    let y0 = Infinity, y1 = -Infinity; for (const q of p) if (q[1] <= zmin + 24) { y0 = Math.min(y0, q[0]); y1 = Math.max(y1, q[0]); }
    const bot = []; for (let k = M / 2; k <= M; k++) bot.push(p[k % M]); bot.sort((a, b) => a[0] - b[0]);
    let fbMax = -Infinity; for (const q of bot) fbMax = Math.max(fbMax, q[1]);
    return { zmin, zmax, y0, y1, botY: bot.map((q) => q[0]), botZ: bot.map((q) => q[1]), fbMax };
  });
  const at = (x, key) => interpArr(xs, tab.map((t) => t[key]), x);
  const iOf = (x) => { let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++; return i; };
  const footbedZ = (x, y) => { // footbed surface (cavity floor) in shoe coordinates
    const i = iOf(x), u = clamp((x - xs[i]) / (xs[i + 1] - xs[i] || 1), 0, 1);
    const a = interpArr(tab[i].botY, tab[i].botZ, y), b = interpArr(tab[i + 1].botY, tab[i + 1].botZ, y);
    return s(x) + lerp(a, b, u);
  };
  // Lowest footbed height in a neighbourhood: keeps internal cells clear of the curved cavity edges.
  const footbedSafe = (x, y, r = 6) => { if (!r) { const i = iOf(x); return s(x) + Math.min(interpArr(tab[i].botY, tab[i].botZ, y), tab[i].fbMax); }
    let m = Infinity; for (const dx of [-r, 0, r]) for (const dy of [-r, -r / 2, 0, r / 2, r]) { const xx = clamp(x + dx, xs[0], LL); m = Math.min(m, footbedZ(xx, y + dy)); } return m; };
  const shiftSecs = (secs, xx) => secs.map((p, i) => p.map(([y, z]) => [y, z + s(xx[i])]));

  // ---- leg (boots) ----
  let legInfo = null;
  if (T.shaft) {
    const A = Math.max(...foot.d); let xe = 0; for (let i = 0; i < foot.ts.length; i++) if (foot.d[i] >= 0.97 * A) xe = foot.ts[i] * L;
    const ap = clamp(xe * 0.98, 0.22 * L, 0.32 * L), ml = Math.max(...foot.yL.map((v, i) => (foot.ts[i] < 0.3 ? v - foot.yM[i] : 0))) * 1.04;
    legInfo = { cx: ap / 2 + 0.5, ap, ml, z0: s(0) + 0.55 * A, z1: s(0) + T.shaft + 30 };
  }
  const ellipse = (cx, cy, a, b, n = 64) => Array.from({ length: n }, (_, k) => [cx + a * Math.cos(2 * Math.PI * k / n), cy + b * Math.sin(2 * Math.PI * k / n)]);
  const legSolid = (grow, ease = 3) => {
    const g = legInfo, h = g.z1 - g.z0, k = T.calf || 1.04;
    return new CrossSection([ellipse(g.cx, 0, g.ap / 2 + ease + grow, g.ml / 2 + ease + grow)]).extrude(h, 8, 0, [k, k]).translate([0, 0, g.z0]);
  };

  // ---- inner cavity (last) ----
  let lastM = loft(xs, shiftSecs(loc, xs));
  if (legInfo) lastM = lastM.add(legSolid(0));
  tick('last');

  // ---- upper outer skin with zone wall thickness ----
  const counterEnd = 0.27 * LL, toeStart = D.toeCap === 'cap' ? 0.78 * LL : 0.88 * LL;
  const wallAt = (x, y, z, zmin) => {
    let wv = D.wall;
    const counter = (1 - smoothstep(counterEnd - 12, counterEnd + 6, x)) * (1 - smoothstep(zmin + 48, zmin + 62, z));
    wv = lerp(wv, Math.max(wv, 3.0), counter);
    if (D.toeCap !== 'open') {
      const bump = smoothstep(0.84 * LL, 0.93 * LL, x) * (1 - smoothstep(zmin + 12, zmin + 20, z));
      const cap = D.toeCap === 'cap' ? smoothstep(0.74 * LL, 0.8 * LL, x) : 0;
      wv = lerp(wv, Math.max(wv, D.toeCap === 'none' ? wv : 2.8), Math.max(bump, cap * 0.7));
    }
    return wv;
  };
  const lastGrid = sectionsToGrid(xs, shiftSecs(loc, xs));
  const lastNormals = gridNormals(lastGrid);
  const offsetStations = (wfun) => { const N = lastGrid.length; const g = lastGrid.map((ring, i) => {
    const ds = ring.map((p) => wfun(xs[i], p[1], p[2] - s(xs[i]), tab[i].zmin));
    if (i < 3 || i > N - 4) { const mx = Math.max(...ds); ds.fill(mx); } // uniform offset near the closed ends
    return ring.map((p, k) => { const n = lastNormals[i][k], d = ds[k]; return [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d]; });
  });
    // closed ends as convex hulls (the heel back and toe tip are convex): no folds, no self-intersection
    const E = 6; return loftGrid(g.slice(2, N - 2)).add(hull(g.slice(0, E).flat())).add(hull(g.slice(N - E).flat())); };
  let outerM = offsetStations(wallAt);
  if (legInfo) outerM = outerM.add(legSolid(D.wall + 0.6));
  tick('outer');

  // ---- sole: plan outline ----
  const flare = (x, side) => {
    const f = x / LL; let v = D.wall + 1.4;
    if (D.silhouette === 'sleek') v = D.wall + 0.6;
    if (D.silhouette === 'wide') v += 4 * smoothstep(0.45, 0.75, f) * (1 - smoothstep(0.92, 1.02, f));
    if (D.silhouette === 'chunky') v += 3;
    if (D.silhouette === 'rocker') v += 1.5;
    if (D.silhouette === 'flared' || D.heel === 'flared') v += 5 * (1 - smoothstep(0.12, 0.32, f));
    if (D.toeCap === 'open') v += 2 * smoothstep(0.85, 1, f);
    if (side < 0 && D.silhouette !== 'sleek') v += 1.0 * Math.exp(-Math.pow((f - 0.42) / 0.12, 2)); // medial arch flare = stability
    return v;
  };
  const fpLat = xs.map((x, i) => [x, tab[i].y1]), fpMed = xs.map((x, i) => [x, tab[i].y0]);
  const footprint = [...fpMed, ...fpLat.slice().reverse()]; // CCW: medial (−y) forward, lateral back
  const fpN = polyNormals(footprint);
  const fpCS0 = new CrossSection([footprint], 'Positive');
  const baseFlare = D.silhouette === 'sleek' ? D.wall + 0.6 : D.wall + 1.4;
  const solePoly = footprint.map((p, k) => { const d = flare(p[0], p[1] < 0 ? -1 : 1); return [p[0] + fpN[k][0] * d, p[1] + fpN[k][1] * d]; });
  let soleCS = fpCS0.offset(baseFlare, 'Round', 2, 72).add(new CrossSection([solePoly], 'Positive')).offset(2, 'Round').offset(-2, 'Round');
  if (D.soleSmooth) soleCS = soleCS.offset(D.soleSmooth, 'Round', 2, 72).offset(-D.soleSmooth, 'Round', 2, 72); // closing: fills toe notches for a clean outline
  const fpCS = fpCS0;
  const cupH = T.upper === 'straps' ? 4 : 5;
  const soleTopAt = (x, y) => { const i = iOf(x), t = tab[i], wv = t.y1 - t.y0; const yc = clamp(y, t.y0 + 0.22 * wv, t.y1 - 0.22 * wv); return s(x) + interpArr(t.botY, t.botZ, yc) + cupH + 2; };
  const soleTop = (x) => s(x) + at(x, 'fbMax') + cupH;
  let sole = soleCS.extrude(1).refineToLength(3).warp((v) => { const x = clamp(v[0], xs[0], LL); const lo = zb(x), hi = Math.max(lo + 3, soleTopAt(x, v[1])); v[2] = lo + v[2] * (hi - lo); });
  tick('sole');

  // ---- midsole lattice: variable density cells ----
  const C = CUSHION[D.cushioning] || CUSHION.medium;
  const PR = D.premium ? { gyroid: true, gyroidZones: [[-0.05, 0.3], [0.6, 0.88]], windows: true, strata: true, counterRibs: true, rand: true, gyroidPeriod: 9, gyroidEdge: 1.1, ...D.premium } : null;
  const edgeW = 3.2;
  const insetSole = soleCS.offset(-edgeW, 'Round');
  const density = (x, y) => { // 0 soft .. 1 firm
    const f = x / LL; let r = 0.55;
    r = lerp(r, 0.2, 1 - smoothstep(0.16, 0.3, f));            // heel strike: soft
    r = lerp(r, 0.25, Math.exp(-Math.pow((f - 0.72) / 0.08, 2))); // ball: soft
    if (y < 0) r = lerp(r, 0.95, Math.exp(-Math.pow((f - 0.42) / 0.13, 2)) * smoothstep(-5, -25, y)); // medial arch: firm
    r = lerp(r, 0.7, smoothstep(0.88, 0.98, f));                // toe-off
    return clamp(r, 0, 1);
  };
  const fbLayer = SKIN.top + SKIN.fbCells + SKIN.mid;
  const cellLo = (x) => zb(x) + SKIN.outsole;
  const cellHi = (x, y) => footbedSafe(x, y, 7) - fbLayer;
  const bb = soleCS.bounds();
  const holes = [];
  if (D.lattice !== 'solid') {
    const sp = C.sp; let row = 0;
    for (let y = bb.min[1]; y <= bb.max[1]; y += sp * 0.866, row++) for (let x = bb.min[0] + (row % 2 ? sp / 2 : 0); x <= bb.max[0]; x += sp) {
      if (cellHi(x, y) - cellLo(x) < 2.6) continue;
      if (PR && PR.gyroid && PR.gyroidZones.some(([a, b]) => x > a * LL - 4 && x < b * LL + 4)) continue;
      const wall = lerp(C.wMin, C.wMax, density(x, y));
      if (D.lattice === 'diamond') { const k = sp - wall * 1.42; holes.push(diamond(x, y, k, k)); }
      else holes.push(hexagon(x, y, (sp / 2 - wall / 2) / Math.cos(Math.PI / 6), Math.PI / 6 * 0));
    }
  }
  let cells = null;
  if (holes.length) {
    const cs = new CrossSection(holes, 'Positive').intersect(insetSole);
    cells = cs.extrude(1).warp((v) => { const lo = cellLo(v[0]), hi = Math.max(lo + 0.8, cellHi(v[0], v[1])); v[2] = lo + v[2] * (hi - lo); });
  }
  // footbed fine lattice (soft top layer under a smooth skin)
  const fbHoles = []; { const sp = 3.8; let row = 0;
    for (let y = bb.min[1]; y <= bb.max[1]; y += sp * 0.866, row++) for (let x = bb.min[0] + (row % 2 ? sp / 2 : 0); x <= bb.max[0]; x += sp) fbHoles.push(hexagon(x, y, (sp / 2 - 0.45) / Math.cos(Math.PI / 6))); }
  const fbCells = new CrossSection(fbHoles, 'Positive').intersect(fpCS.offset(-9, 'Round')).extrude(1).warp((v) => { const top = footbedSafe(v[0], v[1], 4) - SKIN.top; v[2] = top - SKIN.fbCells + v[2] * SKIN.fbCells; });
  // ---- premium: variable-density gyroid pods in heel + forefoot, visible through support-free side windows ----
  let gyroidVoid = null, windowCut = null;
  if (PR && PR.gyroid) {
    const k = 2 * Math.PI / PR.gyroidPeriod, voids = [], cutsW = [];
    const hiMin = (x) => Math.min(cellHi(x, 0), cellHi(x, at(x, 'y0') + 6), cellHi(x, at(x, 'y1') - 6));
    for (const [a, b] of PR.gyroidZones) {
      const xa = Math.max(a * LL, bb.min[0]), xb = Math.min(b * LL, bb.max[0]);
      const zoneCS = insetSole.intersect(new CrossSection([[[xa, -200], [xb, -200], [xb, 200], [xa, 200]]]));
      if (zoneCS.isEmpty()) continue;
      const region = zoneCS.extrude(1).refineToLength(2.5).warp((v) => { const lo = cellLo(v[0]) + 0.7, hi = Math.max(lo + 0.8, cellHi(v[0], v[1]) - 0.3); v[2] = lo + v[2] * (hi - lo); }); // kept clear of the curved outsole/footbed skins
      const rb = region.boundingBox();
      // sheet thickness follows the density map: soft heel strike / ball, firmer medial arch edge and toe-off
      const lvl = (x, y) => lerp(PR.lvlLo ?? 0.6, PR.lvlHi ?? 1.0, density(x, y));
      const g = w.Manifold.levelSet((q) => { const X = q[0] * k, Y = q[1] * k, Z = q[2] * k; return Math.abs(Math.sin(X) * Math.cos(Y) + Math.sin(Y) * Math.cos(Z) + Math.sin(Z) * Math.cos(X)) - lvl(q[0], q[1]); },
        { min: [rb.min[0] - 1, rb.min[1] - 1, rb.min[2] - 1], max: [rb.max[0] + 1, rb.max[1] + 1, rb.max[2] + 1] }, PR.gyroidEdge);
      voids.push(g.intersect(region));
      if (PR.windows) { // pointed (45 deg) windows in the midsole side wall: no bridges, no supports
        const step = 15, half = 6.5;
        for (let x = xa + 12.5; x < xb - 7; x += step) {
          const lo = cellLo(x) + 0.8, hi = hiMin(x) - 0.8; if (hi - lo < 5.5) continue;
          const zc = (lo + hi) / 2, hz = (hi - lo) / 2, hw = Math.min(half, hz);
          cutsW.push(new CrossSection([[[x - hw, zc], [x, zc - hz], [x + hw, zc], [x, zc + hz]]]).extrude(400).rotate([90, 0, 0]).translate([0, 200, 0]));
        }
      }
    }
    if (voids.length) gyroidVoid = w.Manifold.union(voids);
    if (cutsW.length) { const skin = soleCS.subtract(insetSole.offset(-0.6, 'Round')).extrude(400).translate([0, 0, -100]); windowCut = w.Manifold.union(cutsW).intersect(skin); }
    tick('gyroid');
  }
  if (PR && PR.welt) { // dress-shoe sidewall: a fine welt line under the rim + an outsole split line near the ground (straight, no waves)
    const xa = bb.min[0] + 2, xb = bb.max[0] - 2, bands = [];
    for (const zAt of [(z0, z1) => z1 - 3.2, (z0) => z0 + 3.0]) {
      const lo = [], hi = [];
      for (let x = xa; x <= xb; x += 3) { const xc = clamp(x, xs[0], LL), zc = zAt(zb(xc), soleTop(xc) - 1.5); lo.push([x, zc - 0.5]); hi.push([x, zc + 0.5]); }
      bands.push([...lo, ...hi.reverse()]);
    }
    const sk = soleCS.offset(3, 'Round').subtract(soleCS.offset(-0.7, 'Round')).extrude(400).translate([0, 0, -100]);
    const st = new CrossSection(bands, 'Positive').extrude(400).rotate([90, 0, 0]).translate([0, 200, 0]).intersect(sk);
    windowCut = windowCut ? windowCut.add(st) : st;
  }
  if (PR && PR.strata) { // sculpted midsole sidewall: two flowing grooves ("strata") rising towards the heel
    const xa = bb.min[0] + 3, xb = bb.max[0] - 3, bands = [];
    for (const [f0, amp, ph] of [[0.3, 0.12, 0], [0.62, 0.1, 1.3]]) {
      const lo = [], hi = [];
      for (let x = xa; x <= xb; x += 3) { const z0 = zb(clamp(x, xs[0], LL)), z1 = soleTop(clamp(x, xs[0], LL)) - 1.5, zc = z0 + (z1 - z0) * (f0 + amp * Math.sin(2.2 * Math.PI * x / LL + ph)); lo.push([x, zc - 1.0]); hi.push([x, zc + 1.0]); }
      bands.push([...lo, ...hi.reverse()]);
    }
    const sk = soleCS.offset(3, 'Round').subtract(soleCS.offset(-1.1, 'Round')).extrude(400).translate([0, 0, -100]);
    const st = new CrossSection(bands, 'Positive').extrude(400).rotate([90, 0, 0]).translate([0, 200, 0]).intersect(sk);
    windowCut = windowCut ? windowCut.add(st) : st;
  }
  tick('lattice');

  // ---- tread grooves ----
  let tread = null;
  if (D.tread && D.tread !== 'none' && TREADS[D.tread]) {
    const g = TREADS[D.tread]({ x0: bb.min[0], x1: bb.max[0], y0: bb.min[1], y1: bb.max[1] }, D.patternScale);
    if (g.length) {
      const depth = 1.2;
      tread = new CrossSection(g, 'Positive').intersect(soleCS.offset(-4, 'Round')).extrude(depth + 1).translate([0, 0, -1]).warp((v) => { v[2] += zb(clamp(v[0], xs[0], LL)); });
    }
  }

  // ---- cutters for the opening (closed types) ----
  const BIG = 160;
  const collarCutter = (dz = 0) => {
    const P = T.collar; const parts = [];
    for (let i = 0; i < P.length - 1; i++) {
      const [fa, za] = P[i], [fb, zbb] = P[i + 1], xa = fa * LL, xb = fb * LL;
      const ha = s(clamp(xa, xs[0], LL)) + za + dz, hb = s(clamp(xb, xs[0], LL)) + zbb + dz;
      parts.push(hull([[xa, -BIG, ha], [xa, BIG, ha], [xa, -BIG, 700], [xa, BIG, 700], [xb, -BIG, hb], [xb, BIG, hb], [xb, -BIG, 700], [xb, BIG, 700]]));
    }
    return unionAll(parts);
  };
  const slitPoly = (grow = 0) => {
    const x0 = legInfo ? legInfo.ap - 22 : T.slit[0] * LL, x1 = T.slit[1] * LL;
    return [[x0 - grow, -11 - grow], [x1 + grow, -2.5 - grow], [x1 + grow + 1.2, 0], [x1 + grow, 2.5 + grow], [x0 - grow, 11 + grow]];
  };
  const throatPoly = (grow = 0) => { const [a, b] = T.throat; const x0 = a * LL, x1 = b * LL, c0 = (at(x0, 'y0') + at(x0, 'y1')) / 2, c1 = (at(x1, 'y0') + at(x1, 'y1')) / 2, h0 = 0.24 * (at(x0, 'y1') - at(x0, 'y0')), h1 = 7;
    return [[x0 - 30 - grow, c0 - h0 - grow], [x1 + grow, c1 - h1 - grow], [x1 + 6 + grow, c1], [x1 + grow, c1 + h1 + grow], [x0 - 30 - grow, c0 + h0 + grow]]; };
  const throatCutter = (grow = 0) => new CrossSection([throatPoly(grow)]).extrude(700).translate([0, 0, s(0.4 * LL) + at(0.45 * LL, 'fbMax') + 24]);
  const slitCutter = (grow = 0) => new CrossSection([slitPoly(grow)]).extrude(700).translate([0, 0, s(0) + at(0.5 * LL, 'fbMax') + 22]);

  let shoe; const dbg = { sole, outerM, lastM, cells, fbCells, tread };
  if (T.upper === 'closed') {
    const cut = collarCutter(0);
    shoe = sole.add(outerM);
    if (PR && PR.counterRibs) { // sculpted external heel counter: raised diagonal ribs wrapping the heel
      const ribSkin = offsetStations((x, y, z, zmin) => wallAt(x, y, z, zmin) + 1.3);
      const ribs = []; for (let j = -3; j <= 4; j++) { const x0 = 0.08 * LL + j * 8; ribs.push([[x0 - 1.4, -20], [x0 + 1.4, -20], [x0 + 46.4, 120], [x0 + 43.6, 120]]); }
      const band = new CrossSection(ribs, 'Positive').extrude(400).rotate([90, 0, 0]).translate([0, 200, 0]);
      const zone = new CrossSection([[[-40, -200], [0.3 * LL, -200], [0.3 * LL, 200], [-40, 200]]]).extrude(1).refineToLength(3).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? s(x) + at(x, 'fbMax') + cupH + 34 : soleTop(x) - 1; });
      shoe = shoe.add(ribSkin.intersect(band).intersect(zone));
      // smooth counter cup around the heel base
      const cup = new CrossSection([[[-40, -200], [0.24 * LL, -200], [0.24 * LL, 200], [-40, 200]]]).extrude(1).refineToLength(3).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? soleTop(x) + 9 : soleTop(x) - 1; });
      shoe = shoe.add(offsetStations((x, y, z, zmin) => wallAt(x, y, z, zmin) + 0.9).intersect(cup));
    }
    if (PR && PR.rand) { // toe rand / mudguard: a raised band along the sole line around the forefoot
      const rand = new CrossSection([[[0.56 * LL, -200], [LL + 30, -200], [LL + 30, 200], [0.56 * LL, 200]]]).extrude(1).refineToLength(3).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? soleTop(x) + 4.5 + 3 * smoothstep(0.85 * LL, LL, x) : soleTop(x) - 1; });
      shoe = shoe.add(offsetStations((x, y, z, zmin) => wallAt(x, y, z, zmin) + 0.8).intersect(rand));
    }
    const rimW = D.wall + (D.collar === 'padded' ? 1.6 : 0.7), rimH = D.collar === 'padded' ? 9 : 6;
    const thickM = offsetStations(() => rimW);
    let rim = thickM.intersect(collarCutter(-rimH).subtract(cut));
    let slit = null;
    if (T.slit) {
      slit = slitCutter(0);
      rim = rim.add(thickM.intersect(slitCutter(5).subtract(slit)));
    }
    if (T.throat) {
      const th = throatCutter(0);
      rim = rim.add(thickM.intersect(throatCutter(5.5).subtract(th)));
      slit = slit ? slit.add(th) : th;
    }
    if (T.heelTab) { // raised pull tab at the heel
      const tabCS = new CrossSection([[[-12, -9], [6, -7], [6, 7], [-12, 9]]]);
      const zc = s(0) + T.collar[0][1];
      rim = rim.add(thickM.intersect(tabCS.extrude(T.heelTab + rimH).translate([0, 0, zc - rimH])));
    }
    shoe = shoe.add(rim); dbg.rim = rim;
    // side perforations
    if (D.upperPattern && D.upperPattern !== 'solid' && PATTERNS[D.upperPattern]) {
      const collarZ = (x) => { const P = T.collar; const f = x / LL; for (let i = 0; i < P.length - 1; i++) if (f >= P[i][0] && f <= P[i + 1][0]) { const u = (f - P[i][0]) / (P[i + 1][0] - P[i][0]); return s(x) + lerp(P[i][1], P[i + 1][1], u); } return 1e9; };
      const x0 = (T.shaft ? 0.05 : 0.2) * LL + (T.shaft ? 0 : counterEnd - 0.2 * LL), x1 = toeStart;
      const top = [], bot = [];
      for (let x = x0; x <= x1; x += 2) {
        const zl = soleTop(x) + 5, zh = Math.min(collarZ(x) - rimH - 3.5, s(x) + at(x, 'zmax') - (T.shaft && x < 0.35 * LL ? 0 : 10), T.patternTop ? s(x) + T.patternTop : T.shaft ? s(x) + T.shaft - rimH - 6 : 1e9);
        if (zh - zl > 5) { bot.push([x, zl]); top.push([x, zh]); }
      }
      if (top.length > 3) {
        const region = new CrossSection([[...bot, ...top.reverse()]], 'Positive');
        const rb = region.bounds();
        const dens = (x, z) => 0.48 + 0.42 * Math.exp(-Math.pow((x / LL - 0.64) / 0.17, 2)) - 0.16 * smoothstep(0.45, 1, (z - rb.min[1]) / (rb.max[1] - rb.min[1] + 1));
        const pat = PATTERNS[D.upperPattern]({ x0: rb.min[0], x1: rb.max[0], y0: rb.min[1], y1: rb.max[1] }, D.patternScale, D.seed, dens);
        if (pat.length) {
          let holesCS = new CrossSection(pat, 'Positive').intersect(region.offset(-1.2, 'Round'));
          // keep a solid eyestay band around the slit area on boots
          const side = holesCS.extrude(2 * BIG).rotate([90, 0, 0]).translate([0, BIG, 0]);
          shoe = shoe.subtract(side);
        }
      }
      // roof perforations (vertical, support-free)
      if (D.roofPattern && D.upperPattern !== 'ribs' && D.upperPattern !== 'cage') {
        const rx0 = Math.max(T.collar.find((p) => p[1] >= 100)?.[0] * LL || 0.6 * LL, 0.5 * LL) + 6, rx1 = toeStart - 4;
        if (rx1 - rx0 > 15) {
          const half = (x) => 0.3 * (at(x, 'y1') - at(x, 'y0'));
          const pts1 = [], pts2 = []; for (let x = rx0; x <= rx1; x += 3) { const c = (at(x, 'y1') + at(x, 'y0')) / 2; pts1.push([x, c - half(x)]); pts2.push([x, c + half(x)]); }
          const rr = new CrossSection([[...pts1, ...pts2.reverse()]], 'Positive');
          const b2 = rr.bounds();
          const pat = PATTERNS[D.upperPattern === 'voronoi' || D.upperPattern === 'scales' ? D.upperPattern : 'diamonds']({ x0: b2.min[0], x1: b2.max[0], y0: b2.min[1], y1: b2.max[1] }, D.patternScale * 0.8, D.seed + 7, () => 0.45);
          if (pat.length) {
            const roofHoles = new CrossSection(pat, 'Positive').intersect(rr).extrude(1).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? 700 : s(x) + at(x, 'fbMax') + 12; });
            shoe = shoe.subtract(roofHoles);
          }
        }
      }
    }
    shoe = shoe.subtract(cut);
    if (slit) shoe = shoe.subtract(slit);
    if (T.throat && (D.laces ?? T.laceBridges ?? 3) > 0) { // elastic printed lace bridges across the throat
      const n = D.laces ?? T.laceBridges ?? 3, [a, b] = T.throat, bars = [];
      for (let j = 0; j < n; j++) { const x = lerp(a * LL + 4, b * LL - 12, n === 1 ? 0.5 : j / (n - 1)); bars.push([[x - 3, -60], [x + 3, -60], [x + 3, 60], [x - 3, 60]]); }
      const bridges = offsetStations(() => D.wall + 0.4).intersect(new CrossSection(bars).extrude(700)).subtract(lastM).intersect(throatCutter(3)).subtract(cut);
      shoe = shoe.add(bridges);
    }
  } else {
    // strap upper
    const strapPolys = strapLayout(D.straps, LL, (x) => at(x, 'y0') - 8, (x) => at(x, 'y1') + 8);
    let region = new CrossSection(strapPolys, 'Positive').extrude(700).translate([0, 0, -10]);
    if (T.heelLoop) {
      const loop = []; const zA = (x) => s(x) + 18, zB = (x) => s(x) + 30;
      const pts = [[-30, zA(0)], [0.3 * LL, zA(0.3 * LL)], [0.52 * LL, s(0.52 * LL) + 4], [0.6 * LL, s(0.6 * LL) + 4], [0.6 * LL, s(0.6 * LL) + 14], [0.32 * LL, zB(0.32 * LL)], [-30, zB(0)]];
      loop.push(pts);
      region = region.add(new CrossSection(loop, 'Positive').extrude(2 * BIG).rotate([90, 0, 0]).translate([0, BIG, 0]));
    }
    let straps = outerM.intersect(region);
    if (D.upperPattern && D.upperPattern !== 'solid' && PATTERNS[D.upperPattern]) {
      const pat = PATTERNS[D.upperPattern === 'ribs' || D.upperPattern === 'cage' ? 'diamonds' : D.upperPattern]({ x0: 0.3 * LL, x1: LL, y0: -70, y1: 70 }, D.patternScale * 0.7, D.seed, () => 0.4);
      const inner = new CrossSection(strapPolys, 'Positive').offset(-4.5, 'Round');
      const ph = new CrossSection(pat, 'Positive').intersect(inner);
      if (!ph.isEmpty()) straps = straps.subtract(ph.extrude(1).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? 700 : s(x) + at(x, 'fbMax') + 14; }));
    }
    if (D.strapTexture && D.strapTexture !== 'none') { // shallow embossed texture + edge seam on the strap's outer skin only
      const depth = D.textureDepth ?? 0.6, skin = outerM.subtract(offsetStations((x, y, z, zmin) => wallAt(x, y, z, zmin) - depth));
      const zFloor = (x) => soleTop(clamp(x, xs[0], LL)) + 4;
      const cuts = [];
      strapPolys.forEach((poly, i) => {
        const band = new CrossSection([poly], 'Positive'), over = i ? new CrossSection(strapPolys.slice(0, i), 'Positive') : null; // earlier bands lie on top
        let field = band.offset(-3.8, 'Round'); if (over) field = field.subtract(over.offset(1.4, 'Round'));
        const lines = strapLines(D.strapTexture, poly, { LL, at, fp: fpCS0 });
        if (lines.length) { const l = new CrossSection(lines, 'Positive').intersect(field); if (!l.isEmpty()) cuts.push(l); }
        if (D.seam !== false) { let ring = band.offset(-2.0, 'Round').subtract(band.offset(-2.9, 'Round')); if (over) ring = ring.subtract(over.offset(0.2, 'Round')); cuts.push(ring); }
      });
      if (cuts.length) {
        const cut = CrossSection.union(cuts).extrude(1).warp((v) => { v[2] = v[2] > 0.5 ? 700 : zFloor(v[0]); }).intersect(skin);
        straps = straps.subtract(cut);
        const parts = straps.decompose(); if (parts.length > 1) straps = w.Manifold.compose(parts.filter((c) => c.volume() > 1)); // drop slivers (straps have no voids)
      }
    }
    shoe = sole.add(straps);
  }
  tick('upper');
  // carve cavity + internal structure
  shoe = shoe.subtract(lastM);
  if (cells) shoe = shoe.subtract(cells);
  if (gyroidVoid) shoe = shoe.subtract(gyroidVoid);
  if (windowCut) shoe = shoe.subtract(windowCut);
  shoe = shoe.subtract(fbCells);
  if (tread) shoe = shoe.subtract(tread);
  tick('booleans');
  // drop floating islands (e.g. pattern fragments): keep the main solid and its internal voids
  { const comps = shoe.decompose(); const vols = comps.map((c) => c.volume()); const main = Math.max(...vols);
    const islands = comps.filter((c, i) => vols[i] > 0 && vols[i] < 0.05 * main);
    if (islands.length) shoe = shoe.subtract(w.Manifold.union(islands)); }

  let modifiers = null;
  if (withModifiers) {
    const zone = (a, b) => new CrossSection([[[a * LL, -200], [b * LL, -200], [b * LL, 200], [a * LL, 200]]]).extrude(1).warp((v) => { const x = clamp(v[0], xs[0], LL); v[2] = v[2] > 0.5 ? footbedZ(x, 0) - 0.5 : zb(x) + 0.3; }).intersect(sole);
    modifiers = [
      { name: 'heel', mesh: zone(-0.1, 0.3), settings: { sparse_infill_density: '12%', sparse_infill_pattern: 'gyroid' } },
      { name: 'arch', mesh: zone(0.3, 0.6), settings: { sparse_infill_density: '22%', sparse_infill_pattern: 'gyroid' } },
      { name: 'forefoot', mesh: zone(0.6, 0.86), settings: { sparse_infill_density: '14%', sparse_infill_pattern: 'gyroid' } },
      { name: 'toe', mesh: zone(0.86, 1.1), settings: { sparse_infill_density: '18%', sparse_infill_pattern: 'gyroid' } },
    ];
  }
  return { dbg, shoe, last, lastM, design: D, sZ: s, footbedZ, zb, LL, modifiers, legInfo };
}

function strapLayout(kind, LL, yMed, yLat) {
  // xmA / xmB: extra shaping of the back (xa) / front (xb) edge only, as a function of u = 0 (medial) .. 1 (lateral)
  const band = (xa, xb, skew = 0, xm = null, xmA = null, xmB = null, ym = null) => {
    const pts = [], n = 24, xc = ym ?? (xa + xb) / 2, y0 = yMed(xc) - 6, y1 = yLat(xc) + 6;
    const eA = (u) => xa + skew * (u - 0.5) + (xm ? xm(u) : 0) + (xmA ? xmA(u) : 0), eB = (u) => xb + skew * (u - 0.5) + (xm ? xm(u) : 0) + (xmB ? xmB(u) : 0);
    for (let i = 0; i <= n; i++) pts.push([eA(i / n), y0 + (y1 - y0) * i / n]);
    for (let i = n; i >= 0; i--) pts.push([eB(i / n), y0 + (y1 - y0) * i / n]);
    const out = pts.reverse(); out.meta = { eA, eB, y0, y1 }; return out;
  };
  const bump = (a) => (u) => a * Math.sin(Math.PI * u);
  switch (kind) {
    case 'wide': return [band(0.47 * LL, 0.76 * LL, 0, null, bump(-9), bump(4))];
    case 'crossover': return [band(0.49 * LL, 0.62 * LL, 56), band(0.55 * LL, 0.68 * LL, -56)];
    case 'mule': return [band(0.5 * LL, LL + 40, 0, null, bump(-8), null, 0.62 * LL)];
    case 'double': return [band(0.44 * LL, 0.52 * LL, 10), band(0.62 * LL, 0.72 * LL, -8)];
    case 'cross': return [band(0.46 * LL, 0.54 * LL, 70), band(0.6 * LL, 0.68 * LL, -70), band(0.84 * LL, 0.89 * LL, 6)];
    case 'wave': return [band(0.5 * LL, 0.66 * LL, 0, (u) => 9 * Math.sin(u * Math.PI * 2))];
    case 'split': return [band(0.48 * LL, 0.58 * LL, 30), band(0.6 * LL, 0.7 * LL, 30)];
    default: return [band(0.5 * LL, 0.7 * LL, 14)];
  }
}

// Strap surface textures (plan polygons, projected onto the strap's outer skin).
// rib/woven: fine grooves running along the band (they follow it over the top and down the sides);
// apron: a moc-toe style double seam around the toe (mule fronts).
function strapLines(kind, poly, { LL, fp }) {
  const m = poly.meta; if (!m) return [];
  const out = [];
  if (kind === 'rib' || kind === 'woven') {
    const pitch = kind === 'woven' ? 2.4 : 3.6, w = kind === 'woven' ? 0.8 : 1.0, n = 24;
    const span = Math.max(...[0, 0.5, 1].map((u) => m.eB(u) - m.eA(u)));
    const k = Math.floor(span / pitch);
    for (let j = 1; j < k; j++) {
      const t = j / k, a = [], b = [];
      for (let i = 0; i <= n; i++) { const u = i / n, y = m.y0 + (m.y1 - m.y0) * u, x = m.eA(u) + t * (m.eB(u) - m.eA(u)); a.push([x - w / 2, y]); b.push([x + w / 2, y]); }
      out.push([...a, ...b.reverse()].reverse());
    }
  } else if (kind === 'apron') {
    const { CrossSection: CS } = wasm();
    const panel = (inset) => fp.offset(-inset, 'Round').intersect(new CS([[[0.71 * LL, -200], [LL + 60, -200], [LL + 60, 200], [0.71 * LL, 200]]]));
    for (const inset of [12, 15]) { const A = panel(inset), r = A.subtract(A.offset(-0.9, 'Round')); out.push(...r.toPolygons()); }
  }
  return out;
}

// Final mesh in printer orientation (sole on z=0), mirrored for right feet.
export function shoeMesh(result, side) {
  let m = meshOf(result.shoe);
  if (side === 'R') m = mirrorY(m);
  return m;
}
export { bbox };
