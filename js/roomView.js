// Which room this browser looks at, and how much of it: the tabs, going along
// with my character, the dark on the far side of a portal, and handing a room's
// map to the layers whenever it changes.
import * as store from './store.js';
import { revealedArea } from './fogLogic.js';
import { cleanTints } from './tints.js';
import { subMap } from './mapFeed.js';
import { readWalls } from './walls.js';
import { cleanPortals, createDarkScreen } from './portals.js';
import { createDarkWatch } from './portalOps.js';
import { playSound } from './fx/sounds.js';
import { roomList, visibleRoomIds, roomOf, pickView } from './rooms.js';
import { bindUndoKey } from './moves.js';
import { createNewAreaWatch } from './newArea.js';
import { ctx, toast, fallbackRoom } from './campaign.js';

// Start following the campaign's rooms. redrawRulers(): the rulers on the map
// belong to one room. Sets ctx.chooseView and ctx.setView.
export function followRooms(viewport, cid, redrawRulers) {
  // Rooms (tabs). campaigns/<cid>/rooms is the tab index; activeMapId is only
  // read for campaigns made before rooms. viewMapId is local to this browser:
  // the tab it is looking at.
  ctx.viewMapId = null; ctx.roomIndex = null; ctx.legacyActiveId = null;
  ctx.rooms = []; ctx.followedRoom = undefined;
  // My character came out of a portal where I can't see yet: 'screen' while the dark
  // fills the window, then 'looking' while I look round the open rooms, else null.
  ctx.inDark = null;
  const darkScreen = createDarkScreen();
  let darkTimer = null, wasLooking = null; // the room to go back to for looking round
  let darkAt = null;     // {place, room}: where my character is in the dark
  let lockedIn = null;   // the locked room my character is in
  let arriving = null;   // the room that opens round my character: light spreads from it
  ctx.unsubs.push(() => clearTimeout(darkTimer));
  // Not while the DM is still setting up the first room.
  const newArea = createNewAreaWatch({ play: () => { if (ctx.role && (ctx.role.kind !== 'dm' || ctx.meta?.setupDone)) playSound('board/new-area'); } });
  const darkWatch = createDarkWatch(() => chooseView());
  ctx.unsubs.push(darkWatch.stop);
  refreshArea(); // nothing on screen until a room is chosen
  let unsubMap = null;
  ctx.unsubs.push(() => unsubMap?.());
  function chooseView() {
    ctx.rooms = roomList(ctx.roomIndex, ctx.legacyActiveId);
    const isDm = ctx.role?.kind === 'dm';
    const me = ctx.role?.kind === 'char' ? ctx.characters[ctx.role.charId] : null;
    const charRoom = me ? roomOf(me, fallbackRoom()) : null;
    const visibleIds = visibleRoomIds(ctx.rooms, isDm);
    const spot = me?.positions?.[charRoom], place = [ctx.role?.charId, charRoom, spot?.x, spot?.y].join();
    const wasDark = ctx.inDark;
    if (me) ctx.inDark = darkScreen.phase(darkWatch.check(ctx.role.charId, me, charRoom), place);
    else { darkWatch.stop(); darkScreen.reset(); ctx.inDark = null; }
    clearTimeout(darkTimer);
    const cameFrom = darkAt;
    darkAt = ctx.inDark ? { place, room: charRoom } : null;
    if (ctx.inDark === 'screen') { // an empty window, whatever tab was open: nothing tells where this is
      darkTimer = setTimeout(chooseView, darkScreen.left() + 20);
      if (!wasDark) wasLooking = ctx.viewMapId;
      lockedIn = null;
      ctx.followedRoom = undefined; // go there once it is revealed
      showDark(viewport);
      if (ctx.viewMapId) setView(null); else ctx.tabBar?.render();
      return;
    }
    if (ctx.inDark) { // and still nothing does: no dot on a tab, no token (tokenLayer.js)
      const next = pickView({ isDm, visibleIds, current: ctx.viewMapId || wasLooking });
      showDark(viewport, { looking: Boolean(next) });
      if (next !== ctx.viewMapId) setView(next); else ctx.tabBar?.render();
      ctx.layers.atmosphere.refresh();
      return;
    }
    showDark(null);
    // Its place was revealed, or the DM moved it to a lit one there; not when it was taken back out.
    const canSee = Boolean(cameFrom) && (place === cameFrom.place || (charRoom === cameFrom.room && charRoom !== wasLooking));
    if (canSee) newArea.outOfTheDark();
    // A room that is opened round my character is shown as one it walked into.
    const opened = me && visibleIds.includes(charRoom) && (canSee || lockedIn === charRoom);
    lockedIn = me && ctx.rooms.some(r => r.id === charRoom && !r.unlocked) ? charRoom : null;
    const next = pickView({
      isDm, visibleIds, current: ctx.viewMapId,
      charRoom, prevCharRoom: opened ? undefined : ctx.followedRoom, lastViewed: localStorage.getItem(`vtt_view_${cid}`),
    });
    ctx.followedRoom = charRoom;
    if (opened && next === charRoom && next !== ctx.viewMapId) arriving = next;
    if (next !== ctx.viewMapId) setView(next);
    else ctx.tabBar?.render(); // names, locks or my token's dot may have changed
    ctx.layers.atmosphere.refresh();
  }
  ctx.chooseView = chooseView;
  ctx.setView = setView;
  ctx.unsubs.push(store.sub(`campaigns/${cid}/rooms`, v => { ctx.roomIndex = v; chooseView(); newArea.rooms(v, { quiet: ctx.inDark === 'screen' }); }));
  ctx.unsubs.push(store.sub(`campaigns/${cid}/activeMapId`, v => { ctx.legacyActiveId = v; chooseView(); }));
  ctx.unsubs.push(bindUndoKey());

  // Where my character stands in this room, in squares, or null.
  function mySquare(mapId) {
    const me = ctx.role?.kind === 'char' ? ctx.characters[ctx.role.charId] : null;
    const p = me && roomOf(me, fallbackRoom()) === mapId && me.positions?.[mapId];
    return p && ctx.grid?.cellPx > 0 ? { x: (p.x - ctx.grid.offX) / ctx.grid.cellPx, y: (p.y - ctx.grid.offY) / ctx.grid.cellPx } : null;
  }

  function setView(mapId) {
    if (arriving !== mapId) arriving = null;
    if (ctx.fogSession && ctx.fogSession.mapId !== mapId) { // its room was deleted from another window
      ctx.fogSession.drop();
      toast('The room changed, so what you were painting is gone.');
    }
    if (ctx.calibration && ctx.calibration.mapId !== mapId) ctx.calibration.drop(); // so was this one's
    ctx.viewMapId = mapId;
    if (mapId && ctx.role?.kind === 'dm') localStorage.setItem(`vtt_view_${cid}`, mapId);
    unsubMap?.();
    unsubMap = null;
    ctx.spread.reset();
    newArea.leave();
    ctx.grid = null; // no snapping/rendering against the old map's grid while the new map loads
    ctx.tints = {};
    ctx.layers.tint.draw();
    Object.assign(ctx, readWalls(null));
    ctx.portals = new Map();
    ctx.mapSpells = {};
    refreshSpells();
    ctx.layers.walls.render();
    ctx.layers.portals.render();
    ctx.wallTool?.refresh();
    refreshArea(); // no open room: show nothing
    ctx.layers.tokens.forgetPlaces();
    redrawRulers(); // rulers belong to one room
    ctx.layers.pings.clear();
    ctx.tabBar?.render();
    ctx.revealPanel?.refresh();
    ctx.pins?.refresh();
    ctx.startTool?.refresh();
    ctx.layers.atmosphere.refresh();
    if (!mapId) { ctx.layers.map.clear(); return; }
    unsubMap = subMap(cid, mapId, map => {
      ctx.grid = map.grid;
      ctx.mapSize = { w: map.image.w, h: map.image.h };
      ctx.startTile = map.startTile || null;
      Object.assign(ctx, readWalls(map.walls));
      const revealed = new Set(Object.keys(map.fog || {}));
      newArea.squares({ room: mapId, grid: map.grid, revealed, locked: !ctx.rooms.find(r => r.id === mapId)?.unlocked });
      ctx.revealed = ctx.spread.next({
        room: mapId, revealed, walls: ctx.darkWalls, grid: ctx.grid,
        mapW: map.image.w, mapH: map.image.h, animate: ctx.role?.kind === 'char',
        from: mySquare(mapId), fresh: arriving === mapId,
      });
      arriving = null;
      ctx.layers.fog.draw();
      ctx.tints = cleanTints(map.tints);
      ctx.layers.tint.draw(); // skips itself unless the tints or the grid changed
      ctx.layers.walls.render(); // skips itself unless walls, room, grid or role changed
      ctx.portals = cleanPortals(map.portals, ctx.walls);
      ctx.layers.portals.render();
      ctx.wallTool?.refresh();
      ctx.monsterData = map.monsters || {};
      ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
      ctx.mapSpells = map.spells || {};
      ctx.layers.map.setImage(map.image);
      refreshArea({ fit: ctx.fittedMap !== mapId }); // fit + center once per map switch
      ctx.fittedMap = mapId;
      ctx.layers.grid.draw(map.grid, map.image.w, map.image.h);
      ctx.calibration?.redraw(); // the lines being tried out stay
      refreshSpells();
      ctx.layers.atmosphere.refresh(); // drawn to the size of the squares
      ctx.layers.tokens.renderCharacters(ctx.characters);
      ctx.battlePanel?.render(); // the line-up and hidden names depend on this room's monsters and fog
      ctx.revealPanel?.refresh();
      ctx.pins?.refresh();
      ctx.startTool?.refresh();
      ctx.tokenBoard?.refresh();
    }, err => toast(err.message));
  }
}

