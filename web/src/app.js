// FootFit web app (vanilla JS). All processing is client-side; see media.js / store.js for the privacy rules.
import { t, setLang, lang, STR } from './i18n.js';
import * as store from './store.js';
import { decodePhoto, decodeVideo, openCamera, releaseAll, liveCount } from './media.js';
import { guidedScan } from './guided.js';
window.__footfitLive = liveCount; // read-only counter of in-memory media holders (used by the privacy self-test)
import { createViewer } from './viewer.js';
import { SHOE_TYPES, OPTIONS } from '../../src/core/types.js';
import { PRESETS, randomDesign } from '../../src/core/presets.js';
import { applyFeedback, FEEDBACK_ZONES } from '../../src/core/feedback.js';
import { measureFoot, setMeasurement, footFromParams, defaultParams } from '../../src/core/foot.js';
import { sizeLabels } from '../../src/core/sizes.js';
import { clearanceColor } from '../../src/core/fit.js';
import { makeBrief, parseDesignFile } from '../../src/core/brief.js';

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

function stepper(cur) {
  const p = store.active(); const has = p && (p.feet.L || p.feet.R);
  const side = p && p.feet[p.design?.side] ? p.design.side : p && p.feet.R ? 'R' : 'L';
  const hrefs = ['#/profile', has ? `#/foot/${side}` : null, has ? '#/pick' : null, has && p.design && p.design.type ? '#/custom' : null, has && lastBuild ? '#/make' : null];
  return h('nav', { class: 'stepper', 'aria-label': t('progress') }, h('ol', {}, ...hrefs.map((href, i) => {
    const n = i + 1, cls = n === cur ? 'cur' : n < cur ? 'done' : '';
    const inner = [h('span', { class: 'num' }, n < cur ? '✓' : String(n)), h('span', { class: 'lbl' }, t(`s${n}`))];
    return h('li', { class: cls, 'aria-current': n === cur ? 'step' : null }, href && n !== cur ? h('a', { href }, ...inner) : h('span', {}, ...inner));
  })));
}

