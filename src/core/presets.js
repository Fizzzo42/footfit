// Design presets (original). Each = shoe type + style choices; thumbnails rendered by scripts/gen-thumbs.mjs.
import { SHOE_TYPES, OPTIONS } from './types.js';
import { rng } from './math.js';
export const PRESETS = [
  { id: 'glide-slide', name: 'Glide', type: 'slide', straps: 'band', upperPattern: 'diamonds', tread: 'waves', silhouette: 'natural' },
  { id: 'tidal-slide', name: 'Tidal', type: 'slide', straps: 'wave', upperPattern: 'scales', tread: 'herringbone', silhouette: 'wide' },
  { id: 'duo-slide', name: 'Duo', type: 'slide', straps: 'double', upperPattern: 'solid', tread: 'pods', silhouette: 'chunky', soleThickness: 18 },
  { id: 'split-slide', name: 'Split', type: 'slide', straps: 'split', upperPattern: 'knit', tread: 'hexstud', silhouette: 'rocker' },
  { id: 'trail-sandal', name: 'Trailhead', type: 'sandal', straps: 'cross', upperPattern: 'solid', tread: 'lugs', silhouette: 'chunky' },
  { id: 'city-sandal', name: 'Promenade', type: 'sandal', straps: 'double', upperPattern: 'dots', tread: 'flex', silhouette: 'sleek', soleThickness: 9 },
  { id: 'wave-sandal', name: 'Riptide', type: 'sandal', straps: 'wave', upperPattern: 'diamonds', tread: 'waves', silhouette: 'natural' },
  { id: 'cosy-slipper', name: 'Cosy', type: 'slipper', upperPattern: 'knit', tread: 'flex', silhouette: 'natural' },
  { id: 'cabin-slipper', name: 'Cabin', type: 'slipper', upperPattern: 'scales', tread: 'hexstud', silhouette: 'wide', collar: 'padded' },
  { id: 'loft-slipper', name: 'Loft', type: 'slipper', upperPattern: 'voronoi', tread: 'none', silhouette: 'sleek', soleThickness: 7 },
  { id: 'garden-clog', name: 'Garden', type: 'clog', upperPattern: 'dots', tread: 'pods', silhouette: 'chunky' },
  { id: 'studio-clog', name: 'Studio', type: 'clog', upperPattern: 'ribs', tread: 'flex', silhouette: 'natural', heel: 'rounded' },
  { id: 'honey-clog', name: 'Honeycomb', type: 'clog', upperPattern: 'voronoi', tread: 'hexstud', silhouette: 'rocker' },
  { id: 'daily-sneaker', name: 'Daily', type: 'sneaker', upperPattern: 'knit', tread: 'herringbone' },
  { id: 'runner-sneaker', name: 'Tempo', type: 'sneaker', upperPattern: 'diamonds', tread: 'waves', silhouette: 'rocker', heelDrop: 10, cushioning: 'soft' },
  { id: 'court-sneaker', name: 'Court', type: 'sneaker', upperPattern: 'dots', tread: 'pods', silhouette: 'natural', heelDrop: 4, toeCap: 'cap' },
  { id: 'voronoi-sneaker', name: 'Cellular', type: 'sneaker', upperPattern: 'voronoi', tread: 'hexstud', silhouette: 'chunky' },
  { id: 'cage-sneaker', name: 'Cage', type: 'sneaker', upperPattern: 'cage', tread: 'lugs', silhouette: 'wide' },
  { id: 'wave-sneaker', name: 'Drift', type: 'sneaker', upperPattern: 'waves', tread: 'flex', silhouette: 'sleek', heel: 'flared' },
  { id: 'scale-sneaker', name: 'Pangolin', type: 'sneaker', upperPattern: 'scales', tread: 'herringbone', silhouette: 'natural', laces: 4 },
  { id: 'zero-sneaker', name: 'Barefoot', type: 'sneaker', upperPattern: 'knit', tread: 'flex', silhouette: 'wide', heelDrop: 0, soleThickness: 8, toeSpring: 4 },
  { id: 'office-low', name: 'Office', type: 'lowshoe', upperPattern: 'ribs', tread: 'flex', silhouette: 'sleek' },
  { id: 'brogue-low', name: 'Perfo', type: 'lowshoe', upperPattern: 'dots', tread: 'herringbone', silhouette: 'sleek', toeCap: 'cap' },
  { id: 'loafer-low', name: 'Loafer', type: 'lowshoe', upperPattern: 'solid', tread: 'none', silhouette: 'natural', heelDrop: 8 },
  { id: 'derby-low', name: 'Weave', type: 'lowshoe', upperPattern: 'knit', tread: 'pods', silhouette: 'natural' },
  { id: 'hike-boot', name: 'Summit', type: 'ankleboot', upperPattern: 'voronoi', tread: 'lugs', silhouette: 'chunky' },
  { id: 'chelsea-boot', name: 'Chelsea', type: 'ankleboot', upperPattern: 'ribs', tread: 'flex', silhouette: 'sleek', collar: 'low' },
  { id: 'urban-boot', name: 'Urban', type: 'ankleboot', upperPattern: 'diamonds', tread: 'hexstud', silhouette: 'natural' },
  { id: 'scale-boot', name: 'Armadillo', type: 'ankleboot', upperPattern: 'scales', tread: 'lugs', silhouette: 'rocker' },
  { id: 'rain-high', name: 'Puddle', type: 'highboot', upperPattern: 'solid', tread: 'lugs', silhouette: 'chunky' },
  { id: 'knit-high', name: 'Nordic', type: 'highboot', upperPattern: 'knit', tread: 'herringbone', silhouette: 'natural' },
  { id: 'ride-high', name: 'Rider', type: 'highboot', upperPattern: 'ribs', tread: 'flex', silhouette: 'sleek', heel: 'block' },
  { id: 'reef-slide', name: 'Reef', type: 'slide', straps: 'band', upperPattern: 'voronoi', patternScale: 0.8, tread: 'hexstud', silhouette: 'sleek', soleThickness: 10 },
  { id: 'cloud-slide', name: 'Cumulus', type: 'slide', straps: 'double', upperPattern: 'dots', tread: 'pods', silhouette: 'rocker', cushioning: 'soft', soleThickness: 15 },
  { id: 'strand-sandal', name: 'Strand', type: 'sandal', straps: 'split', upperPattern: 'ribs', tread: 'herringbone', silhouette: 'natural', soleThickness: 9 },
  { id: 'scree-sandal', name: 'Scree', type: 'sandal', straps: 'cross', upperPattern: 'voronoi', tread: 'lugs', silhouette: 'wide', heel: 'flared' },
  { id: 'chalet-slipper', name: 'Chalet', type: 'slipper', upperPattern: 'ribs', tread: 'pods', silhouette: 'natural', collar: 'low', soleThickness: 9 },
  { id: 'sock-slipper', name: 'Sock', type: 'slipper', upperPattern: 'waves', tread: 'flex', silhouette: 'sleek', soleThickness: 6 },
  { id: 'pebble-clog', name: 'Pebble', type: 'clog', upperPattern: 'scales', tread: 'waves', silhouette: 'wide', heel: 'flared' },
  { id: 'slim-clog', name: 'Atelier', type: 'clog', upperPattern: 'solid', tread: 'flex', silhouette: 'sleek', soleThickness: 9, heelDrop: 4 },
  { id: 'track-sneaker', name: 'Track', type: 'sneaker', upperPattern: 'ribs', tread: 'hexstud', silhouette: 'sleek', soleThickness: 9, heelDrop: 6 },
  { id: 'trail-sneaker', name: 'Ridge', type: 'sneaker', upperPattern: 'scales', tread: 'lugs', silhouette: 'flared', toeCap: 'cap', cushioning: 'firm' },
  { id: 'monk-low', name: 'Monk', type: 'lowshoe', upperPattern: 'waves', tread: 'herringbone', silhouette: 'natural', heelDrop: 10, toeCap: 'none' },
  { id: 'deck-low', name: 'Deck', type: 'lowshoe', upperPattern: 'diamonds', tread: 'waves', silhouette: 'wide', heelDrop: 4, cushioning: 'medium' },
  { id: 'desert-boot', name: 'Dune', type: 'ankleboot', upperPattern: 'solid', tread: 'flex', silhouette: 'natural', heel: 'rounded', soleThickness: 10 },
  { id: 'knit-boot', name: 'Fjord', type: 'ankleboot', upperPattern: 'knit', tread: 'herringbone', silhouette: 'wide' },
  { id: 'scale-high', name: 'Drake', type: 'highboot', upperPattern: 'scales', tread: 'lugs', silhouette: 'natural' },
  { id: 'wave-high', name: 'Tide', type: 'highboot', upperPattern: 'waves', tread: 'flex', silhouette: 'sleek', soleThickness: 10 },
];
// Seeded remix: random but valid style choices for a type.
export function randomDesign(type, seed = Date.now()) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)];
  const T = SHOE_TYPES[type] || SHOE_TYPES.sneaker, straps = T.upper === 'straps';
  const d = { type, seed: Math.floor(R() * 1e6), upperPattern: pick(OPTIONS.upperPattern), tread: pick(OPTIONS.tread), silhouette: pick(OPTIONS.silhouette), heel: pick(OPTIONS.heel), cushioning: pick(OPTIONS.cushioning), patternScale: +(0.8 + R() * 0.5).toFixed(2) };
  if (straps) d.straps = pick(OPTIONS.straps); else { d.toeCap = pick(['none', 'bumper', 'cap']); d.collar = pick(OPTIONS.collar); }
  d.soleThickness = Math.round((T.defaults.soleThickness + (R() - 0.4) * 6) * 2) / 2;
  return d;
}
