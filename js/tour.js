// The tutorial's steps, for the Dungeon Master and for a player, and which one
// comes next (pure logic; the pop-ups are js/ui/tour.js).
//
// A step:
//   id, chapter, title, text   what the pop-up says (text is our own HTML)
//   target   a selector, or several: the first one on screen is pointed at. {me}: the player's character
//   views    in place of target and text while something is on screen: [{ if, target, text, example }], first match
//   until(s) it is done; the tutorial goes on by itself. Without it, the step waits for Next
//   next     has a Next button as well as until
//   must     the setup can't go on without it: no Skip step
//   when(s)  only then is it shown
//   lost     the step to take again when nothing it points at is on screen (its panel was closed)
//   corner   the pop-up keeps to the corner, off the map
//   gap      room to leave beside the target's panel, px
//   example  { file, into, label }: a button that fills a file field with a picture of ours
//   choice   the label of Next, and a Finish button beside it
// s, the state (js/ui/tour.js): has(selector), setup (map setup is going on), painting (fog), clear (squares
//   without fog in it), kinds, attacks, npcs (how many), at (where the player's token is, or null), battle, did.attack,
//   did.ping (how often), and since: the same as the step began.

const has = sel => s => s.has(sel);
const more = key => s => s[key] > s.since[key];
const rail = name => `#rail [aria-label="${name}"]`;
const top = name => `#topbar [aria-label="${name}"]`;
const LINING = ['#calFinding', '#calKeep', '#calOk']; // the first steps of lining up the grid
const lining = s => LINING.some(s.has);
const AIMING = '#viewport.aiming'; // something is on the pointer: keep off the map
const POPUP_ROOM = 262; // the skill window opens beside the board

const EDIT_SKILL = {
  title: 'Change how it looks',
  text: 'Click <b>Edit</b>.',
  target: '.skill-pop [data-s=edit]', until: has('.skill-pop form'), lost: 'skill',
};
const PICK_EFFECT = {
  title: 'Pick an effect',
  text: 'Choose a group, then an effect. It plays as you look at it, and <b>Colour</b>, size and speed show below. Then click <b>Save</b>.',
  target: '.skill-pop form', until: s => !s.has('.skill-pop form'),
};

