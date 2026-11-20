// Minimal EXIF reader (client-side, from the file bytes in memory): only the lens focal length, which turns the
// photo into a calibrated camera. Nothing else (no GPS, no time) is read or kept.
export function exifFocal(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) return null; const m = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (m === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) return parseTiff(b, p + 10, len - 8);
    if (m === 0xda) return null; p += 2 + len;
  }
  return null;
}
function parseTiff(b, t0, n) {
  const le = b[t0] === 0x49; const u16 = (o) => (le ? b[t0 + o] | (b[t0 + o + 1] << 8) : (b[t0 + o] << 8) | b[t0 + o + 1]);
  const u32 = (o) => (le ? (b[t0 + o] | (b[t0 + o + 1] << 8) | (b[t0 + o + 2] << 16)) + b[t0 + o + 3] * 16777216 : b[t0 + o] * 16777216 + ((b[t0 + o + 1] << 16) | (b[t0 + o + 2] << 8) | b[t0 + o + 3]));
  const out = {}; const seen = new Set();
  const ifd = (o) => { if (!o || o >= n || seen.has(o)) return; seen.add(o); const cnt = u16(o); for (let i = 0; i < cnt; i++) { const e = o + 2 + i * 12; if (e + 12 > n) return; const tag = u16(e), type = u16(e + 2), val = e + 8;
      if (tag === 0x8769) ifd(u32(val));
      else if (tag === 0xa405) out.f35 = type === 3 ? u16(val) : u32(val);
      else if (tag === 0x920a && type === 5) { const off = u32(val); out.fmm = u32(off) / (u32(off + 4) || 1); }
      else if (tag === 0x0112) out.orientation = u16(val); } };
  ifd(u32(4)); return Object.keys(out).length ? out : null;
}
// focal length in pixels for an image of W x H (as decoded/downscaled), from a 35 mm-equivalent focal length
export const focalPxFrom35 = (f35, W, H) => (f35 / 43.27) * Math.hypot(W, H);
export const DEFAULT_F35 = 26; // typical phone main camera (1x)
