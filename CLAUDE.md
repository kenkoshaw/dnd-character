# D&D Campaign Map

Shared battle map for remote D&D. `README.md` describes every feature as it works today. GitHub Pages serves `main` at https://kenkoshaw.github.io/dnd-character/, so a merge goes live.

## Commands

```bash
node --test                                            # unit tests, no setup needed
npm --prefix tests/rules ci && npm --prefix tests/rules test   # database rules (needs Java and firebase-tools)
npm --prefix tests/e2e ci && npm --prefix tests/e2e test       # browser tests (also needs Playwright's Chromium)
python3 -m http.server 8080                            # serve the site; there is no build step
```

- To use the app without live data: start `firebase emulators:start --project demo-dnd`, then open `http://localhost:8080/?emu`. Details: `docs/local-testing.md`.
- The browser tests start their own emulators on ports 9000 and 9099. Stop yours first.
- On a Mac where `java` is a stub, put Homebrew's first: `PATH="/opt/homebrew/opt/openjdk/bin:$PATH"`.
- A browser may keep old JS and CSS for a port it has used before. Serve each checkout on a fresh port.
- `node --check` misses errors in files that use `export`. Copy the file to `.mjs` first, or import it.

### In a cloud session

- `gh pr` and `gh issue` fail there. Use `gh api repos/kenkoshaw/dnd-character/...`.
- D&D Beyond is out of reach. Use the saved sheets in `tests/fixtures/ddb/`.
- If a suite cannot run, say so and give the command to run on the owner's machine.

### Which tests to run

- Always: the unit tests.
- When the screen or live updates between players change: the browser tests.
- When `database.rules.json` changes: the rules tests.
- When drawing or what is fetched changes a lot: `tests/perf`, before and after (`docs/local-testing.md`, "Speed").

## Code rules

- Plain JavaScript modules. No framework, no bundler, no runtime npm packages. The Firebase SDK loads from gstatic, pinned at 10.12.2.
- Only `js/store.js` imports Firebase. Everything else goes through `store`.
- Keep logic in pure modules (no DOM, no Firebase) so `node --test` covers it. Writes live beside it in an `…Ops.js` file: `battle.js` and `battleOps.js`, `rooms.js` and `roomOps.js`, `accounts.js` and `accountOps.js`.
- Every stored value put into `innerHTML` (names, labels, numbers, URLs) goes through `esc()` from `js/ui/esc.js`. `tests/e2e/escaping.spec.js` checks this.
- Every subscription made for a campaign is pushed to `ctx.unsubs`, so leaving the campaign stops it.
- Write character data to `charDataPath(cid, charId)` (`js/paths.js`), never to a path built by hand. Characters made before accounts keep their data elsewhere.
- A map's picture never changes: another picture is another room. `subMap` and `readMap` (`js/mapFeed.js`) fetch it once and keep it in the browser. Never subscribe to or read a whole `maps/<mapId>`.
- The token layer keeps a token's element until its looks change (`show` in `js/render/tokenLayer.js`): what it is drawn from goes in `look`, or it won't be redrawn. Don't write to the database in the middle of drawing: the write comes straight back and draws again inside it.
- The torchlight loop rests while nobody moves. Whatever moves a token without a redraw calls `onMoved`.
- Use `store.serverNow()` for times that other browsers compare.
- Ask questions with `askConfirm` and `askText` (`js/ui/ask.js`), never the browser's own pop-ups.
- Appearance choices (ring colour, picture, NPC size) preview live for the person choosing. Others see them after **Save**; closing without saving restores the old look. Follow `preview` in `js/render/tokenLayer.js`.
- On screen, monsters are called **NPCs**. The code and the database say `monster`.
- Recordings are MP3s in `sounds/<group>/`, the group being melee, ranged, magic, buff, debuff or board (hits, walls, deaths, pings). Names are lower case with hyphens; versions of one sound are numbered (`punch-1.mp3`, `punch-2.mp3`), and one plays at random each time. How to add one is at the top of `js/fx/recordings.js`. The loops for a room's atmosphere are in `sounds/ambience/`, listed at its end.
- Start a module with a short comment saying what it is for, as the existing ones do.