function profile() {
  const p = store.active(); if (!p) return go('#/');
  const diff = p.feet.L && p.feet.R ? Math.abs(p.feet.L.length - p.feet.R.length) : null;
  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { store.importProfile(await f.text()); toast(t('imported')); go('#/profile'); render(); } catch (err) { toast(String(err.message)); } e.target.value = ''; } });
  const any = p.feet.L || p.feet.R, missing = !p.feet.R ? 'R' : !p.feet.L ? 'L' : null;
  const primary = any ? h('a', { class: 'btn primary big-btn', href: '#/pick' }, '👟 ', t('continuePick'), ' →') : h('a', { class: 'btn primary big-btn', href: '#/scan/R' }, '🎥 ', t('measureFoot'), ': ', t('right'));
  screen(stepper(1),
    h('h1', {}, p.name), h('p', { class: 'muted' }, t('lr')),
    h('div', { class: 'grid2' }, footCard(p, 'L'), footCard(p, 'R')),
    diff !== null ? h('p', { class: 'muted' }, `${t('bothDone')} ${t('diffLR')}: ${diff.toFixed(1)} mm`) : any && missing ? h('p', { class: 'muted small' }, t('oneFootHint')) : null,
    h('div', { class: 'actions' }, primary),
    h('p', { class: 'row wrap' }, h('a', { class: 'btn ghost', href: '#/fittest' }, '📏 ', t('fitTest')), h('a', { class: 'btn ghost', href: '#/dude' }, '🤝 ', t('dudeCard'))),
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
  const paperSel = h('select', { 'aria-label': t('paper'), onchange: (e) => { scanCtx.paper = e.target.value; p.paper = e.target.value; store.save(); } }, ...['A4', 'Letter', 'Legal', 'A3'].map((x) => h('option', { value: x, selected: scanCtx.paper === x }, x)));
  const m = (id, icon, title, sub, fn, badge) => h('button', { class: 'card method' + (badge ? ' rec' : ''), id: `m-${id}`, onclick: fn }, h('span', { class: 'ico' }, icon), h('span', {}, h('b', {}, title), badge ? h('span', { class: 'badge ok' }, badge) : null, h('br'), h('span', { class: 'muted small' }, sub)), h('span', { class: 'chev' }, '›'));
  screen(stepper(1), h('h1', {}, `${t('scan')}: ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(),
    h('label', { class: 'row small muted' }, '📄 ', t('paper'), ' ', paperSel),
    h('h2', {}, t('method')),
    m('guided', '◎', t('mGuided'), t('mGuidedSub'), () => liveScreen(side), t('recommended')),
    m('video', '🎥', t('mVideo'), t('mVideoSub'), () => videoScreen(side)),
    m('photo', '📷', t('mPhoto'), t('mPhotoSub'), () => photoScreen(side)),
    m('import', '🧊', t('mImport'), t('mImportSub'), () => importScreen(side)),
    m('manual', '✏️', t('mManual'), t('mManualSub'), () => manualScreen(side)));
}
// Compact privacy notice on every capture screen (the full notice is accepted once per visit in the gate).
const privacyBox = () => h('details', { class: 'card privacy', role: 'note' }, h('summary', {}, '🔒 ', h('b', {}, t('privacyNoticeTitle')), h('span', { class: 'muted small' }, ' · ', t('privacyLine'))), h('p', {}, t('privacyNotice')), h('p', {}, h('a', { href: '#/privacy' }, t('privacyPage'))));
let accepted = false; const sessionAccepted = () => accepted; // re-asked every page load, never persisted
function privacyGate(next) {
  screen(stepper(1), h('h1', {}, '🔒 ', t('privacyNoticeTitle')), h('div', { class: 'card privacy' }, h('p', {}, t('privacyNotice')), h('p', {}, h('a', { href: '#/privacy' }, t('privacyPage')))), h('div', { class: 'actions' }, h('button', { class: 'primary big-btn', id: 'accept-privacy', onclick: () => { accepted = true; next(); } }, t('privacyAccept'))));
}
function setupList() { return h('details', { class: 'card setup-d' }, h('summary', {}, '💡 ', t('howTo')), h('ol', { class: 'setup' }, h('li', {}, t('setup1')), h('li', {}, t('setup2')), h('li', {}, t('setup3')))); }
function illus(kind) { // original animated guides (SVG SMIL animation, no script): phone path over the sheet
  const s = kind === 'top'
    ? '<svg viewBox="0 0 240 150" aria-hidden="true"><defs><marker id="a" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0L8 4L0 8z" fill="#1d7a6f"/></marker></defs><rect x="0" y="0" width="240" height="150" fill="#cfd6dc"/><rect x="0" y="0" width="16" height="150" fill="#9aa6ad"/><rect x="16" y="38" width="190" height="94" fill="#fff" stroke="#888"/><path d="M18 84 q0-24 36-24 l86 5 q36 3 50 17 q-8 17-50 19 l-86 5 q-36 0-36-22z" fill="#e2b59a"/><path id="arc" d="M120 26 Q262 85 120 144" fill="none" stroke="#1d7a6f" stroke-width="2.5" stroke-dasharray="5 4" marker-end="url(#a)"/><g><rect x="-11" y="-17" width="22" height="34" rx="4" fill="#222"/><rect x="-8" y="-13" width="16" height="24" rx="2" fill="#5fb8ac"/><animateMotion dur="3.2s" repeatCount="indefinite" keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear"><mpath href="#arc"/></animateMotion></g><text x="22" y="20" font-size="10" fill="#334">' + (lang() === 'de' ? '≈45 cm · langsamer Bogen um die Zehen · ≈5 s' : '≈45 cm · slow arc around the toes · ≈5 s') + '</text></svg>'
    : '<svg viewBox="0 0 240 150" aria-hidden="true"><rect x="0" y="0" width="240" height="122" fill="#cfd6dc"/><rect x="0" y="122" width="240" height="28" fill="#b8956a"/><rect x="34" y="52" width="170" height="70" fill="#fff" stroke="#888"/><path d="M44 122 q0-9 24-11 l84-14 q17-16 26-9 l2 34z" fill="#e2b59a"/><rect x="176" y="10" width="18" height="80" fill="#d4a58a"/><g><rect x="-14" y="-9" width="28" height="18" rx="3" fill="#222"/><rect x="-11" y="-6" width="22" height="12" rx="2" fill="#5fb8ac"/><animateTransform attributeName="transform" type="translate" values="60 136;180 136;60 136" dur="3.2s" repeatCount="indefinite"/></g><text x="120" y="146" font-size="10" text-anchor="middle" fill="#fff">' + (lang() === 'de' ? 'Handy am Boden · 20–30 cm · seitlich entlang' : 'phone on the floor · 20–30 cm · slide along') + '</text></svg>';
  const d = h('div', { class: 'illus' }); d.innerHTML = s; return d; // static, trusted markup
}
const STAGE_P = { start: 2, geometry: 4, last: 8, outer: 16, sole: 26, gyroid: 40, lattice: 48, upper: 62, booleans: 78, validate: 88, export: 95, clearance: 92 };
function busy(msg) {
  const bar = h('div', { class: 'bar' }, h('i', {})), b = h('div', { class: 'busy', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'spinner' }), h('p', { id: 'busy-msg' }, msg), bar);
  document.body.append(b);
  return { set: (m, frac = null) => { b.querySelector('#busy-msg').textContent = m; if (frac !== null) { bar.classList.add('on'); bar.firstChild.style.width = `${Math.round(Math.min(1, frac) * 100)}%`; } }, stage: (k) => { const st = STR[lang()].stage || {}; b.querySelector('#busy-msg').textContent = st[k] || st.start || k; if (STAGE_P[k]) { bar.classList.add('on'); bar.firstChild.style.width = `${STAGE_P[k]}%`; } }, done: () => b.remove() };
}

function videoScreen(side) {
  const st = { top: null, side: null };
  const chip = (k) => h('span', { class: 'badge', id: `vchip-${k}` });
  const cTop = chip('top'), cSide = chip('side');
  const pick = (which) => h('input', { type: 'file', accept: 'video/*', capture: 'environment', id: `video-${which}`, class: 'file', onchange: (e) => { st[which] = e.target.files[0] || null; e.target.value = ''; upd(); } });
  const lTop = h('label', { class: 'btn primary file-label' }, '🎥 ', t('recordTop'), pick('top')), lSide = h('label', { class: 'btn file-label' }, '🎥 ', t('recordSide'), pick('side'));
  const upd = () => {
    for (const [c, k] of [[cTop, 'top'], [cSide, 'side']]) { c.textContent = st[k] ? `✓ ${t('ready')}` : t(k === 'top' ? 'recommended' : 'optional'); c.className = st[k] ? 'badge ok' : 'badge'; }
    go_.disabled = !st.top; lTop.className = st.top ? 'btn file-label' : 'btn primary file-label'; lSide.className = st.top && !st.side ? 'btn primary file-label' : 'btn file-label';
    go_.className = st.top && st.side ? 'primary big-btn' : st.top ? 'btn big-btn' : 'btn big-btn';
  };
  const go_ = h('button', { class: 'btn big-btn', id: 'analyse', disabled: true, onclick: async () => {
    const files = { ...st }; st.top = st.side = null; // drop File references right away
    const b = busy(t('loadingFrames'));
    try {
      const top = await decodeVideo(files.top, { n: 14, onFrame: (i, n) => b.set(`${t('loadingFrames')} ${i}/${n}`, 0.4 * i / n) });
      const sideF = files.side ? await decodeVideo(files.side, { n: 6, onFrame: (i, n) => b.set(`${t('loadingFrames')} ${t('sideClipT')} ${i}/${n}`, 0.4 + 0.1 * i / n) }) : [];
      files.top = files.side = null;
      b.set(t('analysing'), 0.5);
      const r = await runJob('scanVideo', { top, side: sideF, opts: { foot: side, paper: scanCtx.paper } }, [...top, ...sideF].map((f) => f.buffer), (p) => b.set(`${t('analysing')} ${p.stage === 'top' ? '1' : '2'}/2 · ${p.k + 1}/${p.n}`, 0.5 + (p.stage === 'top' ? 0.35 : 0.1) * (p.k + 1) / p.n + (p.stage === 'top' ? 0 : 0.35)));
      top.length = 0; sideF.length = 0; releaseAll();
      b.done(); finishScan(side, r, 'video');
    } catch (e) { releaseAll(); b.done(); finishScan(side, { ok: false, reason: e.message }, 'video'); }
  } });
  go_.append('🔍 ' + t('analyse'));
  screen(stepper(1), h('h1', {}, `${t('mVideo')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(), setupList(),
    h('div', { class: 'card stepcard' }, h('h3', {}, h('span', { class: 'n' }, '1'), t('step1Top'), ' ', cTop), illus('top'), h('p', {}, t('topClip')), lTop),
    h('div', { class: 'card stepcard' }, h('h3', {}, h('span', { class: 'n' }, '2'), t('step2Side'), ' ', cSide), illus('side'), h('p', {}, t('sideClip')), lSide),
    h('div', { class: 'actions' }, go_),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn ghost', id: 'live', onclick: () => liveScreen(side) }, '📡 ', t('liveCam')), h('button', { class: 'btn ghost', onclick: () => scan(side) }, '← ', t('back'))));
  upd();
}

// Guided live scan (Face-ID-style ring, step-by-step hints): see guided.js. Frames stay in memory and go straight
// to the measuring worker (transferred), which is terminated afterwards.
function liveScreen(side) {
  if (!scanCtx) scanCtx = { side, paper: (store.active() || {}).paper || 'A4', method: 'live' };
  const paper = scanCtx.paper;
  const dispose = guidedScan({ side, paper, lang: lang(), onCancel: () => { releaseAll(); scan(side); }, onUpload: () => videoScreen(side),
    onFinish: async ({ top, side: sideF, coverage }) => {
      const b = busy(t('analysing'));
      try {
        const r = await runJob('scanVideo', { top, side: sideF, opts: { foot: side, paper } }, [...top, ...sideF].map((f) => f.buffer), (p) => b.set(`${t('analysing')} ${p.stage === 'top' ? '1' : '2'}/2 · ${p.k + 1}/${p.n}`, (p.k + 1) / p.n));
        top.length = 0; sideF.length = 0; releaseAll(); b.done(); finishScan(side, r && r.ok ? { ...r, coverage } : r, 'live');
      } catch (e) { top.length = 0; sideF.length = 0; releaseAll(); b.done(); finishScan(side, { ok: false, reason: e.message }, 'live'); }
    } });
  cleanup.push(dispose);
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
      releaseAll(); b.done(); finishScan(side, r, 'photo');
    } catch (e) { releaseAll(); b.done(); finishScan(side, { ok: false, reason: e.message }, 'photo'); }
  } });
  go_.append('🔍 ' + t('analyse'));
  screen(stepper(1), h('h1', {}, `${t('mPhoto')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(), setupList(),
    h('div', { class: 'card' }, h('h3', {}, t('topPhoto')), illus('top'), h('p', {}, t('topPhotoSub')), h('label', { class: 'btn primary file-label' }, '📷 ', t('choosePhoto'), pick('top'))),
    h('div', { class: 'card' }, h('h3', {}, t('sidePhoto'), ' ', h('span', { class: 'badge' }, t('recommended'))), illus('side'), h('p', {}, t('sidePhotoSub')), h('label', { class: 'btn file-label' }, '📷 ', t('choosePhoto'), pick('side'))),
    status, h('div', { class: 'row' }, go_, h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back'))));
  upd();
}

function importScreen(side) {
  const inp = h('input', { type: 'file', accept: '.obj,.ply,.stl', id: 'mesh-file', class: 'file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; const b = busy(t('analysing'));
    let bytes = await f.arrayBuffer();
    const r = await runJob('import3d', { name: f.name, bytes, side }, [bytes]); bytes = null; b.done(); finishScan(side, r, 'import');
  } });
  screen(stepper(1), h('h1', {}, `${t('mImport')} · ${t(side === 'L' ? 'left' : 'right')}`), privacyBox(),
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
  screen(stepper(1), h('h1', {}, t('manualTitle')), form, h('button', { class: 'btn ghost', onclick: () => scan(side) }, t('back')));
}

function finishScan(side, r, method = null) {
  scanCtx = null;
  if (!r || !r.ok) {
    const why = (r && (STR[lang()].reasons[r.reason] || r.reason)) || '?';
    const tips = (STR[lang()].tips || {})[r && r.reason] || (STR[lang()].tips || {}).generic || [];
    screen(stepper(1), h('h1', {}, '↺ ', t('retakeT')), h('div', { class: 'card error', id: 'scan-error' }, why),
      h('div', { class: 'card' }, h('h3', {}, '💡 ', t('retakeTips')), h('ul', {}, ...tips.map((x) => h('li', {}, x)))),
      h('p', { class: 'muted small' }, '🔒 ', t('mediaReleased')),
      h('div', { class: 'actions' }, h('a', { class: 'btn primary big-btn', href: `#/scan/${side}`, onclick: (e) => { e.preventDefault(); if (method === 'live') { scanCtx = null; liveScreen(side); } else if (method === 'video') videoScreen(side); else if (method === 'photo') photoScreen(side); else scan(side); } }, t('retry'))),
      h('p', { class: 'row wrap' }, method !== 'photo' ? h('button', { class: 'btn ghost', onclick: () => photoScreen(side) }, '📷 ', t('mPhoto')) : null, h('button', { class: 'btn ghost', onclick: () => manualScreen(side) }, '✏️ ', t('mManual'))));
    return;
  }
  const p = store.active(); const f = r.foot; f.side = side; p.feet[side] = f; store.addRevision(p, side, `${sourceLabel(f.source)}`, { measurements: r.measurements }); store.save();
  lastBuild = null;
  sessionStorage.setItem('footfit.lastScan', JSON.stringify({ side, method, framesUsed: r.framesUsed ?? null, framesAnalysed: r.framesAnalysed ?? null, sideFramesUsed: r.sideFramesUsed ?? null, warnings: r.warnings || [], sideOk: r.sideOk ?? (r.sideFramesUsed ? true : null), focal: r.focal || null, spread: r.spread || null, coverage: r.coverage || null }));
  go(`#/foot/${side}`);
}

