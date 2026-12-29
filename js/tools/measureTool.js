import { ctx } from '../campaign.js';
import { createDragStream } from '../dragStream.js';
import { measureDrag } from '../measure.js';

// Everyone has it (📏). While it is on, press on the map and drag: a ruler
// runs from the point pressed to the pointer, free of the grid, and reads the
// straight distance in feet. Others see it live; releasing removes it. The tool stays
// on for the next measurement until another tool, or Esc, takes over.
export function createMeasureTool(rail, viewport) {
  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (rail !== ctx.rail || rail.getTool() !== 'measure' || !ctx.grid || !ctx.viewMapId) return false;
    const mapId = ctx.viewMapId;
    const start = ctx.world.toWorld(e);
    const stream = createDragStream(current => measureDrag({ uid: ctx.uid, mapId, start, current }));
    stream.begin();
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    ctx.onDragUpdate?.({ start, current: start, measure: true, active: true });

    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const current = ctx.world.toWorld(ev);
      ctx.onDragUpdate?.({ start, current, measure: true, active: true });
      stream.send(current);
    };
    const stop = ev => {
      if (ev.pointerId !== e.pointerId) return;
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', stop);
      viewport.removeEventListener('pointercancel', stop);
      viewport.removeEventListener('lostpointercapture', stop);
      try { viewport.releasePointerCapture(e.pointerId); } catch {}
      stream.stop();
      stream.remove();
      ctx.onDragUpdate?.({ active: false });
    };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', stop);
    viewport.addEventListener('pointercancel', stop);
    viewport.addEventListener('lostpointercapture', stop);
    return true;
  }

  return { pointerHandler };
}
