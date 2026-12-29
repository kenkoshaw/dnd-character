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
import { endedText } from './conditionOps.js';
import { endedSpellText } from './spellOps.js';
import { charKey } from './battle.js';
import { createSpreadPlay } from './spreadPlay.js';
import { cellOf, cellKey } from './geometry.js';
import { cameInDark } from './portals.js';
import { roomName } from './portalOps.js';
import { playSound } from './fx/sounds.js';
import { fallbackRoomId } from './rooms.js';
import { resetMoves } from './moves.js';
import { applyPush } from './pushOps.js';
import { applyDamage } from './damageOps.js';
import { createMemberWatcher } from './accounts.js';
import { claimCampaign } from './accountOps.js';
import { setLegacyCheck } from './paths.js';
import { soundToPlay } from './dmSounds.js';
import { followRooms, refreshArea, refreshSpells } from './roomView.js';
import { startUi, closeUi, startTour } from './ui/boardUi.js';

// Shared per-campaign context, extended by later tasks.
export const ctx = {
  cid: null, role: null, // {kind:'dm'} | {kind:'char', charId}
  uid: null, meta: null, // signed-in user; campaigns/<cid>/meta (DM = meta.owner)
  grid: null, revealed: new Set(), tints: {}, walls: new Set(), windows: new Set(), darkWalls: new Set(), portals: new Map(), viewMapId: null, mapSize: { w: 0, h: 0 },
  characters: {},
  rooms: [], roomIndex: null, legacyActiveId: null, // see roomView.js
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

  followRooms(viewport, cid, redrawRulers);

  if (!meta.setupDone && meta.owner === ctx.uid) {
    // Freshly created campaign, opened by its owner: walk the guided setup
    // as DM (upload → calibrate → fog → share link). Anyone else who opens
    // the link early gets the normal role popup like always.
    ctx.role = { kind: 'dm' };
    startUi(root, ctx.role);
    runSetup(ctx.rail);
    startTour(true);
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
  closeUi();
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

// Tells the DM of characters that just came out of a portal into the dark, not of
// those moved on from one dark place to another.
function tellOfArrivals(before, now) {
  for (const [id, ch] of Object.entries(now)) {
    if (!before[id] || !cameInDark(ch, ch.room) || cameInDark(before[id], before[id].room)) continue;
    const unlocked = ctx.rooms.find(r => r.id === ch.room)?.unlocked;
    toast(`${ch.name} went through a portal to ${roomName(ch.room)} and can't see anything. ${unlocked ? 'Reveal their square' : 'Unlock the room and reveal their square'} to show it.`, 9000);
  }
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
    startTour(Boolean(role.joined));
  }, options);
}

let kickUnsub = null;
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

export function toast(msg, ms = 3500) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
