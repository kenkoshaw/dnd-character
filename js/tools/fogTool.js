import { cellOf, cellKey, cellRect } from '../geometry.js';
import { strokeModeFor, paint, unpaint, fogUpdates, allCellKeys, cellsBetween, brushWheel, clampBrush, BRUSH_MAX } from '../fogLogic.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { isTyping } from '../ui/hotkeys.js';
import { askConfirm } from '../ui/ask.js';

// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode).
// Turning the tool on starts a session (ctx.fogSession): it paints a copy of
// the fog that only this window shows, and everything else is out of reach
// until Finished sends the lot to the players at once, or Cancel drops it.
export function createFogTool(rail, viewport) {
  let brush = clampBrush(Number(localStorage.getItem('vtt_fog_brush'))); // side, in cells
  let session = null; // { mapId, before, revealed, onMap, strokes, undo, cancel, finish, drop }
  const active = () => Boolean(session) && rail === ctx.rail && ctx.grid;

  // All cells of a brush×brush square centered (biased up-left) on c.
  function brushCells(c) {
    const keys = [];
    const off = Math.floor((brush - 1) / 2);
    for (let dc = -off; dc < brush - off; dc++)
      for (let dr = -off; dr < brush - off; dr++)
        keys.push(cellKey(c.col + dc, c.row + dr));
    return keys;
  }

  // Translucent yellow footprint following the cursor while the tool is active.
  const preview = document.createElement('div');
  preview.className = 'fog-brush';
  preview.style.display = 'none';
  ctx.world.el.appendChild(preview); // world coords: scales with zoom, snaps to cells
  const hidePreview = () => { preview.style.display = 'none'; };
  const setRevealLook = on => preview.classList.toggle('reveal', on);
  const onKey = e => {
    setRevealLook(e.ctrlKey || e.metaKey);
    if (e.type === 'keydown' && active() && !isTyping(e) && (e.key === '[' || e.key === ']')) setBrush(brush + (e.key === ']' ? 1 : -1));
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  // On a Mac, Ctrl+click is also right-click: no context menu while painting.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === 'fog') e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);
  // at: the pointer's place on the screen; null while it is off the map.
  let at = null;
  const onMove = e => {
    at = { clientX: e.clientX, clientY: e.clientY };
    if (!active()) { hidePreview(); return; }
    setRevealLook(e.ctrlKey || e.metaKey);
    showPreview(at);
  };
  const onLeave = () => { at = null; hidePreview(); };
  function showPreview(p) {
    const w = ctx.world.toWorld(p);
    const c = cellOf(w.x, w.y, ctx.grid);
    const off = Math.floor((brush - 1) / 2);
    const r = cellRect(c.col - off, c.row - off, ctx.grid);
    const size = ctx.grid.cellPx * brush;
    preview.style.cssText = `display:block;left:${r.x}px;top:${r.y}px;width:${size}px;height:${size}px`;
  }

  // The brush changes size on the map at once: under the pointer, or in the
  // middle of the map while the pointer is on the slider.
  function setBrush(n) {
    brush = clampBrush(n);
    localStorage.setItem('vtt_fog_brush', brush);
    const slider = document.querySelector('#fogBrush');
    if (slider) {
      slider.value = brush;
      document.querySelector('#fogBrushVal').textContent = `${brush}×${brush}`;
    }
    if (active()) showPreview(at || { clientX: viewport.clientWidth / 2, clientY: viewport.clientHeight / 2 });
  }

  // Two fingers up or down, or the mouse wheel, sizes the brush. A pinch or
  // Ctrl+wheel still zooms, and a sideways swipe still pans (world.js).
  let wheelRest = 0;
  const naturalScroll = /mac/i.test(navigator.platform); // macOS default
  const onWheel = e => {
    if (!active() || e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const { steps, rest } = brushWheel(e, wheelRest, e.webkitDirectionInvertedFromDevice ?? naturalScroll);
    wheelRest = rest;
    if (steps) setBrush(brush + steps);
  };
  viewport.addEventListener('wheel', onWheel, { capture: true, passive: false });
  viewport.addEventListener('pointerleave', onLeave);
  viewport.addEventListener('pointermove', onMove);

  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    const startW = ctx.world.toWorld(e);
    const startCell = cellOf(startW.x, startW.y, ctx.grid);
    const mode = strokeModeFor(e);
    const own = session;
    const stroke = { mode, changed: [] };
    own.strokes.push(stroke); // at once: Ctrl/⌘+Z mid-stroke takes back this one
    let frame = 0; // big maps: redraw at most once per screen frame
    const redraw = () => { frame = 0; ctx.layers.fog.draw(); };
    const paintAt = cell => {
      const changed = paint(mode, brushCells(cell).filter(k => own.onMap.has(k)), own.revealed);
      stroke.changed.push(...changed);
      if (changed.length && !frame) frame = requestAnimationFrame(redraw);
    };
    paintAt(startCell);
    let lastCell = startCell;
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const w = ctx.world.toWorld(ev);
      const c = cellOf(w.x, w.y, ctx.grid);
      // Every cell since the last position: a fast drag skips over some.
      cellsBetween(lastCell, c).forEach(paintAt);
      lastCell = c;
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      own.stopStroke = null;
      if (!stroke.changed.length) own.strokes = own.strokes.filter(s => s !== stroke);
    };
    const up = ev => { if (ev.pointerId === e.pointerId) stop(); };
    own.stopStroke?.(); // a second finger takes over
    own.stopStroke = stop;
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return true;
  }

  // ---- the session ----
  function start() {
    if (session) return;
    if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
    if (!ctx.viewMapId || !ctx.grid) {
      toast('Open a room with a map first.');
      queueMicrotask(() => { if (rail.getTool() === 'fog' && !session) rail.setTool(null); }); // after the switch in progress
      return;
    }
    session = {
      mapId: ctx.viewMapId,
      before: ctx.revealed,             // what the players see
      revealed: new Set(ctx.revealed),  // what they will see
      onMap: new Set(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h)),
      strokes: [], stopStroke: null,
      undo, cancel, finish, drop,
    };
    ctx.fogSession = session;
    document.querySelector('.ctx-menu')?.remove();
    rail.lock(true);
    showOptions();
  }

  // Close the session. The tool goes with it.
  function end() {
    session.stopStroke?.();
    session = null;
    ctx.fogSession = null;
    hidePreview();
    rail.lock(false);
    if (rail.getTool() === 'fog') rail.setTool(null);
    ctx.layers.fog.draw();
  }

  // One write, so the players see every change at the same moment. Only what
  // changed is written, and Ctrl/⌘+Z afterwards brings the old fog back.
  function finish() {
    if (!session) return;
    const { mapId, before, revealed } = session;
    end();
    const updates = fogUpdates(before, revealed);
    if (!Object.keys(updates).length) return;
    const base = `campaigns/${ctx.cid}/maps/${mapId}`;
    store.patch(`${base}/fog`, updates).catch(err => toast(err.message));
    recordMove({
      kind: 'restore', path: `${base}/fog`, needs: `${base}/grid`, label: 'the fog change',
      value: before.size ? Object.fromEntries([...before].map(k => [k, true])) : null,
    });
    toast('Players see the new fog now. Ctrl+Z (⌘Z) undoes it.');
  }

  async function cancel() {
    const own = session;
    if (!own) return;
    const changed = Object.keys(fogUpdates(own.before, own.revealed)).length > 0;
    if (changed && !await askConfirm('Throw away these fog changes? Players keep what they see now.', { ok: 'Throw away', danger: true })) return;
    if (session === own) end();
  }

  // The room went away, or the board closed, under the session.
  function drop() { if (session) end(); }

  function undo() {
    const last = session.strokes.pop();
    if (!last) { toast('Nothing to undo in this fog change.'); return; }
    session.stopStroke?.();
    unpaint(last.mode, last.changed, session.revealed);
    ctx.layers.fog.draw();
  }

  function paintAll(mode) {
    const changed = paint(mode, mode === 'addFog' ? [...session.revealed] : session.onMap, session.revealed);
    if (changed.length) session.strokes.push({ mode, changed });
    ctx.layers.fog.draw();
  }

  function showOptions() {
    rail.showOptions(p => {
      p.innerHTML = `<b>Fog</b>
        <label>Brush <b id="fogBrushVal">${brush}×${brush}</b>
          <input id="fogBrush" type="range" min="1" max="${BRUSH_MAX}" step="1" value="${brush}"></label>
        <button id="fogRevealAll">Reveal all</button>
        <button id="fogHideAll">Hide all</button>
        <small>Players see it when you finish</small>
        <button id="fogCancel">Cancel</button>`;
      p.querySelector('#fogBrush').oninput = e => setBrush(Number(e.target.value));
      p.addEventListener('wheel', onWheel, { passive: false });
      p.querySelector('#fogRevealAll').onclick = () => paintAll('removeFog');
      p.querySelector('#fogHideAll').onclick = () => paintAll('addFog');
      p.querySelector('#fogCancel').onclick = cancel;
    }, { done: 'Finished', onDone: finish });
  }

  return {
    pointerHandler, start, drop,
    dispose: () => {
      drop();
      viewport.removeEventListener('pointermove', onMove);
      viewport.removeEventListener('pointerleave', onLeave);
      viewport.removeEventListener('wheel', onWheel, { capture: true });
      viewport.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      preview.remove();
    },
  };
}
