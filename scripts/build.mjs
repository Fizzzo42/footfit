// Builds the static site into dist/ (esbuild bundles; manifold wasm + thumbnails copied).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { build } from 'esbuild';
const D = 'dist/'; fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D + 'thumbs', { recursive: true });
const common = { bundle: true, format: 'esm', target: 'es2022', minify: true, sourcemap: false, external: ['node:module'], logLevel: 'warning', legalComments: 'none' };
await build({ ...common, entryPoints: ['web/src/app.js'], outfile: D + 'app.js' });
// wasm is cached for a day, so the glue code must ask for a content-hashed copy that matches it.
const WASM = 'node_modules/manifold-3d/manifold.wasm';
const wasmName = 'manifold-' + crypto.createHash('sha256').update(fs.readFileSync(WASM)).digest('hex').slice(0, 12) + '.wasm';
fs.copyFileSync(WASM, D + wasmName);
await build({ ...common, define: { __MANIFOLD_WASM__: JSON.stringify('/' + wasmName) }, entryPoints: ['web/src/compute.js'], outfile: D + 'compute.js' });
await build({ ...common, entryPoints: ['web/src/quality.js'], outfile: D + 'quality.js' });
for (const f of ['index.html', 'styles.css', 'icon.svg']) fs.copyFileSync('web/' + f, D + f);
fs.copyFileSync(WASM, D + 'manifold.wasm'); // legacy path for pages opened before a deploy
if (fs.existsSync('web/thumbs')) for (const f of fs.readdirSync('web/thumbs')) fs.copyFileSync('web/thumbs/' + f, D + 'thumbs/' + f);
fs.writeFileSync(D + 'robots.txt', 'User-agent: *\nAllow: /\n');
const size = (p) => fs.statSync(D + p).size; console.log('built', ['app.js', 'compute.js', 'manifold.wasm'].map((p) => `${p} ${(size(p) / 1024).toFixed(0)}k`).join(', '));
