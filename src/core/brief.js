// "Design with Dude" exchange formats. Pure data, no media: the brief carries only the fitted foot model
// (numbers), measurements, fit adjustments, fit-test feedback, wishes and units. Shared by the web app,
// the Dude-side CLI (scripts/dude_design/) and the tests.
import { measureFoot, validateFoot } from './foot.js';
import { SHOE_TYPES } from './types.js';

export const APP_VERSION = '1.1.0';
const MEDIA_KEYS = /^(photo|photos|image|images|video|videos|frame|frames|blob|dataurl|pixels|media)$/i;

// Throws if anything that looks like media sneaks into a brief (defence in depth; tested).
export function assertNoMedia(obj, path = '') {
  if (obj == null) return;
  if (typeof obj === 'string') { if (/^data:(image|video)\//i.test(obj) || obj.length > 200000) throw new Error(`media-like string at ${path}`); return; }
  if (ArrayBuffer.isView(obj) || obj instanceof ArrayBuffer) throw new Error(`binary data at ${path}`);
  if (typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) { if (MEDIA_KEYS.test(k)) throw new Error(`media key ${path}.${k}`); assertNoMedia(v, `${path}.${k}`); }
}

const cleanFoot = (f) => { if (!f) return null; const { side, source, estimated, ...rest } = f; return { ...JSON.parse(JSON.stringify(rest)), side, source, estimated: estimated || {} }; };

// profile: the app's stored profile. opts: { type, style, wishes, side: 'L'|'R'|'both', unit, revisions }
export function makeBrief(profile, { type = 'sneaker', style = {}, wishes = '', side = 'both', unit = 'EU', lang = 'en' } = {}) {
  const feet = {}, measurements = {}, feedback = {}, adjust = {};
  for (const s of ['L', 'R']) {
    const f = profile.feet && profile.feet[s]; if (!f) continue;
    feet[s] = cleanFoot(f); measurements[s] = roundAll(measureFoot(f));
    adjust[s] = { ...((profile.adjust && profile.adjust[s]) || {}) };
    feedback[s] = (profile.revisions || []).filter((r) => r.side === s && r.feedback).slice(0, 10).map((r) => ({ ts: new Date(r.ts).toISOString(), zones: r.feedback }));
  }
  if (!Object.keys(feet).length) throw new Error('no-foot');
  const { side: _s, preset: _p, remixSeed: _r, ...styleClean } = style || {};
  const brief = {
    format: 'footfit-brief', version: 1, app: `FootFit ${APP_VERSION}`, created: new Date().toISOString(),
    privacy: 'Contains only derived numbers (foot model, measurements, settings). No photos, videos or video frames.',
    units: { length: 'mm', size: unit }, lang,
    profile: { name: profile.name || 'Me', paper: profile.paper || 'A4' },
    request: { type: SHOE_TYPES[type] ? type : 'sneaker', side, style: styleClean, wishes: String(wishes || '').slice(0, 4000) },
    feet, measurements, adjust, feedback,
  };
  assertNoMedia(brief); return brief;
}
function roundAll(o) { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = typeof v === 'number' ? +v.toFixed(2) : v; return r; }

export function parseBrief(txt) {
  const b = typeof txt === 'string' ? JSON.parse(txt) : txt;
  if (!b || b.format !== 'footfit-brief') throw new Error('not a footfit-brief.json');
  assertNoMedia(b);
  for (const s of Object.keys(b.feet || {})) { const v = validateFoot(b.feet[s]); const errs = Array.isArray(v) ? v : (v && v.errors) || []; if (errs.length) throw new Error(`invalid foot ${s}: ${errs.join(', ')}`); }
  return b;
}

// Design file = exact recipe; the app rebuilds it locally with its own generator (full clearance map).
export function makeDesignFile({ name, side, design, adjust = {}, notes = [], brief = null, by = 'Dude' }) {
  return { format: 'footfit-design', version: 1, app: `FootFit ${APP_VERSION}`, by, created: new Date().toISOString(), name, side, design, adjust, notes, footLength: brief && brief.measurements && brief.measurements[side] ? brief.measurements[side].length : null };
}
export function parseDesignFile(txt) {
  const d = typeof txt === 'string' ? JSON.parse(txt) : txt;
  if (!d || d.format !== 'footfit-design' || !d.design || !SHOE_TYPES[d.design.type]) throw new Error('not a footfit-design.json');
  assertNoMedia(d); return d;
}
