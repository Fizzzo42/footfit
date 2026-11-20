// Persistence of DERIVED data only (foot model numbers, measurements, designs, feedback history) in localStorage.
// Raw media is never passed to this module. Everything can be exported/imported as JSON and wiped.
const KEY = 'footfit.v1';
const empty = () => ({ v: 1, lang: null, unit: 'EU', usGender: 'm', active: null, profiles: {} });
let S = load();
function load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && s.v === 1 ? { ...empty(), ...s } : empty(); } catch { return empty(); } }
export const state = () => S;
export function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
export const uid = () => Math.random().toString(36).slice(2, 10);
export function newProfile(name) { const id = uid(); S.profiles[id] = { id, name: name || 'Me', created: Date.now(), feet: { L: null, R: null }, adjust: { L: {}, R: {} }, revisions: [], design: { type: 'sneaker', preset: 'daily-sneaker' }, paper: 'A4' }; S.active = id; save(); return S.profiles[id]; }
export const active = () => S.profiles[S.active] || null;
export function deleteProfile(id) { delete S.profiles[id]; if (S.active === id) S.active = Object.keys(S.profiles)[0] || null; save(); }
export function addRevision(p, side, note, extra = {}) { p.revisions.unshift({ id: uid(), ts: Date.now(), side, note, adjust: JSON.parse(JSON.stringify(p.adjust[side] || {})), measurements: extra.measurements || null, feedback: extra.feedback || null }); p.revisions = p.revisions.slice(0, 50); save(); }
export function exportProfile(p) { return JSON.stringify({ format: 'footfit-profile', version: 1, exported: new Date().toISOString(), profile: p }, null, 1); }
export function importProfile(txt) {
  const o = JSON.parse(txt); if (!o || o.format !== 'footfit-profile' || !o.profile) throw new Error('not a FootFit profile');
  const p = o.profile; // sanitise: keep only known derived fields (numbers/strings), never media
  const clean = { id: uid(), name: String(p.name || 'Imported').slice(0, 60), created: Date.now(), feet: { L: cleanFoot(p.feet && p.feet.L), R: cleanFoot(p.feet && p.feet.R) }, adjust: { L: num(p.adjust && p.adjust.L), R: num(p.adjust && p.adjust.R) }, revisions: Array.isArray(p.revisions) ? p.revisions.slice(0, 50).map((r) => ({ id: uid(), ts: +r.ts || Date.now(), side: r.side === 'L' ? 'L' : 'R', note: String(r.note || '').slice(0, 120), adjust: num(r.adjust), feedback: r.feedback && typeof r.feedback === 'object' ? Object.fromEntries(Object.entries(r.feedback).map(([k, v]) => [String(k), String(v)])) : null, measurements: null })) : [], design: p.design && typeof p.design === 'object' ? JSON.parse(JSON.stringify(p.design)) : { type: 'sneaker' }, paper: ['A4', 'Letter', 'Legal', 'A3'].includes(p.paper) ? p.paper : 'A4' };
  S.profiles[clean.id] = clean; S.active = clean.id; save(); return clean;
}
const num = (o) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && isFinite(v))) : {});
function cleanFoot(f) {
  if (!f || !Array.isArray(f.ts)) return null; const arr = (a) => (Array.isArray(a) ? a.map(Number).filter(isFinite) : []);
  const g = { version: 1, side: f.side === 'L' ? 'L' : 'R', length: +f.length, ts: arr(f.ts), yM: arr(f.yM), yL: arr(f.yL), d: arr(f.d), pm: arr(f.pm), pl: arr(f.pl), shape: { e: +f.shape?.e || 0.55, e2: +f.shape?.e2 || 0.72, e3: +f.shape?.e3 || 0.28 }, source: String(f.source || 'import').slice(0, 30), estimated: f.estimated ? { archHeight: !!f.estimated.archHeight, dorsal: !!f.estimated.dorsal, heelWidth: !!f.estimated.heelWidth } : {} };
  const n = g.ts.length; return n >= 10 && [g.yM, g.yL, g.d, g.pm, g.pl].every((a) => a.length === n) && g.length > 100 && g.length < 400 ? g : null;
}
export async function deleteAll() {
  localStorage.removeItem(KEY); try { sessionStorage.clear(); } catch { /* */ }
  // belt and braces: FootFit never uses these, but wipe anything for this origin anyway
  try { if (self.caches) for (const k of await caches.keys()) await caches.delete(k); } catch { /* */ }
  try { if (indexedDB.databases) for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); } catch { /* */ }
  try { const r = navigator.storage && navigator.storage.getDirectory && await navigator.storage.getDirectory(); if (r) for await (const k of r.keys()) await r.removeEntry(k, { recursive: true }); } catch { /* */ }
  S = empty();
}
