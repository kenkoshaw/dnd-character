// The torches the Dungeon Master puts on the map, while the atmosphere panel is
// open: placing them (hold.js), moving one, putting it out or lighting it, and taking
// it away. Nothing is saved here: the panel hands every change to the preview.
// Players never see these marks, only the light.
import { ctx, toast } from '../campaign.js';
import { insideMap } from '../walls.js';
import { torchSpot, burning } from '../light.js';
import { SPOTS_MAX } from '../atmosphere.js';
import { newId } from '../accounts.js';
import { holdOnPointer } from './hold.js';

const CLICK_SLOP_PX = 5; // as for tokens
const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);

// spots(): [{id, x, y, off}], the ones there are now. change(spots): show these instead, which calls draw.
// → { draw, place, dispose }
export function createTorchTool(rail, viewport, { spots, change }) {
  const marks = new Map(); // id → its element
  const offZoom = ctx.world.onZoom(z => ctx.world.el.style.setProperty('--zoom', z));
  let endHold = null, endDrag = null;
  let held = null; // the id of the one on the pointer

  function draw() {
    const now = new Set(spots().map(s => s.id)), lit = new Set(ctx.grid ? burning(spots(), ctx.revealed, ctx.grid).map(s => s.id) : []);
    for (const [id, el] of marks) if (!now.has(id)) { el.remove(); marks.delete(id); }
    for (const { id, x, y, off } of spots()) {
      let el = marks.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'torch-mark';
        el.dataset.spot = id;
        el.textContent = '🔥';
        marks.set(id, el);
        ctx.world.el.append(el);
      }
      el.classList.toggle('held', id === held);
      el.classList.toggle('unlit', !lit.has(id));
      el.title = off ? 'Out. Click to light it, right-click to take it away' : lit.has(id) ? 'Lit. Click to put it out, right-click to take it away'
        : 'Under fog: it lights when you reveal its square. Click to put it out, right-click to take it away';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    }
  }
  const without = id => spots().filter(s => s.id !== id);

  // One torch after another, until Esc. The one on the pointer shines already.
  function place() {
    if (!ctx.grid) { toast('Open a room with a map first.'); return; }
    if (spots().length >= SPOTS_MAX) { toast(`A room can have ${SPOTS_MAX} torches.`); return; }
    let id = newId();
    endHold = holdOnPointer(rail, {
      draw(p) {
        held = id;
        change(p && onMap(p) ? [...without(id), { id, ...torchSpot(p, ctx.grid), off: false }] : without(id));
      },
      drop(p) {
        if (!onMap(p)) { toast('That spot is off the map.'); return false; }
        change([...without(id), { id, ...torchSpot(p, ctx.grid), off: false }]);
        held = null;
        id = newId();
        draw();
        return spots().length >= SPOTS_MAX; // true: the last one
      },
      onEnd() { endHold = held = null; change(without(id)); },
    });
    toast('Click the map to put torches there. Esc when you are done.');
  }

  const offHandler = ctx.world.registerHandler(e => {
    const id = e.target.closest?.('.torch-mark')?.dataset.spot;
    if (!id || e.button !== 0 || e.ctrlKey || e.metaKey || rail !== ctx.rail || rail.getTool() || rail.hasExclusive()) return false;
    if (endDrag) return true; // a second finger does nothing
    const before = spots().find(s => s.id === id);
    let moved = false, away = false; // away: off the map, where letting go takes it off
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK_SLOP_PX) return;
      moved = true;
      const p = ctx.world.toWorld(ev);
      away = !onMap(p);
      if (!away) change([...without(id), { ...before, ...torchSpot(p, ctx.grid) }]);
    };
    const stop = () => {
      endDrag = null;
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
      viewport.removeEventListener('pointercancel', cancel);
      viewport.removeEventListener('lostpointercapture', cancel);
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      if (!moved) change([...without(id), { ...before, off: !before.off }]);
      else if (away) change(without(id));
    };
    const cancel = ev => { if (ev.pointerId === e.pointerId) { stop(); change([...without(id), before]); } };
    endDrag = stop;
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', cancel);
    viewport.addEventListener('lostpointercapture', cancel);
    return true;
  });

  // Before the menu that a right-click on the map opens (moveHere.js).
  const onMenu = e => {
    const id = e.target.closest?.('.torch-mark')?.dataset.spot;
    if (!id || rail.hasExclusive()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    endDrag?.(); // a long press on a touch screen
    change(without(id));
  };
  viewport.addEventListener('contextmenu', onMenu, true);

  // The torches on the pointer or being dragged belong to the room that was on screen.
  const letGo = () => { endHold?.(); endDrag?.(); };
  return {
    draw, place, letGo,
    dispose: () => { letGo(); offHandler(); offZoom(); viewport.removeEventListener('contextmenu', onMenu, true); for (const el of marks.values()) el.remove(); marks.clear(); },
  };
}
