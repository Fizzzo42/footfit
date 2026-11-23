// Synthetic "circle around the foot" clip for the guided live scan (Chromium fake camera, Y4M): overhead hold,
// then an arc from the inner side over the toes to the outer side, like a user following the ring.
// usage: node scripts/gen-orbit.mjs [out.y4m] [side R|L] [fps]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { synthTop } from './synth.mjs';
import { EU41, foot } from './testfeet.mjs';
import { measureFoot } from '../src/core/foot.js';
const out = process.argv[2] || 'test/fixtures/orbit/orbit_R.y4m', side = process.argv[3] || 'R', fps = +(process.argv[4] || 4);
const F = foot(EU41[side]), sg = side === 'R' ? -1 : 1, fc = -20;
const poses = [];
for (let k = 0; k < 10; k++) poses.push([4 + k * 0.4, 0, 460]); // overhead, slight drift
for (let k = 0; k <= 6; k++) poses.push([6 + k * 3, -85, 460 + k * 15]); // tilt out toward the inner side
for (let k = 0; k <= 36; k++) { const az = -85 + 170 * k / 36; poses.push([Math.abs(az) > 60 ? 21 : 25, az, Math.abs(az) > 60 ? 560 : 480]); } // around the toes
const tmp = out + '_frames'; fs.mkdirSync(tmp, { recursive: true });
for (let i = 0; i < poses.length; i++) {
  const [tilt, az, h] = poses[i], r = h * Math.tan(tilt * Math.PI / 180), a = az * Math.PI / 180;
  const eye = [fc + r * Math.cos(a), sg * r * Math.sin(a), h];
  const s = synthTop(F, side, { seed: 3, W: 540, H: 960, pose: { eye, target: [-15, 0, 0] }, fRel: 0.8 });
  await sharp(Buffer.from(s.img.data.buffer), { raw: { width: 540, height: 960, channels: 4 } }).removeAlpha().png().toFile(`${tmp}/${String(i).padStart(3, '0')}.png`);
}
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${tmp}/%03d.png`, '-pix_fmt', 'yuv420p', '-f', 'yuv4mpegpipe', out]);
fs.rmSync(tmp, { recursive: true });
fs.writeFileSync(out.replace(/[^/]+$/, 'gt.json'), JSON.stringify({ name: 'orbit', side, measurements: measureFoot(F) }));
console.log(out, poses.length, 'frames', (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