export const DM_STEPS = [
  { id: 'upload', must: true, chapter: 'Your map', title: 'Welcome! Start with a map',
    text: 'Choose a picture of your map, with square grid lines on it. No map at hand? Use ours.',
    target: '#suFile', views: [{ if: '#suContinue', target: '#suContinue', text: 'Your map is already here. Click to carry on with it.' }],
    example: { file: 'examples/map.png', into: '#suFile', label: 'Use the example map' },
    when: s => s.setup, until: s => s.has('.rect-stage') || lining(s) },
  { id: 'crop', chapter: 'Your map', title: 'Crop it',
    text: 'Drag across the part you want to play on. To use all of it, leave it as it is.',
    target: '.rect-stage', next: true, when: has('.rect-stage'), until: lining, lost: 'upload' },
  { id: 'room', must: true, chapter: 'Your map', title: 'Create the room',
    text: 'Each map is a room. Give it a name, then click <b>Create room</b>.',
    target: '#rcCreate', when: has('.rect-stage'), until: lining, lost: 'upload' },
  { id: 'found', must: true, chapter: 'Your map', title: 'Check the lines',
    text: 'It found the squares in your picture: the blue lines should lie on top of them. Red lines are walls it saw. All good? Click <b>Keep</b>. If not, click <b>Adjust</b>, or start from scratch.',
    target: '#calKeep', views: [{ if: '#calFinding', target: '#calFinding', text: 'One moment: it is looking for the squares in your picture.' }],
    when: s => s.has('#calFinding') || s.has('#calKeep'), until: s => !s.has('#calFinding') && !s.has('#calKeep') },
  { id: 'points', must: true, chapter: 'Your map', title: 'Line up the squares', corner: true,
    text: 'Now click <b>OK</b>.', target: '#calOk',
    views: [{ if: '#calOk:disabled', target: '#mapImg', text: 'Click a corner where two grid lines cross. Then click another one, far away and diagonally. Scroll to zoom in.' }],
    when: s => s.has('#calOk') || s.has('#calNx'), until: s => s.has('#calNx') || s.has('#tNext') },
  { id: 'count', must: true, chapter: 'Your map', title: 'Count the squares',
    text: 'How many squares are there between your two points? Type how many across and how many down, then click <b>Compute</b>.',
    target: '#calNx', when: has('#calNx'), until: has('#tNext') },
  { id: 'check', must: true, chapter: 'Your map', title: 'Check the lines',
    text: 'The new lines should lie on top of the ones in your picture. If they do, click <b>Next: start tile</b>. If not, click <b>Redo points</b>.',
    target: '#tNext', when: has('#tNext'), until: s => s.has('#calSave') || s.has('#calOk') },
  { id: 'again', must: true, chapter: 'Your map', title: 'Line up the squares', corner: true,
    text: 'Click two corners again, then <b>OK</b>, and count the squares between them.',
    target: ['#calGo', '#calOk'], when: s => !s.has('#calSave') && (s.has('#calOk') || s.has('#calNx')), until: s => s.has('#tNext') || s.has('#calSave') },
  { id: 'check2', must: true, chapter: 'Your map', title: 'Check the lines',
    text: 'Do they lie on top of each other now? Then click <b>Next: start tile</b>.',
    target: '#tNext', when: has('#tNext'), until: has('#calSave') },
  { id: 'start', must: true, chapter: 'Your map', title: 'Where do they begin?', corner: true,
    text: 'Click <b>Save map setup</b>.', target: '#calSave',
    views: [{ if: '#calSave:disabled', target: '#mapImg', text: 'Click the square where the characters start.' }],
    when: has('#calSave'), until: s => s.painting },

  { id: 'hide', chapter: 'Fog', title: 'Hide the map',
    text: 'Fog hides what the players shouldn’t see yet. Click <b>Hide all</b> to begin with everything covered.',
    target: '#fogHideAll', when: s => s.setup && s.painting, until: s => !s.painting || s.clear === 0 },
  { id: 'clear', chapter: 'Fog', title: 'Clear the first room', corner: true, next: true,
    text: 'Hold <kbd>Ctrl</kbd> (<kbd>⌘</kbd> on a Mac) and drag over the room they start in. The slider makes the brush bigger. Then click <b>Next</b>.',
    target: '#mapImg', when: s => s.setup && s.painting, until: s => !s.painting },
  { id: 'finish', must: true, chapter: 'Fog', title: 'Finish the setup',
    text: 'Click <b>Finish setup</b>. The players only ever see what you have cleared.',
    target: '#suDone', when: has('#suDone'), until: s => !s.has('#suDone') },
  { id: 'invite', chapter: 'Fog', title: 'Invite your players',
    text: 'Copy this link and send it to them. It stays the same, and you’ll find it again under ⚙ Settings. Then click <b>Start playing</b>.',
    target: '.popover [aria-label="Invite link"]', when: s => s.has('.popover [aria-label="Invite link"]') && !s.has('#side [aria-label="Invite link"]'),
    until: s => !s.has('[aria-label="Invite link"]') },

  { id: 'npcs', chapter: 'Monsters', title: 'Add a monster',
    text: 'Monsters, and everyone else you play, are called <b>NPCs</b> here. Click this button.',
    target: rail('NPCs'), until: s => s.has('#monNew') || s.has('#monAdd') },
  { id: 'new', chapter: 'Monsters', title: 'Add a monster', text: 'Click <b>Add NPC</b>.',
    target: '#monNew', until: has('#monAdd'), lost: 'npcs' },
  { id: 'form', chapter: 'Monsters', title: 'Name and health',
    text: 'Give it a name and its max health. Then click <b>Add to library</b>.', target: '#monAdd',
    views: [
      { if: '#cropOk', target: '#cropOk', text: 'Drag and zoom until it fits the circle, then click here.' },
      { if: '#monPic[hidden]', target: '#monFile', text: 'Choose a picture for its token.', example: { file: 'examples/goblin.png', into: '#monFile', label: 'Use the example goblin' } },
    ],
    until: more('kinds'), lost: 'npcs' },
  { id: 'open', chapter: 'Monsters', title: 'Give it an attack', text: 'Click your NPC to open it.',
    target: '#side [data-open]', when: s => s.kinds > 0, until: has('#atkName'), lost: 'npcs' },
  { id: 'attack', chapter: 'Monsters', title: 'Give it an attack',
    text: 'Type a name, such as Scimitar, and how far it reaches: 5 ft for a sword. Then click <b>Add attack</b>.',
    target: '#atkName', when: s => s.kinds > 0, until: more('attacks'), lost: 'open' },
  { id: 'place', chapter: 'Monsters', title: 'Put it on the map',
    text: 'Click <b>Place on map</b>, then a square. Under fog, the players can’t see it.',
    target: ['#monPlace', '#side [data-place]'], views: [{ if: AIMING, target: '#mapImg', text: 'Now click a square on the map.' }], when: s => s.kinds > 0, until: more('npcs'), lost: 'open' },

  { id: 'token', chapter: 'Attacks and effects', title: 'Open its panel', text: 'Drag a token to move it. Click it to see its health and attacks.',
    target: '#world .token.monster', when: s => s.npcs > 0, until: has('.board .hp-change') },
  { id: 'skill', chapter: 'Attacks and effects', title: 'Its attacks', text: 'Click an attack.', gap: POPUP_ROOM,
    target: '.board .skill', when: s => s.npcs > 0, until: s => s.has('.skill-pop [data-s=edit]') || s.has('.skill-pop form'), lost: 'token' },
  { id: 'edit', chapter: 'Attacks and effects', ...EDIT_SKILL, when: s => s.npcs > 0 },
  { id: 'effect', chapter: 'Attacks and effects', ...PICK_EFFECT, when: has('.skill-pop form') },
  { id: 'fire', chapter: 'Attacks and effects', title: 'Try it', gap: POPUP_ROOM,
    text: 'Click the attack again, point, and click on the map. Or tap the key shown on it to fire towards your mouse; hold it to aim first. Everyone in the room sees and hears it.',
    target: '.board .skill', views: [{ if: AIMING, target: '#mapImg', text: 'Now point where it should go, and click.' }], when: s => s.npcs > 0 && !s.battle, until: s => s.did.attack > s.since.did.attack, lost: 'token' },

  { id: 'reveal', chapter: 'Running the game', title: 'When they explore',
    text: 'Click the cloud, hold <kbd>Ctrl</kbd> or <kbd>⌘</kbd> and drag over what they find. They see it once you click <b>Finished</b>.',
    target: rail('Fog of war') },
  { id: 'battle', chapter: 'Running the game', title: 'When a fight breaks out',
    text: 'Click here. Everyone types their initiative, and you type it for the NPCs. Then each side moves on its turn, and whoever attacks types the damage they rolled.',
    target: '#battleBtn' },
  { id: 'more', chapter: 'Running the game', title: 'You’re ready to play',
    text: 'That’s all you need for a first game. Would you like a quick look at the extras?', choice: 'Show me the extras' },

  { id: 'walls', chapter: 'Extras', title: 'Walls', text: 'They stop tokens, attacks and torchlight. Only you see them. Click one again to take it down, like a door. In the bar below, <b>Window</b> puts up one that lets light through, and <b>Portal</b> links two of them.', target: rail('Walls') },
  { id: 'grid', chapter: 'Extras', title: 'Line up the grid again', text: 'Squares a little off? Find or redo them here at any time. Fog, walls and tokens keep their place.', target: rail('Calibrate grid') },
  { id: 'startTile', chapter: 'Extras', title: 'Move the start', text: 'Choose another square where characters who join or come into this room appear.', target: rail('Start tile') },
  { id: 'tints', chapter: 'Extras', title: 'Colour the floor', text: 'Paint water, grass or stone onto a plain map.', target: rail('Tint squares') },
  { id: 'spells', chapter: 'Extras', title: 'Spells that stay', text: 'Put a web, a wall of fire or a cloud on the map until it ends.', target: rail('Lingering spells') },
  { id: 'reveals', chapter: 'Extras', title: 'Prepare an ambush', text: 'Get a room and its monsters ready before the game, then reveal it all with one click.', target: rail('Prepared reveals') },
  { id: 'pins', chapter: 'Extras', title: 'Your own notes', text: 'Pin traps, loot and secrets to the map. Players never see them.', target: rail('Private pins') },
  { id: 'handouts', chapter: 'Extras', title: 'Letters and pictures', text: 'Put a letter, a portrait or a title card on every player’s screen.', target: rail('Handouts') },
  { id: 'mood', chapter: 'Extras', title: 'Set the mood', text: 'Darkness, torches, rain, ambience and music, for each room.', target: rail('Atmosphere') },
  { id: 'sounds', chapter: 'Extras', title: 'Sounds on cue', text: 'Treasure found, a monster roars: play a sound for everyone.', target: rail('Table sounds') },
  { id: 'rooms', chapter: 'Extras', title: 'More maps', text: 'Add a room here. It starts locked: right-click its tab to unlock it when the party gets there.', target: '#tabs .add' },
  { id: 'end', chapter: 'Extras', title: 'That’s everything', text: 'Every shortcut is behind this button, and so is this tutorial if you want it again.', target: top('Shortcuts') },
];

