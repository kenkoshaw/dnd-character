# D&D Campaign Map

Free shared battle map for remote D&D: accounts that keep your characters,
one link per campaign, 5 ft grid with calibration, fog of war, walls, monsters
with HP tracking, live token movement with distance rulers.

New to it? The first time you set up a campaign or join one, pop-ups on the board show you what
to click, step by step.

## Setup (once)

1. Follow `docs/firebase-setup.md` (Firebase project, Email/Password sign-in,
   rules, `js/config.js`).
2. Push this repo to GitHub → repo Settings → Pages → deploy from `main`, root.
3. Open the published URL, create an account, create a campaign in the lobby,
   share its link with your table.

## How it works

- Everyone signs in with an email and password. The lobby lists your
  characters (each in at most one campaign: Open, Leave, Edit, Delete), the
  campaigns you run as Dungeon Master, and a box to paste an invite link or code.
  **Account** (top right) changes your display name, or deletes your account
  with your characters and the campaigns you run, after you enter your password.
- Creating a campaign makes you its Dungeon Master and walks you through setup:
  upload a map (drag across the picture to crop it), check the grid and walls it finds, paint fog of war, then share the invite
  link it shows at the end.
- **New character** asks whether to sync from a D&D Beyond sheet. Say yes and
  the name, picture, walk speed and HP are filled in for you to check and
  change; skip and you fill them in yourself.
- Players open that link and go straight onto the board as their own character.
  They are asked only when several of their characters could be meant (or they
  have none yet). Only the campaign's owner is offered Dungeon Master, or one
  of their own characters; ⌂ (top right) goes back to the lobby. The DM can take a
  character out with **Remove from campaign**, on its board (click its token) or in ⚙ Settings, where it
  can also be hidden. The player is told, keeps the character, and can join again with the invite link.
- DM: upload map → the app looks for the grid printed on it, and for black walls on a light floor, and shows both over the
  picture: the grid in blue, walls in red, doors and windows in orange (closed; click one to leave it out, or untick
  them; they all become plain walls, and **Window** in the wall tool turns one into a window). **Keep** them, **Adjust** the lines, or **Undo and start from scratch**. It needs straight lines (a picture turned by a degree or more
  is too much) and leaves dark maps, round walls and slanting walls to you. Where it isn't certain of the grid, it goes straight to doing it by hand:
  place two points on grid intersections (pan/zoom freely,
  further clicks move point 1 and point 2 in turn; drag a point to move it) → OK → fine-tune (**W A S D** move the grid pixel by pixel) → set start tile. New maps start
  fully revealed with the grid hidden — press to paint fog on, Ctrl+press
  (⌘ on Mac) to reveal, press **Finished**, and toggle the grid as you like. Line the grid up again at any time with ▦ **Calibrate grid** (**G**; it looks for the grid first there too, and adds walls only if you tick them when the room has some), or right-click a
  room's tab → **Calibrate grid**: fog, walls, tints and prepared reveals keep their place on the picture and take
  the new squares there, tokens don't move, and Ctrl+Z (⌘Z) brings the old grid back. Move the start tile with 🚩 **Start tile** (**X**, also in the tab's menu): it is where
  characters who join or come into the room appear, and whoever is there already stays put. Walls (also for closed doors: click a side of a square, or hold and pull for a longer one that starts with that side; a pull that starts on a wall takes down everything along it, and Ctrl+Z (⌘Z) brings it back), monsters, and HP tracking live in the left rail.
  A wall stops a token at its edge: it can overlap a twentieth of the token's width,
  and a dragged token slides along it. A 2×2 monster needs a gap two squares wide.
- Windows (🧱 or **W**, then **Window**, DM only): yellow walls that let light through. They go up and come down as walls do,
  by a click or a pull, and stop tokens and attacks as walls do, but torchlight shines through them, dimmer than through a doorway and with the thin shadows of the window's frame in it, and so does the light that spreads
  into newly revealed squares. A click or pull in **Window** turns a wall into a window, and one in **Wall** turns it back.
  Players see the light, never the window. A portal can't be a window.
- Portals (🧱 or **W**, then **Portal**, DM only): two pieces of wall that lead to each other. Click a wall, or a side
  of a square, and then the other end, in the same room or, after changing tab, in another. The side you click from is its open
  side, where the arrow is: dragging a token into the wall from there, or letting go of it pressed against the wall, brings it out at the open side of the other end,
  whatever its player can see or open there. You don't drag characters: right-click the portal → **Send <name> through the portal**. From the
  back it is a plain wall, as it is for attacks and torchlight. Click a portal to turn it round, make it one-way, show its other
  end or remove it. Each pair has its own colour, and only you see them. They take characters and NPCs; Ctrl/⌘+Z takes the trip back.
  Taking down one of the two walls ends the pair.
