// Where the tokens on the map were last, and so what happens when one's place
// changes: the drift it makes to the new one, and its footsteps. Tokens go by
// their key, 'char:<id>' or 'monster:<id>'.
import * as store from '../store.js';
import { ctx } from '../campaign.js';
import { playMoveSound } from '../fx/sounds.js';
import { eventPushes, playableEvent, FX_MAX_AGE_MS } from '../attack.js';
import { drift, driftAt, driftMs, driftDone } from '../drift.js';

const HEARD_MOVING = ['char']; // whose moves have footsteps: add 'monster' for NPCs

export function createTokenPlaces() {
  // A token whose place changes drifts there in a straight line, whoever moved
  // it and however. The drift carries on when a redraw replaces the element.
  const lastAt = new Map();    // 'char:<id>' | 'monster:<id>' → {x, y}, as last drawn
  const drifts = new Map();  // same keys → the drift under way (drift.js)
  // Note where a token belongs now → its drift, or null when it stands still.
  // hop: a new one says that it came out of a portal, and is there at once.
  const hops = new Map(); // same keys → the hop last seen
  function placeAt(key, x, y, hop = null) {
    const hopped = hop && hop !== hops.get(key);
    hops.set(key, hop);
    if (hopped) { drifts.delete(key); lastAt.set(key, { x, y }); savedAt.delete(key); return null; }
    const before = lastAt.get(key), now = performance.now();
    lastAt.set(key, { x, y });
    let d = drifts.get(key);
    if (before && (before.x !== x || before.y !== y))
      drifts.set(key, d = drift(d ? driftAt(d, now) : before, { x, y }, ctx.grid.cellPx, now));
    if (d && driftDone(d, now)) { drifts.delete(key); d = null; }
    return d || null;
  }
  // It was put there by hand: no drift to it.
  function putAt(key, { x, y }) { drifts.delete(key); lastAt.set(key, { x, y }); }

  // Footsteps, once a character's saved place has changed: also for whoever
  // dragged it, who sees no drift. Being pushed isn't walking: that makes none.
  const savedAt = new Map();  // same keys → {x, y}, as last saved
  const pushedAt = new Map(); // same keys → {x, y, until}: where a push will find it
  let steppedAt = -Infinity;
  // Note where a token is saved now → how long its move takes, or 0 for no steps.
  function stepsTo(key, { x, y }) {
    const before = savedAt.get(key), push = pushedAt.get(key);
    savedAt.set(key, { x, y });
    if (!before || (before.x === x && before.y === y)) return 0;
    pushedAt.delete(key);
    if (!HEARD_MOVING.includes(key.split(':')[0])) return 0;
    if (push && performance.now() < push.until && Math.hypot(push.x - before.x, push.y - before.y) <= 1) return 0;
    return driftMs(Math.hypot(x - before.x, y - before.y), ctx.grid.cellPx);
  }
  function playSteps(ms) {
    const now = performance.now();
    if (!ms || now - steppedAt < 50) return; // several at once sound like one
    steppedAt = now;
    playMoveSound(ms);
  }
  // An attack event came in: the tokens it pushes are about to move.
  function expectPushes(ev) {
    if (!playableEvent(ev, { now: store.serverNow(), viewMapId: ctx.viewMapId })) return;
    for (const { kind, id, x, y } of eventPushes(ev)) pushedAt.set(`${kind}:${id}`, { x, y, until: performance.now() + FX_MAX_AGE_MS });
  }

  // Tokens that were not drawn this time (gone, or in another room) start
  // afresh when they come back, instead of drifting from an old place.
  function forgetOthers(kind, seen) {
    for (const key of [...lastAt.keys()])
      if (key.startsWith(`${kind}:`) && !seen.has(key)) { lastAt.delete(key); savedAt.delete(key); drifts.delete(key); }
  }
  // Another room is opening: nothing drifts from where it was in this one.
  function forgetPlaces() { lastAt.clear(); savedAt.clear(); drifts.clear(); pushedAt.clear(); }

  return { placeAt, putAt, stepsTo, playSteps, expectPushes, forgetOthers, forgetPlaces };
}