export const PLAYER_STEPS = [
  { id: 'move', chapter: 'Playing', title: 'This is you',
    text: 'Drag your token to another square. The label shows how far it is. One square is 5 ft.',
    views: [{ if: '.tabs-empty', target: '.tabs-empty', text: 'Your Dungeon Master hasn’t opened a map yet. Your token shows up here once they do.' }],
    target: '#world .token[data-char-id="{me}"]', until: s => s.since.at !== null && s.at !== s.since.at },
  { id: 'look', chapter: 'Playing', title: 'Look around', corner: true,
    text: 'Drag an empty part of the map to move it, and scroll to zoom. You only see what your party has discovered.' },
  { id: 'mine', chapter: 'Playing', title: 'Your character', text: 'Click here for your health and attacks.',
    target: top('My character'), until: has('.board .skill') },
  { id: 'skill', chapter: 'Playing', title: 'Your attacks', text: 'Click an attack.', gap: POPUP_ROOM,
    target: '.board .skill', until: s => s.has('.skill-pop [data-s=edit]') || s.has('.skill-pop form'), lost: 'mine' },
  { id: 'edit', chapter: 'Playing', ...EDIT_SKILL },
  { id: 'effect', chapter: 'Playing', ...PICK_EFFECT, when: has('.skill-pop form') },
  { id: 'fire', chapter: 'Playing', title: 'Try it', gap: POPUP_ROOM,
    text: 'Click the attack again, point, and click on the map. Or tap the key shown on it to fire towards your mouse; hold it to aim first. The others see it too. Outside a battle it hurts nobody.',
    target: '.board .skill', views: [{ if: AIMING, target: '#mapImg', text: 'Now point where it should go, and click.' }], when: s => !s.battle, until: s => s.did.attack > s.since.did.attack, lost: 'mine' },
  { id: 'battle', chapter: 'Playing', title: 'In a battle', corner: true,
    text: 'A panel opens on the right. Type the initiative you rolled. On your turn: move, attack, type the damage you rolled, and click <b>End turn</b>.' },
  { id: 'ping', chapter: 'Playing', title: 'Point at something', corner: true, next: true,
    text: 'Put your mouse on the map and press <kbd>P</kbd>. Everyone sees a pin there.', until: s => s.did.ping > s.since.did.ping },
  { id: 'spells', chapter: 'Playing', title: 'Extras', text: 'Measure a distance with the ruler. With the web below it, put a spell that stays on the map.', target: rail('Ruler') },
  { id: 'end', chapter: 'Playing', title: 'You’re ready to play', text: 'Every shortcut is behind this button, and so is this tutorial if you want it again.', target: top('Shortcuts') },
];