- A character that comes out in a locked room, or on a square under fog, is in the dark: its player sees an empty window, with no
  tabs, for 7 seconds, and then looks round the open rooms, where nothing tells them where their character is; it can't be moved
  or attack meanwhile. Once you unlock the room **and** reveal the square it stands on, their window goes there, and light spreads
  out from the character and through the gaps in walls, in the room's own light, weather and tints. Moving it from one dark place to another
  doesn't show the dark screen again. You get a message when it goes into the dark, and the room's tab
  says how many are in the dark there. The other players don't see its token on the hidden square.
- Unlock a room that a character was already moved to, and its player's window goes there in the same way.
- Tutorial: it starts by itself when a Dungeon Master sets up a map, and when a player joins a
  campaign, until it has been finished or skipped once in that browser. Each pop-up points at what to click and goes on
  by itself once that is done; **Skip tutorial** is always there, **Skip step** wherever the setup can do without the step, and
  a reload carries on where you were. The Dungeon Master's goes from the picture to the grid, fog, the invite link,
  a first NPC and its attack effect, and then the extras; the players' is shorter. No picture at
  hand? It offers an example map and an example goblin. Start it again from the **?** list.
- The screen: tools on the left, battle and settings at the top right, panels on
  the right. Hover a button to see what it does and its key; press **?** for
  every shortcut. One thing is on at a time: a tool closes the open panel, and a panel puts the tool
  away, by button or key. Is something not saved yet (fog, tints, a prepared reveal, the atmosphere, a handout, an NPC's
  details)? Then it asks first: **Save**, **Don't save** or **Stay**. Tokens can only be moved with the Move tool (**V** or Esc).
- Fog (**F**): the brush is a square you can size with the slider, the mouse
  wheel, two fingers up or down, or **[** and **]**. Pinch or Ctrl+wheel zooms,
  hold Space and drag to look around. While the fog tool is on, the tabs and panels can't
  be used, another tool asks to save first, and players keep seeing the old fog. **Finished** shows them every
  change at once; **Cancel** (or Esc) drops the changes, as does leaving or
  reloading the page. Ctrl/⌘+Z takes back the last stroke, or, after
  **Finished**, the whole change.
- Light spreads into what you reveal (with **Finished** or a prepared reveal) on the players' screens, over one to
  five seconds. It comes in through every gap and window in the wall between what they saw and the new squares. A wall
  without a gap: from the middle of the shared side. No wall: from all of the shared sides. Fog in between:
  from the middle of the new squares, in a circle. Walls inside the new area hold it up, NPCs show once it gets to them, and
  the view widens with it. Your own screen changes at once, as does hiding, and it is skipped for someone
  whose device asks for reduced motion.
- Tint squares (🎨 or **T**, DM only): colour squares grey, green, blue, brown, sand, red, purple or dark, with
  the same brush as fog. The map stays visible through the colour. Each square gets a slightly
  different shade, with specks and grit, so an area looks like stone, grass or water instead of
  one flat colour, and everyone sees the same shades. Hold Ctrl/⌘, or pick **Rub out**, to take colour off.
  Players see it when you press **Finished**; **Cancel** and Ctrl/⌘+Z work as they do for fog. Tints belong to the
  room, change no rule, and lie under the fog. On a dark map picture they show less than on white paper.
- Prepared reveals (🚪 or **E**, DM only): get a room and its ambush ready before the session.
  **New reveal**, then paint the squares it opens (hold Ctrl/⌘ to rub out), and pick
  *Place …* in the strip at the bottom to put NPCs in it. Drag a waiting NPC to move it, click it to
  change its size or take it out. **Save** keeps it with the room. While the panel is open, your map shows
  what is ready in gold. **Reveal** opens the squares and puts the NPCs on the map, at full
  health, for everyone at the same moment (players see the light get to them); Ctrl/⌘+Z takes it all back and it is ready again.
  Until then nothing of it reaches the players, not even NPCs waiting on squares they can
  already see. The panel also lists the other rooms that have something ready. In a locked room, players see it
  once you unlock the tab. NPCs that arrive in the middle of a battle are not in the turn order,
  unless their kind already is; they move freely.
