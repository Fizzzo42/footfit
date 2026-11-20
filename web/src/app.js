// FootFit web app (vanilla JS). All processing is client-side; see media.js / store.js for the privacy rules.
import { t, setLang, lang, STR } from './i18n.js';
import * as store from './store.js';
import { decodePhoto, decodeVideo, openCamera, releaseAll, liveCount } from './media.js';
window.__footfitLive = liveCount; // read-only counter of in-memory media holders (used by the privacy self-test)
import { createViewer } from './viewer.js';
import { SHOE_TYPES, OPTIONS } from '../../src/core/types.js';
import { PRESETS, randomDesign } from '../../src/core/presets.js';
import { applyFeedback, FEEDBACK_ZONES } from '../../src/core/feedback.js';
import { measureFoot, setMeasurement, footFromParams, defaultParams } from '../../src/core/foot.js';
import { sizeLabels } from '../../src/core/sizes.js';
import { clearanceColor } from '../../src/core/fit.js';

// ---------- tiny DOM helper (text is always set via textContent -> no HTML injection) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') el.style.cssText = v; else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(9)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const $app = () => document.getElementById('app');
let cleanup = []; // per-screen disposers (viewers, cameras)
function screen(...kids) { for (const f of cleanup.splice(0)) try { f(); } catch { /* */ } const a = $app(); a.replaceChildren(header(), h('main', {}, ...kids), footer()); window.scrollTo(0, 0); }
const go = (hash) => { location.hash = hash; };
function toast(msg) { const el = h('div', { class: 'toast', role: 'status' }, msg); document.body.append(el); setTimeout(() => el.remove(), 3500); }

// ---------- compute worker (fresh per job, terminated afterwards -> memory incl. any media freed) ----------
function runJob(job, args, transfer = [], onProgress = null) {
  return new Promise((resolve) => {
    const w = new Worker('/compute.js', { type: 'module' });
    const id = Math.random();
    w.onmessage = (e) => { if (e.data.id !== id) return; if (e.data.progress) { onProgress && onProgress(e.data.progress); return; } w.terminate(); resolve(e.data.result); };
    w.onerror = (e) => { w.terminate(); resolve({ ok: false, reason: e.message || 'worker-error' }); };
    w.postMessage({ id, job, args }, transfer);
  });
}

// ---------- units ----------
function fmtSize(mm) {
  const s = sizeLabels(mm), st = store.state();
  if (st.unit === 'mm') return `${Math.round(mm)} mm`;
  if (st.unit === 'UK') return `UK ${s.uk}`;
  if (st.unit === 'US') return `US ${st.usGender === 'w' ? s.usW + ' W' : s.usM + ' M'}`;
  return `EU ${s.eu}`;
}
const mm = (v) => `${(+v).toFixed(1)} mm`;

// ---------- chrome ----------
function header() {
  const st = store.state(), p = store.active();
  return h('header', {},
    h('a', { href: '#/', class: 'brand', 'aria-label': 'FootFit' }, h('span', { class: 'logo' }, '◗'), 'FootFit'),
    p ? h('a', { href: '#/profile', class: 'pill' }, p.name) : null,
    h('div', { class: 'spacer' }),
    h('select', { 'aria-label': t('units'), onchange: (e) => { st.unit = e.target.value; store.save(); render(); } }, ...['EU', 'UK', 'US', 'mm'].map((u) => h('option', { value: u, selected: st.unit === u }, u))),
    h('select', { 'aria-label': t('lang'), onchange: (e) => { st.lang = e.target.value; store.save(); setLang(st.lang); render(); } }, h('option', { value: 'en', selected: lang() === 'en' }, 'EN'), h('option', { value: 'de', selected: lang() === 'de' }, 'DE')));
}
function footer() {
  return h('footer', {}, h('p', {}, '🔒 ', t('footer')), h('nav', {}, h('a', { href: '#/privacy' }, t('privacyPage')), ' · ', h('a', { href: '#/print' }, t('printGuide')), ' · ', h('a', { href: '#/accuracy' }, lang() === 'de' ? 'Genauigkeit' : 'Accuracy')));
}

// ---------- screens ----------
function home() {
  const st = store.state(), ps = Object.values(st.profiles);
  const form = h('form', { class: 'card row', onsubmit: (e) => { e.preventDefault(); const n = e.target.elements.name.value.trim(); store.newProfile(n || (lang() === 'de' ? 'Ich' : 'Me')); go('#/profile'); } },
    h('input', { name: 'name', placeholder: t('profileName'), maxlength: 60, 'aria-label': t('profileName') }), h('button', { class: 'primary' }, ps.length ? t('create') : t('start')));
  screen(
    h('section', { class: 'hero' }, h('h1', {}, t('tagline')), h('p', { class: 'muted' }, '🔒 ', t('privacyShort'))),
    h('section', { class: 'steps' }, ...[1, 2, 3].map((i) => h('div', { class: 'card step' }, h('h3', {}, t(`onb${i}t`)), h('p', {}, t(`onb${i}`))))),
    ps.length ? h('section', {}, h('h2', {}, t('profiles')), h('div', { class: 'list' }, ...ps.map((p) => h('button', { class: 'card item', onclick: () => { st.active = p.id; store.save(); go('#/profile'); } }, h('b', {}, p.name), h('span', { class: 'muted' }, ['L', 'R'].map((s) => (p.feet[s] ? `${t(s)} ${fmtSize(p.feet[s].length)}` : `${t(s)} –`)).join(' · ')))))) : null,
    h('section', {}, h('h2', {}, t('newProfile')), form));
}

function footCard(p, side) {
  const f = p.feet[side], m = f ? measureFoot(f) : null;
  return h('div', { class: 'card foot' },
    h('h3', {}, t(side === 'L' ? 'left' : 'right')),
    f ? h('div', {}, h('div', { class: 'big' }, fmtSize(f.length)), h('p', { class: 'muted' }, `${mm(m.length)} · ${t('ballWidth')} ${mm(m.ballWidth)}`), h('p', { class: 'muted small' }, sourceLabel(f.source)),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: `#/foot/${side}` }, t('view3d') + ' / ' + t('edit')), h('a', { class: 'btn ghost', href: `#/scan/${side}` }, t('rescan'))))
      : h('div', {}, h('p', { class: 'muted' }, t('notScanned')), h('div', { class: 'row wrap' }, h('a', { class: 'btn primary', href: `#/scan/${side}` }, t('scan')),
        p.feet[side === 'L' ? 'R' : 'L'] ? h('button', { class: 'btn ghost small', id: `mirror-${side}`, onclick: () => { const o = JSON.parse(JSON.stringify(p.feet[side === 'L' ? 'R' : 'L'])); o.side = side; o.source = 'mirror'; p.feet[side] = o; store.addRevision(p, side, t('mirrored')); store.save(); render(); } }, t('useMirror')) : null)));
}
const sourceLabel = (s) => ({ 'video-top+side': 'Video (top + side)', 'video-top': 'Video (top)', 'photo-top+side': 'Photos (top + side)', 'photo-top': 'Photo (top)', scan3d: '3D scan', mirror: t('mirrored'), manual: lang() === 'de' ? 'Manuell' : 'Manual', params: 'Manual' }[s] || s || '');

