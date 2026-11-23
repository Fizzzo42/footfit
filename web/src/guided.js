// Guided live foot scan (Face-ID-style). Step-by-step intro, then a full-screen camera view with:
//  - the detected sheet outlined live,
//  - a ring of viewpoint sectors around the foot that fill green as sharp, well-framed frames are captured,
//  - one clear hint at a time ("move around to the toes", "hold steady", "too dark"…), a phone dot showing where
//    you are on the ring, a progress percentage, and a tick (haptic/sound/flash) per finished viewpoint,
//  - an optional side-profile step.
// PRIVACY: frames live in memory only. Small previews go to a short-lived worker (transferred, dropped after the
// check); full frames are kept in RAM only when accepted and handed to the measuring worker at the end. Nothing is
// written to storage or sent over the network. dispose() releases the camera, the worker and every frame.
import { SECTORS, RING, Coverage, assess, hint, screenAngle, TILT_MAX } from '../../src/scan/coverage.js';
import { openCamera } from './media.js';

const S = {
  en: {
    title: (f) => `Scan · ${f}`, right: 'Right foot', left: 'Left foot', skipIntro: 'Skip intro', next: 'Next', back: 'Back', start: 'Start camera', close: 'Close',
    i1t: 'Sheet on the floor, against a wall', i1: 'Put a plain white A4 (or Letter) sheet on the floor with its short edge touching a wall. A darker floor works best.',
    i2t: (f) => `Stand on it — ${f.toLowerCase()}`, i2: 'Heel touching the wall, foot straight along the sheet, toes inside the paper. Barefoot or a thin sock. Bright light, no direct sun.',
    i3t: 'Circle around your foot', i3: 'Hold the phone about 45 cm above your foot. Start straight above, then move slowly around the toes from one side to the other. The ring fills in green — like setting up Face ID.',
    i4t: 'Allow camera & motion', i4: 'Next, your browser asks for the camera (and on iPhone for motion, used for “hold steady” hints). Frames stay in memory on this phone and are deleted after measuring.',
    privacy: 'Frames stay in this phone’s memory — never uploaded or stored',
    stepTop: '1/2 · Top & around', stepSide: '2/2 · Side profile', progress: (p) => `${p} %`,
    sec: { top: 'Top', inner: 'Inner side', innerToe: 'Inner toes', toe: 'Toes', outerToe: 'Outer toes', outer: 'Outer side' },
    secTo: { top: 'straight above', inner: 'the inner side', innerToe: 'the inner toes', toe: 'the toes', outerToe: 'the outer toes', outer: 'the outer side' },
    ringToe: 'Toes', ringInner: 'Inner', ringOuter: 'Outer', ringWall: 'Heel · wall',
    h: {
      wait: 'Starting camera…', dark: 'Too dark — turn on a light', noPaper: 'Show the whole white sheet', pointDown: 'Point the camera down at the floor',
      cut: 'Raise the phone — keep all 4 sheet corners in view', occluded: 'Part of the sheet edge is hidden — raise the phone or move toward the toes', tooClose: 'Too close — raise the phone a little', tooFar: 'Come a bit closer to the foot',
      tooLow: 'Too flat — raise the phone higher above the foot', heelSide: 'The heel is at the wall — move back toward the toes', noFoot: 'Put your foot on the sheet',
      heelWall: 'Slide your heel back until it touches the wall', toesOff: 'Toes reach the paper edge — use a bigger sheet (A3/Legal)', moving: 'Slow down', blur: 'Hold steady — the image is blurry',
      hold: (s) => `Hold still… capturing ${s}`, goTop: 'Hold the phone straight above your foot', tiltTo: (s) => `Now move the phone out toward ${s}, camera aimed at the foot`,
      moveTo: (s) => `Move slowly around to ${s}`, done: 'All views captured ✓',
      sideAim: 'Aim at the upright sheet, phone on the floor', sideHold: 'Good — slide slowly along the foot', sideDone: 'Side profile captured ✓',
    },
    topDoneT: 'Top scan complete', topDone: 'Optional: a side profile measures your instep and toe height instead of estimating them (≈10 s).',
    sideHow: 'Stand the sheet upright against the wall (long edge on the floor). Outer edge of the foot touches the sheet. Phone on the floor about 25 cm away, camera facing the inner side of the foot.',
    sideStart: 'Scan side profile', sideSkip: 'Skip — measure now', finishNow: (n, m) => `Finish with ${n}/${m} views`, sound: 'Sound', torch: 'Light',
    camErr: 'Camera not available', camHelp: 'Allow camera access for this site (iPhone: Settings › Safari › Camera, or the “aA” menu › Website Settings). Then try again.', retry: 'Try again', upload: 'Upload a video instead',
    lens: 'Main camera (1×)', ill: { wallEdge: 'wall · short edge touching', heelWall: 'heel touches the wall', ringWall: 'heel · wall', memOnly: 'in memory only' },
  },
  de: {
    title: (f) => `Scan · ${f}`, right: 'Rechter Fuss', left: 'Linker Fuss', skipIntro: 'Einführung überspringen', next: 'Weiter', back: 'Zurück', start: 'Kamera starten', close: 'Schliessen',
    i1t: 'Blatt auf den Boden, an eine Wand', i1: 'Lege ein weisses A4-Blatt (oder Letter) auf den Boden, die kurze Kante berührt eine Wand. Ein dunklerer Boden ist ideal.',
    i2t: (f) => `Draufstellen — ${f.toLowerCase()}`, i2: 'Ferse berührt die Wand, Fuss gerade entlang des Blatts, Zehen auf dem Papier. Barfuss oder dünne Socke. Helles Licht, keine direkte Sonne.',
    i3t: 'Einmal um den Fuss herum', i3: 'Halte das Handy etwa 45 cm über den Fuss. Zuerst gerade von oben, dann langsam um die Zehen herum von einer Seite zur anderen. Der Ring füllt sich grün — wie beim Face-ID-Setup.',
    i4t: 'Kamera & Bewegung erlauben', i4: 'Gleich fragt dein Browser nach der Kamera (und auf dem iPhone nach Bewegung, für «ruhig halten»-Hinweise). Bilder bleiben im Speicher dieses Handys und werden nach dem Messen gelöscht.',
    privacy: 'Bilder bleiben im Speicher dieses Handys — nie hochgeladen oder gespeichert',
    stepTop: '1/2 · Oben & rundherum', stepSide: '2/2 · Seitenprofil', progress: (p) => `${p} %`,
    sec: { top: 'Oben', inner: 'Innenseite', innerToe: 'Zehen innen', toe: 'Zehen', outerToe: 'Zehen aussen', outer: 'Aussenseite' },
    secTo: { top: 'gerade über den Fuss', inner: 'zur Innenseite', innerToe: 'zu den Zehen innen', toe: 'zu den Zehen', outerToe: 'zu den Zehen aussen', outer: 'zur Aussenseite' },
    ringToe: 'Zehen', ringInner: 'Innen', ringOuter: 'Aussen', ringWall: 'Ferse · Wand',
    h: {
      wait: 'Kamera startet…', dark: 'Zu dunkel — Licht einschalten', noPaper: 'Zeig das ganze weisse Blatt', pointDown: 'Kamera nach unten auf den Boden richten',
      cut: 'Handy höher — alle 4 Blattecken ins Bild', occluded: 'Ein Teil der Blattkante ist verdeckt — Handy höher oder Richtung Zehen', tooClose: 'Zu nah — Handy etwas höher', tooFar: 'Etwas näher an den Fuss',
      tooLow: 'Zu flach — Handy höher über den Fuss', heelSide: 'Die Ferse ist an der Wand — zurück Richtung Zehen', noFoot: 'Stell deinen Fuss aufs Blatt',
      heelWall: 'Ferse zurückschieben, bis sie die Wand berührt', toesOff: 'Zehen am Papierrand — grösseres Blatt nehmen (A3/Legal)', moving: 'Langsamer', blur: 'Ruhig halten — Bild unscharf',
      hold: (s) => `Ruhig halten… nehme ${s} auf`, goTop: 'Handy gerade über den Fuss halten', tiltTo: (s) => `Jetzt das Handy ${s} bewegen, Kamera auf den Fuss gerichtet`,
      moveTo: (s) => `Langsam herum ${s}`, done: 'Alle Ansichten erfasst ✓',
      sideAim: 'Auf das stehende Blatt zielen, Handy am Boden', sideHold: 'Gut — langsam am Fuss entlang schieben', sideDone: 'Seitenprofil erfasst ✓',
    },
    topDoneT: 'Scan von oben fertig', topDone: 'Optional: Ein Seitenprofil misst Rist- und Zehenhöhe, statt sie zu schätzen (≈10 s).',
    sideHow: 'Stell das Blatt hochkant an die Wand (lange Kante am Boden). Die Fussaussenkante berührt das Blatt. Handy am Boden, etwa 25 cm entfernt, Kamera zur Fussinnenseite.',
    sideStart: 'Seitenprofil scannen', sideSkip: 'Überspringen — jetzt messen', finishNow: (n, m) => `Mit ${n}/${m} Ansichten abschliessen`, sound: 'Ton', torch: 'Licht',
    camErr: 'Kamera nicht verfügbar', camHelp: 'Erlaube den Kamerazugriff für diese Seite (iPhone: Einstellungen › Safari › Kamera, oder im «aA»-Menü › Website-Einstellungen). Dann erneut versuchen.', retry: 'Erneut versuchen', upload: 'Stattdessen Video hochladen',
    lens: 'Hauptkamera (1×)', ill: { wallEdge: 'Wand · kurze Kante berührt sie', heelWall: 'Ferse berührt die Wand', ringWall: 'Ferse · Wand', memOnly: 'nur im Arbeitsspeicher' },
  },
};
const SIDE_NEED = 6;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat(5)) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function svg(markup, L = null) { const d = el('div', { class: 'gs-ill', 'aria-hidden': 'true' }); d.innerHTML = L ? markup.replace(/\{(\w+)\}/g, (_, k) => esc(L.ill[k] || '')) : markup; return d; } // static, trusted markup + escaped labels

