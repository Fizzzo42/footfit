// Local static server for dist/ with the same headers/method policy as the Worker. Logs request metadata
// (method, path, body length) to stdout so the e2e privacy test can assert that nothing is uploaded.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { HEADERS } from '../worker/headers.js';
const isMain = import.meta.url === `file://${process.argv[1]}`;
const root = path.resolve((isMain && process.argv[2]) || 'dist'), port = +((isMain && process.argv[3]) || process.env.PORT || 8787);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.json': 'application/json' };
export const log = [];
const srv = http.createServer((req, res) => {
  let n = 0; req.on('data', (c) => { n += c.length; });
  req.on('end', () => {
    log.push({ method: req.method, url: req.url, bodyBytes: n });
    if (process.env.SERVE_LOG) console.log(JSON.stringify({ method: req.method, url: req.url, bodyBytes: n }));
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS); return res.end(); }
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, HEADERS); return res.end('not found'); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(f));
  });
});
export function start() { return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv))); }
if (isMain) start().then(() => console.log(`serving ${root} on http://127.0.0.1:${port}`));
