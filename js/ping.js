// Map pings: a player marks a spot for a few seconds and everyone looking at
// that room sees a pin there. Pings travel as one-shot events on the same
// stream as attack effects (campaigns/<cid>/fx), told apart by kind: 'ping'.

export const PING_LIFETIME_MS = 3000; // how long a pin shows; the sender deletes its event after this
export const PING_COOLDOWN_MS = 1000; // one browser may not ping more often than this
export const DM_PING_COLOR = '#ffd23c';
export const PING_NAME_MAX = 40;
const DEFAULT_COLOR = '#52c46a';      // the health ring's default green

const isNum = v => typeof v === 'number' && Number.isFinite(v);

// A #rrggbb colour, or the default: the value comes from another browser.
export const pingColor = c => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR);

// The event a ping writes. `uid` becomes `by`, which the rules check and
// which keys "one pin per player" on every screen.
export function pingEvent({ sid, mapId, x, y, color, name, uid, at }) {
  return {
    kind: 'ping', sid, mapId, x, y, color: pingColor(color),
    name: String(name ?? '').trim().slice(0, PING_NAME_MAX), by: uid, at,
  };
}

// How long (ms) this browser should still show the ping: 0 when it is for
// another room, malformed, or already over.
export function pingTimeLeft(ev, { now, viewMapId }) {
  if (ev?.kind !== 'ping' || !viewMapId || ev.mapId !== viewMapId) return 0;
  if (!isNum(ev.x) || !isNum(ev.y) || !isNum(ev.at) || typeof ev.by !== 'string' || !ev.by) return 0;
  const age = Math.max(0, now - ev.at); // a sender's clock slightly ahead still gets the full time
  return Math.max(0, PING_LIFETIME_MS - age);
}
