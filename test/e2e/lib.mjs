// Shared e2e helpers: launch Chromium, record every network request (for the privacy audit), collect errors.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
// Google Chrome is preferred because the video scan fixtures are H.264 (preinstalled on GitHub's ubuntu runners).
const executablePath = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
export const CI_MODE = !!process.env.FOOTFIT_E2E_OUT;
export const outFile = (name) => (CI_MODE ? process.env.FOOTFIT_E2E_OUT : 'samples') + '/' + name;
export const originOf = (srv) => 'http://127.0.0.1:' + srv.address().port;
export async function launch({ fakeVideo = null, mobile = true } = {}) {
  const args = ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  if (fakeVideo) args.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${fakeVideo}`);
  const browser = await chromium.launch({ executablePath, headless: true, args });
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : { viewport: { width: 1280, height: 900 } });
  if (fakeVideo) await ctx.grantPermissions(['camera']);
  const page = await ctx.newPage(); const requests = [], errors = [];
  page.on('request', (r) => requests.push({ method: r.method(), url: r.url(), postBytes: (r.postDataBuffer() || Buffer.alloc(0)).length, type: r.resourceType(), t: Date.now() }));
  ctx.on('request', (r) => { if (!requests.find((q) => q.url === r.url() && q.t > Date.now() - 50)) { /* worker requests are reported on ctx too */ } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  return { browser, ctx, page, requests, errors };
}
// Privacy audit: every request must be a same-origin GET without body, and no request after `since` may be
// anything but known static assets.
export function auditRequests(requests, origin, since = 0) {
  const bad = [];
  for (const r of requests) {
    const u = new URL(r.url);
    if (u.protocol === 'blob:' || u.protocol === 'data:') continue;
    if (u.origin !== origin) bad.push(['foreign-origin', r]);
    if (r.method !== 'GET' && r.method !== 'HEAD') bad.push(['non-GET', r]);
    if (r.postBytes > 0) bad.push(['has-body', r]);
    if (r.t >= since && !/\/(app\.js|compute\.js|quality\.js|manifold(-[0-9a-f]{12})?\.wasm|styles\.css|icon\.svg|index\.html|thumbs\/[\w-]+\.png)?$/.test(u.pathname)) bad.push(['unexpected-path', r]);
  }
  return bad;
}
export async function storageAudit(page) {
  return page.evaluate(async () => {
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const dump = JSON.stringify(ls);
    const idb = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
    const cacheKeys = self.caches ? await caches.keys() : [];
    let opfs = []; try { const r = await navigator.storage.getDirectory(); for await (const k of r.keys()) opfs.push(k); } catch { /* */ }
    const mediaLike = /data:image|data:video|base64,|\/9j\/|iVBORw0KGgo|AAAAIGZ0eXA/.test(dump);
    return { lsKeys: Object.keys(ls), lsBytes: dump.length, idb, cacheKeys, opfs, mediaLike, sessionKeys: Object.keys(sessionStorage), live: window.__footfitLive ? window.__footfitLive() : null };
  });
}
