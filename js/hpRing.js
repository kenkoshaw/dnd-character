// Round health bar drawn on a character token (spec §6).
// The arc starts at 12 o'clock and runs clockwise for cur/max of the circle;
// losing HP shrinks it back anticlockwise towards 12.

export const RING_RADIUS = 48;  // in a 100×100 viewBox: the ring hugs the token's edge
export const RING_WIDTH = 4;    // 4% of the token size, so the portrait shows
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// stroke-dasharray for the arc: [visible length, gap].
export function ringDash(cur, max) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, cur / max)) : 0;
  return [fraction * CIRCUMFERENCE, CIRCUMFERENCE];
}

// color must be a #rrggbb value (it comes from an <input type="color">).
export function ringSvg(cur, max, color) {
  const safe = /^#[0-9a-f]{6}$/i.test(color) ? color : '#52c46a';
  const [arc, gap] = ringDash(cur, max);
  const track = cur <= 0 ? '#e05050' : safe;
  return `<svg class="hp-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${track}" stroke-opacity=".25" stroke-width="${RING_WIDTH}"/>
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${safe}" stroke-width="${RING_WIDTH}"
      stroke-dasharray="${arc.toFixed(2)} ${gap.toFixed(2)}" transform="rotate(-90 50 50)"/>
  </svg>`;
}