// Original illustrations (SVG + SMIL, no script).
const ILL = {
  sheet: '<svg viewBox="0 0 240 170"><rect width="240" height="170" fill="#2b3436"/><polygon points="0,0 240,0 240,52 0,52" fill="#8d9aa0"/><polygon points="0,52 240,52 240,170 0,170" fill="#6b5a48"/><polygon points="78,56 162,56 186,150 54,150" fill="#fafafa" stroke="#cfd6d8"/><g fill="#5fe0b0"><circle cx="78" cy="56" r="4"/><circle cx="162" cy="56" r="4"/><circle cx="186" cy="150" r="4"/><circle cx="54" cy="150" r="4"/></g><path d="M100 30 L100 52 M140 30 L140 52" stroke="#5fe0b0" stroke-width="2" stroke-dasharray="3 3"/><text x="120" y="24" fill="#fff" font-size="11" text-anchor="middle">{wallEdge}</text></svg>',
  foot: '<svg viewBox="0 0 240 170"><rect width="240" height="170" fill="#2b3436"/><polygon points="0,0 240,0 240,52 0,52" fill="#8d9aa0"/><polygon points="0,52 240,52 240,170 0,170" fill="#6b5a48"/><polygon points="78,56 162,56 186,150 54,150" fill="#fafafa"/><path d="M110 57 q-12 2 -13 22 q-3 30 -10 50 q-4 16 12 18 q22 4 40 -2 q14 -6 6 -24 q-8 -22 -9 -44 q-1 -20 -14 -20z" fill="#e2b59a"/><g fill="#e2b59a"><circle cx="101" cy="150" r="5"/><circle cx="113" cy="152" r="4"/><circle cx="124" cy="152" r="4"/><circle cx="134" cy="150" r="3.6"/><circle cx="142" cy="146" r="3.2"/></g><path d="M120 40 v14" stroke="#5fe0b0" stroke-width="3" marker-end="url(#ah)"/><defs><marker id="ah" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#5fe0b0"/></marker></defs><text x="120" y="24" fill="#fff" font-size="11" text-anchor="middle">{heelWall}</text></svg>',
  ring: '<svg viewBox="0 0 240 170"><rect width="240" height="170" fill="#11181a"/><polygon points="96,30 144,30 160,140 80,140" fill="#f4f4f4" opacity=".9"/><path d="M114 32 q-8 2 -8 18 q-2 26 -6 44 q-3 14 8 16 q16 3 28 -2 q10 -5 4 -20 q-6 -18 -6 -36 q0 -20 -10 -20z" fill="#e2b59a"/><g fill="none" stroke-width="7" stroke-linecap="round"><path d="M57 110 A70 70 0 0 1 64 52" stroke="#30d158"><animate attributeName="stroke" values="#ffffff55;#30d158;#30d158" keyTimes="0;0.2;1" dur="5s" repeatCount="indefinite"/></path><path d="M70 44 A70 70 0 0 1 100 22" stroke="#ffffff55"><animate attributeName="stroke" values="#ffffff55;#ffffff55;#30d158;#30d158" keyTimes="0;0.3;0.4;1" dur="5s" repeatCount="indefinite"/></path><path d="M108 20 A70 70 0 0 1 132 20" stroke="#ffffff55"><animate attributeName="stroke" values="#ffffff55;#ffffff55;#30d158;#30d158" keyTimes="0;0.5;0.6;1" dur="5s" repeatCount="indefinite"/></path><path d="M140 22 A70 70 0 0 1 170 44" stroke="#ffffff55"><animate attributeName="stroke" values="#ffffff55;#ffffff55;#30d158;#30d158" keyTimes="0;0.7;0.8;1" dur="5s" repeatCount="indefinite"/></path><path d="M176 52 A70 70 0 0 1 183 110" stroke="#ffffff55"><animate attributeName="stroke" values="#ffffff55;#ffffff55;#30d158;#30d158" keyTimes="0;0.85;0.95;1" dur="5s" repeatCount="indefinite"/></path></g><path d="M60 140 L180 140" stroke="#ffffff33" stroke-width="3" stroke-dasharray="4 4"/><path id="orb" d="M50 112 A72 72 0 1 1 190 112" fill="none"/><g><rect x="-9" y="-15" width="18" height="30" rx="4" fill="#222" stroke="#5fe0b0" stroke-width="1.5"/><animateMotion dur="5s" repeatCount="indefinite" keyPoints="0;0;1;1" keyTimes="0;0.15;0.95;1" calcMode="linear"><mpath href="#orb"/></animateMotion></g><text x="120" y="160" fill="#9fb0ab" font-size="10" text-anchor="middle">{ringWall}</text></svg>',
  perm: '<svg viewBox="0 0 240 170"><rect width="240" height="170" fill="#11181a"/><rect x="88" y="22" width="64" height="126" rx="12" fill="#222" stroke="#5fe0b0" stroke-width="2"/><circle cx="120" cy="40" r="6" fill="#5fe0b0"/><path d="M104 96 h32 M104 108 h22" stroke="#9fb0ab" stroke-width="4" stroke-linecap="round"/><path d="M112 70 l6 6 l12 -14" stroke="#30d158" stroke-width="4" fill="none" stroke-linecap="round"/><text x="120" y="164" fill="#9fb0ab" font-size="10" text-anchor="middle">🔒 {memOnly}</text></svg>',
  side: '<svg viewBox="0 0 240 150"><rect width="240" height="150" fill="#2b3436"/><rect x="0" y="0" width="240" height="118" fill="#8d9aa0"/><rect x="0" y="118" width="240" height="32" fill="#6b5a48"/><rect x="40" y="46" width="160" height="72" fill="#fafafa"/><path d="M52 118 q0-9 22-11 l80-14 q16-15 24-8 l2 33z" fill="#e2b59a"/><rect x="170" y="8" width="16" height="80" fill="#d4a58a"/><g><rect x="-14" y="-6" width="28" height="12" rx="3" fill="#222" stroke="#5fe0b0"/><animateTransform attributeName="transform" type="translate" values="70 138;170 138;70 138" dur="3.4s" repeatCount="indefinite"/></g></svg>',
};