// Small static ring of the guided-scan viewpoints (green = captured) for the result card.
function coverageRing(sec, side) {
  const NS = 'http://www.w3.org/2000/svg', sv = document.createElementNS(NS, 'svg'); sv.setAttribute('viewBox', '-50 -50 100 100'); sv.setAttribute('class', 'covring'); sv.setAttribute('aria-hidden', 'true');
  const arc = (a0, a1, r) => { const p = (a) => [Math.sin(a * Math.PI / 180) * r, -Math.cos(a * Math.PI / 180) * r]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  const add = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); sv.append(e); };
  const ring = [['inner', -135, -67.5], ['innerToe', -67.5, -22.5], ['toe', -22.5, 22.5], ['outerToe', 22.5, 67.5], ['outer', 67.5, 135]];
  for (const [id, a, b] of ring) { const [x, y] = side === 'L' ? [-b, -a] : [a, b]; add('path', { d: arc(x + 3, y - 3, 40), fill: 'none', 'stroke-width': 9, 'stroke-linecap': 'round', stroke: (sec[id] || 0) >= 1 ? '#30d158' : (sec[id] || 0) > 0 ? '#9be3ad' : '#c9d2cf' }); }
  add('circle', { cx: 0, cy: 0, r: 13, fill: (sec.top || 0) >= 1 ? '#30d158' : '#c9d2cf' });
  return sv;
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
  h('button', { class: 'btn' }, t('saveChanges')));
  const notes = [];
  if (info) { if (info.focal) notes.push(`focal: ${info.focal.source || info.focal.top || ''}`); if (info.spread) notes.push(`±${(info.spread.length / 2).toFixed(1)} mm`); for (const w of info.warnings || []) notes.push(t(`warn.${w}`)); }
  let qcard = null;
  if (info && f.source !== 'manual') {
    const n = info.framesUsed, m = info.framesAnalysed, frac = n && m ? (info.method === 'live' ? Math.min(1, n / Math.min(m, 8)) : n / m) : null; // guided scan: frames are pre-checked, at most 8 are fitted
    const lvl = frac === null ? 'good' : frac >= 0.7 ? 'good' : frac >= 0.45 ? 'ok' : 'low';
    const cov = info.coverage, spread = info.spread ? info.spread.length : null;
    const conf = !cov ? (lvl === 'good' ? 'medium' : 'low') : (cov.done === cov.total && lvl === 'good' && (spread === null || spread <= 6)) ? 'high' : (cov.done >= 4 && lvl !== 'low') ? 'medium' : 'low';
    qcard = h('div', { class: `card quality q-${lvl} ok`, id: 'scan-ok' },
      h('div', { class: 'row' }, h('b', {}, lvl === 'good' ? '✓ ' + t('qGood') : lvl === 'ok' ? '✓ ' + t('qOk') : '⚠ ' + t('qLow')), h('span', { class: 'spacer' }), n && m ? h('span', { class: 'badge' }, `${n}/${m}`) : null),
      n && m ? h('p', { class: 'small' }, (info.method === 'live' ? t('qFramesLive') : t('qFrames'))(n, m), info.sideFramesUsed ? ` · ${t('sideClipT')}: ${info.sideFramesUsed}` : '') : null,
      notes.length ? h('p', { class: 'small muted' }, notes.join(' · ')) : null,
      h('p', { class: 'small muted' }, '🔒 ', t('mediaReleased')),
      cov ? h('div', { class: 'covrow', id: 'scan-coverage' }, coverageRing(cov.sectors, side), h('div', {}, h('b', {}, t('confidence'), ': ', t(`conf.${conf}`)), h('br'), h('span', { class: 'small' }, t('covViews')(cov.done, cov.total)), info.sideFramesUsed ? h('span', { class: 'small' }, ' · ', t('sideClipT'), ' ✓') : null)) : null,
      h('button', { class: lvl === 'low' || conf === 'low' ? 'btn primary' : 'btn', id: 'rescan-foot', onclick: () => { scanCtx = null; liveScreen(side); } }, '↺ ', t('rescanFoot')));
  }
  screen(stepper(2), h('h1', {}, `${t('resultTitle')} · ${t(side === 'L' ? 'left' : 'right')}`),
    qcard, vdiv,
    h('div', { class: 'card summary' }, h('div', { class: 'big' }, fmtSize(m.length)), h('p', { class: 'muted' }, `${mm(m.length)} · ${t('ballWidth')} ${mm(m.ballWidth)} · ${t('instepHeight')} ${mm(m.instepHeight)}`)),
    (est.heelWidth || est.archHeight || est.dorsal) ? h('div', { class: 'card note' }, h('p', {}, t('estimatedNote')), est.heelWidth ? h('p', { class: 'small' }, t('heelTip')) : null, est.archHeight ? h('p', { class: 'small' }, t('archTip')) : null) : null,
    h('div', { class: 'actions' }, h('a', { class: 'btn primary big-btn', href: '#/pick', id: 'foot-next' }, t('looksRight'), ' →')),
    h('details', { class: 'card', id: 'measure-details' }, h('summary', {}, '✏️ ', t('fixNumbers')), form),
    h('p', { class: 'row wrap' }, h('a', { class: 'btn ghost', href: `#/scan/${side}` }, '↺ ', t('rescan')), h('a', { class: 'btn ghost', href: '#/profile' }, '← ', t('back'))));
  runJob('footMesh', { foot: f, side }).then((r) => { if (!r.ok || !document.body.contains(vdiv)) return; viewer = createViewer(vdiv); cleanup.push(() => viewer.dispose()); viewer.set([{ ...r.mesh, color: 0xe2b59a }]); });
}

