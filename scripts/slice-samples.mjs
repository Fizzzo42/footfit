// Slices the sample outputs with the OrcaSlicer CLI (v2.5.1 AppImage, extracted under /workspace/tools) using an
// X2D-sized generic machine profile + Roamr TPU Air / PLA settings (slicer/*.json). Writes samples/slicing.json.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path';
const ORCA = process.env.ORCA || '/workspace/tools/squashfs-root/AppRun', S = path.resolve('slicer'), out = path.resolve('scratch/slice'), rows = [];
const files = (process.argv[2] ? process.argv[2].split(',') : fs.readdirSync('samples').filter((f) => /^eu41_.*_R\.3mf$/.test(f) || /fittest_[LR]\.3mf$/.test(f))).sort();
for (const f of files) {
  const pla = f.includes('fittest'), dir = path.join(out, f.replace(/\.\w+$/, '')); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const args = ['--load-settings', `${S}/machine-x2d-like.json;${S}/${pla ? 'process-pla-fittest' : 'process-tpu-shoe'}.json`, '--load-filaments', `${S}/${pla ? 'filament-pla' : 'filament-roamr-air'}.json`,
    '--allow-rotations', '--arrange', '1', '--slice', '0', '--export-statistics', '--outputdir', dir, path.resolve('samples', f)];
  let ok = false, msg = ''; const t = Date.now();
  try { execFileSync('xvfb-run', ['-a', ORCA, ...args], { stdio: 'pipe', timeout: 900000 }); } catch (e) { msg = String(e.stdout || e.message).split('\n').filter(Boolean).slice(-2).join(' '); }
  try { const r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')); ok = r.return_code === 0; msg = msg || r.error_string; } catch { /* */ }
  let stats = null; try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'plate_1.statistics.json'), 'utf8')).summary; stats = { timeMin: Math.round(s.time / 60), layers: s.layer_count, weightG: +(+s.weight).toFixed(1), volumeCm3: +(+s.volume / 1000).toFixed(1) }; } catch { /* */ }
  rows.push({ file: f, material: pla ? 'PLA' : 'Roamr TPU Air (240 °C, 83 % flow)', ok, msg, stats, sliceSeconds: (Date.now() - t) / 1000 }); console.log(JSON.stringify(rows.at(-1)));
}
fs.writeFileSync('samples/slicing.json', JSON.stringify({ slicer: 'OrcaSlicer 2.5.1 CLI', note: 'generic 256x256x260 machine profile (X2D build volume), not the official Bambu X2D profile; weights use solid TPU density 1.2 g/cm3 — foamed parts are ~30 % lighter', rows }, null, 1));
