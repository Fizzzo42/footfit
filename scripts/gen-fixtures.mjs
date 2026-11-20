// Synthetic e2e fixtures: phone-like JPEG photos (with EXIF lens focal), H.264 video clips, and a Y4M clip for
// Chromium's fake camera, of PERTURBED ground-truth feet. Ground truth measurements go to gt.json.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { synthTop, synthSide, synthVideo } from './synth.mjs';
import { VARIANTS, foot, perturb } from './testfeet.mjs';
import { measureFoot } from '../src/core/foot.js';
const CASES = (process.argv[2] || 'eu41R:1,narrow:2,wide:3').split(',').map((s) => s.split(':'));
const jpg = (img, f35, file) => sharp(Buffer.from(img.data.buffer), { raw: { width: img.width, height: img.height, channels: 4 } }).removeAlpha()
  .withExif({ IFD0: { Make: 'FootFit-Synth', Model: 'Synthetic' }, IFD2: f35 ? { FocalLengthIn35mmFilm: String(Math.round(f35)) } : {} }).jpeg({ quality: 90 }).toFile(file);
async function clip(frames, dir, name, fps = 2) {
  const tmp = `${dir}/_${name}`; fs.mkdirSync(tmp, { recursive: true });
  for (let i = 0; i < frames.length; i++) await sharp(Buffer.from(frames[i].data.buffer), { raw: { width: frames[i].width, height: frames[i].height, channels: 4 } }).removeAlpha().png().toFile(`${tmp}/${String(i).padStart(3, '0')}.png`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${tmp}/%03d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-r', '30', `${dir}/${name}.mp4`]);
  if (name === 'top') execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '3', '-i', `${tmp}/%03d.png`, '-pix_fmt', 'yuv420p', '-f', 'yuv4mpegpipe', `${dir}/${name}.y4m`]);
  fs.rmSync(tmp, { recursive: true });
}
for (const [name, seedS] of CASES) {
  const seed = +seedS, p = VARIANTS[name], gtF = perturb(foot(p), seed), dir = `test/fixtures/${name}-${seed}`; fs.mkdirSync(dir, { recursive: true });
  const st = synthTop(gtF, p.side, { seed: seed * 31 + 1 }), ss = synthSide(gtF, p.side, { seed: seed * 31 + 2 });
  await jpg(st.img, st.cam.f35, `${dir}/top.jpg`); await jpg(ss.img, ss.cam.f35, `${dir}/side.jpg`);
  const v = synthVideo(gtF, p.side, { seed }); await clip(v.top, dir, 'top'); await clip(v.side, dir, 'side');
  fs.writeFileSync(`${dir}/gt.json`, JSON.stringify({ name, seed, side: p.side, measurements: measureFoot(gtF), foot: gtF, fRelVideo: v.fRel }));
  console.log(dir, fs.readdirSync(dir).map((f) => `${f} ${(fs.statSync(`${dir}/${f}`).size / 1024).toFixed(0)}k`).join(', '));
}
