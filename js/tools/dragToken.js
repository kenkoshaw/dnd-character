// Dragging a token over the map: where walls, fog, portals and the movement left
// in a battle let it go, what the others see meanwhile, and saving where it is
// let go. A press that hardly moves is a click, which opens the token's board
// (tokenLayer.js).
import { cellKey, distanceFt } from '../geometry.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { myMove, monsterMoveNow, spendMove } from '../battleOps.js';
import { walkSpeed } from '../battle.js';
import { slideTo, wallClearance } from '../walls.js';
import { portalEntered, portalPressed } from '../portals.js';
import { goThrough } from '../portalOps.js';
import { createDragStream } from '../dragStream.js';

export const CLICK_SLOP_PX = 5;     // a press that moves further than this is a drag

// What it needs of the token layer:
//   hold(id): this token is in my hand from now on; null: no longer
//   jumpTo(el, key, x, y): put it there without a drift; putAt(key, at): it is there already
//   onMoved(): it stands somewhere else; redraw(kind): draw the 'char' or 'monster' tokens again
// → a pointer handler for the world
export function createTokenDrag({ hold, jumpTo, putAt, onMoved, redraw }) {
  // Players drag their own character; the DM drags monsters. The DM moves a
  // character on purpose only: "Move <name> here" (moveHere.js).
  function dragHandler(e) {
    const el = e.target.closest('.token');
    if (!el) return false;
    const isDm = ctx.role?.kind === 'dm';
    const charId = el.dataset.charId;
    const monsterId = el.dataset.monsterId;
    if (isDm ? !monsterId : !(charId && ctx.role?.kind === 'char' && ctx.role.charId === charId)) return false;
    // In a battle a token moves only on its own turn, and only as far as the
    // movement it has left (battle.js).
    const battle = charId ? myMove(charId) : monsterMoveNow(monsterId);
    const feetLeft = battle.free || battle.locked ? null : battle.left;

    const posPath = charId
      ? `campaigns/${ctx.cid}/characters/${charId}/positions/${ctx.viewMapId}`
      : `campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${monsterId}`;
    const key = charId ? `char:${charId}` : `monster:${monsterId}`;
    const start = { x: parseFloat(el.style.left) + el.offsetWidth / 2, y: parseFloat(el.style.top) + el.offsetHeight / 2 };
    let last = { ...start };
    let pointed = last;  // where the pointer was last
    let moving = false; // still only a press
    const mapId = ctx.viewMapId, tokenId = charId || monsterId;
    hold(tokenId);
    // For the Dungeon Master's window. The saved position is written on release
    // only, so players see nothing until then.
    const stream = createDragStream(w => ({
      by: ctx.uid, // the rules only accept your own uid here
      startX: start.x, startY: start.y, x: w.x, y: w.y,
      charId: tokenId, // a character's or an NPC's
      mapId, // rulers only show in their own room
    }));
    try { el.setPointerCapture(e.pointerId); } catch {} // inactive pointer: listeners still drive the drag
    const speed = feetLeft ?? walkSpeed(charId ? ctx.characters?.[charId] : ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]);

    // The press became a drag → false when this token may not move now.
    function begin() {
      if (battle.locked) { toast(battle.reason); return false; }
      if (feetLeft === 0) { toast(charId ? 'You have no movement left this turn.' : 'It has no movement left this turn.'); return false; }
      moving = true;
      stream.begin();
      jumpTo(el, key, start.x, start.y); // it may still be drifting from its last move
      el.classList.add('dragging');
      return true;
    }

    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moving) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK_SLOP_PX) return;
        if (!begin()) { finish(true); return; }
      }
      let w = ctx.world.toWorld(ev);
      // Walls stop the token's edge, the DM's monsters too. Fog stops a player's
      // token: only Move here gets to the far side of it. The map's edge is as fog.
      pointed = w;
      const from = last, aim = w, clearance = wallClearance(parseFloat(el.style.width));
      const open = isDm ? null : (col, row) => ctx.revealed.has(cellKey(col, row));
      w = slideTo(last, w, clearance, ctx.walls, ctx.grid, open, ctx.mapSize.w > 0 ? ctx.mapSize : null);
      let portal = portalEntered(from, aim, { portals: ctx.portals, walls: ctx.walls, grid: ctx.grid, clearance, isOpen: open, at: w });
      // Out of movement: stay at the last point within it.
      if (feetLeft !== null && distanceFt(start, w, ctx.grid) > feetLeft) { w = { x: last.x, y: last.y }; portal = null; }
      last = w;
      el.style.left = `${w.x - el.offsetWidth / 2}px`;
      el.style.top = `${w.y - el.offsetHeight / 2}px`;
      onMoved();
      ctx.onDragUpdate?.({ start, current: w, speed, active: true });
      stream.send(last);
      if (portal) finish(false, portal); // into it: the drag is over, and the token comes out at the other end
    };
    // cancelled = pointer lost (alt-tab, touch cancel): nothing is saved, and the
    // token drifts back to where it was.
    // portal: the one it was dragged into.
    const finish = (cancelled, portal = null) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
      try { el.releasePointerCapture(e.pointerId); } catch {}
      el.classList.remove('dragging');
      const moved = !cancelled && moving;
      // Let go right up against a portal is into it, too.
      if (moved) portal ||= portalPressed(last, pointed, { portals: ctx.portals, clearance: wallClearance(parseFloat(el.style.width)), grid: ctx.grid });
      hold(null);
      if (moving) putAt(key, last); // where I let go: no drift there
      stream.stop();
      if (moved) store.patch(posPath, { x: last.x, y: last.y });
      // A battle move costs its distance, and undoing it gives that back.
      const cost = moved && feetLeft !== null ? distanceFt(start, last, ctx.grid) : 0;
      if (cost) spendMove(cost, monsterId).catch(err => toast(err.message));
      const entry = moved && (charId
        ? { kind: 'char', id: charId, label: ctx.characters[charId]?.name || 'character',
            before: { room: ctx.viewMapId, x: start.x, y: start.y }, cost }
        : { kind: 'monster', mapId: ctx.viewMapId, id: monsterId,
            label: ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]?.label || 'NPC',
            before: { x: start.x, y: start.y }, cost, turn: battle.n });
      if (entry && portal) goThrough(portal, ctx.viewMapId, { charId, monsterId, entry });
      else if (entry) recordMove(entry);
      if (moving) {
        stream.remove();
        ctx.onDragUpdate?.({ active: false });
      }
      // Not moved: draw whatever changed under the held token meanwhile.
      if (!moved) redraw(charId ? 'char' : 'monster');
    };
    const onUp = ev => { if (ev.pointerId === e.pointerId) finish(false); };
    const onCancel = ev => { if (ev.pointerId === e.pointerId) finish(true); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onCancel);
    return true;
  }

  return dragHandler;
}