export const stepsFor = kind => (kind === 'dm' ? DM_STEPS : PLAYER_STEPS);

// The first step from index i on that applies now; steps.length when there is none.
export function applicable(steps, i, s) {
  while (i < steps.length && steps[i].when && !steps[i].when(s)) i++;
  return i;
}

// What a step says and points at right now.
export function viewOf(step, s) {
  const view = step.views?.find(v => s.has(v.if));
  const { target, text, example } = view || step;
  return { target, text, example };
}

// "Fog · 2 of 4"
export function progress(steps, i) {
  const mine = steps.filter(x => x.chapter === steps[i].chapter);
  return `${steps[i].chapter} · ${mine.indexOf(steps[i]) + 1} of ${mine.length}`;
}

// Where the pop-up goes: beside the panel (or button) that holds the target,
// level with the target, on the first side with room; else in the corner.
// rects: { left, top, right, bottom }; box, view: { w, h }
export function placeBox(target, panel, box, view, { gap = 0 } = {}) {
  const GAP = 44, EDGE = 12; // GAP: room for the arrow
  const clamp = (v, size, all) => Math.max(EDGE, Math.min(all - size - EDGE, v));
  const midX = (target.left + target.right) / 2, midY = (target.top + target.bottom) / 2;
  const x = clamp(midX - box.w / 2, box.w, view.w), y = clamp(midY - box.h / 2, box.h, view.h);
  const spots = [
    { x: panel.right + GAP, y }, { x, y: panel.bottom + GAP },
    { x: panel.left - GAP - gap - box.w, y }, { x, y: panel.top - GAP - box.h },
  ];
  const fits = p => p.x >= EDGE && p.y >= EDGE && p.x + box.w <= view.w - EDGE && p.y + box.h <= view.h - EDGE;
  return (gap ? [spots[2], ...spots] : spots).find(fits) || cornerSpot(box, view);
}
export const cornerSpot = (box, view) => ({ x: Math.max(12, view.w - box.w - 12), y: Math.max(12, view.h - box.h - 12) });