- Private pins (📌 or **N**, DM only): your own notes on the map, for a trap, loot, what an NPC knows or anything else.
  Pick a kind, click the map, then type a title and a note; it saves as you type. Hover a pin to read it, click it
  to open or change it, drag it to move it. Dropped on an NPC, a pin sticks to them and goes where they go; if the
  NPC dies, it is back where you last put it down. **Delete** can be taken back with Ctrl/⌘+Z. The panel lists the room's pins
  and says which other rooms have some. Turn off **Show pins on my map** before you share your screen. Players' browsers
  are never sent the pins.
- What players see of a map: hidden squares look like the empty page, so they
  can't tell hidden map from no map. They can pan and zoom out only as far as
  the revealed squares reach (a box round all of them) plus an empty border, and
  that grows as the DM reveals more. The border is 124 pixels on screen on every
  side at any zoom (less in a very small window), so it gives nothing away. With
  nothing revealed their window is empty. The DM always sees the whole map, with
  the same border.
- Rooms: each map is a room, shown as a tab along the top. The DM adds rooms
  with **＋** (one picture can be cropped into several), and unlocks a tab when
  the party gets there; players only see unlocked tabs. Right-click or
  Ctrl+click (⌘ on Mac) a revealed square → **Move here** moves your character,
  even into another room. Ctrl/⌘+Z undoes your own last move.
- Players: drag your token (only through revealed squares: fog stops it as a wall does, and
  **Move here** is the way to the far side; the edge of the map stops tokens and attacks just as fog does; squares touching only at a corner don't join — the label shows
  distance in feet, 5 ft per square including diagonals, and turns red past your walk speed).
- While a token is being dragged, only the Dungeon Master sees it move, with its distance line.
  The other players see nothing until it is let go; then it drifts to its new place in a
  straight line. **Move here**, undo and pushes drift the same way, in every window.
- Battle: outside a fight everyone moves freely. The DM presses **Start battle** (top right) to start
  a battle in the room on screen: each player types the initiative they
  rolled, the DM types one number per kind of monster, then **Begin battle**.
  The panel on the right shows the turn order. On your turn you may move up to
  your walk speed, in as many steps as you like (Ctrl/⌘+Z takes a step back),
  **Dash** once to double it, **Confirm move** when you are done moving, and
  **End turn** to pass on. Off your turn your token is locked. Monsters follow
  the same rules: each token moves on its kind's turn, up to its walk speed
  (or twice that after **Dash**). The DM presses **Next turn** and ends the
  battle, which frees everyone again.
- Damage in a battle: roll on D&D Beyond, or with your own dice. When your attack is about to hit
  someone, a box asks for the damage you rolled: type it and press **Fire** (or
  Enter), and the effect plays and takes it off the target's health. Type 0 for
  a miss; **Cancel** (or Esc) fires nothing. An area attack has a box for each token
  it hits, with matching numbers on the map, so you can type less for one that
  saved or resists; **Everyone** fills them all in. Healing asks how much and adds it, up to
  the target's maximum (leave it empty for a buff that doesn't heal). It asks on
  your turn or off it, for enemies and allies, and the DM for the NPCs' attacks.
  It doesn't ask when nobody is hit, for **Shove**, or for a character without a
  D&D Beyond sheet, which has no health here. The box never shows how much health the
  target has. A character's temporary points go first. The DM can take each change
  back with Ctrl/⌘+Z.
- Conditions: click a token, then **Add a condition** on its board: the 15 from the
  rules (poisoned, prone, stunned…) plus Concentrating. The DM sets them on anyone,
  players on their own character. Everyone sees the token change (stars round a stunned
  head, a prone one on its side), with a badge for each condition; hover it for their
  names. Each stays until someone removes it, or for 1 to 10 rounds. A countdown runs
  by itself: a round is over when the turn order is back at the turn it was set in, and
  a length set before the battle counts from its first turn. The DM is told when one
  runs out, and so is the character's player. Ending the battle ends every condition
  that was counting down; the others stay. The board only shows conditions: what they do to a roll or
  to movement is up to the table.
