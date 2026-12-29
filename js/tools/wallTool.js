import { WINDOW, wallChanges, pullWall, nearestEdge, insideMap } from '../walls.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { sideAt } from '../portals.js';
import { linkPortals, turnPortal, setWay, takeDown, roomName } from '../portalOps.js';
import { esc } from '../ui/esc.js';

// DM-only. Two ways to work:
// - Click a side of a square: a wall one square long goes up there, or comes
//   down if one is there already (a door that opens).
// - Press on a side of a square, hold and pull: the wall runs from that side,
//   which is always part of it, along its line or round the corner, and may
//   change direction until release, which writes it. Started on a side
//   that a click would take down, or with Ctrl/⌘, it takes down all along the
//   line instead, to the end of the pull.
// Other clients see the result only on release.
// Its Window mode works the same and puts up windows: walls that let light through.
// Either mode turns what the other put up into its own.
// In its Portals mode a click puts up one end of a portal and the next click the
// other end, in this room or, after changing tab, in another. The side of the
// wall that is clicked is the side people walk in from and come out on.
const CLICK_PX = 5; // screen px the pointer may wander and still be a click

export function createWallTool(rail, viewport) {
  const active = () => rail === ctx.rail && rail.getTool() === 'wall' && ctx.role?.kind === 'dm' && ctx.grid;
  const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
  let pulling = false;
  let mode = 'wall';  // | 'window' | 'portal'
  let first = null;   // {mapId, key, side}: the end put down, waiting for the other
  let chosen = null;  // {mapId, key}: the portal the strip at the bottom is about

  const fail = err => toast(err.message);
  const edgeAt = p => {
    const key = nearestEdge(p.x, p.y, ctx.grid);
    return { mapId: ctx.viewMapId, key, side: sideAt(key, p, ctx.grid), way: 'both' };
  };
  const waitingHere = () => (first?.mapId === ctx.viewMapId ? [first] : []);
  const changes = (keys, how) => wallChanges(keys, { walls: ctx.walls, windows: ctx.windows, keep: ctx.portals, kind: mode === 'window' ? WINDOW : true, ...how });
  function choose(who) {
    chosen = who;
    ctx.layers.portals.choose(who);
    showOptions();
  }
  // The room, or a portal in it, changed.
  function refresh() {
    if (!active() || mode !== 'portal') return;
    ctx.layers.portals.showPreview(waitingHere());
    showOptions();
  }
  function setMode(next) {
    mode = next;
    first = null;
    ctx.layers.walls.hidePreview();
    ctx.layers.portals.hidePreview();
    choose(null);
  }
  // Another tool is picked: start afresh next time.
  function putAway() {
    mode = 'wall';
    first = chosen = null;
    ctx.layers.walls.hidePreview();
    ctx.layers.portals.hidePreview();
    ctx.layers.portals.choose(null);
  }
  function portalClick(p) {
    const here = edgeAt(p), there = ctx.portals.get(here.key);
    if (first) {
      if (there) { toast('There is a portal in that wall already. Pick another.'); return; }
      if (first.mapId === here.mapId && first.key === here.key) { toast('The other end needs another wall.'); return; }
      const from = first;
      first = null;
      ctx.layers.portals.hidePreview();
      choose({ mapId: here.mapId, key: here.key });
      linkPortals(from, here).catch(fail);
    } else if (there) choose({ mapId: here.mapId, key: here.key });
    else {
      first = here;
      ctx.layers.portals.showPreview([here]);
      choose(null);
    }
  }

  // What a click on a side would change, and a pull would start from: dashed
  // when a click would take the wall down.
  function showSide(key, erase = false) {
    const change = changes([key], { click: true, erase })[key];
    ctx.layers.walls.showPreview({ keys: change === undefined ? [] : [key], erase: change === null, pane: mode === 'window' });
  }

  // Before a press: light up the side under the pointer.
  const onHover = e => {
    if (pulling || !active()) return;
    const w = ctx.world.toWorld(e);
    if (mode === 'portal') {
      const hover = onMap(w) && edgeAt(w);
      ctx.layers.portals.showPreview([...waitingHere(), ...(hover && !ctx.portals.has(hover.key) ? [hover] : [])]);
      return;
    }
    if (!onMap(w)) { ctx.layers.walls.hidePreview(); return; }
    showSide(nearestEdge(w.x, w.y, ctx.grid));
  };
  const onLeave = () => {
    if (pulling || !active()) return;
    ctx.layers.walls.hidePreview();
    ctx.layers.portals.showPreview(waitingHere());
  };
  viewport.addEventListener('pointermove', onHover);
  viewport.addEventListener('pointerleave', onLeave);

  // On a Mac, Ctrl+click is also right-click: no context menu while erasing.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === 'wall') e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);

  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (!active()) return false;
    if (mode === 'portal') {
      const p = ctx.world.toWorld(e);
      if (onMap(p)) portalClick(p);
      return true;
    }
    // The room and grid the press started in: the wall belongs to them, even
    // if the view changes before release.
    const mapId = ctx.viewMapId;
    const grid = ctx.grid;
    const startPoint = ctx.world.toWorld(e);
    if (!onMap(startPoint)) return true;
    const start = nearestEdge(startPoint.x, startPoint.y, grid);
    const pane = mode === 'window';
    const erase = e.ctrlKey || e.metaKey || changes([start], { click: true })[start] === null; // for the whole pull
    let axis = null;
    let keys = [start];
    let moved = false; // false: still a click
    pulling = true;
    showSide(start, erase);
    // Capture keeps the release coming even outside the window (as the pan does).
    try { viewport.setPointerCapture(e.pointerId); } catch {}

    const pull = (ev, preview = true) => {
      moved = moved || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > CLICK_PX;
      if (!moved) return;
      const w = ctx.world.toWorld(ev);
      ({ axis, keys } = pullWall(start, startPoint, w, grid, axis));
      if (!preview) return;
      if (keys.length === 1) showSide(start, erase); else ctx.layers.walls.showPreview({ keys, erase, pane });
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
      // A click, or a pull that went nowhere: that side goes up, or comes down.
      const click = keys.length === 1;
      const updates = changes(keys, { erase, click });
      if (pane && click && !erase && ctx.portals.has(keys[0])) toast('There is a portal in that wall. Remove it first.');
      const down = Object.keys(updates).filter(k => updates[k] === null);
      if (down.some(k => ctx.portals.has(k))) takeDown(mapId, down, { label: 'taking down the portal' }).catch(fail); // a pull or a click only ever does one of the two
      else if (down.length && !click) takeDown(mapId, down, { label: 'taking down the walls' }).catch(fail); // can be undone; a click is a door opening
      else if (Object.keys(updates).length)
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

  function showOptions() {
    rail.showOptions(p => {
      p.innerHTML = `<b>Walls</b>
        <span class="modes"><button data-mode="wall" aria-pressed="${mode === 'wall'}">🧱 Wall</button><button data-mode="window" aria-pressed="${mode === 'window'}">🪟 Window</button><button data-mode="portal" aria-pressed="${mode === 'portal'}">🌀 Portal</button></span>`;
      p.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { if (mode !== b.dataset.mode) setMode(b.dataset.mode); }; });
      ({ wall: wallOptions, window: windowOptions, portal: portalOptions })[mode](p);
    });
  }

  function wallOptions(p) {
    p.insertAdjacentHTML('beforeend', '<button id="wallsClear">Remove all walls and windows in this room</button>');
    p.querySelector('#wallsClear').onclick = () => {
      if (!ctx.walls.size) return;
      takeDown(ctx.viewMapId, [...ctx.walls], { label: 'removing the walls' }).catch(fail);
      toast('All walls and windows in this room are gone. Ctrl+Z (⌘Z) undoes it.');
    };
  }

  function windowOptions(p) {
    p.insertAdjacentHTML('beforeend', '<span>Click or pull, as for walls. Light shines through a window, but nothing else gets past it.</span>');
  }

  function portalOptions(p) {
    const mapId = ctx.viewMapId;
    const portal = chosen?.mapId === mapId ? ctx.portals.get(chosen.key) : null;
    if (first) {
      p.insertAdjacentHTML('beforeend', `<span>Now click where it comes out, ${first.mapId === mapId ? 'here or in another tab' : `for the portal in <b>${esc(roomName(first.mapId))}</b>`}.</span>
        <button id="ptCancel">Cancel</button>`);
      p.querySelector('#ptCancel').onclick = () => { first = null; refresh(); };
    } else if (portal) {
      p.insertAdjacentHTML('beforeend', `<span>Leads to <b>${portal.to === mapId ? 'this room' : esc(roomName(portal.to))}</b></span>
        <select id="ptWay" aria-label="Which way it goes"><option value="both">Both ways</option><option value="in">Only in here</option><option value="out">Only out here</option></select>
        <button id="ptTurn">Turn round</button>
        ${portal.to === mapId ? '' : '<button id="ptGo">Show the other end</button>'}
        <button id="ptRemove">Remove</button>`);
      const way = p.querySelector('#ptWay');
      way.value = portal.way;
      way.onchange = () => setWay(mapId, portal, way.value).catch(fail);
      p.querySelector('#ptTurn').onclick = () => turnPortal(mapId, portal).catch(fail);
      const go = p.querySelector('#ptGo');
      if (go) go.onclick = () => ctx.setView(portal.to);
      p.querySelector('#ptRemove').onclick = () => {
        takeDown(mapId, [portal.key], { walls: false }).catch(fail);
        choose(null);
        toast('The portal is gone, and both ends are plain walls. Ctrl+Z (⌘Z) undoes it.');
      };
    } else p.insertAdjacentHTML('beforeend', '<span>Click a wall, or a side of a square, from the side people walk in. Click a portal to change it.</span>');
  }

  return {
    pointerHandler, showOptions, refresh, putAway,
    dispose: () => {
      viewport.removeEventListener('contextmenu', onContextMenu);
      viewport.removeEventListener('pointermove', onHover);
      viewport.removeEventListener('pointerleave', onLeave);
    },
  };
}
