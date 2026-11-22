// Contact sheet for several Dude variants: rows = variants, columns = views. Usage:
// node scripts/dude_design/contact-sheet.mjs <dir> <out.png> <title> name1:Label1 name2:Label2 ...
import sharp from 'sharp'; import path from 'node:path';
const [dir, out, title, ...items] = process.argv.slice(2);
const cols = [['L_iso', 'Left · angled'], ['L_medial', 'Left · side (medial)'], ['R_iso', 'Right · angled'], ['L_back', 'Left · back']];
const cw = 520, ch = 340, lw = 250, top = 90, W = lw + cols.length * cw, H = top + items.length * ch + 40;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const comp = []; let svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:DejaVu Sans,sans-serif;fill:#1d2a2a}</style><text x="24" y="44" font-size="28" font-weight="bold">${esc(title)}</text>`;
cols.forEach(([, l], j) => { svg += `<text x="${lw + j * cw + cw / 2}" y="${top - 10}" font-size="17" text-anchor="middle">${esc(l)}</text>`; });
for (const [i, it] of items.entries()) {
  const [name, label, sub = ''] = it.split(':'); const y = top + i * ch;
  svg += `<text x="20" y="${y + ch / 2 - 10}" font-size="20" font-weight="bold">${esc(label)}</text><text x="20" y="${y + ch / 2 + 16}" font-size="14">${esc(sub)}</text>`;
  for (const [j, [k]] of cols.entries()) comp.push({ input: await sharp(path.join(dir, `${name}_${k}.png`)).extract({ left: 50, top: 120, width: 1000, height: 600 }).resize(cw - 10, ch - 10, { fit: 'cover' }).toBuffer(), left: lw + j * cw + 5, top: y + 5 });
}
svg += `<text x="24" y="${H - 14}" font-size="13">FootFit · original designs by Dude · fitted to the scanned L/R feet · renders are untextured previews</text></svg>`;
await sharp({ create: { width: W, height: H, channels: 3, background: '#f4f2ee' } }).composite([{ input: Buffer.from(svg), left: 0, top: 0 }, ...comp]).png().toFile(out);
console.log(out);
