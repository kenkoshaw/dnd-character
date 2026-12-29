// The glide of a token from its old place to its new one, in a straight line.
// Only the numbers: tokenPlaces.js keeps the glides and tokenLayer.js draws them.

export const DRIFT_EASING = 'cubic-bezier(.3333, .6667, .6667, 1)'; // the curve of `eased` below

const eased = t => t * (2 - t); // quick at first, slowing to a stop

// How long a move takes to watch: longer for a longer way, within limits.
export function driftMs(px, cellPx) {
  const squares = cellPx > 0 ? px / cellPx : 0;
  return Math.round(Math.max(300, Math.min(900, squares * 120)));
}

// A glide from one point to another. `from` may be where an unfinished glide has got to.
export const drift = (from, to, cellPx, now) => ({
  from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y },
  start: now, ms: driftMs(Math.hypot(to.x - from.x, to.y - from.y), cellPx),
});

export const driftDone = (d, now) => now - d.start >= d.ms;

// Where the token is on its way.
export function driftAt(d, now) {
  const left = 1 - eased(Math.max(0, Math.min(1, (now - d.start) / d.ms)));
  return { x: d.to.x + (d.from.x - d.to.x) * left, y: d.to.y + (d.from.y - d.to.y) * left };
}