function profile() {
  const p = store.active(); if (!p) return go('#/');
  const diff = p.feet.L && p.feet.R ? Math.abs(p.feet.L.length - p.feet.R.length) : null;
  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { store.importProfile(await f.text()); toast(t('imported')); go('#/profile'); render(); } catch (err) { toast(String(err.message)); } e.target.value = ''; } });
  screen(
    h('h1', {}, p.name), h('p', { class: 'muted' }, t('lr')),
    h('div', { class: 'grid2' }, footCard(p, 'L'), footCard(p, 'R')),
    diff !== null ? h('p', { class: 'muted' }, `${t('diffLR')}: ${diff.toFixed(1)} mm`) : null,
    h('div', { class: 'row wrap' },
      h('a', { class: 'btn primary', href: '#/design' }, '👟 ', t('design')),
      h('a', { class: 'btn', href: '#/fittest' }, '📏 ', t('fitTest'))),
    h('details', { class: 'card' }, h('summary', {}, t('settings')),
      h('div', { class: 'row wrap' },
        h('label', {}, 'US ', h('select', { onchange: (e) => { store.state().usGender = e.target.value; store.save(); render(); } }, h('option', { value: 'm', selected: store.state().usGender === 'm' }, 'Men'), h('option', { value: 'w', selected: store.state().usGender === 'w' }, 'Women'))),
        h('button', { class: 'btn', onclick: () => download(`footfit-${p.name}.json`, new Blob([store.exportProfile(p)], { type: 'application/json' })) }, t('exportProfile')),
        h('button', { class: 'btn', onclick: () => fileIn.click() }, t('importProfile')), fileIn,
        h('button', { class: 'btn danger', onclick: () => { if (confirm(`${t('deleteProfile')}: ${p.name}?`)) { store.deleteProfile(p.id); go('#/'); } } }, t('deleteProfile')))),
    h('p', {}, h('a', { href: '#/', class: 'muted' }, '← ', t('profiles'))));
}

