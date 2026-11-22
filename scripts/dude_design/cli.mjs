#!/usr/bin/env node
// Dude design CLI: footfit-brief.json -> premium, zoned, print-ready custom design.
// Usage: node scripts/dude_design/cli.mjs <brief.json> [--side R|L|both] [--type sneaker] [--style '{"upperPattern":"waves"}']
//        [--recipe slide-ligne|slide-tressa|mule-pietra] [--wishes "softer, more grip"] [--out samples/dude] [--name strata] [--no-renders]
//        node scripts/dude_design/cli.mjs --demo        (EU41 synthetic foot: premium slide + sneaker)
// Outputs per side: <name>_<side>.3mf (plain), <name>_<side>_zones.3mf (Bambu modifiers), .stl,
// footfit-design.json (import into the app: "Import design from Dude"), renders, clearance PNGs, report.json/md.
import fs from 'node:fs';
import path from 'node:path';
import { initManifold, meshOf, mirrorY, loftMesh } from '../../src/core/geometry.js';
import { buildShoe, validateMesh, applyPlacement, to3MF, toSTL, clearanceMap, clearanceColor, footSectionsForMesh, measureFoot, sizeLabels, parseBrief, makeBrief, makeDesignFile, SHOE_TYPES, APP_VERSION } from '../../src/core/index.js';
import { renderPNG } from '../render.mjs';
import { RECIPES, applyWishes } from './recipes.mjs';
import { makeFrame } from '../../src/core/meshfit.js';
import { X2D } from '../../src/core/validate.js';

