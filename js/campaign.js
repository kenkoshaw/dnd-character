import * as store from './store.js';
import { sessionId, kickReason } from './session.js';
import { showRolePopup } from './ui/rolePopup.js';
import { runSetup } from './ui/setupWizard.js';
import { createWorld } from './world.js';
import { createMapLayer } from './render/mapLayer.js';
import { createGridLayer } from './render/gridLayer.js';
import { createTokenLayer } from './render/tokenLayer.js';
import { createFogLayer } from './render/fogLayer.js';
import { createOverlayLayer } from './render/overlayLayer.js';
import { createWallLayer } from './render/wallLayer.js';
import { createFxLayer } from './render/fxLayer.js';
import { createPingLayer } from './render/pingLayer.js';
import { createRail } from './ui/rail.js';
import { showDmPanel } from './ui/dmPanel.js';
import { createBattlePanel } from './ui/battlePanel.js';
import { startBattle, askEndBattle } from './battleOps.js';
import { charKey } from './battle.js';
import { showCharacterPanel } from './ui/characterPanel.js';
import { createFogTool } from './tools/fogTool.js';
import { createWallTool } from './tools/wallTool.js';
import { createPingTool } from './tools/pingTool.js';
import { createMonsterTool } from './tools/monsterTool.js';
import { createAttackTool } from './tools/attackTool.js';
import { createMeasureTool } from './tools/measureTool.js';
import { isMuted, setMuted } from './fx/sounds.js';
import { roomList, visibleRoomIds, roomOf, fallbackRoomId, pickView } from './rooms.js';
import { createTabBar } from './ui/tabBar.js';
import { ensureRoomIndex } from './roomOps.js';
import { bindMoveHere } from './ui/moveHere.js';
import { bindUndoKey, resetMoves } from './moves.js';
import { createMemberWatcher, roleChoices } from './accounts.js';
import { claimCampaign } from './accountOps.js';
import { setLegacyCheck } from './paths.js';