- Lingering spells (🕸 or **L**, DM only): a web, a wall of fire or a cloud that stays on the map until it
  ends. Pick one of the 12 that are ready, or make your own (name, circle, square or wall, size, look), then
  click the map. The middle goes to the nearest corner of the grid. For a wall, press where it begins and pull
  to where it ends; it stops at its longest. The size is the one from the rules at the spell's lowest level:
  change it for a higher one. **Move** and **End** are in the panel. When a player casts one, the DM puts it down for
  them. Each lasts until someone ends it, or for a number of rounds, which count down as they do for
  conditions: from the turn it was put down, or from the first turn of the next battle in its room, and ending
  the battle ends it. The DM is told when one runs out. The board only shows where a spell is:
  saves, damage, blocked sight and slowed movement are up to the table, and it doesn't follow a token (**Move** it). Walls don't cut one short.
  Everyone sees them, players only the part on revealed squares. Ones that players placed, when they
  still could, stay until the DM ends them.
- Type the same damage on D&D Beyond: **Resync** replaces a character's health on the
  board with the one there. When the battle ends, each player whose character's health
  changed gets a card on the right with the number to set on their sheet, and a link to it.
  It stays until they press **Done**, or until a **Resync** shows that the sheet has it.
  A **Resync** that brings back another number doesn't lose it: the card says so.
- Handouts (📜 or **H**, DM only): a letter, a portrait or picture, or a title card for
  every player's screen. Write them before the session; **Show** puts one up at once.
  A letter or picture stays until you press **Put away**, and one shown later takes its place.
  Players can close it and open it again with **Look** (right); whoever joins meanwhile sees it too.
  On your own screen the map stays in view, with a strip on the right saying what is up. A title
  card fills every screen, yours too, for 7 seconds and then goes by itself. **Preview** shows
  you how one looks before anyone else sees it. A change to one that is up reaches the players when you show it again.
- Atmosphere (🌙 or **A**, DM only): the light, weather, ambience and music of the room on screen,
  each with its own bar. You see and hear every change at once, the players after **Save**;
  closing the panel without saving puts the old one back. Every room keeps its own, so you
  can prepare them, and whoever looks at a room sees and hears that room's.
  - **Map light**: dawn or dusk, moonlight or darkness over the whole map. At strength 0 the map
    has its own colours, 50 is the normal look and 100 twice that. Your own screen
    stays lighter, to work by.
  - **Torchlight**: every character carries a torch, or none does, and **Place torches** puts more
    on the map: click for one after another, Esc when done. While the panel is open, click a placed torch to
    put it out or light it, drag it to move it, and right-click it (or drag it off the map) to take it away.
    One on a square under fog stays out, on your screen too, until you reveal that square. Players see
    the light only, never a mark for the torch. The bar is how far all of them reach, 5 to 80 ft.
    Walls stop torchlight, windows don't, and taking a wall down like a door lets it through; players don't see the walls,
    but they do see where the light ends. Torches show once a map light dims the map.
  - **Weather**: rain, snow or mist, up to twice as thick as normal.
  - **Ambience** (rain, wind, a cave, a campfire, the night) and **Music** (dread, wonder, battle drums):
    the bar is how loud the room is for everyone. On top of that each person has a volume for
    each of the two (players: 🎵 at the top right; the DM: at the bottom of the panel), and 🔊/🔇 turns them off
    with every other sound. A browser plays nothing until the first click or key press after the page opens.
    To use your own recordings, replace the files in `sounds/ambience/`; how to add one is in `js/fx/recordings.js`.

  It is a look and a sound only: it hides nothing and changes no rule. It lies under
  the fog, so it doesn't show how big the map is.
- Boards: click a token to open its board on the right; click it again or ✕ to
  close it. Your own board (**C**) has your health, attacks and other actions,
  and *Edit my character*. On a monster, players see its name and picture, and
  `***` for the rest.
- The DM moves characters on purpose only, not by dragging: right-click a
  square → **Move <name> here**, or *Move to…* on the character's board.
- Placing a monster: press **Place** beside it in 👾 NPCs and its token is on
  your pointer; click a square to put it there (on a touch screen: press, move,
  lift). Esc or right-click puts it away.
- Monsters: a thick black ring marks every monster. On a monster's board the DM
  types points and presses **Damage** or **Heal** (or types `-5` / `+5` and
  Enter), shows or hides its health for the players, attacks, and edits its
  name, max health, armour class, speed and size (the DM sees a new size at
  once, the players after **Save**). At 0 health, or with **Kill**, it
  dies with an effect everyone sees; Ctrl/⌘+Z brings it back. To keep NPCs on the
  map at 0 health until you press **Kill**, turn off **NPCs die at 0 health** in ⚙ Settings.