const argv = process.argv.slice(2); const opt = (k, d = null) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d; };
if (argv.includes('--help') || !argv.length) { console.log(fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8')); process.exit(0); }

export async function designFromBrief(brief, { recipe = null, side = null, type = null, style = {}, wishes = null, out = 'samples/dude', name = null, renders = true, log = console.log } = {}) {
  await initManifold();
  const req = brief.request || {}; if (recipe && !RECIPES[recipe]) throw new Error('unknown recipe ' + recipe + ' (have: ' + Object.keys(RECIPES).join(', ') + ')');
  const T = (recipe && RECIPES[recipe].design.type) || type || req.type || 'sneaker'; if (!SHOE_TYPES[T]) throw new Error('unknown type ' + T);
  const sides = (side || req.side || 'both') === 'both' ? Object.keys(brief.feet) : [side || req.side];
  const R = RECIPES[recipe || T]; const w = applyWishes({ ...R.design, ...(req.style || {}), ...style, premium: { ...R.design.premium, ...((req.style || {}).premium || {}), ...(style.premium || {}) } }, wishes ?? req.wishes ?? '');
  const design = { ...w.design, type: T }; const base = name || `dude_${recipe || T}`; fs.mkdirSync(out, { recursive: true });
  const results = [];
  for (const s of sides) {
    const foot = brief.feet[s]; if (!foot) throw new Error(`brief has no ${s} foot`);
    const adjust = (brief.adjust && brief.adjust[s]) || {}; const t0 = Date.now();
    log(`[${s}] building ${R.label} (${T}) for ${measureFoot(foot).length.toFixed(1)} mm foot …`);
    const r = buildShoe(foot, design, adjust, { withModifiers: true });
    let mesh = meshOf(r.shoe); if (s === 'R') mesh = mirrorY(mesh);
    const mods = (r.modifiers || []).map((m) => ({ ...m, mesh: s === 'R' ? mirrorY(meshOf(m.mesh)) : meshOf(m.mesh) }));
    const v = validateMesh(mesh); const placed = applyPlacement(mesh, v.placement);
    const nm = `${base}_${s}`, title = `${R.label} ${s}`;
    let zmin = Infinity; for (let i = 2; i < mesh.pos.length; i += 3) zmin = Math.min(zmin, mesh.pos[i]);
    const frame = JSON.stringify(makeFrame({ ...v.placement, zmin }, X2D, s, r.sZ, r.LL, -12));
    fs.writeFileSync(path.join(out, nm + '.3mf'), to3MF({ objects: [{ name: nm, mesh: placed }], title, meta: { 'footfit:by': 'Dude', 'footfit:version': APP_VERSION, 'footfit:frame': frame } }));
    fs.writeFileSync(path.join(out, nm + '_zones.3mf'), to3MF({ objects: [{ name: nm, mesh: placed }], modifiers: mods.map((m) => ({ ...m, mesh: applyPlacement(m.mesh, v.placement) })), title: title + ' (zone modifiers)', meta: { 'footfit:by': 'Dude', 'footfit:frame': frame } }));
    fs.writeFileSync(path.join(out, nm + '.stl'), toSTL(placed, nm));
    const df = makeDesignFile({ name: title, side: s, design, adjust, notes: w.notes, brief });
    fs.writeFileSync(path.join(out, `${nm}.footfit-design.json`), JSON.stringify(df, null, 1));
    const c = clearanceMap(foot, r.last);
    const rec = { side: s, name: nm, label: R.label, type: T, buildS: +((Date.now() - t0) / 1000).toFixed(1), triangles: v.triangles, watertight: v.nonManifoldEdges === 0, selfIntersections: v.selfIntersections, solids: v.solids, fitsBed: v.placement.fits, bed: v.placement, volumeCm3: v.volumeCm3, approxGramsRoamr: Math.round(v.volumeCm3 * 1.2 * 0.55), overhangCm2: v.overhang && +v.overhang.overhangCm2.toFixed(1), clearance: c.stats, toeTip: +c.toeTip.toFixed(1), heelBack: +c.heelBack.toFixed(1), modifiers: mods.map((m) => ({ name: m.name, settings: m.settings })), notes: w.notes };
    if (renders) {
      const col = [62, 104, 140], shoe = { ...mesh, color: col };
      for (const [k, az, el] of [['iso', -58, 18], ['medial', 120, 12], ['back', 180, 14], ['sole', -90, -70]]) await renderPNG([shoe], path.join(out, `${nm}_${k}.png`), { az, el, width: 1100, height: 720, label: k === 'iso' ? { title, sub: `EU ${sizeLabels(measureFoot(foot).length).eu} · ${v.volumeCm3} cm³ · ~${rec.approxGramsRoamr} g Roamr TPU Air · zoned 3MF` } : null });
      try { // cutaway through the midline: shows the gyroid pods inside the midsole
        let cut = meshOf(r.shoe.trimByPlane([0, 1, 0], 0)); if (s === 'R') cut = mirrorY(cut);
        await renderPNG([{ ...cut, color: [196, 120, 70] }], path.join(out, `${nm}_cutaway.png`), { az: s === 'R' ? 90 : -90, el: 8, width: 1100, height: 560, label: { title: `Cutaway — ${title}`, sub: 'gyroid TPU pods (heel + forefoot), hex lattice under the arch, soft footbed lattice' } });
      } catch (e) { log('cutaway failed: ' + e.message); }
      const fm = footSectionsForMesh(foot), lm = loftMesh(fm.xs, fm.secs); const n = lm.vertProperties.length / 3, vcol = new Float32Array(n * 3).fill(0.8);
      for (let i = 0; i < c.per.length; i++) vcol.set(clearanceColor(c.per[i]), i * 3);
      let fp = Float32Array.from(lm.vertProperties); const idx = Uint32Array.from(lm.triVerts);
      if (s === 'R') { for (let i = 1; i < fp.length; i += 3) fp[i] = -fp[i]; for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; } }
      await renderPNG([{ pos: fp, idx, vcol }], path.join(out, `${nm}_clearance.png`), { az: -90, el: 35, width: 1000, height: 560, label: { title: `Clearance map — ${title}`, sub: 'red = pressure · yellow = contact · green = 1–4 mm · blue = >8 mm' } });
      rec.renders = ['iso', 'medial', 'back', 'sole', 'cutaway', 'clearance'].map((k) => path.join(out, `${nm}_${k}.png`));
    }
    log(`[${s}] ${rec.buildS}s · ${rec.triangles} tris · watertight ${rec.watertight} · solids ${rec.solids} · self-intersections ${rec.selfIntersections} · fits X2D ${rec.fitsBed} · min clearance ${Object.entries(c.stats).map(([z, st]) => `${z} ${st.min.toFixed(1)}`).join(', ')}`);
    results.push(rec);
  }
  const report = { by: 'Dude', app: APP_VERSION, created: new Date().toISOString(), type: T, recipe: R.label, design, wishes: wishes ?? req.wishes ?? '', notes: w.notes, results };
  fs.writeFileSync(path.join(out, `${base}_report.json`), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(out, `${base}_report.md`), reportMd(report));
  return report;
}

function features(d) {
  const p = { gyroid: true, windows: true, strata: true, counterRibs: true, rand: true, ...(d.premium || {}) }, closed = SHOE_TYPES[d.type].upper === 'closed', f = [];
  if (p.gyroid) f.push('Gyroid TPU midsole pods (heel strike + forefoot), sheet thickness follows the cushioning map');
  if (p.windows) f.push('Pointed 45° side windows showing the gyroid (no bridges, no supports)');
  if (p.strata) f.push('Sculpted midsole "strata" grooves');
  if (p.welt) f.push('Slim sole with a fine welt line under the rim and an outsole split line');
  if (closed && (p.counterRibs || p.rand)) f.push('Sculpted heel counter ribs + counter cup, toe rand');
  if (d.straps) f.push(`Strap layout: ${d.straps}${d.strapTexture && d.strapTexture !== 'none' ? `, ${d.strapTexture} texture + edge seam (0.6 mm deep, outer skin only)` : ''}`);
  if (d.roof === 'ridge') f.push('Printable strap/upper roof (no ceiling flatter than 32° from horizontal): prints sole-down without supports');
  if (!d.toeSpring && d.heel === 'flat') f.push('Flat outsole (no toe spring, no heel bevel): whole sole on the bed, no supports underneath');
  f.push('Zoned 3MF: Bambu modifier volumes with per-zone gyroid infill density');
  return f;
}

function reportMd(r) {
  const L = [`# ${r.recipe}`, '', `Type: ${r.type} · FootFit ${r.app} · ${r.created}`, '', r.wishes ? `Wishes: "${r.wishes}"` : 'Wishes: –', ...r.notes.map((n) => `- ${n}`), '', '## Premium features', ...features(r.design).map((f) => '- ' + f), ''];
  for (const x of r.results) {
    L.push(`## ${x.side} — ${x.name}`, '', `- Watertight: ${x.watertight}, self-intersections: ${x.selfIntersections}, solids: ${x.solids}, fits X2D: ${x.fitsBed} (${x.bed.deg}°, margin ${x.bed.margin.toFixed(0)} mm, height ${x.bed.height.toFixed(0)} mm)`, `- Volume ${x.volumeCm3} cm³ ≈ ${x.approxGramsRoamr} g Roamr TPU Air (foamed) · ${x.triangles} triangles · build ${x.buildS} s`, `- Toe tip ${x.toeTip} mm · heel ${x.heelBack} mm`, '', '| zone | min | mean | max |', '|---|---|---|---|');
    for (const [z, s] of Object.entries(x.clearance)) L.push(`| ${z} | ${s.min.toFixed(1)} | ${s.mean.toFixed(1)} | ${s.max.toFixed(1)} |`);
    L.push('', 'Files: `' + x.name + '.3mf`, `' + x.name + '_zones.3mf`, `' + x.name + '.stl`, `' + x.name + '.footfit-design.json`', '');
  }
  L.push('Print: Roamr TPU Air, 0.4 mm nozzle, start 240 °C / 83 % flow (230 °C/90 % firmer, 250 °C/70 % softer), bed 35–50 °C + release agent on textured PEI, fan 100 %, 30–60 mm/s, retraction off, dry 70–80 °C 4–6 h. Print the PLA fit test first.');
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (argv.includes('--demo')) {
    const { EU41, foot } = await import('../testfeet.mjs');
    const prof = { name: 'EU41 demo', feet: { L: { ...foot(EU41.L), side: 'L', source: 'video-top+side', estimated: { heelWidth: true } }, R: { ...foot(EU41.R), side: 'R', source: 'video-top+side', estimated: { heelWidth: true } } }, adjust: { L: {}, R: {} }, revisions: [] };
    const out = opt('out', 'samples/dude'); fs.mkdirSync(out, { recursive: true });
    for (const [type, wishes] of [['sneaker', 'everyday city sneaker, breathable, a bit of grip'], ['slide', 'soft summer slide']]) {
      const brief = makeBrief(prof, { type, wishes, side: 'R' }); fs.writeFileSync(path.join(out, `demo_brief_${type}.json`), JSON.stringify(brief, null, 1));
      await designFromBrief(parseBrief(brief), { out, name: `dude_${type}` });
    }
  } else {
    const brief = parseBrief(fs.readFileSync(argv[0], 'utf8'));
    const style = opt('style') ? JSON.parse(opt('style')) : {};
    await designFromBrief(brief, { recipe: opt('recipe'), side: opt('side'), type: opt('type'), style, wishes: opt('wishes'), out: opt('out', 'samples/dude'), name: opt('name'), renders: !argv.includes('--no-renders') });
  }
}
