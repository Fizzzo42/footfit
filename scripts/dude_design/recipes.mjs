// Dude's premium design recipes. Hand-tuned per shoe type: the generator features that the in-app presets
// leave off (gyroid midsole pods with side windows, sculpted heel counter, toe rand) plus finer styling.
// A recipe never touches the fit (last) numbers; fit comes only from the foot model + fit-test adjustments.
export const RECIPES = {
  sneaker: { label: 'Dude Sneaker "Strata"', design: { type: 'sneaker', premium: { gyroid: true, windows: true, counterRibs: true, rand: true }, upperPattern: 'voronoi', patternScale: 0.8, silhouette: 'natural', soleThickness: 11, heelDrop: 8, toeSpring: 10, tread: 'herringbone', toeCap: 'bumper', collar: 'padded', cushioning: 'medium', wall: 1.8 } },
  slide: { label: 'Dude Slide "Lagoon"', design: { type: 'slide', premium: { gyroid: true, windows: true, gyroidZones: [[-0.05, 0.34], [0.58, 0.9]] }, straps: 'band', upperPattern: 'voronoi', patternScale: 0.75, silhouette: 'natural', soleThickness: 13, heelDrop: 4, tread: 'waves', cushioning: 'soft' } },
  sandal: { label: 'Dude Sandal "Ridge"', design: { type: 'sandal', premium: { gyroid: true, windows: true }, straps: 'cross', upperPattern: 'solid', silhouette: 'natural', soleThickness: 12, tread: 'lugs', cushioning: 'medium' } },
  slipper: { label: 'Dude Slipper "Ember"', design: { type: 'slipper', premium: { gyroid: true, windows: false, counterRibs: false, rand: true, gyroidZones: [[-0.05, 0.3]] }, upperPattern: 'knit', patternScale: 0.8, soleThickness: 8, tread: 'flex', cushioning: 'soft' } },
  clog: { label: 'Dude Clog "Burrow"', design: { type: 'clog', premium: { gyroid: true, windows: true, counterRibs: true, rand: true }, upperPattern: 'voronoi', patternScale: 0.85, silhouette: 'natural', soleThickness: 12, tread: 'pods', cushioning: 'medium' } },
  lowshoe: { label: 'Dude Low "Atelier"', design: { type: 'lowshoe', premium: { gyroid: true, windows: false, counterRibs: true, rand: true }, upperPattern: 'ribs', silhouette: 'sleek', soleThickness: 10, tread: 'flex', toeCap: 'cap', cushioning: 'firm' } },
  ankleboot: { label: 'Dude Boot "Talus"', design: { type: 'ankleboot', premium: { gyroid: true, windows: true, counterRibs: true, rand: true }, upperPattern: 'voronoi', patternScale: 0.85, silhouette: 'natural', soleThickness: 12, tread: 'lugs', cushioning: 'medium' } },
  highboot: { label: 'Dude High boot "Fjell"', design: { type: 'highboot', premium: { gyroid: true, windows: true, counterRibs: true, rand: true }, upperPattern: 'scales', silhouette: 'natural', soleThickness: 12, tread: 'lugs', cushioning: 'medium' } },
};

// Free-text wishes (EN/DE) -> design tweaks. Deliberately simple and transparent: every applied rule is reported.
const RULES = [
  [/\b(soft|weich|bequem|cushy|plush)\b/i, { cushioning: 'soft' }, 'softer cushioning'],
  [/\b(firm|fest|stabil|stable|support)\b/i, { cushioning: 'firm' }, 'firmer, more stable midsole'],
  [/\b(roomy|wide|breit|weit|loose|locker)\b/i, { fit: 'roomy' }, 'roomier fit'],
  [/\b(snug|tight fit|eng|knapp)\b/i, { fit: 'snug' }, 'snugger fit'],
  [/\b(minimal|barefoot|barfuss|thin sole|d(ü|ue)nn)\b/i, { soleThickness: 8, heelDrop: 0, toeSpring: 5 }, 'thin, zero-drop sole'],
  [/\b(chunky|thick|dick|platform|plateau)\b/i, { soleThickness: 15, silhouette: 'chunky' }, 'thicker, chunkier sole'],
  [/\b(rocker|running|laufen|joggen)\b/i, { silhouette: 'rocker', cushioning: 'soft' }, 'rocker sole for walking/running'],
  [/\b(grip|trail|wandern|hike|hiking|outdoor)\b/i, { tread: 'lugs' }, 'deep lug tread'],
  [/\b(breathable|luftig|airy|summer|sommer)\b/i, { upperPattern: 'voronoi' }, 'open, breathable upper'],
  [/\b(closed|geschlossen|warm|winter|rain|regen)\b/i, { upperPattern: 'solid' }, 'closed upper'],
  [/\b(sleek|schlank|elegant|slim)\b/i, { silhouette: 'sleek' }, 'slimmer silhouette'],
  [/\b(no windows|keine fenster)\b/i, { premium: { windows: false } }, 'no midsole windows'],
];
export function applyWishes(design, wishes = '') {
  const notes = []; let d = JSON.parse(JSON.stringify(design));
  for (const [re, patch, note] of RULES) if (re.test(wishes)) { d = { ...d, ...patch, premium: { ...(d.premium || {}), ...(patch.premium || {}) } }; notes.push(`wish → ${note}`); }
  return { design: d, notes };
}