export function guidedScan({ side = 'R', paper = 'A4', lang = 'en', onFinish, onCancel, onUpload = null }) {
  const L = S[lang] || S.en, footName = side === 'L' ? L.left : L.right;
  const root = el('div', { class: 'gs', role: 'dialog', 'aria-modal': 'true', 'aria-label': L.title(footName) });
  document.documentElement.classList.add('gs-open'); document.body.append(root);
  let disposed = false, cam = null, worker = null, timer = null, raf = 0, pending = null, busy = false, stage = 'intro', last = null, lastA = null, shown = { key: null, since: 0 }, cand = { key: null, n: 0 };
  let cov = new Coverage(), kept = [], sideKept = [], sideLast = 0, flashes = [], t0 = 0, sound = true, audio = null, ori = { beta: null, rot: null };
  const state = { stage: 'intro', progress: 0, hint: null, sectors: null, framesKept: 0 }; window.__footfitGuided = state; // numbers only (e2e)
  const listeners = [];
  const on = (tgt, ev, fn, o) => { tgt.addEventListener(ev, fn, o); listeners.push(() => tgt.removeEventListener(ev, fn, o)); };

  function dispose() {
    if (disposed) return; disposed = true; clearTimeout(timer); cancelAnimationFrame(raf); clearInterval(introTimer);
    if (worker) worker.terminate(); worker = null; if (cam) cam.close(); cam = null;
    pending = null; kept = []; sideKept = []; listeners.splice(0).forEach((f) => f());
    if (audio) try { audio.close(); } catch { /* */ } audio = null;
    root.remove(); document.documentElement.classList.remove('gs-open'); if (window.__footfitGuided === state) delete window.__footfitGuided;
  }
  const cancel = () => { dispose(); onCancel && onCancel(); };

  // ---------- intro ----------
  const steps = [['sheet', L.i1t, L.i1], ['foot', L.i2t(footName), L.i2], ['ring', L.i3t, L.i3], ['perm', L.i4t, L.i4]];
  let si = 0, introTimer = null;
  const intro = el('div', { class: 'gs-intro' });
  function showStep(i) {
    si = Math.max(0, Math.min(steps.length - 1, i)); clearInterval(introTimer);
    const [ill, title, text] = steps[si], lastStep = si === steps.length - 1;
    const bar = el('i', {});
    intro.replaceChildren(
      el('div', { class: 'gs-intro-top' }, el('button', { class: 'gs-x', 'aria-label': L.close, onclick: cancel }, '✕'), el('div', { class: 'gs-dots' }, ...steps.map((_, k) => el('span', { class: k === si ? 'on' : k < si ? 'done' : '' }))), el('button', { class: 'gs-link', onclick: () => showStep(steps.length - 1), hidden: lastStep }, L.skipIntro)),
      el('div', { class: 'gs-intro-body', id: `gs-step-${si + 1}` }, svg(ILL[ill], L), el('h2', {}, title), el('p', {}, text), lastStep ? el('p', { class: 'gs-priv' }, '🔒 ', L.privacy) : null),
      el('div', { class: 'gs-intro-foot' }, lastStep ? null : el('div', { class: 'gs-auto' }, bar),
        el('div', { class: 'gs-row' }, si ? el('button', { class: 'gs-btn ghost', onclick: () => showStep(si - 1) }, L.back) : el('span'),
          lastStep ? el('button', { class: 'gs-btn primary', id: 'gs-start', onclick: startCamera }, '📷 ', L.start) : el('button', { class: 'gs-btn primary', id: 'gs-next', onclick: () => showStep(si + 1) }, L.next, ' →'))));
    if (!lastStep) { // auto-advance like a story; tap anywhere on the text pauses
      const dur = 7000, tStart = Date.now(); let paused = false; intro.querySelector('.gs-intro-body').onclick = () => { paused = !paused; };
      let acc = 0, prev = tStart; introTimer = setInterval(() => { const n = Date.now(); if (!paused) acc += n - prev; prev = n; bar.style.width = `${Math.min(100, acc / dur * 100)}%`; if (acc >= dur) showStep(si + 1); }, 100);
    }
  }
  root.append(intro); showStep(0);

  // ---------- camera view ----------
  const video = el('video', { class: 'gs-video', playsinline: true, muted: true, autoplay: true });
  const canvas = el('canvas', { class: 'gs-canvas' }); const ctx = canvas.getContext('2d');
  const hintEl = el('div', { class: 'gs-hint', id: 'gs-hint', 'aria-live': 'polite' }, el('span', { class: 'gs-arrow' }), el('span', { class: 'gs-htext' }, L.h.wait));
  const stepChip = el('span', { class: 'gs-chip' }, L.stepTop);
  const torchBtn = el('button', { class: 'gs-icon', hidden: true, 'aria-label': L.torch, onclick: async () => { torchOn = !torchOn; if (cam) await cam.torch(torchOn); torchBtn.classList.toggle('on', torchOn); } }, '🔦'); let torchOn = false;
  const soundBtn = el('button', { class: 'gs-icon on', 'aria-label': L.sound, onclick: () => { sound = !sound; soundBtn.classList.toggle('on', sound); soundBtn.textContent = sound ? '🔊' : '🔇'; } }, '🔊');
  const pct = el('div', { class: 'gs-pct', id: 'gs-pct' }, '0 %');
  const chips = el('div', { class: 'gs-chips', id: 'gs-chips' });
  const actions = el('div', { class: 'gs-actions' });
  const hapt = el('label', { class: 'gs-haptic', 'aria-hidden': 'true' }, el('input', { type: 'checkbox', switch: true, tabindex: '-1' })); // iOS 18 Safari: toggling a switch gives a haptic tick
  const camView = el('div', { class: 'gs-cam', hidden: true }, video, canvas,
    el('div', { class: 'gs-top' }, el('button', { class: 'gs-x', 'aria-label': L.close, onclick: cancel }, '✕'), el('div', { class: 'gs-tt' }, el('b', {}, footName), stepChip), el('div', { class: 'gs-tools' }, torchBtn, soundBtn)),
    hintEl, pct,
    el('div', { class: 'gs-bottom' }, chips, actions, el('p', { class: 'gs-priv' }, '🔒 ', L.privacy)), hapt);
  root.append(camView);

  function tick(strong = false) {
    try { if (navigator.vibrate) navigator.vibrate(strong ? [30, 60, 30] : 25); else hapt.click(); } catch { /* */ }
    if (sound && audio) try { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.frequency.value = strong ? 1320 : 990; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (strong ? 0.25 : 0.12)); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.3); } catch { /* */ }
  }
  function renderChips() {
    if (stage === 'side' || stage === 'sideDone') { chips.replaceChildren(el('div', { class: 'gs-sidebar' }, ...Array.from({ length: SIDE_NEED }, (_, k) => el('i', { class: k < sideKept.length ? 'on' : '' })))); return; }
    chips.replaceChildren(...SECTORS.map((s) => el('span', { class: 'gs-c' + (cov.full(s.id) ? ' done' : cov.count[s.id] ? ' part' : '') + (last && last.pose && last.pose.sector === s.id ? ' cur' : ''), 'data-s': s.id }, cov.full(s.id) ? '✓ ' : '', L.sec[s.id])));
  }
  function setHint(h) {
    // de-flicker: a new hint must be seen twice in a row (or the shown one is stale) before it replaces the shown one
    const key = h.key + (h.target || '') + (h.dir || ''), now = performance.now();
    if (key !== shown.key) { if (cand.key === key) cand.n++; else cand = { key, n: 1 }; if (cand.n < 2 && now - shown.since < 1500 && shown.key && !['done', 'sideDone'].includes(h.key)) return; }
    shown = { key, since: key === shown.key ? shown.since : now, h };
    const f = L.h[h.key]; const txt = typeof f === 'function' ? f((h.key === 'hold' ? L.sec[h.target] : L.secTo[h.target]) || '') : (f || h.key);
    hintEl.querySelector('.gs-htext').textContent = txt; hintEl.querySelector('.gs-arrow').textContent = h.dir === 'cw' ? '↻' : h.dir === 'ccw' ? '↺' : h.key === 'tiltTo' ? '↗' : ['hold', 'done', 'sideHold', 'sideDone'].includes(h.key) ? '✓' : '⚠';
    hintEl.className = 'gs-hint ' + (['hold', 'done', 'sideHold', 'sideDone'].includes(h.key) ? 'good' : ['moveTo', 'tiltTo', 'goTop', 'sideAim'].includes(h.key) ? 'move' : 'warn');
    state.hint = h.key;
  }

  async function startCamera() {
    clearInterval(introTimer);
    // permissions that need this tap (iOS): motion sensors and audio
    const asks = []; try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) asks.push(DeviceOrientationEvent.requestPermission().catch(() => 'denied')); if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) asks.push(DeviceMotionEvent.requestPermission().catch(() => 'denied')); } catch { /* */ }
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { audio = new AC(); audio.resume(); } } catch { audio = null; }
    intro.hidden = true; camView.hidden = false; setHint({ key: 'wait' });
    on(window, 'deviceorientation', (e) => { ori.beta = e.beta; }); on(window, 'devicemotion', (e) => { const r = e.rotationRate; if (r && r.alpha !== null) ori.rot = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0); });
    try { await Promise.all(asks); } catch { /* optional */ }
    try { cam = await openCamera(video); } catch (e) { if (disposed) return; return camError(e); }
    if (disposed) { cam.close(); return; }
    torchBtn.hidden = !cam.hasTorch;
    try { worker = new Worker('/quality.js', { type: 'module' }); } catch (e) { return camError(e); }
    worker.onmessage = onResult; worker.onerror = () => { busy = false; };
    stage = 'top'; state.stage = 'top'; t0 = performance.now(); renderChips(); loop(); raf = requestAnimationFrame(draw);
  }
  function camError(e) {
    camView.hidden = true; intro.hidden = false;
    intro.replaceChildren(el('div', { class: 'gs-intro-top' }, el('button', { class: 'gs-x', 'aria-label': L.close, onclick: cancel }, '✕')),
      el('div', { class: 'gs-intro-body', id: 'gs-cam-error' }, el('h2', {}, '⚠ ', L.camErr), el('p', {}, L.camHelp), el('p', { class: 'gs-small' }, String(e && (e.name || e.message) || ''))),
      el('div', { class: 'gs-intro-foot' }, el('div', { class: 'gs-row' }, onUpload ? el('button', { class: 'gs-btn ghost', onclick: () => { dispose(); onUpload(); } }, L.upload) : el('span'), el('button', { class: 'gs-btn primary', onclick: () => { intro.replaceChildren(); showStep(steps.length - 1); } }, L.retry))));
  }
  function loop() {
    if (disposed || !cam || !worker) return;
    if (!busy && (stage === 'top' || stage === 'side')) {
      const pair = cam.grabPair(1600, 480);
      if (pair) { busy = true; pending = { frame: pair.full, at: performance.now() }; worker.postMessage({ id: 1, width: pair.small.width, height: pair.small.height, buffer: pair.small.buffer, paper, side, mode: stage === 'side' ? 'side' : 'top' }, [pair.small.buffer]); }
    }
    timer = setTimeout(loop, 90);
  }
  function onResult(ev) {
    busy = false; if (disposed) return; const r = ev.data.r; last = r; const p = pending; pending = null; const now = performance.now();
    if (stage === 'top') {
      const a = assess(r, { rotationRate: ori.rot }); lastA = a;
      if (a.ok && p) { const res = cov.offer(r.pose.sector, now); if (res.accepted) { kept.push(p.frame); if (res.completed) { flashes.push({ id: r.pose.sector, at: now }); tick(cov.done()); } } }
      let hh = hint(cov, r, a, { side }); if (hh.key === 'noPaper' && ori.beta !== null && ori.beta > 55) hh = { key: 'pointDown' };
      setHint(hh); const pr = Math.round(cov.progress() * 100); pct.textContent = L.progress(pr);
      Object.assign(state, { progress: pr, sectors: cov.summary().sectors, framesKept: kept.length });
      renderChips(); updateActions(now);
      if (cov.done()) topComplete();
    } else if (stage === 'side') {
      const ok = r.paper && r.paper.ok && r.light >= 50 && !(r.paper.sharp !== null && r.paper.sharp < 0.2);
      if (ok && p && now - sideLast > 450) { sideKept.push(p.frame); sideLast = now; tick(sideKept.length >= SIDE_NEED); }
      setHint(ok ? { key: 'sideHold' } : { key: r.light < 50 ? 'dark' : r.paper && r.paper.reason === 'paper-cut-off' ? 'cut' : 'sideAim' });
      const pr = Math.round(Math.min(1, sideKept.length / SIDE_NEED) * 100); pct.textContent = L.progress(pr); state.progress = pr; renderChips();
      if (sideKept.length >= SIDE_NEED) { stage = 'sideDone'; state.stage = 'sideDone'; setHint({ key: 'sideDone' }); setTimeout(() => finish(), 700); }
    }
  }
  function updateActions(now) {
    const ringDone = RING.filter((s) => cov.full(s.id)).length;
    if (stage === 'top' && now - t0 > 45000 && cov.full('top') && ringDone >= 3 && !actions.querySelector('#gs-finish-now')) {
      actions.replaceChildren(el('button', { class: 'gs-btn', id: 'gs-finish-now', onclick: () => topComplete(true) }, L.finishNow(ringDone + 1, SECTORS.length)));
    }
  }
  function topComplete() {
    if (stage !== 'top') return; stage = 'topDone'; state.stage = 'topDone'; setHint({ key: 'done' }); renderChips();
    setTimeout(() => { chips.hidden = true; pct.hidden = true; }, 900);
    setTimeout(() => {
      if (disposed) return;
      actions.replaceChildren(el('div', { class: 'gs-sheet', id: 'gs-topdone' }, el('h3', {}, '✓ ', L.topDoneT), el('p', {}, L.topDone), svg(ILL.side, L), el('p', { class: 'gs-small' }, L.sideHow),
        el('div', { class: 'gs-row' }, el('button', { class: 'gs-btn ghost', id: 'gs-skip-side', onclick: () => finish() }, L.sideSkip), el('button', { class: 'gs-btn primary', id: 'gs-side', onclick: () => { actions.replaceChildren(); chips.hidden = false; pct.hidden = false; stage = 'side'; state.stage = 'side'; stepChip.textContent = L.stepSide; worker.postMessage({ reset: true }); setHint({ key: 'sideAim' }); renderChips(); } }, L.sideStart))));
    }, 900);
  }
  function finish() {
    const top = kept, sideF = sideKept, coverage = cov.summary(); kept = []; sideKept = [];
    dispose(); onFinish && onFinish({ top, side: sideF, coverage });
  }

  // ---------- overlay drawing ----------
  function draw(now) {
    if (disposed) return; raf = requestAnimationFrame(draw);
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.44, R = Math.min(W * 0.36, H * 0.27);
    // dim outside the ring (Face-ID style focus)
    ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2, true); ctx.fill();
    // detected sheet, mapped from the preview frame through the video's object-fit: cover
    if (last && last.paper && last.paper.ok && video.videoWidth) {
      const s = Math.max(W / last.w, H / last.h), ox = (W - last.w * s) / 2, oy = (H - last.h * s) / 2, q = last.paper.corners.map(([x, y]) => [ox + x * s, oy + y * s]);
      const good = stage === 'side' ? true : lastA && lastA.ok; ctx.lineWidth = 3; ctx.strokeStyle = good ? '#30d158' : '#ffd60a'; ctx.fillStyle = good ? 'rgba(48,209,88,0.12)' : 'rgba(255,214,10,0.10)';
      ctx.beginPath(); q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; for (const [x, y] of q) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
    }
    if (stage === 'side' || stage === 'sideDone') return;
    // ring ticks
    const N = 120, pose = last && last.pose, cur = pose ? pose.sector : null, target = shown.h && shown.h.target;
    const pulse = 0.55 + 0.45 * Math.sin(now / 220);
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2; let az = th * 180 / Math.PI; if (az > 180) az -= 360; if (side === 'L') az = -az;
      const sec = RING.find((r) => az >= r.from && az < r.to);
      let len = 9, col = 'rgba(255,255,255,0.16)', lw = 2.5;
      if (sec) {
        const span = sec.to - sec.from, pos = (az - sec.from) / span, frac = cov.fraction(sec.id), filled = pos < frac || cov.full(sec.id);
        len = 16; col = filled ? '#30d158' : 'rgba(255,255,255,0.42)'; lw = 3.2;
        if (sec.id === cur && !cov.full(sec.id)) { len = 24; col = filled ? '#30d158' : 'rgba(255,255,255,0.95)'; }
        else if (sec.id === target && !filled) col = `rgba(255,255,255,${0.35 + 0.5 * pulse})`;
        const fl = flashes.find((f) => f.id === sec.id && now - f.at < 700); if (fl) { len = 16 + 14 * (1 - (now - fl.at) / 700); col = '#7dffa0'; }
      }
      const dx = Math.sin(th), dy = -Math.cos(th); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + dx * R, cy + dy * R); ctx.lineTo(cx + dx * (R + len), cy + dy * (R + len)); ctx.stroke();
    }
    // centre disc = overhead view
    const ft = cov.fraction('top'), rT = R * 0.17; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(cx, cy, rT, 0, Math.PI * 2); ctx.stroke();
    if (ft > 0) { ctx.strokeStyle = '#30d158'; ctx.beginPath(); ctx.arc(cx, cy, rT, -Math.PI / 2, -Math.PI / 2 + ft * Math.PI * 2); ctx.stroke(); }
    if (cur === 'top' && !cov.full('top')) { ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.5 * pulse})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, rT + 7, 0, Math.PI * 2); ctx.stroke(); }
    // labels
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '600 12px system-ui,-apple-system,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lab = (txt, ang, rr) => { const w = ctx.measureText(txt).width / 2 + 6; ctx.fillText(txt, Math.max(w, Math.min(W - w, cx + Math.sin(ang) * rr)), cy - Math.cos(ang) * rr); };
    lab(L.ringToe, 0, R + 36); lab(side === 'L' ? L.ringOuter : L.ringInner, -Math.PI / 2, R + 34); lab(side === 'L' ? L.ringInner : L.ringOuter, Math.PI / 2, R + 34);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; lab(L.ringWall, Math.PI, R + 22);
    // where the phone is now (dot) and where to go (arrow along the ring)
    if (pose && pose.sector !== 'low' && isFinite(pose.az)) {
      const ang = screenAngle(pose.az, side), rr = Math.min(1, pose.tilt / TILT_MAX) * R * 0.92, px = cx + Math.sin(ang) * rr, py = cy - Math.cos(ang) * rr;
      ctx.fillStyle = lastA && lastA.ok ? '#30d158' : '#ffd60a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const h = shown.h; if (h && h.key === 'moveTo') { const t = RING.find((s) => s.id === h.target); if (t) { const a0 = ang, a1 = screenAngle(t.az, side), ra = R - 16; ctx.strokeStyle = `rgba(255,255,255,${0.75 + 0.25 * pulse})`; ctx.lineWidth = 6; ctx.shadowColor = '#000a'; ctx.shadowBlur = 6; ctx.beginPath(); ctx.arc(cx, cy, ra, a0 - Math.PI / 2, a1 - Math.PI / 2, a1 < a0); ctx.stroke(); const ex = cx + Math.sin(a1) * ra, ey = cy - Math.cos(a1) * ra, dir = a1 > a0 ? 1 : -1, tx = Math.cos(a1) * dir, ty = Math.sin(a1) * dir; ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.moveTo(ex + tx * 15, ey + ty * 15); ctx.lineTo(ex - ty * 11 - tx * 3, ey + tx * 11 - ty * 3); ctx.lineTo(ex + ty * 11 - tx * 3, ey - tx * 11 - ty * 3); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0; } }
    }
  }
  on(window, 'pagehide', dispose);
  return dispose;
}
