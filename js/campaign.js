import * as store from './store.js';
import { sessionId, kickReason } from './session.js';
import { showRolePopup } from './ui/rolePopup.js';
import { runSetup } from './ui/setupWizard.js';
import { createWorld } from './world.js';
import { createMapLayer } from './render/mapLayer.js';
import { createGridLayer } from './render/gridLayer.js';
import { createTintLayer } from './render/tintLayer.js';
import { createTokenLayer } from './render/tokenLayer.js';
import { createFogLayer } from './render/fogLayer.js';
import { createOverlayLayer } from './render/overlayLayer.js';
import { createWallLayer } from './render/wallLayer.js';
import { createPortalLayer } from './render/portalLayer.js';
import { createSpellLayer } from './render/spellLayer.js';
import { createAtmosphereLayer } from './render/atmosphereLayer.js';
import { createFxLayer } from './render/fxLayer.js';
import { createPingLayer } from './render/pingLayer.js';
import { createRail } from './ui/rail.js';
import { createTour } from './ui/tour.js';
import { showDmPanel } from './ui/dmPanel.js';
import { createBattlePanel } from './ui/battlePanel.js';
import { createHealthReminder } from './ui/healthReminder.js';
import { createHandoutView } from './ui/handoutView.js';
import { createHandoutPanel } from './ui/handoutPanel.js';
import { createAtmospherePanel, showAmbienceVolume } from './ui/atmospherePanel.js';
import { createSpellPanel } from './ui/spellPanel.js';
import { startBattle, askEndBattle } from './battleOps.js';
import { endedText } from './conditionOps.js';
import { endedSpellText } from './spellOps.js';
import { charKey } from './battle.js';
import { createRevealPanel } from './ui/revealPanel.js';
import { createPinPanel } from './ui/pinPanel.js';
import { createFogTool } from './tools/fogTool.js';
import { createTintTool } from './tools/tintTool.js';
import { revealedArea } from './fogLogic.js';
import { createSpreadPlay } from './spreadPlay.js';
import { cleanTints } from './tints.js';
import { cellOf, cellKey } from './geometry.js';
import { subMap } from './mapFeed.js';
import { calibrateRoom } from './tools/calibrate.js';
import { createStartTool } from './tools/startTool.js';
import { createWallTool } from './tools/wallTool.js';
import { readWalls } from './walls.js';
import { cleanPortals, cameInDark, createDarkScreen } from './portals.js';
import { createDarkWatch, roomName } from './portalOps.js';
import { createPingTool } from './tools/pingTool.js';
import { createMonsterTool } from './tools/monsterTool.js';
import { createAttackTool } from './tools/attackTool.js';
import { createMeasureTool } from './tools/measureTool.js';
import { isMuted, setMuted, playSound } from './fx/sounds.js';
import { roomList, visibleRoomIds, roomOf, fallbackRoomId, pickView } from './rooms.js';
import { createTabBar } from './ui/tabBar.js';
import { ensureRoomIndex } from './roomOps.js';
import { bindMoveHere } from './ui/moveHere.js';
import { bindUndoKey, resetMoves } from './moves.js';
import { bindHotkeys, shortcutsHtml } from './ui/hotkeys.js';
import { toggleBoard, pressAction } from './ui/tokenBoard.js';
import { applyPush } from './pushOps.js';
import { applyDamage } from './damageOps.js';
import { createMemberWatcher } from './accounts.js';
import { claimCampaign } from './accountOps.js';
import { setLegacyCheck } from './paths.js';
import { createNewAreaWatch } from './newArea.js';
import { soundToPlay } from './dmSounds.js';
import { createSoundPanel } from './ui/soundPanel.js';

// Shared per-campaign context, extended by later tasks.
export const ctx = {
  cid: null, role: null, // {kind:'dm'} | {kind:'char', charId}
  uid: null, meta: null, // signed-in user; campaigns/<cid>/meta (DM = meta.owner)
  grid: null, revealed: new Set(), tints: {}, walls: new Set(), windows: new Set(), darkWalls: new Set(), portals: new Map(), viewMapId: null, mapSize: { w: 0, h: 0 },
  characters: {},
  rooms: [], roomIndex: null, legacyActiveId: null, // see the Rooms block in enterCampaign
};

