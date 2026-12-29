# Pre-release manual checklist (two browser windows: DM + player)

- [ ] Sign-in screen: create account (display name, email, password); wrong password,
      email in use and short password show friendly messages; Forgot password sends the email
- [ ] Email/Password sign-in switched off in Firebase → "Accounts aren't switched on yet"
- [ ] Lobby: "Signed in as <name>", Sign out returns to the sign-in screen
- [ ] Lobby → Account: a new display name shows in the lobby at once and after reload, and on your
      campaigns as their Dungeon Master's name; a blank name is refused
- [ ] Lobby → Account → Delete my account: a wrong password shows "Wrong email or password." and
      deletes nothing; the right one deletes your characters, your campaigns and your profile, returns
      to the sign-in screen, and the old email and password no longer sign in; another player's
      character that was in one of those campaigns shows as Free in their lobby
- [ ] New character: "Sync from your D&D Beyond sheet?" → Yes fills in name, picture, speed and HP,
      all editable, and a changed speed or HP survives Resync; Skip → blank form; name only →
      letter placeholder picture; nothing is stored until Create
- [ ] Edit (name, speed, picture, D&D Beyond link/resync/unlink) and Delete (confirm) in the lobby
- [ ] Create campaign in the lobby → opens it and runs the guided setup (owner only)
- [ ] New campaign runs guided setup: upload → crop → calibrate → fog → share link (copy works)
- [ ] Reload after the crop, before finishing setup → step 1 offers "Continue with the already-uploaded map", which opens grid calibration; a brand-new campaign shows no such button
- [ ] Invite link opened while signed out → sign in → lands in that campaign
- [ ] Join by pasting the link or the bare code in the lobby
- [ ] Opening a campaign: a player with one character goes straight onto the board; the owner is
      asked (Dungeon Master or their own character); nobody is ever offered someone else's character
- [ ] Crop a room: drag across the picture draws the box (outside goes dark), edges and corners
      resize it, dragging inside moves it, "Use the whole picture" resets; only the box is saved
- [ ] Join dialog (several free characters): free characters join (token spawns on the start tile); a character in
      another campaign is greyed with "In <name>: leave it first"
