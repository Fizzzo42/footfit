// Compute worker: scanning + shoe generation. Receives frames/bytes as transferred buffers, processes them in
// memory, returns ONLY derived data (foot model numbers, meshes, files). The app terminates this worker after
// every job, so no media survives in memory either. No network access is used here.
import { initManifold, meshOf, mirrorY, loftMesh } from '../../src/core/geometry.js';
import { buildShoe, buildFitTest, validateMesh, applyPlacement, to3MF, toSTL, clearanceMap, footSectionsForMesh, measureFoot, makeLast, validateFoot } from '../../src/core/index.js';
import { scanPhotos } from '../../src/scan/pipeline.js';
import { scanVideo } from '../../src/scan/video.js';
import { parseMeshFile, footFromMesh } from '../../src/scan/mesh-import.js';
import ManifoldModule from 'manifold-3d/manifold.js';

let ready = null;
const manifold = () => (ready ||= initManifold(async () => (arg = {}) => ManifoldModule({ ...arg, locateFile: () => new URL('/manifold.wasm', self.location.origin).href })));
const img = (o) => (o ? { width: o.width, height: o.height, data: new Uint8ClampedArray(o.buffer) } : null);
const post = (msg, transfer = []) => self.postMessage(msg, transfer);

function footMesh(foot, side) {
  const fm = footSectionsForMesh(foot); const m = loftMesh(fm.xs, fm.secs);
  let pos = Float32Array.from(m.vertProperties); const idx = Uint32Array.from(m.triVerts);
  if (side === 'R') { pos = pos.slice(); for (let i = 1; i < pos.length; i += 3) pos[i] = -pos[i]; for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; } }
  return { pos, idx };
}

self.onmessage = async (ev) => {
  const { id, job, args } = ev.data;
  const progress = (p) => post({ id, progress: p });
  try {
    let out;
    if (job === 'scanPhotos') {
      const r = scanPhotos({ top: img(args.top), side: img(args.side) }, args.opts);
      args.top = args.side = null; // drop the pixels immediately
      out = r.ok ? { ok: true, foot: r.foot, measurements: r.measurements, warnings: r.warnings, sideOk: r.sideOk, sideReason: r.sideReason, focal: r.focal } : r;
    } else if (job === 'scanVideo') {
      const top = args.top.map(img), side = args.side.map(img); args.top = args.side = null;
      const r = scanVideo({ topFrames: top, sideFrames: side }, { ...args.opts, onProgress: progress });
      top.length = 0; side.length = 0;
      out = r.ok ? { ok: true, foot: r.foot, measurements: r.measurements, framesUsed: r.framesUsed, framesAnalysed: r.framesAnalysed, sideFramesUsed: r.sideFramesUsed, sideReason: r.sideReason, focal: r.focal, spread: r.spread } : r;
    } else if (job === 'import3d') {
      const mesh = parseMeshFile(args.name, args.bytes); args.bytes = null;
      const r = footFromMesh(mesh, { side: args.side });
      out = { ok: true, foot: r.foot, measurements: r.measurements, units: r.units, sideCheck: r.sideCheck };
    } else if (job === 'footMesh') {
      const m = footMesh(args.foot, args.side); out = { ok: true, mesh: m, measurements: measureFoot(args.foot), valid: validateFoot(args.foot) };
      if (args.lastOpts) { const last = makeLast(args.foot, args.lastOpts); const c = clearanceMap(args.foot, last); out.clearance = { per: Float32Array.from(c.per), stats: c.stats, toeTip: c.toeTip, heelBack: c.heelBack }; }
    } else if (job === 'build' || job === 'fittest') {
      await manifold(); progress({ stage: 'geometry' });
      const { foot, design, adjust, side, withModifiers } = args;
      let mesh, mods = null, info = {}, clearance = null;
      if (job === 'build') {
        const r = buildShoe(foot, design, adjust, { withModifiers });
        mesh = meshOf(r.shoe); if (side === 'R') mesh = mirrorY(mesh);
        if (r.modifiers) mods = r.modifiers.map((m) => ({ ...m, mesh: side === 'R' ? mirrorY(meshOf(m.mesh)) : meshOf(m.mesh) }));
        const c = clearanceMap(foot, r.last); clearance = { per: Float32Array.from(c.per), stats: c.stats, toeTip: c.toeTip, heelBack: c.heelBack };
        info = { design: r.design };
      } else { const ft = buildFitTest(foot, design, adjust); mesh = meshOf(ft.part); if (side === 'R') mesh = mirrorY(mesh); info = ft.info; }
      progress({ stage: 'validate' });
      const v = validateMesh(mesh);
      const placed = applyPlacement(mesh, v.placement);
      const name = args.name || 'footfit';
      const f3mf = to3MF({ objects: [{ name, mesh: placed }], title: name });
      const fstl = toSTL(placed, name);
      const fz = mods ? to3MF({ objects: [{ name, mesh: placed }], modifiers: mods.map((m) => ({ ...m, mesh: applyPlacement(m.mesh, v.placement) })), title: name }) : null;
      const viewMesh = { pos: Float32Array.from(mesh.pos), idx: Uint32Array.from(mesh.idx) };
      out = { ok: true, validation: v, info, clearance, files: { '3mf': f3mf, stl: fstl, zones: fz }, mesh: viewMesh, footMesh: footMesh(foot, side) };
    } else throw new Error('unknown job');
    post({ id, result: out });
  } catch (e) { post({ id, result: { ok: false, reason: String(e && e.message || e) } }); }
};
