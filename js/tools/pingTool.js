import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { sessionId } from '../session.js';
import { insideMap } from '../walls.js';
import { pingEvent, PING_LIFETIME_MS, PING_COOLDOWN_MS, DM_PING_COLOR } from '../ping.js';

const HOLD_MS = 500;  // press this long without moving to ping
const HOLD_SLOP_PX = 6;

// Everyone can ping. Two ways:
// - press and hold on the map for half a second (a drag pans as usual);
// - the 📍 rail button, then one press on the map.
// The pin shows for a few seconds to everyone looking at the room.
export function createPingTool(rail, viewport) {
  let lastSent = 0;

  function send(p) {
    if (!ctx.role || !ctx.grid || !ctx.viewMapId) return;
    if (!insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h)) return;
    if (Date.now() - lastSent < PING_COOLDOWN_MS) return;
    lastSent = Date.now();
    const me = ctx.role.kind === 'char' ? ctx.characters[ctx.role.charId] : null;
    const ev = pingEvent({
      sid: sessionId, mapId: ctx.viewMapId, x: p.x, y: p.y,
      color: me ? me.ringColor : DM_PING_COLOR, name: me ? me.name : 'DM',
      uid: ctx.uid, at: store.serverNow(),
    });
    store.pushExpiring(`campaigns/${ctx.cid}/fx`, ev, PING_LIFETIME_MS).catch(err => toast(err.message));
  }

  // Armed from the rail: the next press pings and disarms.
  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (rail !== ctx.rail || rail.getTool() !== 'ping') return false;
    send(ctx.world.toWorld(e));
    rail.setTool('ping'); // toggles it off
    return true;
  }

  // Press and hold. Only watches: the press still pans or drags as usual.
  // Not while a tool, map setup or an attack aim owns the map, and not on a
  // token this role can drag (holding it still is the start of a drag).
  let hold = null;
  const endHold = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    viewport.removeEventListener('pointermove', hold.move);
    viewport.removeEventListener('pointerup', endHold);
    viewport.removeEventListener('pointercancel', endHold);
    hold = null;
  };
  const mine = token => ctx.role.kind === 'dm' || token.dataset.charId === ctx.role.charId;
  const onDown = e => {
    if (hold) { endHold(); return; } // a second finger: a pinch, not a hold
    if (rail !== ctx.rail || !ctx.role || rail.getTool() || rail.hasExclusive()) return;
    if (e.button !== 0 || e.ctrlKey || e.metaKey || viewport.classList.contains('aiming')) return;
    const token = e.target.closest('.token');
    if (token && mine(token)) return;
    const at = ctx.world.toWorld(e);
    const move = ev => {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > HOLD_SLOP_PX) endHold();
    };
    hold = { move, timer: setTimeout(() => { endHold(); send(at); }, HOLD_MS) };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', endHold);
    viewport.addEventListener('pointercancel', endHold);
  };
  viewport.addEventListener('pointerdown', onDown);

  return {
    pointerHandler,
    dispose: () => {
      endHold();
      viewport.removeEventListener('pointerdown', onDown);
      viewport.classList.remove('pinging');
    },
  };
}
