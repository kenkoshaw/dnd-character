// Round health bar drawn on a character token (spec §6).
// The arc starts at 12 o'clock and runs clockwise for cur/max of the circle;
// losing HP shrinks it back anticlockwise towards 12.

export const RING_WIDTH = 8;    // in a 100×100 viewBox: 8% of the token's size
export const RING_RADIUS = 50 - RING_WIDTH / 2; // the ring hugs the token's edge
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// stroke-dasharray for the arc: [visible length, gap].
export function ringDash(cur, max) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, cur / max)) : 0;
  return [fraction * CIRCUMFERENCE, CIRCUMFERENCE];
}

// The colour of a character's ring, and of what goes with it (the health bar on
// its board, the line it aims with): its own when it is a #rrggbb value, else green.
export const ringColor = color => (/^#[0-9a-f]{6}$/i.test(color) ? color : '#52c46a');

export function ringSvg(cur, max, color) {
  const safe = ringColor(color);
  const [arc, gap] = ringDash(cur, max);
  const track = cur <= 0 ? '#e05050' : safe;
  return `<svg class="hp-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${track}" stroke-opacity=".25" stroke-width="${RING_WIDTH}"/>
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${safe}" stroke-width="${RING_WIDTH}"
      stroke-dasharray="${arc.toFixed(2)} ${gap.toFixed(2)}" transform="rotate(-90 50 50)"/>
  </svg>`;
}

// The ring round every monster: black, as thick as a health bar, so enemies
// are told apart at a glance. It says nothing about health unless the DM
// shows it (hp {cur, max}); then what is left is red on the black.
export function enemyRingSvg(hp = null) {
  const [arc, gap] = hp ? ringDash(hp.cur, hp.max) : [];
  return `<svg class="hp-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="#000" stroke-width="${RING_WIDTH}"/>
    ${hp ? `<circle class="enemy-hp" cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="#d23c3c" stroke-width="${RING_WIDTH - 3}"
      stroke-dasharray="${arc.toFixed(2)} ${gap.toFixed(2)}" transform="rotate(-90 50 50)"/>` : ''}
  </svg>`;
}
