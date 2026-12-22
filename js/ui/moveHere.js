import { cellOf, cellKey, cellRect, distanceFt } from '../geometry.js';
import { ctx, toast, fallbackRoom } from '../campaign.js';
import { canMoveHere, roomOf } from '../rooms.js';
import { insideMap, cellInMap, reachable, mapCellCount } from '../walls.js';
import { moveCharacter } from '../moves.js';
import { myMove } from '../battleOps.js';
import { esc } from './esc.js';

// Right-click, or Ctrl/⌘+click, on the map → "Move <name> here".
// Players: their own character, revealed squares of an unlocked room.
// DM: any character that isn't hidden, any square. Tools that use Ctrl
// (fog, doors) win while active; tokens keep their drag and menus.
export function bindMoveHere(viewport, rail) {
  const applies = e => rail === ctx.rail && !rail.getTool() && ctx.role && ctx.grid
    && ctx.viewMapId && !e.target.closest('.token');

  // Ctrl/⌘+click arrives as a pointerdown (Mac Ctrl+click also fires contextmenu).
  const onPointer = e => {
    if (!(e.ctrlKey || e.metaKey) || !applies(e)) return false;
    openMenu(e);
    return true; // no pan
  };
  const onContext = e => {
    if (!applies(e)) return;
    e.preventDefault();
    if (!e.ctrlKey) openMenu(e); // with Ctrl held, onPointer already opened it
  };
  const unregister = ctx.world.registerHandler(onPointer);
  viewport.addEventListener('contextmenu', onContext);
  return () => { unregister(); viewport.removeEventListener('contextmenu', onContext); };

  function openMenu(e) {
    document.querySelector('.ctx-menu')?.remove();
    const isDm = ctx.role.kind === 'dm';
    const who = isDm
      ? Object.entries(ctx.characters).filter(([, ch]) => !ch.hidden)
      : [[ctx.role.charId, ctx.characters[ctx.role.charId]]].filter(([, ch]) => ch);
    if (!who.length) return;
    const w = ctx.world.toWorld(e);
    const c = cellOf(w.x, w.y, ctx.grid);
    const r = cellRect(c.col, c.row, ctx.grid);
    const spot = { x: r.x + r.w / 2, y: r.y + r.h / 2 }; // centre of the clicked square
    const room = ctx.viewMapId;
    const { w: mapW, h: mapH } = ctx.mapSize;
    const inMap = insideMap(spot.x, spot.y, ctx.grid, mapW, mapH);
    // Players already in this room can't be moved through a wall (squares
    // count as open here: only walls and the map edge matter, whatever the fog).
    const wallInWay = () => {
      const me = ctx.characters[ctx.role.charId];
      const from = me?.positions?.[room];
      if (isDm || !inMap || !ctx.walls.size || !from || roomOf(me, fallbackRoom()) !== room) return false;
      return !reachable(cellOf(from.x, from.y, ctx.grid), c, {
        walls: ctx.walls, inMap: (col, row) => cellInMap(col, row, ctx.grid, mapW, mapH),
        maxCells: mapCellCount(ctx.grid, mapW, mapH) + 1000, // big maps must not hit the default give-up
      });
    };
    // Battle mode (players): only on your turn, and within the movement left.
    // → { ok: false, reason } | { ok: true, cost } (cost: feet this move uses)
    const battleCheck = () => {
      if (isDm) return { ok: true, cost: 0 };
      const battle = myMove(ctx.role.charId);
      if (battle.locked) return { ok: false, reason: battle.reason };
      if (battle.free) return { ok: true, cost: 0 };
      const me = ctx.characters[ctx.role.charId];
      const from = roomOf(me, fallbackRoom()) === room ? me?.positions?.[room] : null;
      const cost = from ? distanceFt(from, spot, ctx.grid) : 0;
      return cost > battle.left
        ? { ok: false, reason: `That is ${cost} ft away and you have ${battle.left} ft of movement left.` }
        : { ok: true, cost };
    };
    const check = () => {
      const allowed = canMoveHere({
        isDm, unlocked: Boolean(ctx.rooms.find(x => x.id === room)?.unlocked),
        revealed: ctx.revealed, key: cellKey(c.col, c.row), inMap, pathBlocked: wallInWay(),
      });
      return allowed.ok ? battleCheck() : allowed;
    };
    const first = check();

    const div = document.createElement('div');
    div.className = 'ctx-menu';
    div.style.left = `${e.clientX}px`; div.style.top = `${e.clientY}px`;
    div.innerHTML = who.map(([id, ch]) => first.ok
      ? `<div data-id="${esc(id)}">Move ${esc(ch.name)} here</div>`
      : `<div class="disabled">Move ${esc(ch.name)} here<small>${esc(first.reason)}</small></div>`).join('');
    document.body.appendChild(div);
    // Close on the next press elsewhere (a click would close it straight away:
    // the Ctrl+click that opened it ends in one).
    const onDown = ev => { if (!div.contains(ev.target)) close(); };
    const close = () => { div.remove(); removeEventListener('pointerdown', onDown, true); };
    setTimeout(() => addEventListener('pointerdown', onDown, true));
    div.onclick = ev => {
      const id = ev.target.closest('[data-id]')?.dataset.id;
      if (!id) return;
      close();
      if (room !== ctx.viewMapId) return; // the tab changed under the menu
      const now = check(); // the room may have been locked meanwhile
      if (!now.ok) { toast(now.reason); return; }
      moveCharacter(id, room, spot.x, spot.y, now.cost).catch(err => toast(err.message));
    };
  }
}
