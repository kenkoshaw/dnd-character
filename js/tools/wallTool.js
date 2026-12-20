import { snapCorner, wallKeysBetween, pullDirection, pullEnd } from '../walls.js';
import * as store from '../store.js';
import { ctx } from '../campaign.js';

// DM-only. Press on a grid corner, hold and pull: the first pull (over a
// quarter square) fixes the direction, across or down; pulling further
// lengthens the wall; release writes it. Ctrl/⌘ at press time erases along
// the line instead. Other clients see the result only on release.
export function createWallTool(rail, viewport) {
  const active = () => rail === ctx.rail && rail.getTool() === 'wall' && ctx.role?.kind === 'dm' && ctx.grid;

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
    ctx.layers.walls.showPreview({ erase, corner: startCorner });
    // Capture keeps the release coming even outside the window (as the pan does).
    try { viewport.setPointerCapture(e.pointerId); } catch {}

    const pull = (ev, preview = true) => {
      const w = ctx.world.toWorld(ev);
      axis = axis || pullDirection(startPoint, w, grid);
      if (!axis) return;
      keys = wallKeysBetween(startCorner, pullEnd(startCorner, axis, w, grid));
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
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop(); // first: nothing below may leave the listeners behind
      if (ctx.viewMapId !== mapId || !ctx.grid) return; // the view changed: discard
      pull(ev, false); // the preview is already hidden
      const updates = {};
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
        <p class="help">Press on a grid corner, hold and <b>pull</b>. The first
        pull picks across or down; keep pulling to make the wall longer and
        release to place it. Hold <b>Ctrl</b> (or ⌘) while pressing to
        <b>erase</b> along the line instead.</p>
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
    dispose: () => viewport.removeEventListener('contextmenu', onContextMenu),
  };
}
