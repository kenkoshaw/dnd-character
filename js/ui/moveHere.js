import { cellOf, cellKey, squareCentre, distanceFt } from '../geometry.js';
import { ctx, toast, fallbackRoom } from '../campaign.js';
import { canMoveHere, roomOf } from '../rooms.js';
import { insideMap, cellInMap, reachable, mapCellCount } from '../walls.js';
import { moveCharacter } from '../moves.js';
import { myMove } from '../battleOps.js';
import { portalNear } from '../portals.js';
import { sendThrough } from '../portalOps.js';
import { esc } from './esc.js';

// Right-click, or Ctrl/⌘+click, on the map → "Move <name> here".
// Players: their own character, revealed squares of an unlocked room.
// DM: any character that isn't hidden, any square; at a portal also "through the portal",
// since the DM doesn't drag characters. Tools that use Ctrl
// (fog, walls) win while active; tokens keep their drag and menus.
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
  ctx.placeCharacter = place;
  return () => {
    unregister();
    viewport.removeEventListener('contextmenu', onContext);
    if (ctx.placeCharacter === place) ctx.placeCharacter = null;
  };

  // The board's "Move to…" (DM): the next click on the map puts the character
  // there. Esc, a right-click or picking a tool cancels.
  function place(id) {
    if (rail !== ctx.rail || ctx.role?.kind !== 'dm' || !ctx.grid || !ctx.characters[id]) return;
    if (rail.getTool()) rail.setTool(null);
    toast(`Click a square to move ${ctx.characters[id].name} there. Esc cancels.`);
    const off = ctx.world.registerHandler(e => {
      const { x, y } = squareAt(e);
      end();
      if (!insideMap(x, y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h)) toast('That spot is off the map');
      else moveCharacter(id, ctx.viewMapId, x, y).catch(err => toast(err.message));
      return true;
    });
    const onKey = e => { if (e.key === 'Escape') end(); };
    const onMenu = e => { e.preventDefault(); e.stopPropagation(); end(); };
    const end = () => {
      off();
      removeEventListener('keydown', onKey);
      removeEventListener('contextmenu', onMenu, true);
      viewport.classList.remove('aiming');
      rail.clearExclusive(end);
    };
    rail.setExclusive(end);
    viewport.classList.add('aiming'); // the click belongs to this, as it does to an attack
    addEventListener('keydown', onKey);
    addEventListener('contextmenu', onMenu, true);
  }

  // Centre of the square under the pointer.
  function squareAt(e) {
    const w = ctx.world.toWorld(e);
    return squareCentre(w.x, w.y, ctx.grid);
  }

  function openMenu(e) {
    document.querySelector('.ctx-menu')?.remove();
    const isDm = ctx.role.kind === 'dm';
    const who = isDm
      ? Object.entries(ctx.characters).filter(([, ch]) => !ch.hidden)
      : [[ctx.role.charId, ctx.characters[ctx.role.charId]]].filter(([, ch]) => ch);
    if (!who.length) return;
    const spot = squareAt(e);
    const c = cellOf(spot.x, spot.y, ctx.grid);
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
      if (!isDm && ctx.inDark) return { ok: false, reason: 'Your character is in the dark' };
      const allowed = canMoveHere({
        isDm, unlocked: Boolean(ctx.rooms.find(x => x.id === room)?.unlocked),
        revealed: ctx.revealed, key: cellKey(c.col, c.row), inMap, pathBlocked: wallInWay(),
      });
      return allowed.ok ? battleCheck() : allowed;
    };
    const first = check();
    const portal = isDm ? portalNear(ctx.world.toWorld(e), ctx.portals, ctx.grid) : null;

    const div = document.createElement('div');
    div.className = 'ctx-menu';
    div.style.left = `${e.clientX}px`; div.style.top = `${e.clientY}px`;
    div.innerHTML = who.map(([id, ch]) => first.ok
      ? `<div data-id="${esc(id)}">Move ${esc(ch.name)} here</div>`
      : `<div class="disabled">Move ${esc(ch.name)} here<small>${esc(first.reason)}</small></div>`).join('')
      + (portal ? who.map(([id, ch]) => `<div data-through="${esc(id)}">🌀 Send ${esc(ch.name)} through the portal</div>`).join('') : '');
    document.body.appendChild(div);
    // Close on the next press elsewhere (a click would close it straight away:
    // the Ctrl+click that opened it ends in one).
    const onDown = ev => { if (!div.contains(ev.target)) close(); };
    const close = () => { div.remove(); removeEventListener('pointerdown', onDown, true); };
    setTimeout(() => addEventListener('pointerdown', onDown, true));
    div.onclick = ev => {
      const through = ev.target.closest('[data-through]')?.dataset.through;
      if (through) {
        close();
        const now = ctx.portals.get(portal.key); // it may have been removed or turned meanwhile
        if (room === ctx.viewMapId && now && now.way !== 'out') sendThrough(now, room, through);
        else toast('That portal is gone.');
        return;
      }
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
