// Shoe type modules. Each type shares the personalised last and only declares its own defaults + upper layout.
// Add a type by adding an entry here (see README "Adding a shoe type").
// Collar points: [x as fraction of last length, height above the footbed in mm]; cutter removes everything above.
export const SHOE_TYPES = {
  slide: {
    name: { en: 'Slide', de: 'Schlappe' }, upper: 'straps', icon: 'slide',
    defaults: { toeRoom: 8, fit: 'snug', soleThickness: 12, heelDrop: 4, toeSpring: 6, cushioning: 'soft', straps: 'band', upperPattern: 'diamonds', silhouette: 'natural', tread: 'waves', heel: 'rounded', toeCap: 'open', wall: 2.4, roof: 'hug', collar: 'low' },
  },
  sandal: {
    name: { en: 'Sandal', de: 'Sandale' }, upper: 'straps', heelLoop: true, icon: 'sandal',
    defaults: { toeRoom: 8, fit: 'snug', soleThickness: 10.5, heelDrop: 4, toeSpring: 6, cushioning: 'medium', straps: 'cross', upperPattern: 'solid', silhouette: 'natural', tread: 'herringbone', heel: 'rounded', toeCap: 'open', wall: 2.4, roof: 'hug', collar: 'low' },
  },
  slipper: {
    name: { en: 'Slipper', de: 'Hausschuh' }, upper: 'closed', icon: 'slipper',
    collar: [[-0.1, 30], [0.12, 30], [0.3, 24], [0.42, 26], [0.6, 60], [0.75, 120]],
    defaults: { toeRoom: 9, fit: 'roomy', soleThickness: 8, heelDrop: 0, toeSpring: 5, cushioning: 'soft', upperPattern: 'knit', silhouette: 'natural', tread: 'flex', heel: 'rounded', toeCap: 'none', wall: 1.8, roof: 'hug', collar: 'padded' },
  },
  clog: {
    name: { en: 'Clog', de: 'Clog' }, upper: 'closed', icon: 'clog',
    collar: [[-0.1, 8], [0.3, 8], [0.42, 14], [0.5, 38], [0.6, 70], [0.75, 150]],
    defaults: { toeRoom: 10, fit: 'roomy', soleThickness: 12, heelDrop: 8, toeSpring: 8, cushioning: 'medium', upperPattern: 'dots', silhouette: 'chunky', tread: 'pods', heel: 'block', toeCap: 'bumper', wall: 2.4, roof: 'hug', collar: 'padded' },
  },
  sneaker: {
    name: { en: 'Sneaker', de: 'Sneaker' }, upper: 'closed', icon: 'sneaker', eyestay: true, throat: [0.34, 0.64], heelTab: 8, laceBridges: 3,
    collar: [[-0.1, 62], [0.04, 60], [0.2, 50], [0.34, 54], [0.42, 80], [0.5, 140]],
    defaults: { toeRoom: 10, fit: 'regular', soleThickness: 10.5, heelDrop: 8, toeSpring: 10, cushioning: 'medium', upperPattern: 'knit', silhouette: 'natural', tread: 'herringbone', heel: 'rounded', toeCap: 'bumper', wall: 1.8, roof: 'hug', collar: 'padded' },
  },
  lowshoe: {
    name: { en: 'Low shoe', de: 'Halbschuh' }, upper: 'closed', icon: 'lowshoe',
    collar: [[-0.1, 52], [0.05, 50], [0.22, 40], [0.36, 42], [0.48, 58], [0.62, 120]],
    defaults: { toeRoom: 11, fit: 'regular', soleThickness: 9, heelDrop: 12, toeSpring: 9, cushioning: 'firm', upperPattern: 'ribs', silhouette: 'sleek', tread: 'flex', heel: 'block', toeCap: 'cap', wall: 2.0, roof: 'hug', collar: 'low' },
  },
  ankleboot: {
    name: { en: 'Ankle boot', de: 'Stiefelette' }, upper: 'closed', icon: 'ankleboot', shaft: 128, slit: [0.3, 0.6], eyestay: true, patternTop: 80,
    collar: [[-0.2, 128], [1.2, 128]],
    defaults: { toeRoom: 12, fit: 'regular', soleThickness: 12, heelDrop: 10, toeSpring: 10, cushioning: 'medium', upperPattern: 'voronoi', silhouette: 'chunky', tread: 'lugs', heel: 'flat', toeCap: 'bumper', wall: 2.2, roof: 'hug', collar: 'padded' },
  },
  highboot: {
    name: { en: 'High boot', de: 'Hoher Stiefel' }, upper: 'closed', icon: 'highboot', shaft: 205, slit: [0.3, 0.62], eyestay: true, calf: 1.18, patternTop: 95,
    collar: [[-0.2, 205], [1.2, 205]],
    defaults: { toeRoom: 12, fit: 'regular', soleThickness: 12, heelDrop: 10, toeSpring: 10, cushioning: 'medium', upperPattern: 'scales', silhouette: 'natural', tread: 'lugs', heel: 'flat', toeCap: 'bumper', wall: 2.2, roof: 'hug', collar: 'low' },
  },
};

export const OPTIONS = {
  fit: ['snug', 'regular', 'roomy'],
  cushioning: ['soft', 'medium', 'firm'],
  silhouette: ['natural', 'sleek', 'wide', 'chunky', 'rocker', 'flared'],
  tread: ['none', 'flex', 'herringbone', 'lugs', 'waves', 'hexstud', 'pods'],
  lattice: ['hex', 'diamond'],
  upperPattern: ['solid', 'diamonds', 'knit', 'ribs', 'dots', 'voronoi', 'cage', 'scales', 'waves'],
  heel: ['flat', 'rounded', 'flared', 'block'],
  toeCap: ['none', 'bumper', 'cap', 'open'],
  collar: ['low', 'padded'],
  straps: ['band', 'double', 'cross', 'wave', 'split'],
  roof: ['hug', 'ridge'],
};