// ---------- pick (gallery) -> customize -> make ----------
let lastBuild = null; // { key, r, side, type, imported } — in memory only (derived meshes/files, no media)
let pickFilter = null;
const designKey = (p, side) => JSON.stringify([side, p.design, p.adjust[side] || {}, p.feet[side] && p.feet[side].length]);
const typeName = (k) => (SHOE_TYPES[k].name[lang()] || SHOE_TYPES[k].name.en);
function needFoot(p, title) { if (p.feet.L || p.feet.R) return false; screen(stepper(3), h('h1', {}, title), h('p', {}, t('noFoot')), h('a', { class: 'btn primary big-btn', href: '#/profile' }, t('back'))); return true; }
function sideOf(p) { const d = p.design || {}; return d.side && p.feet[d.side] ? d.side : p.feet.R ? 'R' : 'L'; }

function pick() {
  const p = store.active(); if (!p) return go('#/'); if (needFoot(p, t('pickTitle'))) return;
  const side = sideOf(p), cur = p.design || {};
  const f = pickFilter || null;
  const filt = h('div', { class: 'chips filter', role: 'tablist' }, h('button', { class: !f ? 'chip on' : 'chip', 'aria-pressed': !f, onclick: () => { pickFilter = null; pick(); } }, t('all')),
    ...Object.keys(SHOE_TYPES).map((k) => h('button', { class: f === k ? 'chip on' : 'chip', 'aria-pressed': f === k, onclick: () => { pickFilter = k; pick(); } }, typeName(k))));
  const order = Object.keys(SHOE_TYPES), list = PRESETS.filter((x) => !f || x.type === f).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const grid = h('div', { class: 'presets' }, ...list.map((x) => h('button', { class: cur.preset === x.id ? 'preset on' : 'preset', 'data-id': x.id, onclick: () => { p.design = { ...x, side, preset: x.id }; delete p.design.id; delete p.design.name; store.save(); go('#/custom'); } },
    h('img', { src: `/thumbs/${x.id}.png`, alt: x.name, loading: 'lazy', width: 160, height: 120 }), h('span', { class: 'pname' }, x.name), h('span', { class: 'ptype muted small' }, typeName(x.type)))));
  screen(stepper(3), h('h1', {}, t('pickTitle')), h('p', { class: 'muted' }, t('pickSub')), filt, grid,
    h('h2', {}, '✨ Dude'),
    h('div', { class: 'grid2' },
      h('a', { class: 'card method', href: '#/dude', id: 'go-dude' }, h('span', { class: 'ico' }, '🤝'), h('span', {}, h('b', {}, t('dudeCard')), h('br'), h('span', { class: 'muted small' }, t('dudeCardSub')))),
      h('a', { class: 'card method', href: '#/import-design', id: 'go-import' }, h('span', { class: 'ico' }, '📥'), h('span', {}, h('b', {}, t('importCard')), h('br'), h('span', { class: 'muted small' }, t('importCardSub'))))));
}

