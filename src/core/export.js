// STL (binary) and 3MF writers. 3MF can carry Bambu Studio per-zone modifier volumes (experimental).
import { zipSync, strToU8 } from 'fflate';

export function toSTL(mesh, name = 'footfit') {
  const { pos, idx } = mesh, n = idx.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = strToU8(`FootFit ${name}`.slice(0, 79)); new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, n, true); let o = 84;
  for (let t = 0; t < n; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...nn) || 1;
    for (const x of nn) { dv.setFloat32(o, x / l, true); o += 4; }
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, pos[q + k], true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

export function parseSTL(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const isAscii = new TextDecoder().decode(u8.slice(0, 5)) === 'solid' && !(u8.byteLength === 84 + dv.getUint32(80, true) * 50);
  const verts = [];
  if (isAscii) { const txt = new TextDecoder().decode(u8); const re = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g; let m; while ((m = re.exec(txt))) verts.push(+m[1], +m[2], +m[3]); }
  else { const n = dv.getUint32(80, true); for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const o = 84 + t * 50 + 12 + k * 12; verts.push(dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)); } }
  return weld(new Float32Array(verts));
}
export function weld(flat, eps = 1e-4) {
  const map = new Map(), pos = [], idx = [];
  for (let i = 0; i < flat.length; i += 3) {
    const k = `${Math.round(flat[i] / eps)},${Math.round(flat[i + 1] / eps)},${Math.round(flat[i + 2] / eps)}`;
    let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(flat[i], flat[i + 1], flat[i + 2]); } idx.push(j);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

const meshXML = (m) => {
  const v = [], t = [];
  for (let i = 0; i < m.pos.length; i += 3) v.push(`<vertex x="${m.pos[i].toFixed(4)}" y="${m.pos[i + 1].toFixed(4)}" z="${m.pos[i + 2].toFixed(4)}"/>`);
  for (let i = 0; i < m.idx.length; i += 3) t.push(`<triangle v1="${m.idx[i]}" v2="${m.idx[i + 1]}" v3="${m.idx[i + 2]}"/>`);
  return `<mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh>`;
};
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

// objects: [{name, mesh}] printed parts; modifiers: [{name, mesh, settings:{key:value}}] attached to the first object.
export function to3MF({ objects, modifiers = [], title = 'FootFit', meta = {} }) {
  let id = 1; const res = [], build = [], cfg = [];
  const main = objects.map((o) => ({ ...o, id: id++ }));
  const mods = modifiers.map((m) => ({ ...m, id: id++ }));
  for (const o of main) res.push(`<object id="${o.id}" type="model" name="${esc(o.name)}">${meshXML(o.mesh)}</object>`);
  for (const m of mods) res.push(`<object id="${m.id}" type="model" name="${esc(m.name)}">${meshXML(m.mesh)}</object>`);
  if (mods.length) {
    const asm = id++;
    res.push(`<object id="${asm}" type="model" name="${esc(main[0].name)}"><components><component objectid="${main[0].id}"/>${mods.map((m) => `<component objectid="${m.id}"/>`).join('')}</components></object>`);
    build.push(`<item objectid="${asm}"/>`);
    cfg.push(`<object id="${asm}"><metadata key="name" value="${esc(main[0].name)}"/><part id="${main[0].id}" subtype="normal_part"><metadata key="name" value="${esc(main[0].name)}"/></part>${mods.map((m) => `<part id="${m.id}" subtype="modifier_part"><metadata key="name" value="${esc(m.name)}"/>${Object.entries(m.settings || {}).map(([k, v]) => `<metadata key="${esc(k)}" value="${esc(v)}"/>`).join('')}</part>`).join('')}</object>`);
    for (const o of main.slice(1)) build.push(`<item objectid="${o.id}"/>`);
  } else for (const o of main) build.push(`<item objectid="${o.id}"/>`);
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">FootFit</metadata>${Object.entries(meta).map(([k, v]) => `<metadata name="${esc(k)}">${esc(v)}</metadata>`).join('')}<resources>${res.join('')}</resources><build>${build.join('')}</build></model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  if (cfg.length) files['Metadata/model_settings.config'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><config>${cfg.join('')}</config>`);
  return zipSync(files, { level: 6 });
}