- D&D Beyond (optional): in the 🧝 panel, paste your D&D Beyond character
  link (the character must be **Public**). The board reads your walk speed,
  jump, HP, attacks and portrait, and draws a health ring round your token
  (upload a picture in the panel to use your own instead). Pick a picture
  or the ring's colour in the panel: your token changes as you pick, and
  everyone else sees it once you press **Save**. The health bar on your board and
  the line you aim with have the ring's colour too. Take damage
  on D&D Beyond, then press **Resync**. The DM can resync anyone with ↻ in
  ⚙ Settings. Needs the one-off proxy setup in `docs/ddb-proxy-setup.md`.
- Action keys: your actions have the keys **Q W E R T Y…** in the order of your
  board (V, C and P are left out: they do something else). Tapping one fires
  straight away in the direction of the mouse; your board needn't be open. Hold
  it for a moment to see where the attack goes, and let go to fire; Esc or a right-click
  meanwhile cancels. In a battle the damage is asked for first, as always, and Esc there
  fires nothing. A placed area and healing go to the spot the mouse is on. The
  DM's keys are those of the NPC whose board is open, and go before a tool with
  the same letter.
  Each card shows its key. To give an action another, click its card, then
  **Change key**; if another action has that key, they swap. An NPC's keys hold for every one of its kind.
