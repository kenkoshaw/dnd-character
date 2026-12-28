// The square brush of the tools that paint squares (fogTool.js, revealTool.js):
// its size, its footprint under the pointer, and following a press over the map.
import { cellOf, cellKey, cellRect } from '../geometry.js';
import { cellsBetween, brushWheel, clampBrush, BRUSH_MAX } from '../fogLogic.js';
import { ctx } from '../campaign.js';
import { isTyping } from '../ui/hotkeys.js';

const savedSize = () => clampBrush(Number(localStorage.getItem('vtt_fog_brush'))); // side, in cells

// tool: its name on the rail
// active(): is this tool painting right now?
// opens(ctrl): would a press reveal squares? Its footprint is green then, else yellow.
// single(): a press means one square now, whatever the brush size (placing an NPC)
export function createBrush(rail, viewport, { tool, active, opens, single = () => false }) {
  let brush = savedSize();
  const side = () => (single() ? 1 : brush);
  const offset = () => Math.floor((side() - 1) / 2);

  // All cells of a brush×brush square centered (biased up-left) on c.
  function keysAt(c) {
    const keys = [], off = offset();
    for (let dc = -off; dc < side() - off; dc++)
      for (let dr = -off; dr < side() - off; dr++)
        keys.push(cellKey(c.col + dc, c.row + dr));
    return keys;
  }

  // Translucent footprint following the cursor while the tool is active.
  const preview = document.createElement('div');
  preview.className = 'fog-brush';
  const hide = () => preview.remove();
  const setLook = e => preview.classList.toggle('reveal', opens(e.ctrlKey || e.metaKey));
  const onKey = e => {
    setLook(e);
    if (e.type === 'keydown' && active() && !isTyping(e) && (e.key === '[' || e.key === ']')) setSize(brush + (e.key === ']' ? 1 : -1));
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  // On a Mac, Ctrl+click is also right-click: no context menu while painting.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === tool) e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);
  // at: the pointer's place on the screen; null while it is off the map.
  let at = null;
  const onMove = e => {
    at = { clientX: e.clientX, clientY: e.clientY };
    if (!active()) { hide(); return; }
    setLook(e);
    show(at);
  };
  const onLeave = () => { at = null; hide(); };
  function show(p) {
    const w = ctx.world.toWorld(p);
    const c = cellOf(w.x, w.y, ctx.grid);
    const r = cellRect(c.col - offset(), c.row - offset(), ctx.grid);
    const size = ctx.grid.cellPx * side();
    preview.style.cssText = `left:${r.x}px;top:${r.y}px;width:${size}px;height:${size}px`;
    if (!preview.isConnected) ctx.world.el.appendChild(preview); // world coords: scales with zoom, snaps to cells
  }

  // The brush changes size on the map at once: under the pointer, or in the
  // middle of the map while the pointer is on the slider.
  function setSize(n) {
    brush = clampBrush(n);
    localStorage.setItem('vtt_fog_brush', brush);
    const slider = document.querySelector('#fogBrush');
    if (slider) {
      slider.value = brush;
      document.querySelector('#fogBrushVal').textContent = `${brush}×${brush}`;
    }
    if (active()) show(at || { clientX: viewport.clientWidth / 2, clientY: viewport.clientHeight / 2 });
  }

  // Two fingers up or down, or the mouse wheel, sizes the brush. A pinch or
  // Ctrl+wheel still zooms, and a sideways swipe still pans (world.js).
  let wheelRest = 0;
  const naturalScroll = /mac/i.test(navigator.platform); // macOS default
  const onWheel = e => {
    if (!active() || single() || e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const { steps, rest } = brushWheel(e, wheelRest, e.webkitDirectionInvertedFromDevice ?? naturalScroll);
    wheelRest = rest;
    if (steps) setSize(brush + steps);
  };
  viewport.addEventListener('wheel', onWheel, { capture: true, passive: false });
  viewport.addEventListener('pointerleave', onLeave);
  viewport.addEventListener('pointermove', onMove);

  // Follows a press: paintAt(keys) for the squares under the brush there and
  // everywhere it is dragged; onEnd() once. → a function that ends it early.
  function stroke(e, paintAt, onEnd) {
    const cellAt = ev => { const w = ctx.world.toWorld(ev); return cellOf(w.x, w.y, ctx.grid); };
    let last = cellAt(e);
    paintAt(keysAt(last));
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const c = cellAt(ev);
      // Every cell since the last position: a fast drag skips over some.
      cellsBetween(last, c).forEach(cell => paintAt(keysAt(cell)));
      last = c;
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      onEnd();
    };
    const up = ev => { if (ev.pointerId === e.pointerId) stop(); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return stop;
  }

  return {
    stroke, hide,
    // The slider for the strip at the bottom, and its wiring once it is there.
    sliderHtml: () => {
      brush = savedSize(); // the other tool may have changed it
      return `<label>Brush <b id="fogBrushVal">${brush}×${brush}</b>
          <input id="fogBrush" type="range" min="1" max="${BRUSH_MAX}" step="1" value="${brush}"></label>`;
    },
    bindSlider: strip => {
      strip.querySelector('#fogBrush').oninput = e => setSize(Number(e.target.value));
      strip.addEventListener('wheel', onWheel, { passive: false });
    },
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
