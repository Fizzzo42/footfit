import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import crypto from 'node:crypto';

test('compute worker loads the content-hashed wasm that matches its glue code', { skip: !fs.existsSync('dist/compute.js') }, () => {
  const wasm = fs.readFileSync('node_modules/manifold-3d/manifold.wasm');
  const name = 'manifold-' + crypto.createHash('sha256').update(wasm).digest('hex').slice(0, 12) + '.wasm';
  assert.ok(fs.readFileSync('dist/' + name).equals(wasm));
  assert.ok(fs.readFileSync('dist/compute.js', 'utf8').includes('/' + name));
});
