// Everything round the map for the role someone plays: the buttons on the rail and
// at the top with their keys, and the tools and panels behind them. startUi builds
// it again when the role changes.
import { createRail } from './rail.js';
import { createTour } from './tour.js';
import { showDmPanel } from './dmPanel.js';
import { createBattlePanel } from './battlePanel.js';
import { createHealthReminder } from './healthReminder.js';
import { createHandoutView } from './handoutView.js';
import { createHandoutPanel } from './handoutPanel.js';
import { createAtmospherePanel, showAmbienceVolume } from './atmospherePanel.js';
import { createSpellPanel } from './spellPanel.js';
import { startBattle, askEndBattle } from '../battleOps.js';
import { createRevealPanel } from './revealPanel.js';
import { createPinPanel } from './pinPanel.js';
import { createFogTool } from '../tools/fogTool.js';
import { createTintTool } from '../tools/tintTool.js';
import { calibrateRoom } from '../tools/calibrate.js';
import { createStartTool } from '../tools/startTool.js';
import { createWallTool } from '../tools/wallTool.js';
import { createPingTool } from '../tools/pingTool.js';
import { createMonsterTool } from '../tools/monsterTool.js';
import { createAttackTool } from '../tools/attackTool.js';
import { createMeasureTool } from '../tools/measureTool.js';
import { isMuted, setMuted } from '../fx/sounds.js';
import { createTabBar } from './tabBar.js';
import { ensureRoomIndex } from '../roomOps.js';
import { bindMoveHere } from './moveHere.js';
import { bindHotkeys, shortcutsHtml } from './hotkeys.js';
import { toggleBoard, pressAction } from './tokenBoard.js';
import { createSoundPanel } from './soundPanel.js';
import { ctx, toast, switchRole } from '../campaign.js';

let toolCleanups = []; // what to stop when the role changes or the board closes

// Puts something on ctx for the rest of the app until then. end(): stops it.
function share(name, thing, end) {
  ctx[name] = thing;
  toolCleanups.push(() => { end?.(); if (ctx[name] === thing) ctx[name] = null; });
}

export function startUi(root, role) {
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
  share('startAttack', attackTool.start, attackTool.dispose); // token board and monster menu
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
    share('wallTool', wallTool, wallTool.dispose);
    rail.onToolChange(t => { if (t !== 'wall') wallTool.putAway(); });
    tool('wall', '🧱', 'W', 'Walls', 'Click a side of a square to put up a wall, and again to take it down, like a door. '
      + 'Hold and pull for a long wall: it starts with the side you pressed; from a wall that is there, the pull takes down everything along it, as holding Ctrl (⌘) does. Only you see walls; they stop tokens, attacks and torchlight. In the bar at the bottom: windows, which let light through, and portals, two walls that lead to each other.',
    wallTool.pointerHandler, wallTool.showOptions);
    const lineUp = () => rail.leave(() => calibrateRoom(rail, ctx.viewMapId).catch(err => toast(err.message)));
    rail.button('▦', { name: 'Calibrate grid', text: 'Line up the squares with your map again, after a change of mind or a wrong count. Fog, walls and tokens keep their place.', keys: key('G', 'Calibrate grid', lineUp) }, lineUp);
    const startTool = createStartTool(rail);
    share('startTool', startTool, startTool.dispose);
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
    share('spellPanel', spells);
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
    share('pins', pins, pins.dispose);
    toolCleanups.push(ctx.world.registerHandler(pins.pointerHandler));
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
  share('openBoard', openBoard); // a click on a token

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
  share('battlePanel', battlePanel, battlePanel.dispose);
  battlePanel.render();
  if (!isDm) {
    const healthReminder = createHealthReminder(role.charId);
    share('healthReminder', healthReminder, healthReminder.dispose);
  }
}

// Leaving the board: every tool, panel and button goes.
export function closeUi() {
  ctx.rail?.closeExclusive?.();
  toolCleanups.forEach(f => f());
  toolCleanups = [];
  ctx.rail?.dispose();
}

// The tutorial, by itself for a newcomer: whoever sets up a map or has just joined.
export function startTour(first) {
  const tour = createTour(ctx.rail, { first });
  share('tour', tour, tour.dispose);
}
