// Slice-check Dude outputs with the OrcaSlicer CLI (same profiles as scripts/slice-samples.mjs: X2D-sized generic machine,
// Roamr TPU Air, supports OFF). Usage: node scripts/dude_design/slice.mjs <dir> [regex]  -> <dir>/slicing.json
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path';
const ORCA = process.env.ORCA || '/workspace/tools/squashfs-root/AppRun', S = path.resolve('slicer');
const dir = path.resolve(process.argv[2]), re = new RegExp(process.argv[3] || '_[LR]\\.3mf$'), rows = [];
for (const f of fs.readdirSync(dir).filter((f) => re.test(f)).sort()) {
  const od = path.resolve('scratch/slice-dude', f.replace(/\.\w+$/, '')); fs.rmSync(od, { recursive: true, force: true }); fs.mkdirSync(od, { recursive: true });
  const args = ['--load-settings', `${S}/machine-x2d-like.json;${S}/process-tpu-shoe.json`, '--load-filaments', `${S}/filament-roamr-air.json`, '--allow-rotations', '--arrange', '1', '--slice', '0', '--export-statistics', '--outputdir', od, path.join(dir, f)];
  let ok = false, msg = ''; const t = Date.now();
  try { execFileSync('xvfb-run', ['-a', ORCA, ...args], { stdio: 'pipe', timeout: 900000 }); } catch (e) { msg = String(e.stdout || e.message).split('\n').filter(Boolean).slice(-2).join(' '); }
  try { const r = JSON.parse(fs.readFileSync(path.join(od, 'result.json'), 'utf8')); ok = r.return_code === 0; msg = msg || r.error_string; } catch { /* */ }
  let stats = null; try { const s = JSON.parse(fs.readFileSync(path.join(od, 'plate_1.statistics.json'), 'utf8')).summary; stats = { timeMin: Math.round(s.time / 60), layers: s.layer_count, weightGSolid: +(+s.weight).toFixed(1), volumeCm3: +(+s.volume / 1000).toFixed(1) }; } catch { /* */ }
  rows.push({ file: f, ok, msg, stats, sliceSeconds: (Date.now() - t) / 1000 }); console.log(JSON.stringify(rows.at(-1)));
}
fs.writeFileSync(path.join(dir, 'slicing.json'), JSON.stringify({ slicer: 'OrcaSlicer 2.5.1 CLI', profile: 'generic 256x256x260 (X2D build volume), process-tpu-shoe (0.2 mm, 3 walls, 12 % gyroid, supports OFF), Roamr TPU Air', note: 'weights use solid TPU density 1.2 g/cm3; foamed Roamr Air at 83 % flow is ~30-45 % lighter', rows }, null, 1));