// Characters made before accounts keep their data on the board record.
setLegacyCheck((cid, id) => cid === ctx.cid && Boolean(ctx.characters[id]) && !ctx.characters[id].owner);

// Room for characters with no `room` yet (new, or made before rooms).
export function fallbackRoom() {
  return fallbackRoomId(ctx.rooms, ctx.legacyActiveId);
}

export function enterCampaign(root, cid, meta) {
  // Tear down any previous campaign's subscriptions (landing → A → landing → B
  // in one tab): stale subs would keep writing into ctx and detached layers.
  // Every store.sub this module or later layers create must register here.
  ctx.unsubs?.forEach(u => u());
  ctx.unsubs = [];
  ctx.fittedMap = null; // fit the map again, even when reopening the same campaign
  ctx.cid = cid;
  ctx.uid = store.uid();
  ctx.meta = meta;
  document.title = meta.name;
  const viewport = document.createElement('div');
  viewport.id = 'viewport';
  root.appendChild(viewport);

  ctx.world = createWorld(viewport);
  ctx.unsubs.push(ctx.world.dispose);
  ctx.layers = {
    map: createMapLayer(ctx.world.el),
    grid: createGridLayer(ctx.world.el),
    // later tasks append: monsters, fog, characters, overlay (this order)
  };
  ctx.layers.tint = createTintLayer(ctx.world.el, ctx.world.el.querySelector('#gridCanvas')); // on the picture, under all else
  ctx.layers.tokens = createTokenLayer(ctx.world.el, { onMoved: () => ctx.layers.atmosphere?.wake() }); // torches go along
  ctx.unsubs.push(ctx.layers.tokens.dispose);
  ctx.layers.fog = createFogLayer(ctx.world.el, ctx.layers.tokens.charsEl);
  ctx.layers.atmosphere = createAtmosphereLayer(ctx.world.el, ctx.world.el.querySelector('#fogCanvas')); // under the fog
  ctx.unsubs.push(ctx.layers.atmosphere.dispose);
  ctx.layers.spells = createSpellLayer(ctx.world.el, ctx.world.el.querySelector('#fogCanvas')); // in the light, under the fog
  ctx.layers.walls = createWallLayer(ctx.world.el, ctx.layers.tokens.charsEl);
  ctx.layers.portals = createPortalLayer(ctx.world.el, ctx.layers.tokens.charsEl);
  ctx.layers.overlay = createOverlayLayer(ctx.world.el);
  ctx.layers.fx = createFxLayer(ctx.world.el);
  ctx.layers.pings = createPingLayer(ctx.world.el);
  // Light that spreads into newly revealed squares, on a player's screen.
  ctx.spread = createSpreadPlay({
    onReached: open => { ctx.revealed = open; refreshRevealed(); },
    onFrame: () => {
      if (ctx.spread.now()) ctx.layers.fog.drawSpread(); else ctx.layers.fog.draw();
      refreshArea();
    },
  });
  ctx.unsubs.push(ctx.spread.reset);
  ctx.world.registerHandler(e => ctx.layers.tokens.dragHandler(e));
  // Board records merged with each member's character doc (accounts.js).
  // ctx.board: the raw board records (null until loaded) — who is a member.
  ctx.characters = {};
  ctx.board = null;
  ctx.unsubs.push(createMemberWatcher(store.sub, cid, (chars, board) => {
    if (ctx.role?.kind === 'dm') tellOfArrivals(ctx.characters, chars);
    ctx.characters = chars;
    ctx.board = board;
    ctx.chooseView?.(); // follow my character into another room
    ctx.layers.tokens.renderCharacters(ctx.characters);
    refreshSpells(); // some are kept with characters (spells.js)
    ctx.refreshRolePopup?.();
    ctx.battlePanel?.render();
    ctx.healthReminder?.refresh();
    ctx.tokenBoard?.refresh();
  }));
  ctx.unsubs.push(store.sub(`campaigns/${cid}/meta`, m => {
    if (!m) { toast('This campaign was deleted.'); location.hash = '#/'; return; }
    ctx.meta = m;
    renderClaimBanner();
    ctx.refreshRolePopup?.();
  }));

  // Attack effects, deaths and pings: every browser plays each one sent after it joined.
  ctx.unsubs.push(store.subAdded(`campaigns/${cid}/fx`, (id, ev) => {
    if (ev?.by === ctx.uid) ctx.tour?.did(ev.kind || 'attack');
    if (ev?.kind === 'ping') { ctx.layers.pings.show(ev); return; }
    if (ev?.kind === 'death') { ctx.layers.fx.die(ev); return; }
    if (ev?.kind === 'sound') { // the DM's sound panel
      const sound = soundToPlay(ev, { now: store.serverNow(), owner: ctx.meta?.owner });
      if (sound) playSound(sound);
      return;
    }
    ctx.layers.tokens.expectPushes(ev);
    ctx.layers.fx.play(ev);
    applyDamage(id, ev, applyPush(ev)); // the owner's browser moves the target and changes its health
  }));

  // Drag rulers: my own in-flight drag (via the tokenLayer hook) merged with
  // other sessions' streamed drags. Players get only the ruler tool's: the
  // Dungeon Master alone sees tokens being dragged and their distance lines.
  let remoteDrags = {};
  let myDrag = null;
  // Players don't see a ruler that starts or ends under fog (the DM measuring
  // there, or moving an NPC): it would show that there is map.
  const open = (x, y) => { const c = cellOf(x, y, ctx.grid); return ctx.revealed.has(cellKey(c.col, c.row)); };
  const redrawRulers = () => {
    const isDm = ctx.role?.kind === 'dm';
    const others = Object.entries(remoteDrags)
      .filter(([sid, d]) => sid !== sessionId && (!d.mapId || d.mapId === ctx.viewMapId))
      .filter(([, d]) => isDm || (d.measure && ctx.grid && open(d.startX, d.startY) && open(d.x, d.y)));
    ctx.layers.tokens.setCarried(new Map(others.filter(([, d]) => d.charId).map(([, d]) => [d.charId, { x: d.x, y: d.y }])));
    const rulers = others
      .map(([, d]) => ({
        startX: d.startX, startY: d.startY, x: d.x, y: d.y,
        speed: d.charId ? ctx.characters?.[d.charId]?.speed ?? null : null,
        measure: Boolean(d.measure),
      }));
    if (myDrag?.active) rulers.push({
      startX: myDrag.start.x, startY: myDrag.start.y,
      x: myDrag.current.x, y: myDrag.current.y, speed: myDrag.speed ?? null,
      measure: Boolean(myDrag.measure),
    });
    ctx.layers.overlay.drawRulers(rulers);
  };
  ctx.unsubs.push(store.sub(`campaigns/${cid}/drags`, v => { remoteDrags = v || {}; redrawRulers(); }));
  ctx.onDragUpdate = d => { myDrag = d; redrawRulers(); };

  ctx.monsterLib = {}; ctx.monsterData = {}; ctx.mapSpells = {};
  ctx.unsubs.push(store.sub(`campaigns/${cid}/monsterLibrary`, v => {
    ctx.monsterLib = v || {};
    ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
    ctx.tokenBoard?.refresh();
  }));

  // Battle mode (battle.js). A new turn clears a player's undo history
  // (Ctrl+Z only ever takes back this turn's moves) and re-marks whose turn it is.
  ctx.battle = null;
  ctx.unsubs.push(store.sub(`campaigns/${cid}/battle`, b => {
    const was = ctx.battle, before = was?.turn?.n ?? null;
    ctx.battle = b;
    ctx.battlePanel?.render();
    const now = b?.turn?.n ?? null;
    if (now === before) return;
    if (ctx.role?.kind === 'char') resetMoves();
    ctx.layers.tokens.renderCharacters(ctx.characters);
    ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
    ctx.tokenBoard?.refresh(); // conditions count down
    refreshSpells(); // and so do lingering spells
    const mine = now !== null && ctx.role?.kind === 'char' && b.turn.key === charKey(ctx.role.charId);
    const news = [was && endedText(was, b), was && endedSpellText(was, b), mine && 'Your turn!'].filter(Boolean).join(' ');
    if (news) toast(news);
  }));

  // Reconnect banner (Firebase buffers writes while offline and replays them).
  document.querySelector('.banner')?.remove();
  const banner = document.createElement('div');
  banner.className = 'banner';
  banner.textContent = 'Reconnecting…';
  banner.style.display = 'none';
  document.body.appendChild(banner);
  ctx.unsubs.push(store.onConnectionChange(ok => banner.style.display = ok ? 'none' : 'block'));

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

  if (!meta.setupDone && meta.owner === ctx.uid) {
    // Freshly created campaign, opened by its owner: walk the guided setup
    // as DM (upload → calibrate → fog → share link). Anyone else who opens
    // the link early gets the normal role popup like always.
    ctx.role = { kind: 'dm' };
    startUi(root, ctx.role);
    runSetup(ctx.rail);
    ctx.tour = startTour(ctx.rail, true);
  } else {
    pickRole(root, { mayJoin: true });
  }
}

