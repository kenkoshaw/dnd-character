import { snapCorner, wallKeysBetween, pullAxis, pullEnd, nearestEdge, insideMap } from '../walls.js';
import * as store from '../store.js';
import { ctx } from '../campaign.js';

// DM-only. Two ways to work:
// - Click a side of a square: a wall one square long goes up there, or comes
//   down if one is there already (a door that opens).
// - Press on a grid corner, hold and pull: the wall runs from the corner
//   along whichever way the pointer is further, across or down, and may
//   change direction until release, which writes it. Ctrl/⌘ at press time
//   erases along the line instead.
// Other clients see the result only on release.
const CLICK_PX = 5; // screen px the pointer may wander and still be a click

export function createWallTool(rail, viewport) {
  const active = () => rail === ctx.rail && rail.getTool() === 'wall' && ctx.role?.kind === 'dm' && ctx.grid;
  const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
  let pulling = false;

  // Before a press: light up the side a click would change (dashed when the
  // click would take a wall down) and the corner a pull would start from.
  const onHover = e => {
    if (pulling || !active()) return;
    const w = ctx.world.toWorld(e);
    if (!onMap(w)) { ctx.layers.walls.hidePreview(); return; }
    const key = nearestEdge(w.x, w.y, ctx.grid);
    ctx.layers.walls.showPreview({
      keys: [key], erase: ctx.walls.has(key), corner: snapCorner(w.x, w.y, ctx.grid),
    });
  };
  const onLeave = () => { if (!pulling && active()) ctx.layers.walls.hidePreview(); };
  viewport.addEventListener('pointermove', onHover);
  viewport.addEventListener('pointerleave', onLeave);

  // On a Mac, Ctrl+click is also right-click: no context menu while erasing.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === 'wall') e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);

  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (!active()) return false;
    // The room and grid the press started in: the wall belongs to them, even
    // if the view changes before release.
    const mapId = ctx.viewMapId;
    const grid = ctx.grid;
    const startPoint = ctx.world.toWorld(e);
    const startCorner = snapCorner(startPoint.x, startPoint.y, grid);
    const erase = e.ctrlKey || e.metaKey;
    let axis = null;
    let keys = [];
    let moved = false; // false: still a click
    pulling = true;
    ctx.layers.walls.showPreview({ erase, corner: startCorner });
    // Capture keeps the release coming even outside the window (as the pan does).
    try { viewport.setPointerCapture(e.pointerId); } catch {}

    const pull = (ev, preview = true) => {
      moved = moved || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > CLICK_PX;
      if (!moved) return;
      const w = ctx.world.toWorld(ev);
      axis = pullAxis(startCorner, w, grid, axis);
      keys = axis ? wallKeysBetween(startCorner, pullEnd(startCorner, axis, w, grid)) : [];
      if (preview) ctx.layers.walls.showPreview({ keys, erase, corner: startCorner });
    };
    const move = ev => { if (ev.pointerId === e.pointerId) pull(ev); };
    const stop = () => {
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
      viewport.removeEventListener('pointercancel', cancel);
      viewport.removeEventListener('lostpointercapture', cancel);
      try { viewport.releasePointerCapture(e.pointerId); } catch {}
      ctx.layers.walls.hidePreview();
      pulling = false;
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop(); // first: nothing below may leave the listeners behind
      if (ctx.viewMapId !== mapId || !ctx.grid) return; // the view changed: discard
      pull(ev, false); // the preview is already hidden
      const updates = {};
      if (!moved && onMap(startPoint)) {
        // A click: the nearest side of the square goes up, or comes down.
        const k = nearestEdge(startPoint.x, startPoint.y, grid);
        if (ctx.walls.has(k)) updates[k] = null;
        else if (!erase) updates[k] = true;
      }
      for (const k of keys) {
        if (erase && ctx.walls.has(k)) updates[k] = null;
        else if (!erase && !ctx.walls.has(k)) updates[k] = true;
      }
      if (Object.keys(updates).length)
        store.patch(`campaigns/${ctx.cid}/maps/${mapId}/walls`, updates);
    };
    // A cancelled pointer (alt-tab, touch cancel, lost capture) discards the
    // wall: better nothing than a half-pulled wall nobody meant to place.
    const cancel = ev => { if (ev.pointerId === e.pointerId) stop(); };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', cancel);
    viewport.addEventListener('lostpointercapture', cancel);
    return true;
  }

  function showPopover() {
    rail.showPopover(p => {
      p.innerHTML = `<h3>Walls</h3>
        <p class="help"><b>Click</b> a side of a square to put a wall there, and
        click it again to take it down: a closed door, then an open one.</p>
        <p class="help">For a longer wall, press on a grid corner, hold and
        <b>pull</b> across or down; you can change direction until you let go.
        Hold <b>Ctrl</b> (or ⌘) while pressing to <b>erase</b> along the line instead.</p>
        <p class="help">Only you see walls. They stop players' tokens and attacks.</p>
        <button id="wallsClear">Remove all walls in this room</button>`;
      p.querySelector('#wallsClear').onclick = () => {
        if (confirm('Remove all walls in this room?'))
          store.del(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/walls`);
      };
    });
  }

  return {
    pointerHandler, showPopover,
    dispose: () => {
      viewport.removeEventListener('contextmenu', onContextMenu);
      viewport.removeEventListener('pointermove', onHover);
      viewport.removeEventListener('pointerleave', onLeave);
    },
  };
}
