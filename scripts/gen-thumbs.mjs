// Renders one thumbnail per design preset (EU 41 right foot) into web/thumbs/ and a contact sheet into samples/.
import fs from 'node:fs';
import sharp from 'sharp';
import { initManifold, meshOf, mirrorY } from '../src/core/geometry.js';
import { buildShoe, PRESETS, validateMesh } from '../src/core/index.js';
import { renderPNG } from './render.mjs';
import { EU41, foot } from './testfeet.mjs';
import { execFileSync } from 'node:child_process';
if (!process.argv[2]) { // one process per preset (manifold WASM heap is per process)
  const rows = []; for (const p of PRESETS) { const out = execFileSync(process.execPath, [process.argv[1], p.id, '--row']).toString(); rows.push(JSON.parse(out.trim().split('\n').at(-1))); console.log(p.id, out.trim().split('\n').at(-1)); }
  fs.writeFileSync('samples/presets-validation.json', JSON.stringify(rows, null, 1)); await sheet(); process.exit(0);
}
await initManifold(); fs.mkdirSync('web/thumbs', { recursive: true }); fs.mkdirSync('samples/previews', { recursive: true });
const only = process.argv[2] ? process.argv[2].split(',') : null; const f = foot(EU41.R); const rows = [];
const palette = { slide: [214, 120, 92], sandal: [196, 150, 84], slipper: [120, 132, 178], clog: [102, 160, 110], sneaker: [92, 158, 148], lowshoe: [120, 100, 90], ankleboot: [150, 112, 82], highboot: [90, 96, 110] };
for (const p of PRESETS) {
  if (only && !only.includes(p.id)) continue;
  const { id, name, ...design } = p; const t = Date.now();
  const r = buildShoe(f, design); const mesh = mirrorY(meshOf(r.shoe)); const v = validateMesh(mesh, { selfCheck: false });
  await renderPNG([{ ...mesh, color: palette[p.type] }], `web/thumbs/${id}.png`, { width: 480, height: 360, az: -58, el: 20, bg: [238, 242, 241], ss: 2 });
  rows.push({ id, name, type: p.type, ok: v.nonManifoldEdges === 0 && v.solids === 1, solids: v.solids, open: v.nonManifoldEdges, fits: v.placement.fits, ms: Date.now() - t });
  console.log(JSON.stringify(rows.at(-1)));
}
async function sheet() {
const files = PRESETS.map((p) => `web/thumbs/${p.id}.png`).filter((x) => fs.existsSync(x)); const cols = 6, w = 240, h = 180;
const comp = await Promise.all(files.map(async (fl, i) => ({ input: await sharp(fl).resize(w, h).toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h })));
await sharp({ create: { width: cols * w, height: Math.ceil(files.length / cols) * h, channels: 3, background: '#eef2f1' } }).composite(comp).png().toFile('samples/previews/presets_contact_sheet.png');
}
