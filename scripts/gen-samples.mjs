// Generates EU41 sample outputs: every shoe type (L+R), PLA fit test, previews, clearance maps, validation report.
import fs from 'node:fs';
import { initManifold, meshOf, mirrorY, loftMesh } from '../src/core/geometry.js';
import { buildShoe, buildFitTest, SHOE_TYPES, validateMesh, applyPlacement, to3MF, toSTL, clearanceMap, clearanceColor, footSectionsForMesh, measureFoot, sizeLabels, PRESETS } from '../src/core/index.js';
import { renderPNG } from './render.mjs';
import { EU41, foot } from './testfeet.mjs';
const OUT = new URL('../samples/', import.meta.url).pathname; fs.mkdirSync(OUT + 'previews', { recursive: true });
await initManifold();
const only = process.argv[2] ? process.argv[2].split(',') : null;
const feet = { L: foot(EU41.L), R: foot(EU41.R) };
const report = { generated: new Date().toISOString(), feet: {}, shoes: [] };
for (const s of ['L', 'R']) report.feet[s] = { params: EU41[s], measured: measureFoot(feet[s]), size: sizeLabels(EU41[s].length) };
const col = [92, 158, 148];
async function emit(name, mesh, extra = {}, mods = null) {
  const v = validateMesh(mesh);
  const placed = applyPlacement(mesh, v.placement);
  const modsPlaced = mods ? mods.map((m) => ({ ...m, mesh: applyPlacement(m.mesh, v.placement) })) : [];
  fs.writeFileSync(OUT + name + '.3mf', to3MF({ objects: [{ name, mesh: placed }], modifiers: modsPlaced, title: name }));
  if (extra.stl) fs.writeFileSync(OUT + name + '.stl', toSTL(placed, name));
  return v;
}
for (const type of Object.keys(SHOE_TYPES)) {
  if (only && !only.includes(type)) continue;
  for (const side of ['L', 'R']) {
    const t = Date.now();
    const r = buildShoe(feet[side], { type }, {}, { withModifiers: side === 'R' });
    let mesh = meshOf(r.shoe); if (side === 'R') mesh = mirrorY(mesh);
    let mods = null; if (r.modifiers) mods = r.modifiers.map((m) => ({ ...m, mesh: mirrorY(meshOf(m.mesh)) }));
    const name = `eu41_${type}_${side}`;
    const v = await emit(name, mesh, { stl: side === 'R' && (type === 'sneaker' || type === 'slide') }, mods);
    if (mods) fs.writeFileSync(OUT + name + '_zones.3mf', to3MF({ objects: [{ name, mesh: applyPlacement(mesh, v.placement) }], modifiers: mods.map((m) => ({ ...m, mesh: applyPlacement(m.mesh, v.placement) })), title: name + ' (zone modifiers)' }));
    if (mods) fs.unlinkSync(OUT + name + '.3mf'), fs.writeFileSync(OUT + name + '.3mf', to3MF({ objects: [{ name, mesh: applyPlacement(mesh, v.placement) }], title: name }));
    const c = clearanceMap(feet[side], r.last);
    report.shoes.push({ name, type, side, buildMs: Date.now() - t, validation: v, clearance: c.stats, toeTip: c.toeTip, lastDeltas: r.last.deltas });
    console.log(name, v.ok ? 'OK' : 'FAIL', `${v.volumeCm3} cm3`, `si=${v.selfIntersections}`, `solids=${v.solids}`, `fit=${v.placement.fits} (${v.placement.deg} deg, margin ${v.placement.margin.toFixed(1)} mm)`, `${Date.now() - t} ms`);
    if (side === 'R') {
      await renderPNG([{ ...mesh, color: col }], `${OUT}previews/${name}.png`, { az: -58, el: 22, label: { title: `${SHOE_TYPES[type].name.en} — EU 41 right`, sub: `${v.volumeCm3} cm³ · ${v.triangles} triangles · fits X2D at ${v.placement.deg}°` } });
      await renderPNG([{ ...mesh, color: col }], `${OUT}previews/${name}_sole.png`, { az: 200, el: -40, width: 700, height: 520 });
    }
  }
}
// fit tests
for (const side of ['L', 'R']) {
  if (only && !only.includes('fittest')) continue;
  const ft = buildFitTest(feet[side], { toeRoom: 10 });
  let mesh = meshOf(ft.part); if (side === 'R') mesh = mirrorY(mesh);
  const name = `eu41_pla_fittest_${side}`;
  const v = await emit(name, mesh, { stl: true });
  report.shoes.push({ name, type: 'fittest', side, validation: v, info: ft.info });
  console.log(name, v.ok ? 'OK' : 'FAIL', `${v.volumeCm3} cm3`, `fit=${v.placement.fits}`);
  await renderPNG([{ ...mesh, color: [228, 196, 92] }], `${OUT}previews/${name}.png`, { az: -70, el: 50, label: { title: `PLA fit test — EU 41 ${side === 'R' ? 'right' : 'left'}`, sub: `${v.volumeCm3} cm³ (~${Math.round(v.volumeCm3 * 1.24)} g PLA) · checks length, width, arch position` } });
}
// clearance map images (sneaker, regular fit)
if (!only || only.includes('clearance')) for (const side of ['R']) {
  const r = buildShoe(feet[side], { type: 'sneaker' });
  const c = clearanceMap(feet[side], r.last), fm = footSectionsForMesh(feet[side]);
  const lm = loftMesh(fm.xs, fm.secs); const n = lm.vertProperties.length / 3, vcol = new Float32Array(n * 3);
  for (let i = 0; i < c.per.length; i++) vcol.set(clearanceColor(c.per[i]), i * 3);
  vcol.set([0.8, 0.8, 0.8], (n - 2) * 3); vcol.set([0.8, 0.8, 0.8], (n - 1) * 3);
  const m = { pos: lm.vertProperties, idx: lm.triVerts, vcol };
  for (const [k, az, el] of [['side', -90, 10], ['medial', 90, 10], ['top', -90, 80]]) await renderPNG([m], `${OUT}previews/clearance_sneaker_R_${k}.png`, { az, el, width: 900, height: 520, label: { title: `Clearance map (sneaker, regular fit) — ${k}`, sub: 'red = pressure · yellow = contact · green = 1–4 mm · blue = >8 mm' } });
}
if (only && fs.existsSync(OUT + 'report.json')) { // partial run (one process per type avoids WASM heap exhaustion): merge
  const prev = JSON.parse(fs.readFileSync(OUT + 'report.json', 'utf8')); const types = new Set(report.shoes.map((x) => x.type));
  report.shoes = [...prev.shoes.filter((x) => !types.has(x.type)), ...report.shoes]; report.fittest = report.fittest || prev.fittest;
}
fs.writeFileSync(OUT + 'report.json', JSON.stringify(report, null, 1));
console.log('done');