function custom() {
  const p = store.active(); if (!p) return go('#/'); if (needFoot(p, t('customTitle'))) return;
  if (!p.design || !SHOE_TYPES[p.design.type]) { p.design = { type: 'sneaker', preset: 'daily-sneaker', side: sideOf(p) }; store.save(); }
  const d = p.design; let side = sideOf(p); d.side = side;
  const T = SHOE_TYPES[d.type], val = (k) => d[k] ?? T.defaults[k];
  const preset = PRESETS.find((x) => x.id === d.preset);
  const changed = () => { d.preset = null; store.save(); title.textContent = `${typeName(d.type)} · ${t('remix')}`; };
  const chipSel = (k, opts) => h('div', { class: 'field' }, h('span', {}, t(`o_${k}`)), h('div', { class: 'chips' }, ...opts.map((o) => h('button', { class: val(k) === o ? 'chip on' : 'chip', 'aria-pressed': val(k) === o, onclick: (e) => { d[k] = o; changed(); for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, STR[lang()][`v_${o}`] || o))));
  const sel = (k, opts) => h('label', { class: 'field' }, t(`o_${k}`), h('select', { onchange: (e) => { d[k] = e.target.value; changed(); } }, ...opts.map((o) => h('option', { value: o, selected: val(k) === o }, STR[lang()][`v_${o}`] || o))));
  const rng_ = (k, a, b, s) => h('label', { class: 'field' }, h('span', {}, `${t(`o_${k}`)}: `, h('output', {}, val(k))), h('input', { type: 'range', min: a, max: b, step: s, value: val(k), oninput: (e) => { d[k] = +e.target.value; e.target.parentNode.querySelector('output').textContent = e.target.value; changed(); } }));
  const title = h('span', {}, preset ? `${preset.name} · ${typeName(d.type)}` : d.dudeName ? `🤝 ${d.dudeName}` : `${typeName(d.type)} · ${t('remix')}`);
  const basics = h('div', { class: 'card opts' }, chipSel('fit', OPTIONS.fit), chipSel('cushioning', OPTIONS.cushioning), rng_('toeRoom', 4, 16, 0.5), rng_('soleThickness', 6, 24, 0.5));
  const adv = h('details', { class: 'card', id: 'advanced' }, h('summary', {}, '⚙️ ', t('advanced')), h('div', { class: 'opts' }, rng_('heelDrop', 0, 16, 1), sel('upperPattern', OPTIONS.upperPattern), sel('tread', OPTIONS.tread), sel('silhouette', OPTIONS.silhouette), sel('heel', OPTIONS.heel),
    T.upper === 'straps' ? sel('straps', OPTIONS.straps) : sel('toeCap', OPTIONS.toeCap), T.upper === 'straps' ? null : sel('collar', OPTIONS.collar), sel('lattice', OPTIONS.lattice), T.upper === 'straps' ? null : sel('roof', OPTIONS.roof),
    h('label', { class: 'field' }, t('seed'), h('input', { type: 'number', value: d.remixSeed ?? '', placeholder: t('seed'), 'aria-label': t('seed'), onchange: (e) => { const s = +e.target.value; if (s >= 0) { p.design = { ...randomDesign(d.type, s), side, remixSeed: s }; store.save(); custom(); } } }))));
  const sideSel = p.feet.L && p.feet.R ? h('div', { class: 'field' }, h('span', {}, t('chooseFoot')), h('div', { class: 'chips' }, ...['L', 'R'].map((s) => h('button', { class: side === s ? 'chip on' : 'chip', onclick: () => { d.side = s; store.save(); custom(); } }, t(s))))) : null;
  const remix = h('button', { class: 'btn', id: 'remix', onclick: () => { const seed = Math.floor(Math.random() * 1e6); p.design = { ...randomDesign(d.type, seed), side, remixSeed: seed }; store.save(); custom(); } }, '🎲 ', t('surprise'));
  const buildBtn = h('button', { class: 'primary big-btn', id: 'build', onclick: () => buildNow(p, side, p.design) }, '⚙️ ', t('makeIt'));
  screen(stepper(4), h('h1', {}, t('customTitle')),
    h('div', { class: 'card chosen' }, preset ? h('img', { src: `/thumbs/${preset.id}.png`, alt: '', width: 120, height: 90 }) : h('span', { class: 'ico' }, d.dudeName ? '🤝' : '🎲'), h('div', {}, h('b', {}, title), h('br'), h('a', { href: '#/pick', class: 'small' }, '← ', t('pickTitle')))),
    sideSel, h('h2', {}, t('basics')), basics, adv, h('div', { class: 'row wrap' }, remix), h('div', { class: 'actions sticky' }, buildBtn));
}

async function buildNow(p, side, d) {
  const foot = p.feet[side]; if (!foot) return toast(t('noFoot'));
  const b = busy(t('stage.start')); b.stage('start');
  const { side: _s, preset: _p, remixSeed: _r, dudeName: _dn, ...designClean } = d;
  const r = await runJob('build', { foot, design: designClean, adjust: p.adjust[side] || {}, side, withModifiers: true, name: `footfit_${d.type}_${side}` }, [], (pp) => b.stage(pp.stage || 'start'));
  b.done();
  if (!r.ok) { toast(r.reason); return; }
  lastBuild = { key: designKey(p, side), r, side, type: d.type, name: d.dudeName || null };
  if (location.hash === '#/make') make(); else go('#/make');
}
function make() {
  const p = store.active(); if (!p) return go('#/');
  if (!lastBuild) { screen(stepper(5), h('h1', {}, t('s5')), h('p', { class: 'muted' }, t('nothingBuilt')), h('div', { class: 'actions' }, h('a', { class: 'btn primary big-btn', href: '#/custom' }, t('customTitle')))); return; }
  const out = h('div', { id: 'build-out' });
  const stale = !lastBuild.imported && lastBuild.key !== designKey(p, lastBuild.side);
  screen(stepper(5), h('h1', {}, `${lastBuild.name ? '🤝 ' + lastBuild.name : typeName(lastBuild.type)} · ${t(lastBuild.side)}`),
    stale ? h('div', { class: 'card note' }, t('stale'), ' ', h('button', { class: 'btn small', onclick: () => buildNow(p, sideOf(p), p.design) }, '⚙️ ', t('makeIt'))) : null, out);
  showBuild(out, lastBuild.r, lastBuild.side, lastBuild.type, lastBuild.imported);
}
function clearanceTable(stats) {
  const zs = ['toe', 'ball', 'instep', 'arch', 'heel', 'ankle', 'sole'].filter((z) => stats[z]);
  return h('table', { class: 'clear', id: 'clearance-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Zone'), h('th', {}, 'min'), h('th', {}, 'Ø'), h('th', {}, 'max'))), h('tbody', {}, ...zs.map((z) => { const s = stats[z]; return h('tr', { class: s.min < -1 ? 'bad' : s.min < 0 ? 'warnr' : '' }, h('th', {}, t(`zone.${z}`)), h('td', {}, s.min.toFixed(1)), h('td', {}, s.mean.toFixed(1)), h('td', {}, s.max.toFixed(1))); })));
}
function legend() { const g = h('div', { class: 'legend' }); for (const v of [-2, -1, 0, 1, 2, 4, 6]) { const c = clearanceColor(v).map((x) => Math.round(x * 255)); g.append(h('span', { style: `background:rgb(${c.join(',')})` }, v)); } return g; }
function showBuild(out, r, side, type, imported = false) {
  const v = r.validation, vshoe = h('div', { class: 'viewer', id: 'shoe-viewer' }), vclear = h('div', { class: 'viewer', id: 'clear-viewer' });
  const files = r.files, name = `footfit_${type}_${side}`;
  const dl = (label, bytes, ext, mime, pri) => bytes ? h('button', { class: pri ? 'btn primary' : 'btn', onclick: () => download(`${name}.${ext}`, new Blob([bytes], { type: mime })) }, '⬇ ', label) : null;
  const grams = (v.volumeCm3 * 1.2 * 0.55).toFixed(0); // TPU 1.2 g/cm3, ~45 % lighter when foamed (Roamr Air at ~230 C)
  const good = v.nonManifoldEdges === 0 && v.solids === 1 && v.placement.fits && (v.selfIntersections === null || v.selfIntersections === 0);
  out.replaceChildren(
    h('div', { class: `card status ${good ? 'ok' : 'error'}` }, h('b', {}, good ? `✓ ${t('readyPrint')}` : `⚠ ${t('notReady')}`), h('span', { class: 'muted small' }, `~${grams} g Roamr TPU Air · ${v.volumeCm3} cm³`)),
    vshoe,
    h('div', { class: 'row wrap actions', id: 'downloads' }, dl(t('dl3mf'), files['3mf'], '3mf', 'model/3mf', true), dl(t('dlZones'), files.zones, 'zones.3mf', 'model/3mf'), dl(t('dlStl'), files.stl, 'stl', 'model/stl')),
    r.clearance ? h('div', {}, h('h2', {}, t('clearance')), h('p', { class: 'muted small' }, t('clearanceSub'), r.clearance.approx ? ' ' + t('approxClear') : ''), vclear, legend(), clearanceTable(r.clearance.stats), r.clearance.toeTip !== undefined ? h('p', { class: 'muted small' }, `toe tip ${r.clearance.toeTip.toFixed(1)} mm · heel ${r.clearance.heelBack.toFixed(1)} mm`) : null) : h('p', { class: 'card note' }, t('approxClear'), ' –'),
    h('h2', {}, t('nextSteps')), h('div', { class: 'card' }, h('p', {}, '📏 ', t('nextFit')), h('div', { class: 'row wrap' }, h('a', { class: 'btn', href: '#/fittest' }, t('fitTest')), h('a', { class: 'btn ghost', href: '#/print' }, t('printGuide'), ' →'))),
    h('details', { class: 'card', open: !good }, h('summary', {}, t('techChecks')),
      h('ul', { class: 'checks', id: 'validation' }, h('li', { class: v.nonManifoldEdges === 0 && v.solids === 1 ? 'ok' : 'bad' }, `${t('manifold')}: ${v.nonManifoldEdges === 0 && v.solids === 1 ? '✓' : '✗'} (${v.solids} solid, ${v.nonManifoldEdges} open edges)`), h('li', { class: !v.selfIntersections ? 'ok' : 'bad' }, `${t('selfInt')}: ${v.selfIntersections ?? '–'}`), h('li', { class: v.placement.fits ? 'ok' : 'bad' }, `${t('fitsBed')}: ${v.placement.fits ? '✓' : '✗'} (${v.placement.deg}°, ${v.placement.margin.toFixed(0)} mm)`), h('li', {}, `${t('volume')}: ${v.volumeCm3} cm³ · ${t('weight')}: ~${grams} g`), h('li', {}, `${t('overhang')}: ${v.overhang ? v.overhang.overhangCm2.toFixed(1) : '–'} cm²`))));
  const s1 = createViewer(vshoe); cleanup.push(() => s1.dispose());
  s1.set(imported && r.clearance ? [{ ...r.mesh, color: 0x5c9e94, opacity: 0.55 }, { ...r.footMesh, color: 0xe2b59a }] : [{ ...r.mesh, color: 0x5c9e94 }]);
  if (r.clearance) { const n = r.footMesh.pos.length / 3, vcol = new Float32Array(n * 3).fill(0.8); for (let i = 0; i < r.clearance.per.length; i++) vcol.set(clearanceColor(r.clearance.per[i]), i * 3); const s2 = createViewer(vclear); cleanup.push(() => s2.dispose()); s2.set([{ ...r.footMesh, vcol }]); }
}
function download(name, blob) { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }

