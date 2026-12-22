import { cellOf, cellKey, cellRect } from '../geometry.js';
import { strokeModeFor, strokeUpdates, allCellKeys, cellsBetween } from '../fogLogic.js';
import * as store from '../store.js';
import { ctx } from '../campaign.js';

// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode). Other clients see the result
// only on commit (pointer release).
export function createFogTool(rail, viewport) {
  let brush = Number(localStorage.getItem('vtt_fog_brush')) || 1; // side, in cells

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
  const onKey = e => setRevealLook(e.ctrlKey || e.metaKey);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  // On a Mac, Ctrl+click is also right-click: no context menu while painting.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === 'fog') e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);
  const onMove = e => {
    if (rail !== ctx.rail || rail.getTool() !== 'fog' || ctx.role?.kind !== 'dm' || !ctx.grid) {
      hidePreview();
      return;
    }
    setRevealLook(e.ctrlKey || e.metaKey);
    const w = ctx.world.toWorld(e);
    const c = cellOf(w.x, w.y, ctx.grid);
    const off = Math.floor((brush - 1) / 2);
    const r = cellRect(c.col - off, c.row - off, ctx.grid);
    const size = ctx.grid.cellPx * brush;
    preview.style.cssText = `display:block;left:${r.x}px;top:${r.y}px;width:${size}px;height:${size}px`;
  };
  viewport.addEventListener('pointermove', onMove);

  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (rail !== ctx.rail || rail.getTool() !== 'fog' || ctx.role?.kind !== 'dm' || !ctx.grid) return false;
    const startW = ctx.world.toWorld(e);
    const startCell = cellOf(startW.x, startW.y, ctx.grid);
    const mode = strokeModeFor(e);
    const cells = new Set(brushCells(startCell));
    // Live preview shared via ctx so the map subscription's redraws (concurrent
    // writes land mid-stroke) keep the in-progress stroke visible.
    ctx.fogPreview = { mode, cells };
    ctx.layers.fog.draw(ctx.revealed, ctx.fogPreview);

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
      if (grew) ctx.layers.fog.draw(ctx.revealed, ctx.fogPreview);
    };
    // Commit on release AND on pointer cancel — a half-painted stroke is
    // better committed than silently lost with a stale preview on screen.
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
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

  function showPopover() {
    rail.showPopover(p => {
      p.innerHTML = `<h3>Fog of war</h3>
        <p class="help">Press or drag to <b>hide</b> squares. Hold <b>Ctrl</b>
        (or ⌘) to <b>reveal</b> them; the brush turns green.</p>
        <label for="fogBrush">Brush size: <b id="fogBrushVal">${brush}×${brush}</b></label>
        <input id="fogBrush" type="range" min="1" max="15" step="1" value="${brush}">
        <button id="fogRevealAll">Reveal all</button>
        <button id="fogHideAll">Hide all</button>`;
      p.querySelector('#fogBrush').oninput = e => {
        brush = Number(e.target.value);
        localStorage.setItem('vtt_fog_brush', brush);
        p.querySelector('#fogBrushVal').textContent = `${brush}×${brush}`;
      };
      p.querySelector('#fogRevealAll').onclick = () => {
        const all = Object.fromEntries(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h).map(k => [k, true]));
        store.write(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/fog`, all);
      };
      p.querySelector('#fogHideAll').onclick = () => {
        if (confirm('Hide the entire map from players?'))
          store.del(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/fog`);
      };
    });
  }

  return {
    pointerHandler, showPopover, hidePreview,
    dispose: () => {
      viewport.removeEventListener('pointermove', onMove);
      viewport.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      preview.remove();
    },
  };
}
