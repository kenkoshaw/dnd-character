// Handling the Dungeon Master's private pins with the mouse or a finger: putting
// a new one down (hold.js), and dragging or clicking one that is on the map.
import { ctx, toast } from '../campaign.js';
import { insideMap } from '../walls.js';
import { holdOnPointer } from './hold.js';
import { pinElement } from '../render/pinLayer.js';
import { kindOf } from '../pins.js';

const CLICK_SLOP_PX = 5; // as for tokens
const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);

// onPlace({x, y}); onEnd as in hold.js → the function that puts it away, or null
export function holdPin(rail, kind, onPlace, onEnd) {
  if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return null;
  if (!ctx.viewMapId || !ctx.grid) { toast('Open a room with a map first.'); return null; }
  const pin = pinElement(kind);
  pin.classList.add('held');
  pin.hidden = true;
  document.querySelector('#pins').appendChild(pin);
  const end = holdOnPointer(rail, {
    draw(p) {
      pin.hidden = !p;
      if (p) { pin.style.left = `${p.x}px`; pin.style.top = `${p.y}px`; }
    },
    drop(p) {
      if (!onMap(p)) { toast('That spot is off the map.'); return false; }
      onPlace(p);
      return true;
    },
    onEnd() { pin.remove(); onEnd(); },
  });
  toast(`Click the map to put the pin there (${kindOf(kind).label}). On an NPC, it sticks to it. Esc cancels.`);
  return end;
}

// A handler for presses on the map. layer: createPinLayer; onClick(id); onMove(id, {x, y});
// onCarry(id | null): which one is off its place just now.
export function createPinDrag(rail, viewport, layer, { onClick, onMove, onCarry }) {
  let drop = null; // ends the press under way, putting the pin back
  function pointerHandler(e) {
    const el = e.target.closest?.('.pin');
    if (!el || e.button !== 0 || e.ctrlKey || e.metaKey || rail !== ctx.rail || ctx.role?.kind !== 'dm'
      || rail.getTool() || rail.hasExclusive() || viewport.classList.contains('aiming')) return false;
    if (drop) return true; // a second finger does nothing
    const id = el.dataset.pin, mapId = ctx.viewMapId;
    const from = { x: parseFloat(el.style.left), y: parseFloat(el.style.top) }, began = ctx.world.toWorld(e);
    let at = null; // where its point is now; null: still only a click
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!at && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK_SLOP_PX) return;
      if (!at) { onCarry(id); layer.elementOf(id)?.classList.add('dragging'); }
      const w = ctx.world.toWorld(ev);
      at = { x: from.x + w.x - began.x, y: from.y + w.y - began.y };
      if (layer.elementOf(id)) layer.put(layer.elementOf(id), at);
    };
    const stop = () => {
      drop = null;
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
      viewport.removeEventListener('pointercancel', cancel);
      viewport.removeEventListener('lostpointercapture', cancel);
      layer.elementOf(id)?.classList.remove('dragging');
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      if (!at) { onClick(id); return; }
      const here = ctx.viewMapId === mapId && ctx.grid && layer.elementOf(id);
      if (here && onMap(at)) onMove(id, at);
      else if (here) toast('That spot is off the map.');
      onCarry(null);
    };
    const cancel = ev => { if (ev.pointerId === e.pointerId) drop?.(); };
    drop = () => { stop(); onCarry(null); };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', cancel);
    viewport.addEventListener('lostpointercapture', cancel);
    return true;
  }
  return { pointerHandler, dispose: () => drop?.() };
}
