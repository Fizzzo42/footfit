// FootFit Worker: serves static files only. There is deliberately NO endpoint that accepts data:
// every non-GET/HEAD request is rejected, request bodies are never read, nothing is logged or stored.
import { HEADERS } from './headers.js';
export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', ...HEADERS } });
    const url = new URL(request.url);
    const res = await env.ASSETS.fetch(new Request(url.origin + url.pathname, { method: request.method }));
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
    if (/\.(wasm|png|svg)$/.test(url.pathname)) out.headers.set('Cache-Control', 'public, max-age=86400');
    else out.headers.set('Cache-Control', 'no-cache');
    return out;
  },
};
