import { cellOf, cellKey, cellRect } from '../geometry.js';
import { strokeModeFor, strokeUpdates, allCellKeys, cellsBetween, brushWheel, clampBrush, BRUSH_MAX } from '../fogLogic.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { isTyping } from '../ui/hotkeys.js';

// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode). Other clients see the result
// only on commit (pointer release).
export function createFogTool(rail, viewport) {
  let brush = clampBrush(Number(localStorage.getItem('vtt_fog_brush'))); // side, in cells
  const active = () => rail === ctx.rail && rail.getTool() === 'fog' && ctx.role?.kind === 'dm' && ctx.grid;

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
    const startW = ctx.world.toWorld(e);
    const startCell = cellOf(startW.x, startW.y, ctx.grid);
    const mode = strokeModeFor(e);
    const cells = new Set(brushCells(startCell));
    // Live preview shared via ctx so the map subscription's redraws (concurrent
    // writes land mid-stroke) keep the in-progress stroke visible.
    ctx.fogPreview = { mode, cells };
    ctx.layers.fog.draw(ctx.revealed, ctx.fogPreview);

    let frame = 0; // big maps: redraw at most once per screen frame
    const redraw = () => { frame = 0; ctx.layers.fog.draw(ctx.revealed, ctx.fogPreview); };
    let lastCell = startCell;
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const w = ctx.world.toWorld(ev);
      const c = cellOf(w.x, w.y, ctx.grid);
      let grew = false;
      // Every cell since the last position: a fast drag skips over some.
      for (const step of cellsBetween(lastCell, c))
        for (const k of brushCells(step)) if (!cells.has(k)) { cells.add(k); grew = true; }
      lastCell = c;
      if (grew && !frame) frame = requestAnimationFrame(redraw);
    };
    // Commit on release AND on pointer cancel — a half-painted stroke is
    // better committed than silently lost with a stale preview on screen.
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      cancelAnimationFrame(frame);
      ctx.fogPreview = null;
      const updates = strokeUpdates(mode, [...cells], ctx.revealed);
      if (Object.keys(updates).length)
        store.patch(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/fog`, updates);
      else ctx.layers.fog.draw(ctx.revealed); // no-op stroke: clear the preview
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return true;
  }

  // Both take the whole map at once, so Ctrl/⌘+Z brings the old fog back.
  function setAll(fog, done) {
    const base = `campaigns/${ctx.cid}/maps/${ctx.viewMapId}`;
    const before = ctx.revealed.size ? Object.fromEntries([...ctx.revealed].map(k => [k, true])) : null;
    store.write(`${base}/fog`, fog);
    recordMove({ kind: 'restore', path: `${base}/fog`, needs: `${base}/grid`, value: before, label: 'the fog change' });
    toast(`${done} Ctrl+Z (⌘Z) undoes it.`);
  }

  function showOptions() {
    rail.showOptions(p => {
      p.innerHTML = `<b>Fog</b>
        <label>Brush <b id="fogBrushVal">${brush}×${brush}</b>
          <input id="fogBrush" type="range" min="1" max="${BRUSH_MAX}" step="1" value="${brush}"></label>
        <button id="fogRevealAll">Reveal all</button>
        <button id="fogHideAll">Hide all</button>`;
      p.querySelector('#fogBrush').oninput = e => setBrush(Number(e.target.value));
      p.addEventListener('wheel', onWheel, { passive: false });
      p.querySelector('#fogRevealAll').onclick = () => setAll(
        Object.fromEntries(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h).map(k => [k, true])), 'The whole map is revealed.');
      p.querySelector('#fogHideAll').onclick = () => setAll(null, 'The whole map is hidden from players.');
    });
  }

  return {
    pointerHandler, showOptions, hidePreview,
    dispose: () => {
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