// ---------- option B: Design with Dude ----------
function dudePage() {
  const p = store.active(); if (!p) return go('#/'); if (needFoot(p, t('dudeTitle'))) return;
  const st = { type: (p.design && p.design.type) || 'sneaker', side: p.feet.L && p.feet.R ? 'both' : p.feet.R ? 'R' : 'L', withStyle: true };
  const chips = (key, opts, label) => h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'chips' }, ...opts.map(([v, l, dis]) => h('button', { class: st[key] === v ? 'chip on' : 'chip', disabled: !!dis, onclick: (e) => { st[key] = v; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, l))));
  const wishes = h('textarea', { id: 'dude-wishes', rows: 4, maxlength: 4000, placeholder: t('wishesPh'), 'aria-label': t('wishes') });
  const cb = h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.withStyle = e.target.checked; } });
  const done = h('p', { class: 'card ok', hidden: true, id: 'brief-done' }, '✓ ', t('briefDone'));
  const btn = h('button', { class: 'primary big-btn', id: 'dude-brief', onclick: () => {
    try {
      const style = st.withStyle && p.design && p.design.type === st.type ? p.design : {};
      const brief = makeBrief(p, { type: st.type, style, wishes: wishes.value, side: st.side, unit: store.state().unit || 'EU', lang: lang() });
      download('footfit-brief.json', new Blob([JSON.stringify(brief, null, 1)], { type: 'application/json' })); done.hidden = false;
    } catch (e) { toast(String(e.message)); }
  } }, '⬇ ', t('dlBrief'));
  screen(stepper(3), h('h1', {}, '🤝 ', t('dudeTitle')),
    h('div', { class: 'card prose' }, h('p', {}, t('dudeIntro')), h('ul', {}, h('li', {}, t('dudeA')), h('li', {}, t('dudeB'))), h('p', { class: 'small muted' }, t('dudeHonest'))),
    chips('type', Object.keys(SHOE_TYPES).map((k) => [k, typeName(k)]), t('types')),
    chips('side', [['L', t('L'), !p.feet.L], ['R', t('R'), !p.feet.R], ['both', t('both'), !(p.feet.L && p.feet.R)]], t('whichFoot')),
    h('label', { class: 'field' }, t('wishes'), wishes), h('label', { class: 'row small' }, cb, ' ', t('includeStyle')),
    h('div', { class: 'card privacy', id: 'brief-privacy' }, '🔒 ', t('briefPrivacy')),
    h('details', { class: 'card small' }, h('summary', {}, t('inside')), h('ul', {}, ...['feet (foot model numbers)', 'measurements L/R', 'adjust (fit-test corrections)', 'feedback per zone', 'request: type, side, style, wishes', 'units, app version'].map((x) => h('li', {}, x)))),
    h('div', { class: 'actions' }, btn), done,
    h('p', {}, h('a', { href: '#/import-design' }, '📥 ', t('importCard'), ' →')));
}
function importDesign() {
  const p = store.active(); if (!p) return go('#/'); if (needFoot(p, t('importTitle'))) return;
  let side = sideOf(p);
  const sideSel = p.feet.L && p.feet.R ? h('div', { class: 'field' }, h('span', {}, t('chooseFoot')), h('div', { class: 'chips' }, ...['L', 'R'].map((s) => h('button', { class: side === s ? 'chip on' : 'chip', onclick: (e) => { side = s; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, t(s))))) : null;
  const err = h('div', { class: 'card error', hidden: true, id: 'import-error' });
  const fail = (m) => { const r2 = STR[lang()].reasons2 || {}; err.textContent = r2[m] || m; err.hidden = false; };
  const inp = h('input', { type: 'file', accept: '.json,.3mf,.stl', id: 'design-file', class: 'file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; err.hidden = true;
    try {
      if (/\.json$/i.test(f.name)) {
        const df = parseDesignFile(await f.text()); const s = df.side && p.feet[df.side] ? df.side : side;
        p.design = { ...df.design, side: s, preset: null, dudeName: String(df.name || 'Dude design').slice(0, 60) }; store.save();
        return buildNow(p, s, p.design);
      }
      const b = busy(t('stage.validate')); let bytes = await f.arrayBuffer();
      const r = await runJob('importShoe', { name: f.name, bytes, foot: p.feet[side], side }, [bytes], (pp) => b.stage(pp.stage)); bytes = null; b.done();
      if (!r.ok) return fail(r.reason);
      lastBuild = { imported: true, r, side, type: 'import', name: f.name.replace(/\.(3mf|stl)$/i, '').slice(0, 60) }; go('#/make');
    } catch (ex) { fail(String(ex.message)); }
  } });
  screen(stepper(3), h('h1', {}, '📥 ', t('importTitle')), h('p', { class: 'muted' }, t('importSub')), sideSel,
    h('div', { class: 'actions' }, h('label', { class: 'btn primary big-btn file-label' }, '📂 ', t('chooseFile'), inp)), err,
    h('p', {}, h('a', { href: '#/dude' }, '🤝 ', t('dudeCard'), ' →')));
}

// ---------- fit test + feedback ----------
function fittest() {
  const p = store.active(); if (!p) return go('#/');
  let side = p.design?.side || (p.feet.R ? 'R' : 'L'); if (!p.feet[side]) side = p.feet.L ? 'L' : 'R';
  if (!p.feet[side]) { screen(h('h1', {}, t('fitTest')), h('p', {}, t('noFoot'))); return; }
  const out = h('div'); const fb = {}; let strength = 1;
  const fbRows = Object.keys(FEEDBACK_ZONES).map((z) => h('div', { class: 'fbrow' }, h('span', {}, t(`fb.${z}`)), h('div', { class: 'chips' }, ...['tight', 'ok', 'loose'].map((v) => h('button', { class: v === 'ok' ? 'chip on' : 'chip', 'data-z': z, 'data-v': v, onclick: (e) => { fb[z] = v; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, t(v))))));
  const hist = p.revisions.filter((r) => r.side === side);
  screen(stepper(5), h('h1', {}, t('fitTest')), h('div', { class: 'chips' }, ...['L', 'R'].map((s) => h('button', { class: side === s ? 'chip on' : 'chip', disabled: !p.feet[s], onclick: () => { p.design = { ...(p.design || {}), side: s }; store.save(); fittest(); } }, t(s)))),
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
    h('ul', {}, ...(de ? ['Fotos/Videos werden im Browser dekodiert und in einem Web Worker vermessen, der danach beendet wird.', 'Objekt-URLs werden widerrufen, Canvas-Flächen geleert, Kamera-Spuren gestoppt.', 'Gespeichert (localStorage) werden nur Zahlen: Fussmodell, Masse, Designs, Rückmeldungen.', 'Keine Medien in IndexedDB, Cache, OPFS oder localStorage. Keine Analyse-Tools, keine Cookies, kein Logging.', 'Der Server liefert nur statische Dateien aus und lehnt jede Upload-Anfrage ab (nur GET/HEAD). Die Content-Security-Policy erlaubt Verbindungen nur zur eigenen Adresse.', 'Der Betreiber hat technisch keine Möglichkeit, deine Fotos oder Videos zu sehen.', '«Dude gestalten lassen» erzeugt eine Datei (footfit-brief.json) nur mit Zahlen — ohne Fotos, Videos oder Videobilder. Sie wird nur heruntergeladen; du entscheidest, ob du sie jemandem schickst.']
      : ['Photos/videos are decoded in the browser and measured in a Web Worker that is terminated afterwards.', 'Object URLs are revoked, canvases cleared, camera tracks stopped.', 'Only numbers are saved (localStorage): foot model, measurements, designs, feedback.', 'No media in IndexedDB, Cache, OPFS or localStorage. No analytics, no cookies, no logging.', 'The server only serves static files and rejects any upload request (GET/HEAD only). The Content-Security-Policy only allows connections to its own origin.', 'The operator has no technical way to see your photos or videos.', '"Let Dude design it" creates a file (footfit-brief.json) with numbers only — no photos, videos or video frames. It is only downloaded; you decide whether to send it to anyone.']).map((x) => h('li', {}, x))),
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
  const r = { '': home, profile, design: pick, pick, custom, make, dude: dudePage, 'import-design': importDesign, fittest, privacy: privacyPage, print: printPage, accuracy: accuracyPage, scan: () => scan(arg === 'L' ? 'L' : 'R'), foot: () => footView(arg === 'L' ? 'L' : 'R') }[route] || home;
  r();
}
window.addEventListener('hashchange', render);
window.addEventListener('pagehide', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden && !location.hash.startsWith('#/scan')) releaseAll(); });
render();