## Game rules the board follows

- One square is 5 ft. Movement and attack range count 5 ft per square, diagonals included (`distanceFt`). The ruler tool measures the straight line to the nearest foot (`straightFt`).
- An attack's area (`js/area.js`) comes from the attack, never from the effect that plays.
- An attack is aimed by direction: it always goes its full reach, or to what it hits. Only a placed area and healing go to the pointer (`toPointer` in `js/attack.js`).
- An action's key fires towards the mouse when let go, so a tap fires straight away; held for a fifth of a second (`HOLD_MS` in `js/actionKeys.js`), it shows its aim first (`js/ui/hotkeys.js`). It goes before a tool with the same key. A new key for a player's tool must be added to `TAKEN` in `js/actionKeys.js`.
- The board never rolls dice or works out damage. In a battle the attacker types what they rolled before the effect plays; outside one, attacks change no health.
- The campaign owner's browser takes typed damage off (`js/damageOps.js`), because players may not write monsters or each other's characters. It claims the event first (`store.claim`), so that two open windows don't do it twice.
- Walls block movement, attacks and torchlight. Only the DM sees them.
- A window is a wall that lets light through: `walls/<key>` holds `'window'` instead of `true`. Whatever stops at walls asks `ctx.walls`, which has the windows too; light asks `ctx.darkWalls`, which hasn't (`readWalls` in `js/walls.js`).
- A portal's edge is also stored in `walls`, so whatever stops at walls needs to know nothing of portals. The browser that moves the token takes it through. A character that comes out where its player can't see has `dark: <room>` on its board record until it can (`createDarkWatch` in `js/portalOps.js`); meanwhile nothing on that player's screen may tell where it is: `ctx.inDark` is `'screen'` (an empty window), then `'looking'` (they look round the open rooms).
- A player must not be able to tell hidden map from no map: fog is the page's background colour, and their view reaches only as far as the revealed squares and a border of a set size on screen (`VIEW_BORDER` in `js/geometry.js`, `refreshArea` in `js/roomView.js`).
- Fog stops a player's drag as a wall does, at any speed (`slideTo` in `js/walls.js`). The map's edge stops drags and attacks exactly as fog does, so that a player can't tell which it was. **Move here** is the only way to revealed squares beyond it.
- A drag in progress is shown to the DM only (`setCarried` in `js/render/tokenLayer.js`): it streams to `drags`, and the token's position is written on release. A token whose position changes drifts there in a straight line (`js/drift.js`).
- Fog is painted in a session (`ctx.fogSession`, made by `js/tools/painting.js` for every tool that paints squares). Players get it all at once when the DM presses **Finished**.
- One tool or panel at a time (`js/ui/rail.js`). A tool's button goes through `rail.chooseTool`, a panel's through `rail.togglePopover`, anything else that would end what is on through `rail.leave`: it asks to save first. A panel with a Save button of its own gives `showPopover` its `work`.
- Newly revealed squares light up gradually for players only (`js/spread.js`). Meanwhile their `ctx.revealed` holds just the squares the light has reached, so whatever asks it follows the light. Opening a room, hiding squares and the DM's own screen are at once.
- A prepared reveal lives in `reveals/<mapId>`, never under `maps/` (every player's browser loads that). Only the DM's browser reads it. While one is being painted it holds `ctx.fogSession`, like the fog tool.
- Tints (`js/tints.js`) are only a look. A square stores the name of its tint; its shade and specks follow from the square, so every browser draws the same. Painting them holds `ctx.fogSession`, like the fog tool.
- The finder (`js/mapFinder.js`) runs first whenever a grid is lined up. What it finds is only shown until the DM keeps it, and doing it by hand is always one click away.
- Lining up the grid holds `ctx.calibration`: no tool is on and nothing else can be pressed. Anything new that is stored by square must be added to `bySquare` in `js/regrid.js`, or it moves when the grid changes.
- Private pins live in `pins/<mapId>`, never under `maps/`, for the same reason. Only the DM's browser reads them, and nothing about them goes to `fx`, `drags` or a player's screen.
- Conditions are shown, never enforced. Nobody writes when one counts down: what is left is worked out from the battle's round (`roundsLeft` in `js/conditions.js`).
- Lingering spells are placed by the DM only (on screen; the database rules don't enforce it), shown, never enforced, and count down as conditions do. They are drawn under the fog and cut off at the map's edge, and a player's window leaves out one that is wholly under fog (`onOpenGround` in `js/spells.js`).
- The campaign owner's browser carries out knockback too, because only the campaign's owner may move monsters in the database.
- Read `docs/ddb-calculations.md` before changing `js/ddb.js`. When a sheet's numbers differ from the board's, add the rule there too.

## Where things are

| Area | Files |
|---|---|
| Start-up and routing | `js/main.js`, `js/ui/authScreen.js`, `js/ui/lobby.js` |
| The board and its shared state (`ctx`) | `js/campaign.js`, `js/world.js` (pan, zoom, pointer events) |
| Which room is on screen, and what a change of its map redraws | `js/roomView.js` |
| The buttons and their keys, and the tools and panels each role has | `js/ui/boardUi.js` |
| Tokens | `js/render/tokenLayer.js` (drawing them), `js/render/tokenPlaces.js` (drifts, footsteps), `js/render/tokenTip.js` (their label), `js/tools/dragToken.js` (dragging), `js/dragStream.js` (what the others see of a drag or ruler) |
| Following a room's map, its picture kept in the browser | `js/mapFeed.js` |
| Drawing, one file per layer | `js/render/` |
| DM and player tools | `js/tools/` |
| Panels and dialogs | `js/ui/` (`rail.js` buttons, `tokenBoard.js` token board, `skillPopup.js` skill window, `colorPicker.js`) |
| Movement and undo | `js/moves.js`, `js/ui/moveHere.js`, `js/walls.js`, `js/geometry.js` |
| Portals between walls | `js/portals.js` (walking in, coming out, the dark), `js/portalOps.js` (writes), `js/render/portalLayer.js`, `js/tools/wallTool.js` (its Portal mode) |
| Attack effects: the list and defaults, the drawings, playing them | `js/fx/catalogue.js`, `js/fx/melee.js` and `js/fx/ranged.js` (brushes in `svgKit.js`), `js/fx/paintMagic.js` (brushes in `kit.js`), `js/fx/paintSupport.js` (buffs and debuffs), `js/fx/stage.js`, `js/fx/effects.js` |
| Conditions on tokens | `js/conditions.js` (list and countdown), `js/conditionOps.js` (writes), `js/conditionArt.js` (look), `js/ui/conditionList.js` |
| Lingering spells | `js/spells.js` (the list, shapes, snapping), `js/spellOps.js` (writes), `js/spellArt.js` (pictures), `js/render/spellLayer.js`, `js/ui/spellPanel.js`, `js/tools/spellTool.js` (placing one; shares `js/tools/hold.js` with placing an NPC) |
| Attacks, effects, sounds | `js/attack.js`, `js/area.js`, `js/tools/attackTool.js`, `js/knockback.js`, `js/pushOps.js`, `js/hp.js` and `js/damageOps.js` (typed damage), `js/fx/`, `js/fx/sounds.js` (playing them), `js/fx/recordings.js` (the list of recordings), `js/fx/stretch.js` (fitting them to a shot's flight) |
| The new-area sound, and the DM's sounds for the table | `js/newArea.js` (when each browser plays it), `js/dmSounds.js` (the list, and whose press counts), `js/ui/soundPanel.js` |
| Health to set on D&D Beyond after a battle | `js/healthReminder.js`, `js/ui/healthReminder.js` |
| Light spreading into revealed squares | `js/spread.js` (where from, how far), `js/spreadPlay.js` (playing it), `drawSpread` in `js/render/fogLayer.js` |
| Prepared reveals | `js/reveals.js`, `js/revealOps.js`, `js/ui/revealPanel.js` (the DM's list), `js/tools/revealTool.js` (painting one; shares `js/tools/brush.js` with fog), `js/render/revealLayer.js` |
| The DM's private pins | `js/pins.js`, `js/pinOps.js`, `js/ui/pinPanel.js` (list and note), `js/render/pinLayer.js`, `js/tools/pinTool.js` (placing, dragging) |
| A room's light, weather, ambience and music | `js/atmosphere.js` (the choices and strengths), `js/light.js` (where walls stop torchlight), `js/render/atmosphereLayer.js` (light and weather), `js/tools/torchTool.js` (placing torches), `js/fx/ambience.js` (loops), `js/ui/atmospherePanel.js` |
| Lining up the grid | `js/tools/calibrate.js` (the steps), `js/mapFinder.js` (finding the grid and walls in the picture), `js/render/foundWalls.js`, `js/regrid.js` (what is stored by square, onto the new squares), `js/regridOps.js` (saving, undo) |
| The start tile | `js/tools/startTool.js`; clicks that leave dragging to the map: `js/tools/clickPoint.js` |
| Tinted squares | `js/tints.js` (the colours and shades), `js/tools/tintTool.js` (painting; shares `js/tools/brush.js` with fog), `js/render/tintLayer.js` |
| Handouts | `js/handouts.js`, `js/handoutOps.js`, `js/ui/handoutPanel.js` (the DM's list and form), `js/ui/handoutView.js` (on screen) |
| The tutorial's pop-ups | `js/tour.js` (the steps, and which comes next), `js/ui/tour.js` (showing and pointing), `examples/` (the pictures it offers) |
| "New version, click to reload" | `js/version.js` (which release runs, what to fetch), `js/ui/updateNotice.js` |
| Keys of actions | `js/actionKeys.js` (which action has which), `pressAction` in `js/ui/tokenBoard.js`, `hold` in `js/tools/attackTool.js` |
| The DM taking a character out | `js/ui/removeCharacter.js`; what the player sees: `watchKick` in `js/campaign.js`, `js/ui/rolePopup.js` |
| D&D Beyond | `js/ddb.js` (maths), `js/ddbSync.js` (network), `workers/ddb-proxy/` |

## Database

```
users/<uid>                     profile, the list of campaigns they run, and saved effect colours
characters/<charId>             name, picture, sheet data, owner, campaign
campaigns/<cid>/
  meta                          name, owner (the DM), ownerName, autoDeath (false: NPCs stay at 0 health)
  characters/<charId>           place on the board: owner, room, positions, hidden, conditions, dark, and lingering spells from when players could place them
  rooms/<mapId>                 tab: name, unlocked, order, atmosphere
  maps/<mapId>                  image, grid, startTile, fog, tints, walls, portals, monsters, and lingering spells
  monsterLibrary/<id>           NPC kinds
  reveals/<mapId>/<id>          prepared reveals: name, squares, waiting NPCs
  pins/<mapId>/<id>             the DM's private pins: kind, title, text, place, the NPC it is stuck to
  handouts/<id>                 what the DM prepared: kind, title, text, thumb
  handoutImages/<id>            its full picture
  shownHandout                  the one on the players' screens: id, at
  battle                        phase, initiative, order, turn, characters' health as the turns began
  drags/<sessionId>             live drags and rulers, removed on release
  fx/<id>                       attack (with the typed damage), death, ping and table sound events, removed after seconds
```

- `database.rules.json` decides who may write what. A new path or a new kind of write usually needs a rule and a case in `tests/rules/rules.test.js`.
- Rules are **not** published by a merge. The owner runs `firebase deploy --only database`. Say so in the PR.
- Existing campaigns must keep working, including those made before accounts or before rooms.

## Pull requests

- Branch `feat/…`, `fix/…` or `chore/…` from `main`. Title: `feat: <what the user gets>`.
- Body: what changed, what stayed the same, whether the database rules changed, what was tested.
- Update `README.md` when behaviour changes, `js/tour.js` when something a step points at or describes changes, and `docs/manual-test-checklist.md` when there is something new to check by hand.