- [ ] Lobby shows "In <campaign>" with Open and Leave; Leave frees it; it can join another
- [ ] Only the owner sees "Dungeon Master" in the role picker; ⏏ opens it for everyone
- [ ] Remove from campaign (DM, on a character's board and in the ⚙ roster): asks first → token gone, player back at the
      Join dialog, which says so and still does after a reload; character still in their lobby as Free; joining again works; hide/unhide and ↻ still work
- [ ] DM edits to a member (↻ resync) land; a second player can't move someone else's token
- [ ] ⌂ Lobby leaves the board (no buttons, tooltips or banner left behind)
- [ ] Delete campaign from the lobby (type the name) → gone from the lobby; its
      members' characters show Free
- [ ] Old campaign (made before accounts): banner "Claim as Dungeon Master" → you become DM;
      "This is mine" on an old character moves it into your account, same token
- [ ] Pick DM / pick your character — same role selectable from two tabs
- [ ] Role popup background = fogged player view, never the bare map
- [ ] ⏏ Switch role with a panel open (⚙ Settings, 🧝) → the panel closes; nothing shows behind the role popup
- [ ] ⚙ Settings shows the invite link with Copy link; it is the same link the setup wizard gave
- [ ] Panels: text boxes and selects are dark like the rest of the board; the main button of each panel is blue
- [ ] Map upload → "Grid found": blue lines on the map's printed grid, red walls, orange doors; clicking one leaves it out; Keep → start tile → they are walls
- [ ] Undo and start from scratch → no lines, no walls; two clicks → grid matches the map's printed grid; Find it for me brings back what was found
- [ ] A map without a grid goes straight to the two points; a sheet with two floors warns that their grids don't meet
- [ ] Calibrate: the third click moves point 1 and the fourth point 2, wherever they are; dragging a point moves that one and the order stays
- [ ] Calibrate, fine-tune step: W A S D move the lines one pixel up, left, down, right, held keys keep going, and no tool or attack starts
- [ ] ▦ Calibrate grid (G) on a map in use: the other buttons are dimmed, Esc or Cancel changes nothing; after saving a slightly
      different grid, fog, walls, tints and prepared reveals are at the same place on the picture, tokens haven't moved, and Ctrl/⌘+Z undoes it
- [ ] 🚩 Start tile (X): the square is marked in green, for the DM only; a click moves it, dragging moves the map, Ctrl/⌘+Z takes it back;
      a character who joins afterwards appears there, the others stay
- [ ] With Walls (or the ruler) on, add a room with ＋: the tool goes off, clicks place the points and no walls appear
- [ ] Transparent-PNG map: transparent regions render white, not black
- [ ] Start tile: a character with no room yet spawns on the first open room's start tile
- [ ] Map setup, start-tile step: the chosen square is highlighted in green and follows a
  new click; the highlight goes on save or cancel
- [ ] Rooms: ＋ crops two rooms from one picture (both locked; players see no new tab);
      unlock → players see it; a player views it without moving; Move here on a
      revealed square moves them (party split across rooms); fogged square shows why not
- [ ] Ctrl/⌘+Z undoes your own last move (drag or Move here) and the view follows;
      a DM move pulls that player's view along; locking a room a player views sends them back
- [ ] Battle: DM Start battle (top right, or B) → every window shows "roll initiative"; players can't move; a player
      types their own number, the DM the monsters' (one per kind); Begin battle is
      greyed out until everyone has one
- [ ] Battle turns: highest initiative first, the token whose turn it is glows; on your
      turn drags and Move here stop at your walk speed in total; Ctrl/⌘+Z gives a step
      back; Dash doubles the total once; Confirm move locks the token; End turn passes on;
      off-turn tokens are locked; a fogged monster kind reads "Hidden enemy" for players
- [ ] Battle: the DM places any character at any time (Move here, Move to…), but a monster moves only on its kind's turn, up to its walk speed per token (Dash doubles it); Next turn skips a monster kind with no
      tokens left, a new round starts after the last in the order, End battle frees everyone
- [ ] Tabs: DM rename, reorder by drag, delete (asks once, nothing to type; characters move to another open room)
- [ ] Old campaign (made before rooms) opens with its map as the only open room
- [ ] Grid visible toggle + color/opacity sync to the player window
- [ ] In a battle, pull a token further than its movement, press Dash, then drag it again at once: it moves on the first try (Windows too)
- [ ] Player drag: live in the DM window with its distance line, blocked by fog however fast the drag (Move here still reaches the far side); another player sees no line and no
      movement until it is let go, then the token drifts straight to its new place
- [ ] DM drags an NPC: players see no line and no movement until it is let go, then it drifts there; into fog it drifts under
      the fog and is gone; Move here, undo and pushes drift too; alt-tab mid-drag sends the token back to where it was
- [ ] Ruler: shows both directions, red past walk speed,
      clears on release; killed tab mid-drag leaves no ghost, and the token where it was
- [ ] Fog: one fast drag across the map paints an unbroken line (no skipped squares), also diagonally
- [ ] Fog: press/drag hides; Ctrl/⌘+press reveals (green preview); brush up to 15×15;
      Mac Ctrl+click no context menu; Ctrl/⌘+Z takes back one stroke, *Reveal all* or *Hide all*
- [ ] Fog is a session: while it is on, the tabs and panels are dimmed and do nothing; another tool, by mouse
      or key, asks to save when something changed; the player sees no change until **Finished**, then all of it at once; **Cancel** or Esc asks first when
      something changed; Ctrl/⌘+Z after Finished brings the old fog back in both windows
- [ ] Light spreading into a reveal, in the player's window: from each gap in the wall (two gaps, two lights); a closed wall → from
      the middle of the shared side; no walls → from all shared sides; fog between → a circle from the middle. NPCs and
      torches show when it gets to them; the view widens smoothly, also when zoomed in; the DM's window changes at once; a reload shows it all lit
- [ ] Player view: hidden squares are the page's background with no trace of the map's edge or grid; zooming out stops at
      the revealed part plus an empty border of a set size, and panning stops at that border; revealing another room widens it; with everything hidden the window is
      empty and stays so when zooming; the DM still sees and pans the whole map
- [ ] Player, outside the map picture: right-click says "That square is hidden", the same as on hidden map; the DM's rulers
      under fog don't show
- [ ] Fog brush size: slider, mouse wheel, two fingers, `[` `]` → the yellow square changes size while you do it and the zoom stays; pinch and Ctrl+wheel zoom; Space+drag and arrow keys move the map
- [ ] HUD: tools left, battle/settings/sound/lobby top right, panels right; a hint shows on hover and goes on click; every key in the ? list works, none while typing or in a dialog; with any tool but Move on, tokens can't be dragged
- [ ] One thing at a time: Walls on, open Atmosphere → Walls is off, and the other way round; same for every tool and panel, by button and key. With unsaved fog, tints, reveal, atmosphere, handout or NPC details: **Save** saves and switches, **Don't save** drops it and switches, **Stay** (or Esc) changes nothing
- [ ] Every question (delete, unlink, rename, end battle) is the app's own dialog, never a browser pop-up; Esc cancels
- [ ] DM: panning stops at a border round the map, the same size on every side and at any zoom; zoom-out stops when the map and its border fit; window resize re-clamps
- [ ] Character tokens nearly fill a square; ruler counts diagonals as 5 ft
- [ ] NPCs (👾 or M): the panel lists each kind with its picture, name, HP, armour class and attack count; "Add NPC" opens its own form (picture cropped to a circle, HP, armour class, speed); click a kind to edit and Save it; adding or removing one of its attacks there keeps unsaved details; copy (stays in bounds), kill, remove quietly, resize ¼/1×1/2×2, fog culling
      for players; every monster has a thick black ring, with red health on it only when shown to players
- [ ] NPCs, "Place": the token is on the pointer with the square under it outlined; a click puts one in the middle of
      that square and the panel stays open; Esc, right-click or picking a tool puts it away and places nothing; off the
      map says so; zooming keeps it on the pointer; on a touch screen press shows it, moving moves it, lifting places it
- [ ] Monster board (DM): Damage/Heal by a typed amount, `+5`/`-5` and Enter; never above max; at 0 it
      dies: skull, sound, gone in every window; Ctrl/⌘+Z brings it back; max health also updates future copies
- [ ] DM: pressing on a character and dragging pans the map; "Move to…" then a click places it, Esc cancels
- [ ] DM hide/remove character → player bounced to role popup; roster labels
- [ ] Delete campaign (typed name) → data gone; players sent to the lobby;
      refresh shows "Campaign not found"
- [ ] Reconnect banner on network loss; queued moves replay after
- [ ] D&D Beyond: link by URL; panel shows walk/jump/HP/attacks; ring on the token in both windows, and the health bar on its board in the ring's colour
- [ ] Take damage on D&D Beyond → Resync (player) or ↻ (DM roster) → ring shrinks anticlockwise
- [ ] Walk override drives the ruler and survives Resync; clearing it restores the synced value
- [ ] Attacks synced from D&D Beyond show their dice and fixed bonus, the same as the sheet's attack list (a longsword with Strength 16 "1d8 + 3 (1d10 + 3 two-handed)", a monk's unarmed strike the Martial Arts die); Magic Missile has a card, "3 × (1d4 + 1)"; a character synced earlier shows them after Resync
- [ ] Hidden or deleted attack survives Resync, and so do a skill's own distance, roll and effect; ring colour syncs to other windows
- [ ] Private character → Public message; junk link → link message; Worker down → "Couldn't reach"
- [ ] Unlink → ring gone, walk box back with the last speed
- [ ] Linked token shows the D&D Beyond portrait; uploading a picture replaces it, "Use D&D Beyond picture" brings it back
- [ ] Hover shows name · HP only and can't be clicked; a click on a token opens its board on the right, a drag never does; clicking another token swaps the board, the same one closes it
- [ ] Boards: each skill is a card with the picture of its effect; only your own aim (DM: a monster's); players see `***` for a monster's health (unless shown), armour class, walk and actions; it closes when the token dies, is fogged or you change room
- [ ] Skill window: hovering a card shows its distance and damage roll; clicking keeps the window open while aiming, and firing, Esc or right-click closes it; the map behind it can still be hit, and it fades while the pointer is there
- [ ] Skill window, Edit: stops the aim; effect (plays its sound; there is no sound to choose), distance, long range and damage roll; Save changes the card's picture and what every window sees and hears; the distance changes how far it aims, the roll is only shown
- [ ] Skill window, Delete: asks first; a character's skill comes back under "Edit my character"; an NPC's is gone for every one of that kind; an NPC's Shove has neither button
- [ ] Damage in a battle: a hit on an enemy or ally asks for the damage before the effect plays, on your turn or off it, and asks the DM for an NPC's attack; then the target loses it; 0 is a miss; Cancel or Esc fires nothing; an area has a box and a number on the map for each token; healing adds; a phone shows a number keypad; no box outside a battle, for Shove or when nobody is hit
- [ ] End battle: a player whose character's health changed gets "set …'s health to" on the right with the board's number (temporary points too when there were any), and nobody else does, the DM included; it survives a reload, and shows when they come back if they were away as it ended; **Open the sheet** opens theirs; after setting it there, Resync takes the card away; Resync without setting it keeps the number and says what came back; Done puts it away
- [ ] ⚙ Settings, "NPCs die at 0 health": on (the default) → an NPC dies at 0; off → it stays on the map at 0, from typed damage and from the Damage button, until Kill
- [ ] Conditions: on a token's board the DM adds and removes them for anyone, a player for their own character only (others' are read-only); every window sees the look and the badges; several at once show two badges and "+n"; the look carries on without a jump when another token moves; with "reduce motion" on nothing moves
- [ ] Conditions with a number of rounds: set on somebody's turn, the number drops each time that turn comes round, in every window, whoever ends the turns; at the end the DM and the character's player are told; End battle ends those counting down and keeps the rest; a copied NPC has none
- [ ] Knockback: Shove moves the target 5 ft straight away; it stops at the map edge or another token, and goes right up to a wall (part of a square if that is all there is); a push of 0–60 ft can be set beside each attack in 🧝; monsters push characters too; a player's push works while the DM's window is open
- [ ] Drag a token, keep the mouse still, Ctrl+Z → the hover label closes
- [ ] Walls (DM 🧱): the side of a square nearest the pointer lights up as a line, no dot; press it, hold, pull → a thick line grows from that side, which is always part of it, and is saved on release; pulling away from its line turns the corner at the end nearest the press; pulling back leaves just that side, as a click; started on a wall that is there, the pull is dashed white and takes down walls and windows all along it, never puts any up, and Ctrl/⌘+Z brings them back; Esc or letting go outside the window saves nothing
- [ ] Walls: clicking a side of a square puts a one-square wall there, clicking it again takes it down (a door closing and opening); the hover preview is dashed white over a wall that a click would remove
- [ ] Windows (DM 🧱, Window): click and pull put up yellow windows; a wall clicked there turns yellow, and red again in Wall; a second click takes one down; tokens and attacks stop at it, torchlight comes through dimmer than through an open doorway, with the frame's thin shadows in it ([+] for one square, [+|+] for two) that turn as the torch moves, and the light of a reveal comes through, in both windows; the player sees no line; Ctrl+Z after **Remove all walls and windows** brings windows back as windows; they stay windows when the grid is changed
- [ ] Portals (DM 🧱, Portal): two clicks link two walls, in one room or across tabs; an arrow shows the open side; only the DM sees them; a token dragged into the open side comes out in front of the other end at once, without drifting across the map, and from the back it is a wall; Turn round, one-way, Show the other end and Remove work; Ctrl+Z brings a token, or a removed pair, back
- [ ] Portals, going in: a token let go against the portal goes in, also from the end of a corridor and at the map's edge; the DM's right-click on a portal offers to send each character through
- [ ] Portal into a locked or fogged room: the player's window is dark with no tabs for 7 seconds, also after a reload, then shows the open rooms with a line at the top and no token or dot; the DM moving the character on to another dark square or room shows the dark screen no second time; the DM gets a message and a mark on the tab; once the room is unlocked and that square is revealed the player is taken there and light spreads out from the character, never brighter than the room's own light
- [ ] No Doors button in the rail; a room that had doors shows none
- [ ] Walls are visible only to the DM; a player's drag stops before a wall, and so does the DM's drag of a monster, in and out of battle; Move here never routes through one; the wall overlaps a stopped token by a twentieth of its width at most, and dragging on slides it along the wall
- [ ] The map's edge is as fog, for the DM's NPCs too: a dragged token stops with its middle at the edge and slides along it, and stays there when dropped; an attack's line and effect end there
- [ ] Attacks, aiming: an attack on your own board (C), an attack on a monster's board (DM) and its right-click "Attack: <name>" all start aim mode (crosshair cursor, line from the token's edge towards the pointer, in the character's ring colour, orange for an NPC)
- [ ] Attack ranges: a 20/60 weapon reads "20/60 ft" on the board, in 🧝 and in 👾 NPCs; an attack with one range reads "5 ft"
- [ ] Aim line: always the full reach in the mouse's direction, however near the mouse, up to the first thing it hits; for a placed area or healing, to the mouse; solid to normal range, dashed to long range, label shows attack name · feet (· disadv. past normal range); 5 ft per square, diagonals included (a diagonal line reaches as many squares as a straight one); a big NPC right beside you reads 5 ft
- [ ] Aim stops: at a wall, at the first hidden square (player), at the first monster the player can see; DM monster attacks ignore fog, stop at walls and at the first character; a shot goes past allies unless the pointer is on one; the shooter never gets a ring; every token that will be hit lights up yellow
- [ ] Area attacks (Fireball, Burning Hands, an NPC's cone): the area is drawn while aiming, with the size on the attack's card whatever effect is chosen; everyone in it lights up and shakes in every window, allies too (and the attacker, when it is placed on the map), but nobody behind a wall; tokens don't stop it; a player gets no ring on a monster they can't see; Edit changes the area or takes it off, and it survives Resync
- [ ] A shot into a wall lands on the near side of the wall; a shot into open ground or fog has no impact (an area attack always has)
- [ ] Effect groups: Edit on a skill card shows a picture each for Melee, Ranged, Magic, Buff and Debuff, with a gold ring on the group of the effect it has; a click opens only that group's effects and "All groups" goes back; the colour, distance, area and roll show only while the selected effect is in the open group; every picture plays as soon as the mouse rests on it, and an effect plays when tapped on a phone; the lists in 🧝 and 👾 NPCs have the same groups
- [ ] Healing and buffs: a skill with a Buff effect, or a healing spell from the sheet, lights up only the token under the pointer, yourself included, past enemies but not through walls; no red shake and no hit sound. A debuff is stopped by the first enemy and shakes it; the drains flow from the target to the caster
- [ ] Effect colour: Edit on a skill card, Colour: the chosen effect plays on and changes colour while you drag, by finger too; Done goes back to the settings; Save this colour puts it in the row, and it is there for another skill, an NPC, and on another device; Remove from saved takes it out; after Save every window sees it; "Use the effect's own" takes it back; it survives reload and Resync
- [ ] Effect size and speed: Edit on a skill card, two sliders under the colour, 50% to 200%: the chosen effect keeps playing and changes as you slide, by finger too; after Save every window sees it, for a character and an NPC; the same tokens light up and are hit, and the shake comes when the blow lands
- [ ] Attacks saved with one of the 14 first effects (Fire bolt, Punch, Claws…, now gone): the card shows and plays the closest one there is, with no Edit or Resync needed, on characters and NPCs
- [ ] Aim controls: Esc and right-click cancel (no context menu, no monster menu); left click fires and leaves aim mode; no pan, no token drag and no board opens while aiming; Mac Ctrl+click cancels
- [ ] Aim refusals: a player can't aim another character (their cards only show what they do); your character in another room → toast "in another room"; DM sees "No attacks" hint on a monster with none
- [ ] Firing: every window viewing that room sees the effect and hears its sound, then the target token shakes red and a hit sound plays; a window on another room sees and hears nothing; the DB node `campaigns/<cid>/fx/<id>` disappears after ~5 s (and at once if the firing tab is closed); reloading afterwards replays nothing
- [ ] Effect choice: 🧝 panel "Attack effects and pushes" lists each attack (an unlinked character: Unarmed Strike and Shove) with a select; choice survives reload and Resync; the fired effect matches it; unchosen attacks use the default
- [ ] Monster attacks: 👾 "Monster attacks": pick a monster, add (name, range, long, push, effect), remove; the right-click menu lists "Attack: <name>" and fires that effect; a 2×2 monster can hit a character standing next to it
- [ ] Action keys: cards show Q W E R T Y… in order; tapping one fires straight away towards the mouse, however near or far (own board closed too; DM: with an NPC's board open); a tap never shows the line, not even behind the damage box (rings still show who is hit); holding it for 0.2 seconds or more shows the line, which follows the mouse, and letting go fires once; Esc or a right-click while holding cancels; a placed area or healing needs the mouse on the map; in a battle the letter isn't typed into the damage box
- [ ] Change key (window of a clicked card): two actions swap; V, C and P are refused; Backspace gives the usual one back; still there after a reload
- [ ] Several attacks quickly after each other, from one and from several players: every effect plays to its end
- [ ] Measure (📏, everyone; no key): press and drag on the map → a blue dashed ruler from the point pressed to the pointer, not snapping to squares, with the straight distance to the nearest foot; other windows see it live; it goes on release and leaves nothing in `drags`; tokens do not move while it is on; Esc or V switches it off
- [ ] 🔊/🔇 button mutes your own browser only, and is remembered after reload
- [ ] Aiming leaves nothing behind: after firing/cancelling, no `#aim` element, no crosshair, and panning and token drag work again
- [ ] Ping: press P with the mouse on the map → a pin (upside-down teardrop) drops on that spot in your ring colour with your character's name, with a chime, in every window looking at that room; it goes after 1.5 seconds; over a panel P does nothing
- [ ] Ping: on a touch screen, holding a finger on the map for half a second does the same; the DM's pin is yellow and says DM; a second ping from the same player replaces the first; a drag still pans without pinging
- [ ] Recorded sounds: an arrow, a bolt, a gust of wind and anything thrown each sound shorter at 10 ft than at 60 ft, at the same pitch, and end as the hit sounds; at 50% effect speed they last twice as long; hits vary between three sounds
- [ ] Fixed sounds: sword, heavy blade, stab and buff effects each have their own; a weapon stopped by a wall clangs (metal) or thuds (fists, claws, stones), but not if it hit someone, and magic adds nothing, except fire, ice and water, which have a sound of their own on whatever they hit, in place of the hit sound; a 2×2 NPC dies with a deeper, longer sound than a smaller one
- [ ] Footsteps: a player's move is heard in every window on that room once the token is let go, longer for a longer way; not while dragging, nor for NPCs or a pushed character
- [ ] New-area sound: clear fog and press Finished, run a prepared reveal, unlock a room: you and the players hear it once each time. Silent while painting, when hiding, in a locked room, when opening another tab, and when lining up the grid
- [ ] Table sounds (📯 or D, DM): each button is heard by you and every player, also one in another room; 🔇 silences it for that person only; players have no such button
- [ ] Handouts (📜 or H, DM): write a letter, a portrait and a title card. **Preview** shows it on your screen only; **Show** puts a letter or picture on every player's screen while your map stays in view; a title card plays on every screen and goes by itself
- [ ] Handouts, as a player: ✕ Close or Esc closes it, **Look** (right) opens it again, a reload keeps it closed; it goes when the DM presses **Put away**; a damage box that was open stays on top
- [ ] Prepared reveals (🚪 or E, DM): paint squares, place two kinds of NPC, one of them on a square players already see; save. The player's window shows no change; **Reveal** shows squares and NPCs together; Ctrl/⌘+Z hides them and the reveal is back in the list
- [ ] Prepared reveals: Ctrl/⌘ rubs out, Ctrl/⌘+Z undoes one step, the brush sizes as for fog; a waiting NPC can be dragged, sized and removed, also by finger; Cancel asks when something changed; closing the panel takes the gold off the map; a deleted room takes its reveals with it
- [ ] Atmosphere (🌙 or A, DM): each map light, weather, ambience and music shows and plays for you at once, and for the players after **Save**; its bar makes it weaker or stronger, and at 0 it is gone; closing the panel, changing tab or taking a tool without saving asks first; each room keeps its own
- [ ] Torchlight (with Darkness or Moonlight on): the characters' torches go on and off together; placed ones go on or off with a click, move with a drag and go with a right-click while the panel is open; one under fog lights when its square is revealed (Finished, or a prepared reveal), and players never see a mark for one; the bar changes how far they all reach; no light gets through a wall, also while a character is dragged along it
- [ ] Atmosphere, as a player: hidden squares stay the page's colour with every light and weather; 🎵 has a volume each for ambience and music, for you only, and 🔇 silences both; the loops have no gap or click where they start again; the map still pans and zooms smoothly on the slowest computer at the table, and in Safari, with several torches lit
- [ ] Tutorial: a new account's first campaign starts it at the picture, and it reaches the extras by doing what it says; a player who joins gets the shorter one; Skip tutorial ends it for good, a reload doesn't; ? → Show me the tutorial starts it again
- [ ] New version: leave the DM's and a player's window open through a merge; **New version, click to reload** comes up at the bottom left of both within about two minutes of it going live; a click brings the new version, also in Safari, and the message is gone
- [ ] Lingering spells (🕸 or L, DM only): a spell picked in the panel follows the pointer as a yellow outline, and a click puts it down in every window; a wall is pulled from end to end, by finger too; **Move**, **End** and the number of rounds work; a player has no 🕸 and L does nothing, but sees the part on revealed squares
- [ ] `node --test` green (Node ≥ 20)