// Shared per-campaign context, extended by later tasks.
export const ctx = {
  cid: null, role: null, // {kind:'dm'} | {kind:'char', charId}
  uid: null, meta: null, // signed-in user; campaigns/<cid>/meta (DM = meta.owner)
  grid: null, revealed: new Set(), walls: new Set(), viewMapId: null, mapSize: { w: 0, h: 0 },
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

  ctx.world = createWorld(viewport, () => ctx.mapSize);
  ctx.layers = {
    map: createMapLayer(ctx.world.el),
    grid: createGridLayer(ctx.world.el),
    // later tasks append: monsters, fog, characters, overlay (this order)
  };
  ctx.layers.tokens = createTokenLayer(ctx.world.el);
  ctx.layers.fog = createFogLayer(ctx.world.el, ctx.layers.tokens.charsEl);
  ctx.layers.walls = createWallLayer(ctx.world.el, ctx.layers.tokens.charsEl);
  ctx.layers.overlay = createOverlayLayer(ctx.world.el);
  ctx.layers.fx = createFxLayer(ctx.world.el);
  ctx.layers.pings = createPingLayer(ctx.world.el);
  ctx.world.registerHandler(e => ctx.layers.tokens.dragHandler(e));
  // Board records merged with each member's character doc (accounts.js).
  // ctx.board: the raw board records (null until loaded) — who is a member.
  ctx.characters = {};
  ctx.board = null;
  ctx.unsubs.push(createMemberWatcher(store.sub, cid, (chars, board) => {
    ctx.characters = chars;
    ctx.board = board;
    ctx.chooseView?.(); // follow my character into another room
    ctx.layers.tokens.renderCharacters(ctx.characters);
    ctx.refreshRolePopup?.();
    ctx.battlePanel?.render();
  }));
  ctx.unsubs.push(store.sub(`campaigns/${cid}/meta`, m => {
    if (!m) { toast('This campaign was deleted.'); location.hash = '#/'; return; }
    ctx.meta = m;
    renderClaimBanner();
    ctx.refreshRolePopup?.();
  }));

  // Attack effects and pings: every browser plays each one sent after it joined.
  ctx.unsubs.push(store.subAdded(`campaigns/${cid}/fx`, (id, ev) =>
    ev?.kind === 'ping' ? ctx.layers.pings.show(ev) : ctx.layers.fx.play(ev)));

  // Drag rulers: my own in-flight drag (via the tokenLayer hook) merged with
  // other sessions' streamed drags; each viewer's ruler toggle gates rendering.
  let remoteDrags = {};
  let myDrag = null;
  const redrawRulers = () => {
    const rulers = Object.entries(remoteDrags)
      .filter(([sid, d]) => sid !== sessionId && (!d.mapId || d.mapId === ctx.viewMapId))
      .map(([, d]) => ({
        startX: d.startX, startY: d.startY, x: d.x, y: d.y,
        speed: d.charId ? ctx.characters?.[d.charId]?.speed ?? null : null,
        measure: Boolean(d.measure),
      }));
    if (myDrag?.active) rulers.push({
      startX: myDrag.start.x, startY: myDrag.start.y,
      x: myDrag.current.x, y: myDrag.current.y, speed: myDrag.speed ?? null,
      measure: Boolean(myDrag.measure),
      own: true, // own drag ruler always shows, whatever the 📏 toggle says
    });
    ctx.layers.overlay.drawRulers(rulers);
  };
  ctx.unsubs.push(store.sub(`campaigns/${cid}/drags`, v => { remoteDrags = v || {}; redrawRulers(); }));
  ctx.onDragUpdate = d => { myDrag = d; redrawRulers(); };

  ctx.monsterLib = {}; ctx.monsterData = {};
  ctx.unsubs.push(store.sub(`campaigns/${cid}/monsterLibrary`, v => {
    ctx.monsterLib = v || {};
    ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
  }));

  // Battle mode (battle.js). A new turn clears a player's undo history
  // (Ctrl+Z only ever takes back this turn's moves) and re-marks whose turn it is.
  ctx.battle = null;
  ctx.unsubs.push(store.sub(`campaigns/${cid}/battle`, b => {
    const before = ctx.battle?.turn?.n ?? null;
    ctx.battle = b;
    ctx.battlePanel?.render();
    const now = b?.turn?.n ?? null;
    if (now === before) return;
    if (ctx.role?.kind === 'char') resetMoves();
    ctx.layers.tokens.renderCharacters(ctx.characters);
    ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
    if (now !== null && ctx.role?.kind === 'char' && b.turn.key === charKey(ctx.role.charId)) toast('Your turn!');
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
  ctx.world.el.style.visibility = 'hidden'; // until a room is chosen
  let unsubMap = null;
  ctx.unsubs.push(() => unsubMap?.());
  function chooseView() {
    ctx.rooms = roomList(ctx.roomIndex, ctx.legacyActiveId);
    const isDm = ctx.role?.kind === 'dm';
    const me = ctx.role?.kind === 'char' ? ctx.characters[ctx.role.charId] : null;
    const charRoom = me ? roomOf(me, fallbackRoom()) : null;
    const next = pickView({
      isDm, visibleIds: visibleRoomIds(ctx.rooms, isDm), current: ctx.viewMapId,
      charRoom, prevCharRoom: ctx.followedRoom, lastViewed: localStorage.getItem(`vtt_view_${cid}`),
    });
    ctx.followedRoom = charRoom;
    if (next !== ctx.viewMapId) setView(next);
    else ctx.tabBar?.render(); // names, locks or my token's dot may have changed
  }
  ctx.chooseView = chooseView;
  ctx.setView = setView;
  ctx.unsubs.push(store.sub(`campaigns/${cid}/rooms`, v => { ctx.roomIndex = v; chooseView(); }));
  ctx.unsubs.push(store.sub(`campaigns/${cid}/activeMapId`, v => { ctx.legacyActiveId = v; chooseView(); }));
  ctx.unsubs.push(bindUndoKey());

  function setView(mapId) {
    ctx.viewMapId = mapId;
    if (mapId && ctx.role?.kind === 'dm') localStorage.setItem(`vtt_view_${cid}`, mapId);
    unsubMap?.();
    unsubMap = null;
    ctx.grid = null; // no snapping/rendering against the old map's grid while the new map loads
    ctx.walls = new Set();
    ctx.layers.walls.render();
    ctx.world.el.style.visibility = mapId ? '' : 'hidden'; // no open room: show nothing
    redrawRulers(); // rulers belong to one room
    ctx.layers.pings.clear();
    ctx.tabBar?.render();
    if (!mapId) { ctx.layers.map.clear(); return; }
    unsubMap = store.sub(`campaigns/${cid}/maps/${mapId}`, map => {
      if (!map?.image) return;
      ctx.grid = map.grid;
      ctx.mapSize = { w: map.image.w, h: map.image.h };
      ctx.startTile = map.startTile || null;
      ctx.revealed = new Set(Object.keys(map.fog || {}));
      ctx.layers.fog.draw(ctx.revealed, ctx.fogPreview || null);
      ctx.walls = new Set(Object.keys(map.walls || {}));
      ctx.layers.walls.render(); // skips itself unless walls, room, grid or role changed
      ctx.monsterData = map.monsters || {};
      ctx.layers.tokens.renderMonsters(ctx.monsterData, ctx.monsterLib);
      ctx.layers.map.setImage(map.image);
      if (ctx.fittedMap !== mapId) { // fit + center once per map switch
        ctx.fittedMap = mapId;
        ctx.world.fitTo(map.image.w, map.image.h);
      }
      ctx.layers.grid.draw(map.grid, map.image.w, map.image.h);
      ctx.layers.tokens.renderCharacters(ctx.characters);
      ctx.battlePanel?.render(); // the line-up and hidden names depend on this room's monsters and fog
    });
  }

  if (!meta.setupDone && meta.owner === ctx.uid) {
    // Freshly created campaign, opened by its owner: walk the guided setup
    // as DM (upload → calibrate → fog → share link). Anyone else who opens
    // the link early gets the normal role popup like always.
    ctx.role = { kind: 'dm' };
    startUi(root, ctx.role);
    runSetup(ctx.rail);
  } else {
    pickRole(root);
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
  document.querySelectorAll('#rail, .popover, .tooltip, .banner, .claim-banner, .ctx-menu')
    .forEach(el => el.remove());
  Object.assign(ctx, { cid: null, role: null, meta: null, rail: null, tabBar: null, characters: {}, board: null,
    chooseView: null, setView: null, onDragUpdate: null, refreshRolePopup: null });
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

// Fog wash (DM 50% vs player black) and monster culling render from ctx.role,
// so every role change must repaint them or the previous role's view lingers.
function refreshRoleViews() {
  ctx.followedRoom = undefined; // a new role starts on its own character's room
  resetMoves(); // undo only ever covers this role's own moves
  ctx.chooseView?.(); // players never keep a locked room the DM was viewing
  ctx.layers?.fog?.draw(ctx.revealed, ctx.fogPreview || null);
  ctx.layers?.walls?.render(); // DM-only
  ctx.layers?.tokens?.renderMonsters(ctx.monsterData || {}, ctx.monsterLib);
  ctx.layers?.tokens?.renderCharacters(ctx.characters);
}

function pickRole(root) {
  ctx.role = null;
  ctx.rail?.closePopover(); // the last role's open panel must not show behind the popup
  refreshRoleViews(); // the popup's backdrop is always the player view
  showRolePopup(root, ctx.cid, role => {
    ctx.role = role;
    refreshRoleViews();
    if (role.kind === 'char') watchKick(root, role.charId);
    startUi(root, role);
  });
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
      store.readOnce(`campaigns/${ctx.cid}/meta`).then(meta => {
        if (!meta) { location.hash = ''; return; }
        toast('Your character is gone — pick a role.');
        pickRole(root);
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
  pickRole(root);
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
  ctx.startAttack = attackTool.start; // character card, ⚔ button and monster menu
  toolCleanups.push(attackTool.dispose, () => { if (ctx.startAttack === attackTool.start) ctx.startAttack = null; });
  const battlePanel = createBattlePanel();
  ctx.battlePanel = battlePanel;
  toolCleanups.push(() => { battlePanel.dispose(); if (ctx.battlePanel === battlePanel) ctx.battlePanel = null; });
  battlePanel.render();
  if (role.kind === 'dm') {
    rail.button('☁', 'Fog of war', b => rail.setTool('fog', b)).dataset.tool = 'fog';      // handler Task 12
    rail.button('🧱', 'Walls', b => rail.setTool('wall', b)).dataset.tool = 'wall';
    const monsterTool = createMonsterTool(rail, () => ctx.monsterLib);
    toolCleanups.push(monsterTool.bindTokenMenus(document.querySelector('#viewport')));
    rail.button('👾', 'Monsters', () => monsterTool.showPopover());
    rail.button('⚙', 'Settings', () => showDmPanel(rail));
    rail.button('⚔', 'Battle: start (or end) a battle in this room', () => {
      if (ctx.battle) askEndBattle().catch(err => toast(err.message));
      else if (!ctx.viewMapId || !ctx.grid) toast('Open a room with a map first.');
      else startBattle().catch(err => toast(err.message));
    });
    const fogTool = createFogTool(rail, document.querySelector('#viewport'));
    toolCleanups.push(ctx.world.registerHandler(e => fogTool.pointerHandler(e)));
    toolCleanups.push(fogTool.dispose);
    rail.onToolChange(t => { if (t === 'fog') fogTool.showPopover(); else fogTool.hidePreview(); });
    const wallTool = createWallTool(rail, document.querySelector('#viewport'));
    toolCleanups.push(ctx.world.registerHandler(e => wallTool.pointerHandler(e)));
    toolCleanups.push(wallTool.dispose);
    rail.onToolChange(t => { if (t === 'wall') wallTool.showPopover(); else ctx.layers.walls.hidePreview(); });
  }
  if (role.kind === 'char')
    rail.button('🧝', 'Edit character', () => showCharacterPanel(rail, role.charId));
  if (role.kind === 'char') rail.button('⚔', 'Attack', () => attackTool.showPopover());
  const pingTool = createPingTool(rail, document.querySelector('#viewport'));
  toolCleanups.push(ctx.world.registerHandler(e => pingTool.pointerHandler(e)), pingTool.dispose);
  rail.button('📍', 'Ping: then click the map (or just press and hold on the map)', b => rail.setTool('ping', b))
    .dataset.tool = 'ping';
  rail.onToolChange(t => document.querySelector('#viewport').classList.toggle('pinging', t === 'ping'));
  const rulerBtn = rail.button('📏', 'Ruler on/off', b => {             // used from Task 13
    const on = localStorage.getItem('vtt_ruler') !== 'off';
    localStorage.setItem('vtt_ruler', on ? 'off' : 'on');
    b.classList.toggle('active', !on);
    ctx.layers.overlay?.drawRulers([]); // clear immediately; next event redraws if on
  });
  rulerBtn.classList.toggle('active', localStorage.getItem('vtt_ruler') !== 'off');
  const measureTool = createMeasureTool(rail, document.querySelector('#viewport'));
  toolCleanups.push(ctx.world.registerHandler(e => measureTool.pointerHandler(e)), measureTool.dispose);
  rail.button('📐', 'Measure: press and drag on the map', b => rail.setTool('measure', b)).dataset.tool = 'measure';
  rail.onToolChange(t => document.querySelector('#viewport').classList.toggle('measuring', t === 'measure'));
  rail.button(isMuted() ? '🔇' : '🔊', 'Sound on/off', b => {
    setMuted(!isMuted());
    b.textContent = isMuted() ? '🔇' : '🔊';
  });
  const isOwner = ctx.meta?.owner === ctx.uid;
  if (isOwner || roleChoices({ uid: ctx.uid, isOwner, characters: ctx.characters }).roles.length > 1)
    rail.button('⏏', 'Switch role', () => switchRole(root));
  rail.button('⌂', 'Lobby', () => { location.hash = '#/'; });
}

export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