- Skills: open your board (or, as the DM, a monster's). Each attack is a card
  with the picture of its effect; hover it for its distance and damage roll,
  and rest the mouse on it for a second to see the effect play in the picture.
  Click it, aim with the mouse and click to fire. The window beside the card
  stays open while you aim: **Edit** there changes the effect (click
  Melee, Ranged, Magic, Buff or Debuff to see its effects; a picture plays while
  the mouse is on it, or when you tap an effect on a phone). Once an effect in the open
  group is selected it keeps playing, and its colour, distance, area and
  damage roll show below it (the roll is only shown, the board never rolls).
  **Colour** opens a picker: the effect changes colour as you move, **Done** goes
  back, and **Save this colour** keeps up to 16 colours with your account, for all
  your skills, characters and NPCs.
  **Delete** removes the skill. A character's deleted skills come back under
  *Edit my character*; an NPC's do not. Each attack synced from
  D&D Beyond shows its damage with the fixed bonuses the sheet settles (such as
  1d8 + 3: ability and magic weapon). A spell that hits several times shows each
  hit (2 × 1d10). Where the sheet doesn't settle a bonus, only the dice show.
  Extras that depend on the moment (Sneak Attack, Rage, a higher spell slot) are
  never included. Press **Resync** once for a character linked before this existed. Attacks are added per NPC in
  👾 NPCs (click one in the list to edit it). The mouse gives
  the direction only: the line always runs as far as the attack reaches, or to
  what it will hit. It starts at the edge of the token, in the colour of your health
  ring (orange for NPCs). An area you place and healing go to the spot you point at. The
  line is solid to normal range and dashed to long range, counting 5 ft per
  square including diagonals, from the edge of the attacker's space to the nearest
  square of the target, however big either is. A weapon's "20/60" means 20 ft normally and up to
  60 ft with disadvantage; 20 is not a minimum, so closer targets are fine
  (D&D also gives disadvantage on a ranged attack with an enemy within 5 ft,
  which the board doesn't point out). Walls, fog (for players) and the first enemy
  stop it. You can hit your own side too: point straight at an ally (otherwise a
  shot goes past them). Every token that will be hit lights up yellow while you
  aim. An attack with an area (Fireball's 20 ft radius, a 15 ft cone, a 100 ft
  line) shows that area while you aim and hits everyone in it, allies included,
  except those behind a wall. One you place on the map isn't stopped by tokens on
  the way and can catch yourself too. The area comes from your D&D Beyond sheet
  (press **Resync** once for a character linked before this existed); change it
  under **Edit**, or set it when adding an NPC's attack. It has nothing to do
  with the effect you pick. Healing and buffs go to an ally or
  yourself: point at the token, and enemies on the way don't stop them. Nobody
  shakes, and an area reaches your own side only. That goes for the healing and
  buff spells on your sheet, and for any skill given an effect from the Buff
  group. An attack that meets a wall lands on
  the wall. Esc or right-click cancels. Everyone looking at that room sees the
  effect and hears it, and whoever is hit shakes red (not for healing and buffs). Outside a
  battle no attack changes HP. Pick
  each attack's effect on its card or in the 🧝 panel, and its colour,
  size and speed (both 50% to 200%) on the card under **Edit**. The size is only how big it
  looks: it hits the same tokens; 🔊/🔇 mutes sound for yourself.
  Every effect has a fixed sound, a recording in `sounds/`; which: `js/fx/catalogue.js`. Hits, weapons striking a wall, and small and large
  NPCs dying (large: 2×2 squares) have recordings too. Some have two or three, picked
  at random. Arrows, bolts, whips, thrown weapons and gusts of wind are heard for as long as they fly, and
  most spells and curses for as long as the effect plays, at the same pitch: further
  is longer, up to a limit, and a slower effect sounds longer too. Fire, ice
  and water have their own sound for landing, in place of the hit sound.
  A character's move has footsteps for as long as it takes, once it is let go;
  NPCs move silently, and so does whoever is pushed.
- New-area sound: heard once when the DM shows something new, fog cleared or a prepared reveal
  in the room you are looking at, or a room unlocked. A player who came out of a portal in the
  dark hears it when they can see. Work in a locked room is silent until you unlock it.
- Table sounds (📯 or **D**, DM only): Treasure, Monster roar and Large monster roar. A click plays
  it for everyone in the campaign, whichever room they are in.
- Knockback: an attack marked "push 10 ft" moves its target straight away from
  the attacker (an area attack moves everyone it hits), until a wall, the map edge or another token stops it. Against
  a wall it goes as far as it fits, even part of a square. The
  distance comes from your D&D Beyond sheet (press **Resync** once for a
  character linked before this existed) or from the box beside the attack in
  the 🧝 panel. Everyone also has **Shove** (5 ft). The board doesn't know if
  an attack hit: it always pushes, and the DM can take it back with Ctrl/⌘+Z.
- Ping: press **P** to drop a pin where your mouse is for 1.5 seconds, with a
  chime (on a touch screen, hold a finger on the map). Everyone looking at that room sees
  it, in your health ring's colour with your character's name (yellow for the
  DM). Each player has one pin at a time: a new ping replaces the last.
- The DM's rulers that start or end under fog are not shown to players.
- Measure: press 📏, then press and drag on the map. A blue ruler shows the
  straight-line distance to the nearest foot, from any point to any point; everyone
  sees it, and it goes when you let go. Esc puts the ruler away.
- Hover any token to see its name, and its health if you may.
- When the site is updated while someone has it open, or their browser still
  holds old files, **New version, click to reload** appears at the bottom left
  within about two minutes. A click fetches every file anew, then reloads; ✕ puts
  it away until the next update. It asks first if you are painting fog, tints or a
  prepared reveal, because that would be lost.
- Everything syncs live and persists — come back to the same URL next session.

## Notes and known behaviors

- **Security:** the database rules (`database.rules.json`) let only a
  campaign's DM change its maps, fog, rooms and monsters, and only a
  character's owner move or edit it (the DM may edit members and move every
  token). Anyone signed in can still *read* every campaign, so someone with
  the link and dev-tools knowledge could peek under the fog or into locked
  rooms. Play with people you trust.
- **Campaigns and characters from before accounts:** the first person to press
  **Claim as Dungeon Master** owns the campaign; players claim their old
  characters with **This is mine** (`docs/firebase-setup.md`).
- **Token under fog:** if the DM re-fogs the square a character stands on,
  that player can't move until the DM reveals it or moves them out — intended.
  Their token may also be outside the part of the map they can look at.
- **Knockback needs the campaign owner's window open:** only the owner may move
  monsters in the database, so their browser carries out every push.
- **Typed damage needs it open too**, for the same reason. If it isn't, the effect
  plays, no health changes, and whoever typed the damage is told.
- **`***` hides a monster's numbers on screen only.** They are still in the
  database, which anyone signed in can read (see Security).
- **Cancelled drags** (alt-tab mid-drag) change nothing: the token drifts back
  to where the drag began.
- Safari stores token images as PNG instead of WebP (slightly larger, fine).
- **Every merge counts as an update:** the site tells releases apart by when their
  files were published (`js/version.js`), so a change to the docs alone brings up
  the message too. New recordings under an old file name can take ten minutes.

## Development

No build step. `python3 -m http.server 8080` from the repo root and open
`http://localhost:8080`. Tests: `node --test` (Node ≥ 20). Against local
emulators instead of the live database, and for the rules suite and the
browser tests, see `docs/local-testing.md`.
