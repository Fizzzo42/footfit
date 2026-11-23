// Guided-scan coverage model (Face-ID-style ring). Pure logic, no DOM: unit-tested in Node.
// The foot stands on the sheet with the heel at the wall, so the camera can reach an overhead view plus a ~260°
// arc around the front of the foot. Each viewpoint ("sector") needs a few sharp, well-framed frames.
//   az: camera azimuth around the foot centre in degrees, 0 = beyond the toes, + = outer (lateral) side.
//   tilt: angle of the camera from straight-above, degrees.
export const SECTORS = [
  { id: 'top', need: 3 },
  { id: 'inner', need: 2, az: -85, from: -135, to: -67.5 },
  { id: 'innerToe', need: 2, az: -45, from: -67.5, to: -22.5 },
  { id: 'toe', need: 2, az: 0, from: -22.5, to: 22.5 },
  { id: 'outerToe', need: 2, az: 45, from: 22.5, to: 67.5 },
  { id: 'outer', need: 2, az: 85, from: 67.5, to: 135 },
];
export const RING = SECTORS.filter((s) => s.id !== 'top');
export const TILT_TOP = 14, TILT_MAX = 50; // overhead below 14°, ring views 14–50°
export function sectorOf(tilt, az) {
  if (tilt < TILT_TOP) return 'top';
  if (tilt > TILT_MAX) return 'low';
  const s = RING.find((r) => az >= r.from && az < r.to); return s ? s.id : 'heel';
}

// Quality gates for one live analysis result (see live.js). Returns the blocking issues, most important first.
export const GATES = { dark: 50, minArea: 0.06, minHeight: 230, maxHeight: 950, minSharp: 0.22, maxMotion: 0.06, maxRotation: 45, minToeGap: 3, maxRect: 0.001 };
export function assess(r, { rotationRate = null, needFoot = true } = {}) {
  const issues = [];
  if (!r) return { ok: false, issues: ['wait'] };
  if (r.light < GATES.dark) issues.push('dark');
  if (!r.paper || !r.paper.ok) { issues.push(r.paper && r.paper.reason === 'paper-cut-off' ? 'cut' : 'noPaper'); return { ok: false, issues }; }
  if (r.paper.rect !== undefined && r.paper.rect > GATES.maxRect) { issues.push('occluded'); return { ok: false, issues }; }
  const p = r.pose;
  if (p.height < GATES.minHeight) issues.push('tooClose');
  else if (p.height > GATES.maxHeight || r.paper.area < GATES.minArea) issues.push('tooFar');
  if (p.sector === 'low') issues.push('tooLow');
  if ((r.paper.motion !== null && r.paper.motion > GATES.maxMotion) || (rotationRate !== null && rotationRate > GATES.maxRotation)) issues.push('moving');
  else if (r.paper.sharp !== null && r.paper.sharp < GATES.minSharp) issues.push('blur');
  if (needFoot) {
    if (!r.foot || !r.foot.ok) issues.push('noFoot');
    else { if (!r.foot.wall) issues.push('heelWall'); if (r.foot.toeGap < GATES.minToeGap) issues.push('toesOff'); }
  }
  if (p.sector === 'heel') issues.push('heelSide');
  return { ok: issues.length === 0, issues };
}

// Tracks which sectors already have enough good frames. Frames themselves are held by the caller.
export class Coverage {
  constructor({ minGapMs = 350, sectors = SECTORS } = {}) { this.minGapMs = minGapMs; this.sectors = sectors; this.count = Object.fromEntries(sectors.map((s) => [s.id, 0])); this.last = {}; }
  need(id) { const s = this.sectors.find((x) => x.id === id); return s ? s.need : 0; }
  full(id) { return this.count[id] >= this.need(id); }
  // a good frame seen in sector id at time now (ms) -> { accepted, completed }
  offer(id, now) {
    if (!(id in this.count) || this.full(id)) return { accepted: false, completed: false };
    if (this.last[id] !== undefined && now - this.last[id] < this.minGapMs) return { accepted: false, completed: false };
    this.count[id]++; this.last[id] = now; return { accepted: true, completed: this.full(id) };
  }
  fraction(id) { return Math.min(1, this.count[id] / this.need(id)); }
  progress() { let a = 0, b = 0; for (const s of this.sectors) { a += Math.min(this.count[s.id], s.need); b += s.need; } return a / b; }
  done() { return this.sectors.every((s) => this.full(s.id)); }
  missing() { return this.sectors.filter((s) => !this.full(s.id)).map((s) => s.id); }
  summary() { return { done: this.sectors.filter((s) => this.full(s.id)).length, total: this.sectors.length, sectors: Object.fromEntries(this.sectors.map((s) => [s.id, +this.fraction(s.id).toFixed(2)])) }; }
}

// Next missing viewpoint from the current pose: overhead first, then the nearest ring sector (no jumping across).
export function nextTarget(cov, pose) {
  const miss = cov.missing(); if (!miss.length) return null;
  if (miss.includes('top') && (!pose || pose.sector === 'top' || cov.progress() === 0)) return 'top';
  const ring = RING.filter((s) => miss.includes(s.id)); if (!ring.length) return 'top';
  const az = pose && isFinite(pose.az) ? pose.az : 0; let best = ring[0];
  for (const s of ring) if (Math.abs(s.az - az) < Math.abs(best.az - az)) best = s;
  return best.id;
}
// One hint for the user: blocking issue first, then where to move. dir: 'cw' | 'ccw' | null on a ring drawn
// with the toes at 12 o'clock and the outer side to the right for a right foot (mirrored for a left foot).
export const ISSUE_ORDER = ['dark', 'noPaper', 'cut', 'occluded', 'tooClose', 'tooFar', 'tooLow', 'heelSide', 'noFoot', 'heelWall', 'toesOff', 'moving', 'blur'];
export function hint(cov, r, a, { side = 'R' } = {}) {
  if (cov.done()) return { key: 'done' };
  if (!r) return { key: 'wait' };
  if (!a.ok) { const k = ISSUE_ORDER.find((x) => a.issues.includes(x)) || a.issues[0]; return { key: k }; }
  const pose = r.pose, target = nextTarget(cov, pose);
  if (target === pose.sector) return { key: 'hold', target };
  if (target === 'top') return { key: 'goTop', target };
  const t = RING.find((s) => s.id === target);
  if (pose.sector === 'top') return { key: 'tiltTo', target, dir: null };
  const d = t.az - pose.az, screen = side === 'L' ? -d : d; // + = clockwise on screen
  return { key: 'moveTo', target, dir: screen > 0 ? 'cw' : 'ccw' };
}
// Screen angle (radians, clockwise from 12 o'clock) of a foot-frame azimuth for the ring drawing.
export const screenAngle = (az, side = 'R') => ((side === 'L' ? -az : az) * Math.PI) / 180;
