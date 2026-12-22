import * as store from '../store.js';
import { ctx } from '../campaign.js';
import { sessionId } from '../session.js';
import { cellCentre, measureDrag } from '../measure.js';

const THROTTLE_MS = 100; // as token drags

// Everyone has it (📐). While it is on, press on the map and drag: a ruler
// runs from the square pressed to the square under the pointer and reads the
// distance in feet. Others see it live; releasing removes it. The tool stays
// on for the next measurement until its button is pressed again.
export function createMeasureTool(rail, viewport) {
  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (rail !== ctx.rail || rail.getTool() !== 'measure' || !ctx.grid || !ctx.viewMapId) return false;
    const grid = ctx.grid, mapId = ctx.viewMapId;
    const path = `campaigns/${ctx.cid}/drags/${sessionId}`;
    const start = cellCentre(ctx.world.toWorld(e), grid);
    let lastWrite = 0;
    let pending = null; // the newest end not yet sent, and its timer
    // Presence cleanup: a killed tab mid-measure must not leave a ghost ruler.
    store.dropOnDisconnect(path);
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    ctx.onDragUpdate?.({ start, current: start, measure: true, active: true });

    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const current = cellCentre(ctx.world.toWorld(ev), grid);
      ctx.onDragUpdate?.({ start, current, measure: true, active: true });
      // At most one write per THROTTLE_MS, and the last position always goes
      // out: nothing follows a pointer held still to correct a stale ruler.
      const send = () => {
        pending = null;
        lastWrite = performance.now();
        store.write(path, measureDrag({ uid: ctx.uid, mapId, start, current }));
      };
      clearTimeout(pending);
      const wait = THROTTLE_MS - (performance.now() - lastWrite);
      if (wait <= 0) send();
      else pending = setTimeout(send, wait);
    };
    const stop = ev => {
      if (ev.pointerId !== e.pointerId) return;
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', stop);
      viewport.removeEventListener('pointercancel', stop);
      viewport.removeEventListener('lostpointercapture', stop);
      try { viewport.releasePointerCapture(e.pointerId); } catch {}
      clearTimeout(pending);
      store.del(path);
      ctx.onDragUpdate?.({ active: false });
    };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', stop);
    viewport.addEventListener('pointercancel', stop);
    viewport.addEventListener('lostpointercapture', stop);
    return true;
  }

  return { pointerHandler, dispose: () => viewport.classList.remove('measuring') };
}
