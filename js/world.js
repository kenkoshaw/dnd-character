import { screenToWorld, clampView, fitZoom, ZOOM_MAX } from './geometry.js';

// Creates the transformed world container + pan/zoom + pointer dispatch.
// Tools/tokens register handlers; first handler returning true wins, else pan.
// One returning 'pan' pans at once: the handlers after it don't get the press.
// setArea says which part of the map the view may show: panning stops a border
// (VIEW_BORDER) past its edges and zooming out stops when all of it and that
// border are on screen.
export function createWorld(viewport) {
  const el = document.createElement('div');
  el.id = 'world';
  viewport.appendChild(el);
  const view = { panX: 40, panY: 40, zoom: 0.4 };
  const handlers = [];
  const zoomers = new Set(); // told the zoom whenever it changes
  let toldZoom = null;
  let panPointer = null;
  let panHeld = false; // Space is down: a press pans, whatever tool is on
  let area = null;     // { x, y, w, h } in world px; null: nothing to show
  const minZoom = () => (area ? fitZoom(viewport.clientWidth, viewport.clientHeight, area) : 0.1);
  // Zoom keeping the world point under (cx, cy) on the screen where it is.
  const zoomTo = (cx, cy, z) => {
    const w = screenToWorld(cx, cy, view);
    Object.assign(view, { panX: cx - w.x * z, panY: cy - w.y * z, zoom: z });
  };
  // Every pan/zoom goes through apply(), so clamping here covers drag pan,
  // trackpad pan, wheel/pinch zoom, a resized window and a new area alike.
  const apply = () => {
    if (view.zoom < minZoom()) zoomTo(viewport.clientWidth / 2, viewport.clientHeight / 2, minZoom());
    Object.assign(view, clampView(view, viewport.clientWidth, viewport.clientHeight, area));
    el.style.transform = `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`;
    if (view.zoom !== toldZoom) { toldZoom = view.zoom; zoomers.forEach(f => f(toldZoom)); }
  };
  apply();
  window.addEventListener('resize', apply); // a smaller window must re-clamp

  function zoomAt(cx, cy, factor) {
    zoomTo(cx, cy, Math.min(ZOOM_MAX, Math.max(minZoom(), view.zoom * factor)));
    apply();
  }

  // The area changed (a room opened, fog lifted, another role). Someone who was
  // looking at all of the old one sees all of the new one; anyone zoomed in
  // stays where they are. fit: show all of it whatever the view was.
  function setArea(next, { fit = false } = {}) {
    const same = area && next && ['x', 'y', 'w', 'h'].every(k => area[k] === next[k]);
    if (same && !fit) return; // nearly always: before minZoom, which makes the browser lay out the page
    const sawAll = !area || view.zoom <= minZoom() * 1.001;
    area = next;
    if (!area) return;
    if (fit || sawAll) view.zoom = minZoom(); // apply() centres it
    apply();
  }

  // passive:false is safe: the app shell is overflow:hidden — nothing scrolls.
  // Zoom ONLY on pinch (ctrlKey wheel) or a real mouse wheel; two-finger
  // trackpad swipes pan the map instead.
  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const isPinch = e.ctrlKey;
    const isMouseWheel = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 100 && e.deltaX === 0);
    if (isPinch || isMouseWheel) {
      // Pinch deltas are small and frequent; wheel notches are big and sparse.
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (isPinch ? 0.01 : 0.0008)));
    } else {
      view.panX -= e.deltaX;
      view.panY -= e.deltaY;
      apply();
    }
  }, { passive: false });

  viewport.addEventListener('pointerdown', e => {
    if (e.button === 2 && !e.ctrlKey) return; // right-click → context menus; Mac Ctrl+click → tools
    if (panHeld || e.button === 1) { e.preventDefault(); startPan(e); return; }
    for (const h of handlers) {
      const taken = h(e);
      if (taken === 'pan') break;
      if (taken) return;
    }
    startPan(e);
  });

  function startPan(e) {
    if (panPointer !== null) return; // one pan at a time
    const sx = e.clientX - view.panX, sy = e.clientY - view.panY;
    viewport.setPointerCapture(e.pointerId); // keeps events coming even off-window
    panPointer = e.pointerId;
    const move = ev => {
      if (ev.pointerId !== panPointer) return;
      view.panX = ev.clientX - sx; view.panY = ev.clientY - sy; apply();
    };
    const stop = ev => {
      if (ev.pointerId !== panPointer) return;
      panPointer = null;
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', stop);
      viewport.removeEventListener('pointercancel', stop);
      viewport.removeEventListener('lostpointercapture', stop);
    };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', stop);
    viewport.addEventListener('pointercancel', stop);
    viewport.addEventListener('lostpointercapture', stop);
  }

  return {
    el, view, setArea,
    dispose: () => window.removeEventListener('resize', apply),
    panBy: (dx, dy) => { view.panX += dx; view.panY += dy; apply(); },
    holdToPan: on => { panHeld = on; viewport.classList.toggle('panning', on); },
    registerHandler: fn => {
      handlers.unshift(fn); // later registrations take priority
      return () => {
        const i = handlers.indexOf(fn);
        if (i >= 0) handlers.splice(i, 1);
      };
    },
    // fn(zoom) now and after every change → a function that stops it
    onZoom: fn => { fn(view.zoom); zoomers.add(fn); return () => zoomers.delete(fn); },
    toWorld: e => screenToWorld(e.clientX, e.clientY, view),
  };
}