// Leaving the board (lobby, sign-out): drop every subscription, tool and
// floating element, so nothing keeps running or writing into ctx.
export function closeCampaign() {
  ctx.unsubs?.forEach(u => u());
  ctx.unsubs = [];
  kickUnsub = null;
  ctx.rail?.closeExclusive?.();
  toolCleanups.forEach(f => f());
  toolCleanups = [];
  ctx.rail?.dispose();
  document.querySelectorAll('.tooltip, .banner, .claim-banner, .ctx-menu')
    .forEach(el => el.remove());
  Object.assign(ctx, { cid: null, role: null, meta: null, rail: null, tabBar: null, characters: {}, board: null,
    spread: null, chooseView: null, setView: null, fogSession: null, onDragUpdate: null, refreshRolePopup: null, openBoard: null, tokenBoard: null, revealPanel: null, pins: null, spellPanel: null, wallTool: null, inDark: null });
}

// Campaigns made before accounts have no owner: any signed-in user may
// claim them and become their Dungeon Master.
function renderClaimBanner() {
  document.querySelector('.claim-banner')?.remove();
  if (!ctx.meta || ctx.meta.owner) return;
  const b = document.createElement('div');
  b.className = 'claim-banner';
  b.innerHTML = 'This campaign was made before accounts and has no Dungeon Master yet. <button>Claim as Dungeon Master</button>';
  b.querySelector('button').onclick = async e => {
    e.target.disabled = true;
    try {
      await claimCampaign(ctx.cid, ctx.meta.name);
      toast('You are now the Dungeon Master of this campaign.');
      if (ctx.role) switchRole(document.getElementById('app')); // offer the DM role
    } catch (err) {
      toast(err.message);
      e.target.disabled = false;
    }
  };
  document.body.appendChild(b);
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

// Tells the DM of characters that just came out of a portal into the dark, not of
// those moved on from one dark place to another.
function tellOfArrivals(before, now) {
  for (const [id, ch] of Object.entries(now)) {
    if (!before[id] || !cameInDark(ch, ch.room) || cameInDark(before[id], before[id].room)) continue;
    const unlocked = ctx.rooms.find(r => r.id === ch.room)?.unlocked;
    toast(`${ch.name} went through a portal to ${roomName(ch.room)} and can't see anything. ${unlocked ? 'Reveal their square' : 'Unlock the room and reveal their square'} to show it.`, 9000);
  }
}

// What this role may look at: the DM the whole map, a player only the part of
// it that is revealed. Panning and zooming stop there, so the view never gives
// away how big the map is. With nothing revealed the window stays empty.
function refreshArea(options) {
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
function refreshSpells() {
  ctx.layers?.spells?.render();
  ctx.spellPanel?.refresh();
}

// Light has reached more squares: what stands or burns on them shows.
function refreshRevealed() {
  ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
  ctx.layers.atmosphere.refresh();
  refreshSpells();
  ctx.battlePanel?.render();
  ctx.tokenBoard?.refresh();
}

// Fog wash (DM 50% vs the page's colour for players) and monster culling render from ctx.role,
// so every role change must repaint them or the previous role's view lingers.
function refreshRoleViews() {
  ctx.followedRoom = undefined; // a new role starts on its own character's room
  resetMoves(); // undo only ever covers this role's own moves
  ctx.revealed = ctx.spread?.finish() || ctx.revealed; // no light still spreading for the last role
  ctx.chooseView?.(); // players never keep a locked room the DM was viewing
  ctx.layers?.fog?.draw();
  refreshArea();
  ctx.layers?.walls?.render(); // DM-only
  ctx.layers?.portals?.render(); // too
  ctx.pins?.refresh(); // too
  ctx.layers?.atmosphere?.refresh(); // lighter for the DM
  refreshSpells();
  ctx.layers?.tokens?.renderMonsters(ctx.monsterData || {}, ctx.monsterLib);
  ctx.layers?.tokens?.renderCharacters(ctx.characters);
}

function pickRole(root, options) {
  ctx.role = null;
  ctx.rail?.closePopover(); // the last role's open panel must not show behind the popup
  refreshRoleViews(); // the popup's backdrop is always the player view
  showRolePopup(root, ctx.cid, role => {
    ctx.role = role;
    refreshRoleViews();
    if (role.kind === 'char') watchKick(root, role.charId);
    startUi(root, role);
    ctx.tour = startTour(ctx.rail, Boolean(role.joined));
  }, options);
}

// The tutorial, by itself for a newcomer: whoever sets up a map or has just joined.
function startTour(rail, first) {
  const tour = createTour(rail, { first });
  toolCleanups.push(() => { tour.dispose(); if (ctx.tour === tour) ctx.tour = null; });
  return tour;
}

let kickUnsub = null;
let toolCleanups = [];
// A player whose character is deleted or hidden goes back to the role popup.
function watchKick(root, charId) {
  kickUnsub?.(); // never two kick watchers
  const unsub = store.sub(`campaigns/${ctx.cid}/characters/${charId}`, ch => {
    if (ctx.role?.kind !== 'char' || ctx.role.charId !== charId) { unsub(); return; }
    if (kickReason(ch)) {
      unsub();
      // If the whole campaign is gone (DM deleted it), go home — a role popup
      // on a dead campaign only offers zombie slots.
      const { cid } = ctx, reason = kickReason(ch);
      Promise.all([store.readOnce(`campaigns/${cid}/meta`), store.readOnce(`characters/${charId}/name`)]).then(([meta, name]) => {
        if (ctx.cid !== cid) return; // left meanwhile
        if (!meta) { location.hash = ''; return; }
        pickRole(root, { note: `${name || 'Your character'} was ${reason === 'hidden' ? 'hidden by the Dungeon Master' : 'removed from this campaign'}.` });
      });
    }
  });
  kickUnsub = unsub;
  ctx.unsubs?.push(unsub);
}

// Roles are free selection — switching is purely local, nothing to release.
export function switchRole(root) {
  if (!ctx.role) return; // popup already open
  ctx.role = null;
  pickRole(root, { auto: false });
}

function startUi(root, role) {
  ctx.rail?.closeExclusive?.(); // calibration must not outlive the rail that owns it
  const rail = createRail(role);
  ctx.rail = rail;
  // Tear down the previous role's tool handlers/listeners — the stale-rail
  // guards make leftovers inert, but they'd still accumulate per re-pick.
  toolCleanups.forEach(f => f());
  toolCleanups = [];
  ctx.tabBar = createTabBar(rail);
  ctx.tabBar.render();
  if (role.kind === 'dm') ensureRoomIndex(ctx.cid).catch(err => toast(err.message));
  toolCleanups.push(bindMoveHere(document.querySelector('#viewport'), rail));
  const attackTool = createAttackTool(rail);
  ctx.startAttack = attackTool.start; // token board and monster menu
  toolCleanups.push(attackTool.dispose, () => { if (ctx.startAttack === attackTool.start) ctx.startAttack = null; });
  rail.onToolChange(attackTool.cancel); // picking a tool stops an aim
  const viewport = document.querySelector('#viewport');
  const isDm = role.kind === 'dm';
  // Everything with a key: also what the ? list shows, in this order.
  const keys = [];
  const key = (k, label, run) => { keys.push({ key: k, label, run }); return k; };

  // ---- left: tools ----
  const tool = (name, icon, k, title, text, handler, showOptions) => {
    rail.toolButton(name, icon, { name: title, text, keys: k && key(k, title, () => { if (rail.getTool() !== name) rail.chooseTool(name); }) });
    if (handler) toolCleanups.push(ctx.world.registerHandler(handler));
    if (showOptions) rail.onToolChange(t => { if (t === name) showOptions(); });
  };
  tool(null, '✋', 'V', 'Move', isDm ? 'Drag an NPC to move it. Click any token to open its board. Drag the map to look around, scroll to zoom.'
    : 'Drag your character to move it. Click any token to open its board. Drag the map to look around, scroll to zoom.');
  if (isDm) {
    const fogTool = createFogTool(rail, viewport);
    toolCleanups.push(fogTool.dispose);
    rail.onToolChange(t => { if (t !== 'fog') fogTool.drop(); });
    tool('fog', '☁', 'F', 'Fog of war', 'Press or drag to hide squares; hold Ctrl (⌘) to reveal them. Players see nothing change until you press Finished. '
      + 'Scroll, swipe with two fingers, or press [ and ] to change the brush size. Pinch or Ctrl+scroll zooms; hold Space and drag to look around.',
    fogTool.pointerHandler, fogTool.start);
    const tintTool = createTintTool(rail, viewport);
    toolCleanups.push(tintTool.dispose);
    rail.onToolChange(t => { if (t !== 'tint') tintTool.drop(); });
    tool('tint', '🎨', 'T', 'Tint squares', 'Press or drag to colour squares: water, grass, stone. The map stays visible through it. Hold Ctrl (⌘) to rub out. '
      + 'Players see it when you press Finished. The brush sizes as for fog.',
    tintTool.pointerHandler, tintTool.start);
    const wallTool = createWallTool(rail, viewport);
    ctx.wallTool = wallTool;
    toolCleanups.push(() => { wallTool.dispose(); if (ctx.wallTool === wallTool) ctx.wallTool = null; });
    rail.onToolChange(t => { if (t !== 'wall') wallTool.putAway(); });
    tool('wall', '🧱', 'W', 'Walls', 'Click a side of a square to put up a wall, and again to take it down, like a door. '
      + 'Hold and pull for a long wall: it starts with the side you pressed; from a wall that is there, the pull takes down everything along it, as holding Ctrl (⌘) does. Only you see walls; they stop tokens, attacks and torchlight. In the bar at the bottom: windows, which let light through, and portals, two walls that lead to each other.',
    wallTool.pointerHandler, wallTool.showOptions);
    const lineUp = () => rail.leave(() => calibrateRoom(rail, ctx.viewMapId).catch(err => toast(err.message)));
    rail.button('▦', { name: 'Calibrate grid', text: 'Line up the squares with your map again, after a change of mind or a wrong count. Fog, walls and tokens keep their place.', keys: key('G', 'Calibrate grid', lineUp) }, lineUp);
    const startTool = createStartTool(rail);
    ctx.startTool = startTool;
    toolCleanups.push(() => { startTool.dispose(); if (ctx.startTool === startTool) ctx.startTool = null; });
    rail.onToolChange(startTool.refresh);
    tool('start', '🚩', 'X', 'Start tile', 'Click the square where characters who join or come into this room appear. Those already here stay where they are.',
      startTool.pointerHandler, startTool.showOptions);
  }
  const measureTool = createMeasureTool(rail, viewport);
  tool('measure', '📏', null, 'Ruler', 'Press and drag on the map to measure a distance in feet. Everyone sees it while you drag.',
    measureTool.pointerHandler);
  let openMonsters = () => {};
  if (isDm) {
    rail.gap(); // on to what goes on the map
    const spells = createSpellPanel(rail);
    ctx.spellPanel = spells;
    toolCleanups.push(() => { if (ctx.spellPanel === spells) ctx.spellPanel = null; });
    rail.button('🕸', { name: 'Lingering spells', text: 'Put a web, a wall of fire or a cloud on the map. It stays until it ends, and everyone sees it.', keys: key('L', 'Lingering spells', spells.toggle) }, spells.toggle);
    const monsterTool = createMonsterTool(rail, () => ctx.monsterLib, attackTool.cancel);
    openMonsters = monsterTool.showPopover;
    toolCleanups.push(monsterTool.bindTokenMenus(viewport));
    const open = () => rail.togglePopover('monsters', () => monsterTool.showPopover());
    rail.button('👾', { name: 'NPCs', text: 'Add an NPC, place one on the map, or give it attacks.', keys: key('M', 'NPCs', open) }, open);
    const reveals = createRevealPanel(rail, viewport);
    ctx.revealPanel = reveals;
    toolCleanups.push(reveals.dispose, ctx.world.registerHandler(reveals.pointerHandler));
    rail.button('🚪', { name: 'Prepared reveals', text: 'Get a room and its ambush ready in advance, then reveal it all with one click.', keys: key('E', 'Prepared reveals', reveals.toggle) }, reveals.toggle);
    const pins = createPinPanel(rail, viewport, attackTool.cancel);
    ctx.pins = pins;
    toolCleanups.push(ctx.world.registerHandler(pins.pointerHandler), () => { pins.dispose(); if (ctx.pins === pins) ctx.pins = null; });
    rail.button('📌', { name: 'Private pins', text: 'Your own notes on the map: traps, loot, what an NPC knows. Players never see them.', keys: key('N', 'Private pins', pins.toggle) }, pins.toggle);
  }

  const handoutView = createHandoutView(rail);
  toolCleanups.push(handoutView.dispose);
  if (isDm) {
    rail.gap(); // on to what sets the scene
    const handouts = createHandoutPanel(rail, handoutView).toggle;
    rail.button('📜', { name: 'Handouts', text: "Put a letter, a portrait or a title card on every player's screen.", keys: key('H', 'Handouts', handouts) }, handouts);
    const mood = createAtmospherePanel(rail).toggle;
    rail.button('🌙', { name: 'Atmosphere', text: 'Light, weather, ambience and music for the room on screen.', keys: key('A', 'Atmosphere', mood) }, mood);
    const sounds = createSoundPanel(rail).toggle;
    rail.button('📯', { name: 'Table sounds', text: 'Treasure found, a monster roars: play a sound for everyone.', keys: key('D', 'Table sounds', sounds) }, sounds);
  }

  const openBoard = who => toggleBoard(rail, who, openMonsters);
  ctx.openBoard = openBoard; // a click on a token
  toolCleanups.push(() => { if (ctx.openBoard === openBoard) ctx.openBoard = null; });

  // ---- top right: battle, panels, leaving ----
  const top = (label, hint, run) => rail.button(label, hint, run, 'top');
  let battleButton = null;
  if (isDm) {
    const toggleBattle = () => {
      if (ctx.battle) askEndBattle().catch(err => toast(err.message));
      else if (!ctx.viewMapId || !ctx.grid) toast('Open a room with a map first.');
      else startBattle().catch(err => toast(err.message));
    };
    // A battle is no tool: only painting has to be done first.
    const battle = () => (ctx.fogSession ? rail.leave(toggleBattle) : toggleBattle());
    battleButton = top('', { name: 'Battle', text: 'Start a battle in the room on screen, or end the one going on.',
      keys: key('B', 'Start or end a battle', battle) }, battle);
    battleButton.id = 'battleBtn';
    const settings = () => rail.togglePopover('settings', () => showDmPanel(rail));
    top('⚙', { name: 'Settings', text: 'Invite link, characters, deleting the campaign.', keys: key('S', 'Settings', settings) }, settings);
  } else {
    const mine = () => ctx.openBoard({ kind: 'char', id: role.charId });
    top('🧝', { name: 'My character', text: 'Your health, attacks and other actions, and changing your character.', keys: key('C', 'My character', mine) }, mine);
  }
  top(isMuted() ? '🔇' : '🔊', { name: 'Sound', text: 'Sound on or off, for you only.' }, b => {
    setMuted(!isMuted());
    b.textContent = isMuted() ? '🔇' : '🔊';
  });
  if (!isDm) {
    top('🎵', { name: 'Music and ambience', text: "How loud the room's music and ambience are, for you only." },
      () => rail.togglePopover('ambience', () => showAmbienceVolume(rail)));
  }
  const pingTool = createPingTool(rail, viewport);
  toolCleanups.push(pingTool.dispose);
  key('P', 'Ping where the mouse is', pingTool.pingAtMouse);
  const shortcuts = () => rail.togglePopover('shortcuts', () => rail.showPopover(p => {
    p.innerHTML = shortcutsHtml(keys, [
      ...(isDm ? [['[ ]', 'Brush smaller or bigger'], ['Ctrl/⌘', 'Reveal fog, erase walls or rub out a tint (hold)'], ['Ctrl/⌘ Z', 'While painting: undo the last stroke']] : []),
      ['Q W E…', isDm ? "Fire an NPC's action towards the mouse while its board is open; hold the key to aim first. The key is on the action's card, and goes before a tool's" : "Fire one of your actions towards the mouse; hold the key to aim first. Its key is on its card"],
      ['Click', 'A token: open its board'], ['Ctrl/⌘ Z', isDm ? 'Undo your last move, kill, fog change, tint, reveal or deleted pin' : 'Undo your last move'], ['Arrows', 'Move the map'], ['Space', 'Drag the map with any tool (hold)'],
      ['Esc', 'Put the tool away, close the panel'],
    ]) + '<button class="primary" id="tourStart">Show me the tutorial</button>';
    p.querySelector('#tourStart').onclick = () => { rail.closePopover('right'); ctx.tour?.start(); };
  }, { side: 'right', name: 'shortcuts' }));
  top('?', { name: 'Shortcuts', text: 'Every keyboard shortcut.', keys: key('?', 'This list', shortcuts) }, shortcuts);
  top('⏏', { name: ctx.meta?.owner === ctx.uid ? 'Switch role' : 'Switch character', text: 'Play as another of your own characters.' }, () => rail.leave(() => switchRole(root)));
  top('⌂', { name: 'Lobby', text: 'Back to your characters and campaigns.' }, () => rail.leave(() => { location.hash = '#/'; }));
  toolCleanups.push(bindHotkeys(rail, viewport, keys, (k, before) => pressAction(k, attackTool.hold, before)));

  const battlePanel = createBattlePanel({
    onRender: () => {
      if (!battleButton) return;
      battleButton.textContent = ctx.battle ? '⚔ End battle' : '⚔ Start battle';
      battleButton.setAttribute('aria-label', ctx.battle ? 'End battle' : 'Start battle');
      battleButton.classList.toggle('active', Boolean(ctx.battle));
    },
  });
  ctx.battlePanel = battlePanel;
  toolCleanups.push(() => { battlePanel.dispose(); if (ctx.battlePanel === battlePanel) ctx.battlePanel = null; });
  battlePanel.render();
  if (!isDm) {
    const healthReminder = createHealthReminder(role.charId);
    ctx.healthReminder = healthReminder;
    toolCleanups.push(() => { healthReminder.dispose(); if (ctx.healthReminder === healthReminder) ctx.healthReminder = null; });
  }
}

export function toast(msg, ms = 3500) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