// ---------- scanning ----------
let scanCtx = null; // { side, method, paper, top, side, f35... } lives only during a measurement
function scan(side) {
  const p = store.active(); if (!p) return go('#/');
  if (!sessionAccepted()) return privacyGate(() => scan(side));
  scanCtx = { side, paper: p.paper || 'A4', method: null };
  const paperSel = h('select', { onchange: (e) => { scanCtx.paper = e.target.value; p.paper = e.target.value; store.save(); } }, ...['A4', 'Letter', 'Legal', 'A3'].map((x) => h('option', { value: x, selected: scanCtx.paper === x }, x)));
  const m = (id, icon, title, sub, fn) => h('button', { class: 'card method', id: `m-${id}`, onclick: fn }, h('span', { class: 'ico' }, icon), h('span', {}, h('b', {}, title), h('br'), h('span', { class: 'muted small' }, sub)));
  screen(h('h1', {}, `${t('scan')}: ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(),
    h('label', { class: 'row' }, t('paper'), ' ', paperSel),
    h('h2', {}, t('method')),
    m('video', '🎥', t('mVideo'), t('mVideoSub'), () => videoScreen(side)),
    m('photo', '📷', t('mPhoto'), t('mPhotoSub'), () => photoScreen(side)),
    m('import', '🧊', t('mImport'), t('mImportSub'), () => importScreen(side)),
    m('manual', '✏️', t('mManual'), t('mManualSub'), () => manualScreen(side)));
}
const privacyBox = () => h('div', { class: 'card privacy', role: 'note' }, h('b', {}, '🔒 ', t('privacyNoticeTitle')), h('p', {}, t('privacyNotice')));
let accepted = false; const sessionAccepted = () => accepted; // re-asked every page load, never persisted
function privacyGate(next) {
  screen(h('h1', {}, t('privacyNoticeTitle')), h('div', { class: 'card privacy' }, h('p', {}, t('privacyNotice')), h('p', {}, h('a', { href: '#/privacy' }, t('privacyPage')))), h('button', { class: 'primary', id: 'accept-privacy', onclick: () => { accepted = true; next(); } }, t('privacyAccept')));
}
function setupList() { return h('ol', { class: 'card setup' }, h('li', {}, t('setup1')), h('li', {}, t('setup2')), h('li', {}, t('setup3'))); }
function illus(kind) { // simple instructive SVGs (original)
  const s = kind === 'top' ? '<svg viewBox="0 0 200 120" aria-hidden="true"><rect x="0" y="0" width="14" height="120" fill="#9aa"/><rect x="14" y="30" width="150" height="72" fill="#fff" stroke="#888"/><path d="M16 60 q0-20 30-20 l70 4 q30 2 40 14 q-6 14-40 16 l-70 4 q-30 0-30-18z" fill="#e2b59a"/><path d="M60 8 q40-10 80 6" fill="none" stroke="#1d7a6f" stroke-width="3" stroke-dasharray="5 4" marker-end="url(#a)"/><rect x="92" y="0" width="16" height="26" rx="3" fill="#333"/><defs><marker id="a" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0L8 4L0 8z" fill="#1d7a6f"/></marker></defs></svg>'
    : '<svg viewBox="0 0 200 120" aria-hidden="true"><rect x="0" y="100" width="200" height="20" fill="#b8956a"/><rect x="0" y="0" width="200" height="100" fill="#cfd6dc"/><rect x="30" y="35" width="140" height="65" fill="#fff" stroke="#888"/><path d="M40 100 q0-8 20-10 l70-12 q14-14 22-8 l2 30z" fill="#e2b59a"/><rect x="150" y="10" width="16" height="70" fill="#d4a58a"/><rect x="92" y="104" width="22" height="12" rx="2" fill="#333"/></svg>';
  const d = h('div', { class: 'illus' }); d.innerHTML = s; return d; // static, trusted markup
}
function busy(msg) { const b = h('div', { class: 'busy', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'spinner' }), h('p', { id: 'busy-msg' }, msg)); document.body.append(b); return { set: (m) => { b.querySelector('#busy-msg').textContent = m; }, done: () => b.remove() }; }

function videoScreen(side) {
  const st = { top: null, side: null };
  const status = h('p', { class: 'muted', id: 'vstatus' });
  const pick = (which) => h('input', { type: 'file', accept: 'video/*', capture: 'environment', id: `video-${which}`, class: 'file', onchange: (e) => { st[which] = e.target.files[0] || null; e.target.value = ''; upd(); } });
  const upd = () => { status.textContent = `${t('topClipT')}: ${st.top ? '✓' : '–'} · ${t('sideClipT')}: ${st.side ? '✓' : '–'}`; go_.disabled = !st.top; };
  const go_ = h('button', { class: 'primary', id: 'analyse', disabled: true, onclick: async () => {
    const files = { ...st }; st.top = st.side = null; // drop File references right away
    const b = busy(t('loadingFrames'));
    try {
      const top = await decodeVideo(files.top, { n: 14, onFrame: (i, n) => b.set(`${t('loadingFrames')} ${i}/${n}`) });
      const sideF = files.side ? await decodeVideo(files.side, { n: 6 }) : [];
      files.top = files.side = null;
      b.set(t('analysing'));
      const r = await runJob('scanVideo', { top, side: sideF, opts: { foot: side, paper: scanCtx.paper } }, [...top, ...sideF].map((f) => f.buffer), (p) => b.set(`${t('analysing')} ${p.stage === 'top' ? '1' : '2'}/2 · ${p.k + 1}/${p.n}`));
      top.length = 0; sideF.length = 0; releaseAll();
      b.done(); finishScan(side, r);
    } catch (e) { releaseAll(); b.done(); finishScan(side, { ok: false, reason: e.message }); }
  } });
  go_.append('🔍 ' + t('analyse'));
  screen(h('h1', {}, `${t('mVideo')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(), setupList(),
    h('div', { class: 'card' }, h('h3', {}, t('topClipT'), ' ', h('span', { class: 'badge' }, t('recommended'))), illus('top'), h('p', {}, t('topClip')), h('label', { class: 'btn primary file-label' }, '🎥 ', t('recordTop'), pick('top'))),
    h('div', { class: 'card' }, h('h3', {}, t('sideClipT'), ' ', h('span', { class: 'badge' }, t('optional'))), illus('side'), h('p', {}, t('sideClip')), h('label', { class: 'btn file-label' }, '🎥 ', t('recordSide'), pick('side'))),
    status, h('div', { class: 'row wrap' }, go_, h('button', { class: 'btn ghost', id: 'live', onclick: () => liveScreen(side) }, '📡 ', t('liveCam')), h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back'))));
  upd();
}

async function liveScreen(side) {
  const video = h('video', { class: 'live', playsinline: true, muted: true, autoplay: true });
  const info = h('p', { class: 'muted' }, t('liveHint')); const stage = { k: 'top', top: [], side: [] };
  let cam = null;
  const btn = h('button', { class: 'primary', id: 'live-start' }, t('liveStart'));
  const finish = async () => {
    const top = stage.top, sideF = stage.side; cam && cam.close(); cam = null; releaseAll();
    const b = busy(t('analysing'));
    const r = await runJob('scanVideo', { top, side: sideF, opts: { foot: side, paper: scanCtx.paper } }, [...top, ...sideF].map((f) => f.buffer), (p) => b.set(`${t('analysing')} ${p.k + 1}/${p.n}`));
    stage.top = []; stage.side = []; b.done(); finishScan(side, r);
  };
  btn.onclick = () => {
    if (!cam) return;
    const n = stage.k === 'top' ? 14 : 6; btn.disabled = true;
    cam.start(n, 330, (i) => { info.textContent = `${stage.k === 'top' ? t('topClipT') : t('sideClipT')}: ${i}/${n} ${t('frames')}`; if (i >= n) {
      stage[stage.k] = cam.frames.splice(0); btn.disabled = false;
      if (stage.k === 'top') { stage.k = 'side'; btn.textContent = `${t('liveStart')} · ${t('sideClipT')}`; info.textContent = t('sideClip'); skip.hidden = false; } else finish();
    } });
  };
  const skip = h('button', { class: 'btn', hidden: true, id: 'live-skip-side', onclick: finish }, t('done'));
  screen(h('h1', {}, t('liveCam')), privacyBox(), h('div', { class: 'cam' }, video, h('div', { class: 'guide' })), info, h('p', {}, t('topClip')), h('div', { class: 'row wrap' }, btn, skip, h('button', { class: 'btn ghost', onclick: () => { cam && cam.close(); releaseAll(); videoScreen(side); } }, t('cancel'))));
  cleanup.push(() => { cam && cam.close(); releaseAll(); });
  try { cam = await openCamera(video); } catch (e) { info.textContent = `Camera: ${e.message}`; }
}

function photoScreen(side) {
  const st = { top: null, side: null };
  const status = h('p', { class: 'muted' });
  const pick = (which) => h('input', { type: 'file', accept: 'image/*', capture: 'environment', id: `photo-${which}`, class: 'file', onchange: (e) => { st[which] = e.target.files[0] || null; e.target.value = ''; upd(); } });
  const upd = () => { status.textContent = `${t('topPhoto')}: ${st.top ? '✓' : '–'} · ${t('sidePhoto')}: ${st.side ? '✓' : '–'}`; go_.disabled = !st.top; };
  const go_ = h('button', { class: 'primary', id: 'analyse', disabled: true, onclick: async () => {
    const files = { ...st }; st.top = st.side = null; const b = busy(t('analysing'));
    try {
      const top = await decodePhoto(files.top), sideP = files.side ? await decodePhoto(files.side) : null; files.top = files.side = null;
      const r = await runJob('scanPhotos', { top, side: sideP, opts: { foot: side, paper: scanCtx.paper, f35Top: top.f35, f35Side: sideP && sideP.f35 } }, [top.buffer, ...(sideP ? [sideP.buffer] : [])]);
      releaseAll(); b.done(); finishScan(side, r);
    } catch (e) { releaseAll(); b.done(); finishScan(side, { ok: false, reason: e.message }); }
  } });
  go_.append('🔍 ' + t('analyse'));
  screen(h('h1', {}, `${t('mPhoto')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(), setupList(),
    h('div', { class: 'card' }, h('h3', {}, t('topPhoto')), illus('top'), h('p', {}, t('topPhotoSub')), h('label', { class: 'btn primary file-label' }, '📷 ', t('choosePhoto'), pick('top'))),
    h('div', { class: 'card' }, h('h3', {}, t('sidePhoto'), ' ', h('span', { class: 'badge' }, t('recommended'))), illus('side'), h('p', {}, t('sidePhotoSub')), h('label', { class: 'btn file-label' }, '📷 ', t('choosePhoto'), pick('side'))),
    status, h('div', { class: 'row' }, go_, h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back'))));
  upd();
}

function importScreen(side) {
  const inp = h('input', { type: 'file', accept: '.obj,.ply,.stl', id: 'mesh-file', class: 'file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; const b = busy(t('analysing'));
    let bytes = await f.arrayBuffer();
    const r = await runJob('import3d', { name: f.name, bytes, side }, [bytes]); bytes = null; b.done(); finishScan(side, r);
  } });
  screen(h('h1', {}, `${t('mImport')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(),
    h('div', { class: 'card' }, h('p', {}, lang() === 'de' ? 'Scanne den stehenden Fuss mit einer Scan-App (z. B. Polycam, Scaniverse – Fotogrammetrie-Modus funktioniert auch ohne LiDAR) inklusive etwas Boden rundherum. Exportiere als OBJ, PLY oder STL (USDZ zuerst in der App umwandeln).' : 'Scan your standing foot with a scanning app (e.g. Polycam or Scaniverse — photo mode works without LiDAR), including some floor around it. Export as OBJ, PLY or STL (convert USDZ in the app first).'),
      h('label', { class: 'btn primary file-label' }, '🧊 ', 'OBJ / PLY / STL', inp)),
    h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back')));
}

function manualScreen(side) {
  const fld = (k, ph, req) => h('label', { class: 'field' }, t(k), h('input', { name: 'f_' + k, type: 'number', step: 'any', min: 0, inputmode: 'decimal', placeholder: ph, required: req }));
  const form = h('form', { class: 'card', onsubmit: (e) => {
    e.preventDefault(); const v = (k) => { const x = parseFloat(e.target.elements['f_' + k].value); return isFinite(x) && x > 0 ? x : null; };
    const L = v('length'); if (!L || L < 150 || L > 360) return toast('Length 150–360 mm');
    const pr = { ...defaultParams(L, side) }; const bw = v('ballWidth'); if (bw) pr.ballWidth = bw; pr.heelWidth = v('heelWidth') || 0.66 * pr.ballWidth;
    for (const k of ['archHeight', 'instepHeight', 'toeBoxHeight']) if (v(k)) pr[k] = v(k); pr.toeShape = e.target.elements.toeShape.value;
    const f = footFromParams(pr); f.side = side; f.source = 'manual'; f.estimated = { archHeight: !v('archHeight'), dorsal: !v('instepHeight'), heelWidth: !v('heelWidth') };
    finishScan(side, { ok: true, foot: f, measurements: measureFoot(f) });
  } }, h('p', { class: 'muted' }, t('manualSub')), fld('length', 'e.g. 262', true), fld('ballWidth', 'e.g. 100'), fld('heelWidth', ''), fld('archHeight', ''), fld('instepHeight', ''), fld('toeBoxHeight', ''),
    h('label', { class: 'field' }, t('toeShape'), h('select', { name: 'toeShape' }, ...['egyptian', 'greek', 'roman'].map((s) => h('option', { value: s }, t(s))))), h('p', { class: 'muted small' }, t('heelTip')), h('button', { class: 'primary' }, t('save')));
  screen(h('h1', {}, t('manualTitle')), form, h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back')));
}

function finishScan(side, r) {
  scanCtx = null;
  if (!r || !r.ok) { const why = (r && (STR[lang()].reasons[r.reason] || r.reason)) || '?'; screen(h('h1', {}, t('scanFailed')), h('div', { class: 'card error', id: 'scan-error' }, why), h('p', { class: 'muted' }, t('mediaReleased')), h('a', { class: 'btn primary', href: `#/scan/${side}` }, t('retry'))); return; }
  const p = store.active(); const f = r.foot; f.side = side; p.feet[side] = f; store.addRevision(p, side, `${sourceLabel(f.source)}`, { measurements: r.measurements }); store.save();
  sessionStorage.setItem('footfit.lastScan', JSON.stringify({ side, framesUsed: r.framesUsed ?? null, warnings: r.warnings || [], sideOk: r.sideOk ?? (r.sideFramesUsed ? true : null), focal: r.focal || null, spread: r.spread || null }));
  go(`#/foot/${side}`);
}

// ---------- foot view + manual correction ----------
function footView(side) {
  const p = store.active(); if (!p || !p.feet[side]) return go('#/profile');
  const f = p.feet[side], m = measureFoot(f), est = f.estimated || {};
  let info = null; try { info = JSON.parse(sessionStorage.getItem('footfit.lastScan') || 'null'); } catch { /* */ } sessionStorage.removeItem('footfit.lastScan');
  const vdiv = h('div', { class: 'viewer', id: 'foot-viewer' }); let viewer = null;
  const rows = [['length', false], ['ballWidth', false], ['heelWidth', est.heelWidth], ['instepHeight', est.dorsal], ['toeBoxHeight', est.dorsal], ['archHeight', est.archHeight]];
  const form = h('form', { class: 'card', id: 'measure-form', onsubmit: (e) => {
    e.preventDefault(); let g = f; const ne = { ...est };
    for (const [k] of rows) { const v = parseFloat(e.target.elements['f_' + k].value); if (isFinite(v) && Math.abs(v - measureFoot(g)[k]) > 0.05) { g = setMeasurement(g, k, v); if (k === 'heelWidth') ne.heelWidth = false; if (k === 'archHeight') ne.archHeight = false; if (k === 'instepHeight' || k === 'toeBoxHeight') ne.dorsal = false; } }
    g.estimated = ne; g.side = side; g.source = f.source; p.feet[side] = g; store.addRevision(p, side, lang() === 'de' ? 'Manuelle Korrektur' : 'Manual correction', { measurements: measureFoot(g) }); store.save(); toast('✓'); render();
  } },
  h('table', { class: 'meas' }, h('tbody', {}, ...rows.map(([k, e]) => h('tr', {}, h('th', {}, t(k)), h('td', {}, h('input', { name: 'f_' + k, type: 'number', step: 'any', value: m[k].toFixed(1), 'aria-label': t(k) }), ' mm'), h('td', {}, h('span', { class: e ? 'badge warn' : 'badge ok' }, e ? t('estimated') : t('measured'))))),
    h('tr', {}, h('th', {}, t('ballGirth')), h('td', { colspan: 2 }, mm(m.ballGirth))), h('tr', {}, h('th', {}, t('instepGirth')), h('td', { colspan: 2 }, mm(m.instepGirth))),
    h('tr', {}, h('th', {}, t('toeShape')), h('td', { colspan: 2 }, t(m.toeShape))), h('tr', {}, h('th', {}, t('size')), h('td', { colspan: 2 }, (() => { const s = sizeLabels(m.length); return `EU ${s.eu} · UK ${s.uk} · US M ${s.usM} / W ${s.usW} · ${Math.round(m.length)} mm`; })())))),
  h('button', { class: 'primary' }, t('save')));
  const notes = [];
  if (info) { if (info.framesUsed) notes.push(`${info.framesUsed} ${t('frames')}`); if (info.focal) notes.push(`focal: ${info.focal.source || info.focal.top || ''}`); if (info.spread) notes.push(`±${(info.spread.length / 2).toFixed(1)} mm`); for (const w of info.warnings || []) notes.push(t(`warn.${w}`)); }
  screen(h('h1', {}, `${t('resultTitle')} · ${t(side === 'L' ? 'left' : 'right')}`),
    info && f.source !== 'manual' ? h('p', { class: 'card ok', id: 'scan-ok' }, '✓ ', t('mediaReleased'), notes.length ? ' · ' + notes.join(' · ') : '') : null,
    vdiv, form,
    (est.heelWidth || est.archHeight || est.dorsal) ? h('div', { class: 'card note' }, h('p', {}, t('estimatedNote')), est.heelWidth ? h('p', { class: 'small' }, t('heelTip')) : null, est.archHeight ? h('p', { class: 'small' }, t('archTip')) : null) : null,
    h('div', { class: 'row wrap' }, h('a', { class: 'btn primary', href: '#/design' }, t('design')), h('a', { class: 'btn', href: '#/profile' }, t('back'))));
  runJob('footMesh', { foot: f, side }).then((r) => { if (!r.ok || !document.body.contains(vdiv)) return; viewer = createViewer(vdiv); cleanup.push(() => viewer.dispose()); viewer.set([{ ...r.mesh, color: 0xe2b59a }]); });
}

// ---------- design ----------
function design() {
  const p = store.active(); if (!p) return go('#/');
  const d = p.design = p.design || { type: 'sneaker' }; let side = d.side || (p.feet.R ? 'R' : 'L');
  if (!p.feet.L && !p.feet.R) { screen(h('h1', {}, t('design')), h('p', {}, t('noFoot')), h('a', { class: 'btn primary', href: '#/profile' }, t('back'))); return; }
  const saveD = () => { store.save(); };
  const typeRow = h('div', { class: 'chips', role: 'radiogroup' }, ...Object.entries(SHOE_TYPES).map(([k, T]) => h('button', { class: d.type === k ? 'chip on' : 'chip', 'aria-pressed': d.type === k, onclick: () => { p.design = { type: k, side }; saveD(); design(); } }, T.name[lang()] || T.name.en)));
  const presets = PRESETS.filter((x) => x.type === d.type);
  const presetGrid = h('div', { class: 'presets' }, ...presets.map((x) => h('button', { class: d.preset === x.id ? 'preset on' : 'preset', onclick: () => { p.design = { ...x, side, preset: x.id }; delete p.design.id; delete p.design.name; saveD(); design(); } }, h('img', { src: `/thumbs/${x.id}.png`, alt: x.name, loading: 'lazy', width: 160, height: 120 }), h('span', {}, x.name))));
  const remix = h('button', { class: 'btn', id: 'remix', onclick: () => { const seed = Math.floor(Math.random() * 1e6); p.design = { ...randomDesign(d.type, seed), side, remixSeed: seed }; saveD(); design(); } }, '🎲 ', t('remix'));
  const seedIn = h('input', { type: 'number', value: d.remixSeed ?? '', placeholder: t('seed'), 'aria-label': t('seed'), style: 'width:7em', onchange: (e) => { const s = +e.target.value; if (s >= 0) { p.design = { ...randomDesign(d.type, s), side, remixSeed: s }; saveD(); design(); } } });
  const T = SHOE_TYPES[d.type], val = (k) => d[k] ?? T.defaults[k];
  const sel = (k, opts) => h('label', { class: 'field' }, t(`o_${k}`), h('select', { onchange: (e) => { d[k] = e.target.value; d.preset = null; saveD(); } }, ...opts.map((o) => h('option', { value: o, selected: val(k) === o }, STR[lang()][`v_${o}`] || o))));
  const rng_ = (k, a, b, s) => h('label', { class: 'field' }, `${t(`o_${k}`)}: `, h('output', {}, val(k)), h('input', { type: 'range', min: a, max: b, step: s, value: val(k), oninput: (e) => { d[k] = +e.target.value; e.target.previousSibling.textContent = e.target.value; d.preset = null; saveD(); } }));
  const opts = h('div', { class: 'card opts' }, sel('fit', OPTIONS.fit), rng_('toeRoom', 4, 16, 0.5), rng_('soleThickness', 6, 24, 0.5), rng_('heelDrop', 0, 16, 1), sel('cushioning', OPTIONS.cushioning), sel('upperPattern', OPTIONS.upperPattern), sel('tread', OPTIONS.tread), sel('silhouette', OPTIONS.silhouette), sel('heel', OPTIONS.heel),
    T.upper === 'straps' ? sel('straps', OPTIONS.straps) : sel('toeCap', OPTIONS.toeCap), T.upper === 'straps' ? null : sel('collar', OPTIONS.collar), sel('lattice', OPTIONS.lattice), T.upper === 'straps' ? null : sel('roof', OPTIONS.roof));
  const sideSel = h('div', { class: 'chips' }, ...['L', 'R'].map((s) => h('button', { class: side === s ? 'chip on' : 'chip', disabled: !p.feet[s], onclick: () => { d.side = s; saveD(); design(); } }, t(s))));
  const out = h('div', { id: 'build-out' });
  const buildBtn = h('button', { class: 'primary', id: 'build', onclick: () => buildNow(p, side, d, out) }, '⚙️ ', t('build'));
  screen(h('h1', {}, t('design')), h('h3', {}, t('types')), typeRow, h('h3', {}, t('presets')), presetGrid, h('div', { class: 'row' }, remix, seedIn), h('details', { class: 'card', open: true }, h('summary', {}, t('options')), opts), h('h3', {}, t('chooseFoot')), sideSel, buildBtn, out);
}
async function buildNow(p, side, d, out) {
  const foot = p.feet[side]; if (!foot) return toast(t('noFoot'));
  const b = busy(t('building'));
  const { side: _s, preset: _p, remixSeed: _r, ...designClean } = d;
  const r = await runJob('build', { foot, design: designClean, adjust: p.adjust[side] || {}, side, withModifiers: true, name: `footfit_${d.type}_${side}` }, [], (pp) => b.set(`${t('building')} ${pp.stage || ''}`));
  b.done();
  if (!r.ok) { out.replaceChildren(h('div', { class: 'card error' }, r.reason)); return; }
  showBuild(out, r, side, d.type);
}
function clearanceTable(stats) {
  const zs = ['toe', 'ball', 'instep', 'arch', 'heel', 'ankle', 'sole'].filter((z) => stats[z]);
  return h('table', { class: 'clear', id: 'clearance-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Zone'), h('th', {}, 'min'), h('th', {}, 'Ø'), h('th', {}, 'max'))), h('tbody', {}, ...zs.map((z) => { const s = stats[z]; return h('tr', { class: s.min < -1 ? 'bad' : s.min < 0 ? 'warnr' : '' }, h('th', {}, t(`zone.${z}`)), h('td', {}, s.min.toFixed(1)), h('td', {}, s.mean.toFixed(1)), h('td', {}, s.max.toFixed(1))); })));
}
function legend() { const g = h('div', { class: 'legend' }); for (const v of [-2, -1, 0, 1, 2, 4, 6]) { const c = clearanceColor(v).map((x) => Math.round(x * 255)); g.append(h('span', { style: `background:rgb(${c.join(',')})` }, v)); } return g; }
function showBuild(out, r, side, type) {
  const v = r.validation, vshoe = h('div', { class: 'viewer', id: 'shoe-viewer' }), vclear = h('div', { class: 'viewer', id: 'clear-viewer' });
  const files = r.files, name = `footfit_${type}_${side}`;
  const dl = (label, bytes, ext, mime) => bytes ? h('button', { class: 'btn', onclick: () => download(`${name}.${ext}`, new Blob([bytes], { type: mime })) }, '⬇ ', label) : null;
  const grams = (v.volumeCm3 * 1.2 * 0.55).toFixed(0); // TPU 1.2 g/cm3, ~45 % lighter when foamed (Roamr Air at ~230 C)
  out.replaceChildren(
    h('h2', {}, t('validation')),
    h('ul', { class: 'card checks', id: 'validation' }, h('li', { class: v.nonManifoldEdges === 0 && v.solids === 1 ? 'ok' : 'bad' }, `${t('manifold')}: ${v.nonManifoldEdges === 0 && v.solids === 1 ? '✓' : '✗'} (${v.solids} solid, ${v.nonManifoldEdges} open edges)`), h('li', { class: v.selfIntersections === 0 ? 'ok' : 'bad' }, `${t('selfInt')}: ${v.selfIntersections}`), h('li', { class: v.placement.fits ? 'ok' : 'bad' }, `${t('fitsBed')}: ${v.placement.fits ? '✓' : '✗'} (${v.placement.deg}°, ${v.placement.margin.toFixed(0)} mm)`), h('li', {}, `${t('volume')}: ${v.volumeCm3} cm³ · ${t('weight')}: ~${grams} g`), h('li', {}, `${t('overhang')}: ${v.overhang ? v.overhang.overhangCm2.toFixed(1) : '–'} cm²`)),
    vshoe,
    h('h2', {}, t('downloads')), h('div', { class: 'row wrap', id: 'downloads' }, dl(t('dl3mf'), files['3mf'], '3mf', 'model/3mf'), dl(t('dlStl'), files.stl, 'stl', 'model/stl'), dl(t('dlZones'), files.zones, 'zones.3mf', 'model/3mf')),
    r.clearance ? h('div', {}, h('h2', {}, t('clearance')), h('p', { class: 'muted' }, t('clearanceSub')), vclear, legend(), clearanceTable(r.clearance.stats), h('p', { class: 'muted small' }, `toe tip ${r.clearance.toeTip.toFixed(1)} mm · heel ${r.clearance.heelBack.toFixed(1)} mm`)) : null,
    h('p', {}, h('a', { href: '#/print' }, t('printGuide'), ' →')));
  const s1 = createViewer(vshoe); cleanup.push(() => s1.dispose()); s1.set([{ ...r.mesh, color: 0x5c9e94 }]);
  if (r.clearance) { const n = r.footMesh.pos.length / 3, vcol = new Float32Array(n * 3).fill(0.8); for (let i = 0; i < r.clearance.per.length; i++) vcol.set(clearanceColor(r.clearance.per[i]), i * 3); const s2 = createViewer(vclear); cleanup.push(() => s2.dispose()); s2.set([{ ...r.footMesh, vcol }]); }
}
function download(name, blob) { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }

// ---------- fit test + feedback ----------
function fittest() {
  const p = store.active(); if (!p) return go('#/');
  let side = p.design?.side || (p.feet.R ? 'R' : 'L'); if (!p.feet[side]) side = p.feet.L ? 'L' : 'R';
  if (!p.feet[side]) { screen(h('h1', {}, t('fitTest')), h('p', {}, t('noFoot'))); return; }
  const out = h('div'); const fb = {}; let strength = 1;
  const fbRows = Object.keys(FEEDBACK_ZONES).map((z) => h('div', { class: 'fbrow' }, h('span', {}, t(`fb.${z}`)), h('div', { class: 'chips' }, ...['tight', 'ok', 'loose'].map((v) => h('button', { class: v === 'ok' ? 'chip on' : 'chip', 'data-z': z, 'data-v': v, onclick: (e) => { fb[z] = v; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, t(v))))));
  const hist = p.revisions.filter((r) => r.side === side);
  screen(h('h1', {}, t('fitTest')), h('div', { class: 'chips' }, ...['L', 'R'].map((s) => h('button', { class: side === s ? 'chip on' : 'chip', disabled: !p.feet[s], onclick: () => { p.design = { ...(p.design || {}), side: s }; store.save(); fittest(); } }, t(s)))),
    h('div', { class: 'card' }, h('p', {}, t('fitTestSub')), h('p', { class: 'note' }, '⚠️ ', t('fitTestNote')), h('button', { class: 'primary', id: 'make-fittest', onclick: async () => {
      const b = busy(t('building')); const r = await runJob('fittest', { foot: p.feet[side], design: { toeRoom: p.design?.toeRoom ?? 10 }, adjust: p.adjust[side] || {}, side, name: `footfit_fittest_${side}` }); b.done();
      if (!r.ok) return out.replaceChildren(h('div', { class: 'card error' }, r.reason));
      const vd = h('div', { class: 'viewer' }); out.replaceChildren(vd, h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: () => download(`footfit_fittest_${side}.3mf`, new Blob([r.files['3mf']])) }, '⬇ 3MF'), h('button', { class: 'btn', onclick: () => download(`footfit_fittest_${side}.stl`, new Blob([r.files.stl])) }, '⬇ STL')), h('p', { class: 'muted small' }, `${r.validation.volumeCm3} cm³ PLA (~${(r.validation.volumeCm3 * 1.24).toFixed(0)} g) · ${t('length')} ${r.info.length?.toFixed?.(1)} mm`));
      const vw = createViewer(vd); cleanup.push(() => vw.dispose()); vw.set([{ ...r.mesh, color: 0xe4c45c }], { view: 'iso' });
    } }, t('makeFitTest'))), out,
    h('h2', {}, t('feedback')), h('p', { class: 'muted' }, t('feedbackSub')), h('div', { class: 'card', id: 'feedback' }, ...fbRows,
      h('div', { class: 'fbrow' }, h('span', {}, t('strength')), h('div', { class: 'chips' }, ...[[0.5, t('aLittle')], [1, '·'], [2, t('aLot')]].map(([v, l]) => h('button', { class: v === 1 ? 'chip on' : 'chip', onclick: (e) => { strength = v; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, l)))),
      h('button', { class: 'primary', id: 'apply-feedback', onclick: () => { const f2 = Object.fromEntries(Object.entries(fb).filter(([, v]) => v !== 'ok')); if (!Object.keys(f2).length) return toast('–'); p.adjust[side] = applyFeedback(p.adjust[side] || {}, f2, strength); store.addRevision(p, side, (lang() === 'de' ? 'Rückmeldung: ' : 'Feedback: ') + Object.entries(f2).map(([z, v]) => `${t(`fb.${z}`)} ${t(v)}`).join(', '), { feedback: f2 }); toast('✓'); fittest(); } }, t('applyFb'))),
    h('h2', {}, t('history')), hist.length ? h('ol', { class: 'card history', id: 'history' }, ...hist.map((r) => h('li', {}, h('span', {}, new Date(r.ts).toLocaleString(lang() === 'de' ? 'de-CH' : 'en-GB'), ' — ', r.note, ' ', h('code', {}, Object.entries(r.adjust || {}).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', '))), h('button', { class: 'btn ghost small', onclick: () => { p.adjust[side] = { ...(r.adjust || {}) }; store.addRevision(p, side, `${t('revert')} → ${new Date(r.ts).toLocaleString()}`); fittest(); } }, t('revert'))))) : h('p', { class: 'muted' }, t('noHistory')));
}

// ---------- static pages ----------
function privacyPage() {
  const de = lang() === 'de';
  screen(h('h1', {}, t('privacyPage')), h('div', { class: 'card prose' },
    h('p', {}, t('privacyNotice')),
    h('h3', {}, de ? 'Was technisch passiert' : 'What happens technically'),
    h('ul', {}, ...(de ? ['Fotos/Videos werden im Browser dekodiert und in einem Web Worker vermessen, der danach beendet wird.', 'Objekt-URLs werden widerrufen, Canvas-Flächen geleert, Kamera-Spuren gestoppt.', 'Gespeichert (localStorage) werden nur Zahlen: Fussmodell, Masse, Designs, Rückmeldungen.', 'Keine Medien in IndexedDB, Cache, OPFS oder localStorage. Keine Analyse-Tools, keine Cookies, kein Logging.', 'Der Server liefert nur statische Dateien aus und lehnt jede Upload-Anfrage ab (nur GET/HEAD). Die Content-Security-Policy erlaubt Verbindungen nur zur eigenen Adresse.', 'Der Betreiber hat technisch keine Möglichkeit, deine Fotos oder Videos zu sehen.']
      : ['Photos/videos are decoded in the browser and measured in a Web Worker that is terminated afterwards.', 'Object URLs are revoked, canvases cleared, camera tracks stopped.', 'Only numbers are saved (localStorage): foot model, measurements, designs, feedback.', 'No media in IndexedDB, Cache, OPFS or localStorage. No analytics, no cookies, no logging.', 'The server only serves static files and rejects any upload request (GET/HEAD only). The Content-Security-Policy only allows connections to its own origin.', 'The operator has no technical way to see your photos or videos.']).map((x) => h('li', {}, x))),
    h('h3', {}, de ? 'Deine Daten' : 'Your data'), h('p', {}, de ? 'Du kannst Profile als JSON exportieren/importieren und jederzeit alles löschen.' : 'You can export/import profiles as JSON and delete everything at any time.'),
    h('button', { class: 'btn danger', id: 'delete-all', onclick: async () => { if (!confirm(t('deleteAllConfirm'))) return; releaseAll(); await store.deleteAll(); toast(t('deleted')); go('#/'); render(); } }, '🗑 ', t('deleteAll'))));
}
function printPage() {
  const de = lang() === 'de';
  const tbl = (rows) => h('table', { class: 'settings' }, h('tbody', {}, ...rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))));
  screen(h('h1', {}, t('printGuide')), h('p', { class: 'muted' }, t('printSub')),
    h('div', { class: 'card prose' }, h('h3', {}, 'Siraya Tech Roamr TPU Air (foaming TPU) — ' + (de ? 'Schuh' : 'shoe')), tbl(de ? [
      ['Düse', '0.4 mm (Messing reicht), Hauptdüse'],
      ['Temperatur / Fluss', 'Start: 240 °C mit 83 % Fluss (≈78A, Dichte ≈0.83). Fester: 230 °C / 90 %. Weicher: 250 °C / 70 % (≈73A) oder 260 °C / 60 % (≈66A). Fluss MUSS mit steigender Temperatur sinken. Für Schuhe: 240–250 °C.'],
      ['Geschwindigkeit', '30–60 mm/s (langsamer = schöner)'], ['Bett', '35–50 °C, texturierte PEI-Platte mit Trennmittel (Klebestift/Magigoo), sonst haftet TPU zu stark'],
      ['Lüfter', '100 % (fixiert den Schaum)'], ['Rückzug', 'aus (0 mm) — der Schaum dehnt sich aus, Rückzug bringt nichts'],
      ['Trocknen', '70–80 °C für 4–6 h; aus Trockenbox drucken (< 15 % Luftfeuchte). Weiches TPU am besten über den externen Spulenhalter direkt aus dem Trockner zuführen; das AMS HT eignet sich zum Trocknen.'],
      ['Wände / Füllung', 'Die Gitterstrukturen sind modelliert: 2–3 Wände, 0–15 % Füllung reichen. Optional die Zonen-3MF für Gyroid-Dichten pro Zone.'],
      ['Schichthöhe', '0.2 mm'],
      ['Stützen', 'Fussförmiges Dach: Baumstützen aus PLA über die zweite Düse (PLA↔TPU haftet kaum → leicht entfernbar). „Stützenfreier First“ braucht keine.'],
      ['Ausrichtung', 'Sohle unten, so wie exportiert (diagonal platziert).'],
      ['Erst testen', '20-mm-Würfel bei deiner Temperatur drucken und Mass/Härte prüfen; Schaum kann Masse um ±0.3 mm verändern.']] : [
      ['Nozzle', '0.4 mm (brass is fine), main nozzle'],
      ['Temperature / flow', 'Start: 240 °C with 83 % flow (≈78A, density ≈0.83). Firmer: 230 °C / 90 %. Softer: 250 °C / 70 % (≈73A) or 260 °C / 60 % (≈66A). Flow MUST drop as temperature rises. For shoes: 240–250 °C.'],
      ['Speed', '30–60 mm/s (slower = nicer)'], ['Bed', '35–50 °C, textured PEI with a release agent (glue stick/Magigoo), otherwise TPU bonds too well'],
      ['Fan', '100 % (sets the foam)'], ['Retraction', 'off (0 mm) — the foam expands, retraction does not help'],
      ['Drying', '70–80 °C for 4–6 h; print from a dry box (< 15 % RH). Soft TPU is best fed from the external spool path straight from a dryer; the AMS HT is useful for drying.'],
      ['Walls / infill', 'Lattices are modelled in the geometry: 2–3 walls, 0–15 % infill. Optionally the zones 3MF for per-zone gyroid density.'],
      ['Layer height', '0.2 mm'],
      ['Supports', 'Foot-shaped roof: tree supports in PLA from the second nozzle (PLA↔TPU barely bonds → peels off easily). The support-free ridge roof needs none.'],
      ['Orientation', 'Sole down, as exported (placed diagonally).'],
      ['Test first', 'Print a 20 mm cube at your temperature and check size/hardness; foaming can shift dimensions by ±0.3 mm.']])),
    h('div', { class: 'card prose' }, h('h3', {}, 'PLA — ' + t('fitTest')), tbl(de ? [['Düse', '0.4 mm, 210–220 °C'], ['Bett', '55–60 °C, texturierte PEI'], ['Schicht', '0.2 mm, 2 Wände, 15 % Füllung'], ['Stützen', 'keine'], ['Zeit', '~45–75 min']] : [['Nozzle', '0.4 mm, 210–220 °C'], ['Bed', '55–60 °C textured PEI'], ['Layer', '0.2 mm, 2 walls, 15 % infill'], ['Supports', 'none'], ['Time', '~45–75 min']]), h('p', { class: 'note' }, t('fitTestNote'))));
}
function accuracyPage() {
  const de = lang() === 'de';
  screen(h('h1', {}, de ? 'Genauigkeit & Grenzen' : 'Accuracy & limits'), h('div', { class: 'card prose' },
    h('p', {}, de ? 'Gemessen an synthetischen Füssen mit bekannter Form (7 Formen, mehrere Kameraposen), mit derselben Pipeline wie im Browser.' : 'Measured against synthetic feet with known shape (7 shapes, several camera poses), using the same pipeline as in the browser.'),
    h('ul', {}, ...(de ? ['Fotos (oben + Seite, 21 synthetische Füsse): Länge Ø 0.5 mm (max 1.3), Ballenbreite Ø 0.2 mm (max 0.6), Umriss RMS 0.7 mm, Rist-/Zehenhöhe Ø ~1 mm (max 3), Ballenumfang Ø 1.9 mm.', 'Video (ohne EXIF, Brennweite selbstkalibriert): Länge ~1–1.5 mm, Ballenbreite < 1 mm, Höhen ~0.5–1 mm mit Seitenclip.', 'Nur Draufsicht ohne Seitenansicht: Höhen werden geschätzt (Ø 3 mm, max 9 mm) — der Seitenclip wird dringend empfohlen.', '3D-Scan-Import: Länge +0.8 mm, Breiten/Höhen ~0.2–0.5 mm.', 'Fersenbreite ist von oben durch das Bein verdeckt und wird geschätzt (Ø 1.8 mm, max 5.5 mm); dafür gibt es extra Fersenraum. Das Gewölbe ist unter einem stehenden Fuss nie sichtbar: vorsichtige Stütze (max 4.5 mm).', 'Alle Werte stammen aus synthetischen Bildern; reale Fotos (Unschärfe, Socken, Schatten) sind schlechter — deshalb zuerst der PLA-Passtest.']
      : ['Photos (top + side, 21 synthetic feet): length mean 0.5 mm (max 1.3), ball width 0.2 mm (max 0.6), outline RMS 0.7 mm, instep/toe height ~1 mm (max 3), ball girth 1.9 mm.', 'Video (no EXIF, focal self-calibrated): length ~1–1.5 mm, ball width < 1 mm, heights ~0.5–1 mm with the side clip.', 'Top view only (no side view): heights are estimated (mean 3 mm, max 9 mm) — the side clip is strongly recommended.', '3D scan import: length +0.8 mm, widths/heights ~0.2–0.5 mm.', 'Heel width is hidden by the leg from above and is estimated (mean 1.8 mm, max 5.5 mm); extra heel room compensates. The arch is never visible under a standing foot: conservative support (max 4.5 mm).', 'All numbers come from synthetic images; real photos (blur, socks, shadows) will be worse — print the PLA fit test first.']).map((x) => h('li', {}, x)))));
}

// ---------- router ----------
function render() {
  const st = store.state(); setLang(st.lang || ((navigator.language || 'en').toLowerCase().startsWith('de') ? 'de' : 'en'));
  const [, route, arg] = (location.hash || '#/').split('/');
  if (route !== 'scan') releaseAll();
  const r = { '': home, profile, design, fittest, privacy: privacyPage, print: printPage, accuracy: accuracyPage, scan: () => scan(arg === 'L' ? 'L' : 'R'), foot: () => footView(arg === 'L' ? 'L' : 'R') }[route] || home;
  r();
}
window.addEventListener('hashchange', render);
window.addEventListener('pagehide', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden && !location.hash.startsWith('#/scan')) releaseAll(); });
render();