// What a player sees while their character is somewhere they can't see. el: null takes it away.
// looking: a line at the top, over the open room they look round in meanwhile.
function showDark(el, { looking = false } = {}) {
  const shown = document.querySelector('#dark');
  if (!el) { shown?.remove(); return; }
  const div = shown || document.createElement('div');
  if (shown && div.classList.contains('looking') === looking) return;
  div.id = 'dark';
  div.classList.toggle('looking', looking);
  div.innerHTML = looking ? '<p><b>Your character is in the dark.</b> Look round the open rooms until they can see.</p>'
    : '<p><b>Everything goes dark.</b><br>You came out somewhere else, and you can’t see a thing yet.</p>';
  el.appendChild(div);
}

// What this role may look at: the DM the whole map, a player only the part of
// it that is revealed. Panning and zooming stop there, so the view never gives
// away how big the map is. With nothing revealed the window stays empty.
export function refreshArea(options) {
  if (!ctx.world) return;
  const { w, h } = ctx.mapSize;
  const area = !ctx.viewMapId || !(w > 0) ? null
    : ctx.role?.kind === 'dm' ? { x: 0, y: 0, w, h }
    : ctx.spread?.area() || revealedArea(ctx.revealed, ctx.grid, w, h);
  ctx.hasView = Boolean(area);
  ctx.world.el.style.visibility = area ? '' : 'hidden';
  ctx.world.setArea(area, options);
}

// Lingering spells, on the map and in their panel.
export function refreshSpells() {
  ctx.layers?.spells?.render();
  ctx.spellPanel?.refresh();
}
