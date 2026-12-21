# Accounts, walls and attacks — design

Date: 2026-12-20. Decided by Claude on the user's behalf (user away, asked for
autonomous work with Claude's recommendations). Builds on the rooms,
D&D Beyond sync and map-view specs in this folder.

## 1. What the user asked for

1. **Accounts.** People sign in, keep their D&D characters in their account,
   create a campaign (as its Dungeon Master) or join someone else's.
2. **Campaign data in the database.** Positions, rooms, fog, walls and
   monsters live on the campaign. A character's health lives on the
   character (one campaign at a time, so no per-campaign copy).
3. **Deleting.** The campaign's owner can delete the campaign. A user can
   delete their own characters.
4. **One campaign per character.** A character can be in at most one
   campaign. It can leave and then join another.
5. **Character card.** Hover any character, click the name in the hover
   label → a window with the character's details (exists today). Split its
   list into **Actions**, **Bonus Actions** (and **Reactions** when there are
   any). Show all actions, not only attacks. Only attacks are clickable, and
   clicking one starts aiming it (section 7).
6. **Walls.** A DM tool: thin red lines on grid lines, snapped to the
   nearest grid corner like doors. Press, hold and pull: the first pull
   fixes the direction (across or down), pulling further extends the wall,
   releasing creates it. DM sees walls; players never see them. Walls block
   movement and attacks.
7. **Map edge.** Players can't move a token off the map picture.
8. **Attacks.** Aim and fire from the Phase 2 notes
   (`2026-12-20-ddb-sync-hp-ring-design.md` §12), with placeholder
   animations players choose per attack, a red shake on the target when hit,
   and placeholder sounds for attacks and hits.

## 2. Work packages and order

| Package | Branch | Depends on |
|---|---|---|
| A. Accounts and data model | `feat/accounts` | — |
| B. Walls, map edge, ray casting | `feat/walls` | — |
| C. Actions on the character card | `feat/actions-card` | — |
| D1. Effects and sounds library | `feat/fx` | — |
| D2. Aiming and firing | `feat/attacks` | B, C, D1 merged |

B, C, D1 and D2 work with today's data model and go live when merged.
A needs two Firebase console steps from the user (enable Email/Password
sign-in, publish the new rules), so its PR is merged only after those.

Every package: vanilla ES modules, no build step, no new runtime
dependencies. Pure logic in node-testable modules with `node --test` tests.
Keep `node --test` green. `node --check` skips files with `export`: copy a
module to a `.mjs` file in the scratchpad before checking it.

## 3. Data model after accounts (package A)

```
users/<uid>                    { name, createdAt }
users/<uid>/campaigns/<cid>    { name }            index of campaigns I own
characters/<charId>            { owner: uid, campaign: cid|null, name, speed,
                                 imageB64, imageChoice, ringColor,
                                 ddb: {…, hp}, attackFx: {<attackKey>: effectId},
                                 createdAt }
campaigns/<cid>/meta           { name, owner: uid, ownerName, createdAt, setupDone }
campaigns/<cid>/characters/<charId>  { owner: uid, room, positions/<mapId>: {x,y},
                                       hidden, joinedAt }   board record only
campaigns/<cid>/rooms, maps/<mapId>/{image, grid, fog, doors, walls, monsters, startTile, name}
campaigns/<cid>/monsterLibrary/<id>  { label, imageB64, defaultMaxHp,
                                       attacks/<key>: {name, range, long, act, effect} }
campaigns/<cid>/drags/<sessionId>    { by: uid, … }
campaigns/<cid>/fx/<id>              { by: uid, … }   attack events (section 7)
```

- `ctx.characters[charId]` stays one merged object per character on the
  board: `{ ...boardRecord, ...characterDoc }`. Every reader keeps working.
- **Writes.** Room, positions and hidden go to the board record
  (`campaigns/<cid>/characters/<id>`, as today). Everything else goes to
  `charDataPath(cid, charId)` from `js/paths.js`; package A changes that
  function to return `characters/<charId>` for owned characters, and the
  board record path for legacy unowned ones.
- **DM** = the account whose uid is `meta.owner`. The DM may also play a
  character of their own; the role picker offers "Dungeon Master" plus the
  user's own characters in this campaign.
- **Join** = one multi-path update: `characters/<id>/campaign = cid` and
  create `campaigns/<cid>/characters/<id> = {owner, joinedAt}` (the token
  spawns at the room's start tile as today).
- **Leave** = one update: delete the board record and set `campaign` null.
- **A dangling campaign** (deleted campaign, or DM removed the board
  record) means the character is free; the client clears `campaign` when it
  sees one.
- **Delete character** = one update deleting `characters/<id>` and its
  board record. **Delete campaign** = delete `campaigns/<cid>` and
  `users/<uid>/campaigns/<cid>`.
- **Legacy campaigns** (made before accounts: no `meta.owner`). Any signed-in
  user can "Claim as Dungeon Master" (writes `meta/owner`, `meta/ownerName`
  and their index entry). Legacy characters (board record holding all data,
  no `owner`) can be claimed with "This is mine": one update creates
  `characters/<id>` with the data fields and rewrites the board record to
  `{owner, room, positions, hidden}`, same id.

## 4. Security rules (package A)

Written to `database.rules.json`, tested against the emulators with a
rules test suite (signed-in users made through the Auth emulator).

```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "users": {
      "$uid": {
        ".read": "auth != null",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "characters": {
      ".read": "auth != null",
      ".indexOn": ["owner"],
      "$charId": {
        ".write": "auth != null && (
            (!data.exists() && newData.child('owner').val() === auth.uid)
         || (data.exists() && data.child('owner').val() === auth.uid)
         || (data.exists() && newData.exists() && data.child('campaign').isString()
             && root.child('campaigns/' + data.child('campaign').val() + '/meta/owner').val() === auth.uid))",
        ".validate": "newData.hasChild('owner')",
        "owner": { ".validate": "newData.isString() && (data.exists() ? newData.val() === data.val() : newData.val() === auth.uid)" },
        "campaign": { ".validate": "!data.exists() || newData.val() === data.val()
            || !newData.parent().parent().parent().child('campaigns/' + data.val() + '/characters/' + $charId).exists()" }
      }
    },
    "campaigns": {
      "$cid": {
        ".read": "auth != null",
        ".write": "auth != null && (
            (!data.exists() && newData.child('meta/owner').val() === auth.uid)
         || data.child('meta/owner').val() === auth.uid)",
        "meta": {
          "owner": {
            ".write": "auth != null && !data.exists() && newData.val() === auth.uid && root.child('campaigns/' + $cid + '/meta').exists()",
            ".validate": "newData.isString() && (!data.exists() || newData.val() === data.val())"
          },
          "ownerName": {
            ".write": "auth != null && newData.parent().child('owner').val() === auth.uid"
          }
        },
        "characters": {
          "$charId": {
            ".write": "auth != null && (
                (!data.exists() && newData.child('owner').val() === auth.uid)
             || data.child('owner').val() === auth.uid
             || (data.exists() && !data.child('owner').exists() && newData.child('owner').val() === auth.uid))",
            ".validate": "newData.hasChild('owner')
                ? (newData.child('owner').val() === newData.parent().parent().parent().parent().child('characters/' + $charId + '/owner').val()
                   && newData.parent().parent().parent().parent().child('characters/' + $charId + '/campaign').val() === $cid
                   && (!data.child('owner').exists() || data.child('owner').val() === newData.child('owner').val()))
                : (data.exists() && !data.child('owner').exists())"
          }
        },
        "drags": { "$sid": { ".write": "auth != null && (!data.exists() || data.child('by').val() === auth.uid) && (!newData.exists() || newData.child('by').val() === auth.uid)" } },
        "fx": { "$id": { ".write": "auth != null && (!data.exists() || data.child('by').val() === auth.uid) && (!newData.exists() || newData.child('by').val() === auth.uid)" } }
      }
    }
  }
}
```

Rules JSON can't hold line breaks inside strings: write each expression on
one line in the real file. The `.write` at `campaigns/$cid` already covers
the DM for everything under the campaign. The rules test suite must cover
at least: create/read/delete own character; can't write someone else's
character (except the DM editing a member, never `owner`, never deleting);
join; can't join a second campaign; leave then join another; DM removes a
member, then the character can join elsewhere; campaign deleted, then the
character can join elsewhere; non-owner can't delete a campaign or write its
maps; a player moves only their own token; drags and fx only with
`by = own uid`; claim a legacy campaign and a legacy character; can't claim
an already-owned one; signed-out users read nothing. Fix the rules (and say
so) wherever the emulator shows this draft is wrong.

## 5. Accounts UI (package A)

- **Firebase Auth**, email and password, from the same CDN version
  (`firebase-auth.js` 10.12.2). All auth calls live in `store.js`. In
  emulator mode (`?emu`), connect the Auth emulator at `127.0.0.1:9099`.
- **Signed out:** one screen with Sign in / Create account (display name,
  email, password) and "Forgot password?" (sends the reset email). Friendly
  messages for wrong password, email in use, weak password, and
  `auth/operation-not-allowed` ("Accounts aren't switched on yet: the site
  owner must enable Email/Password sign-in in Firebase").
- **Lobby** (`#/`): "Signed in as <name>" + Sign out.
  - *My characters:* portrait, name, where it is ("In <campaign>" with Open
    and Leave, or "Free"), Edit (name, walk speed, picture, D&D Beyond
    link/resync/unlink), Delete (confirm).
  - *New character:* name + D&D Beyond link (name and portrait from D&D
    Beyond), or name + picture + walk speed. With neither picture nor
    portrait, use a plain generated placeholder picture.
  - *My campaigns (Dungeon Master):* Open, Delete (type the name to
    confirm), Create campaign (name). Creating opens the campaign and runs
    the existing setup wizard (replace the `vtt_creator_` localStorage check
    with "I am the owner and `setupDone` is false").
  - *Join a campaign:* paste an invite link or code.
- **Opening a campaign** (`#/c/<cid>`) while signed out shows the sign-in
  screen, then continues to the campaign. In the campaign:
  - Owner: role picker with Dungeon Master and their own member characters.
  - Others: their member characters; if none, a Join dialog listing their
    characters (free ones selectable; ones in another campaign disabled with
    "In <name>: leave it first"), "Create a character" (back to the lobby),
    and, for legacy campaigns, "This is mine" on unowned characters.
  - Legacy campaign with no owner: a banner with "Claim as Dungeon Master".
  - DM panel: roster gets "Remove from campaign" (deletes the board record)
    instead of deleting the character; hide/unhide and ↻ stay. "Delete
    campaign" also removes the index entry.
  - The rail gets "⌂ Lobby" (leave the board, back to the lobby); "Switch
    role" stays for owners who also play.
- **Docs:** update `docs/firebase-setup.md` (enable Email/Password sign-in;
  publish `database.rules.json`, now with no password placeholder) and the
  README; add the new checks to `docs/manual-test-checklist.md`.

## 6. Walls and map edge (package B)

- **Edge keys** (stored as `maps/<mapId>/walls/<key>: true`):
  `h_<col>_<row>` = the top edge of cell (col,row), from grid corner
  (col,row) to (col+1,row); `v_<col>_<row>` = its left edge, from corner
  (col,row) to (col,row+1). Corner (col,row) is at world
  `(offX + col·cellPx, offY + row·cellPx)`.
- **Pure module `js/walls.js`** (tested): `snapCorner(x, y, grid)`,
  `wallKeysBetween(cornerA, cornerB)` (straight run along one axis),
  `edgeSegment(key, grid)`, `segmentBlocked(p1, p2, walls, grid)` (true when
  the segment crosses or touches any wall edge; only edges in the segment's
  bounding box are checked), `insideMap(x, y, grid, mapW, mapH)` (the centre
  of the point's square lies inside the picture), `reachable(fromCell,
  toCell, {walls, isOpen, inMap})` (4-neighbour search through open squares
  not separated by a wall), and `castRay(from, to, {walls, grid, isOpen,
  targets: [{id, x, y, r}]})` → `{ end: {x, y}, hitId, stoppedBy:
  'wall'|'fog'|'target'|'range' }`, which stops at whichever comes first
  along the segment: a wall edge, the first square that is not open (use a
  grid traversal), or the nearest target circle.
- **Wall tool** (DM, rail button 🧱 "Walls"): press snaps to the nearest
  corner; the first pull of over a quarter square fixes the direction to
  whichever axis moved more; the preview runs from the start corner to the
  corner nearest the pointer along that axis; release writes all edges in
  one update. Ctrl/⌘ + press-and-pull erases along the line instead. The
  popover explains this and has "Remove all walls in this room" (confirm).
- **Wall layer:** one SVG in the world, DM only, red lines with
  `vector-effect: non-scaling-stroke` about 1.5 screen px wide, above the
  fog wash, redrawn only when walls, the room or the role change.
- **Movement (players only; the DM can move anything anywhere):** while
  dragging, a step whose segment from the last allowed point crosses a wall,
  or whose point is outside the map, is refused (the token stays at the last
  allowed point), exactly like the fog check today. "Move here" in the same
  room also needs the target to be `reachable` from the character's square
  ("A wall is in the way"), and every target must be `insideMap`.
- **Everyone, all tokens:** a drop outside the map picture is pulled back
  inside it.

## 7. Actions card (package C) and attacks (packages D1, D2)

### Actions on the card (C)

- `ddb.js` gains `actionList(c)`: every entry in `c.actions.*` with its
  activation (1 → action, 3 → bonus action, 4 → reaction, other →
  special), plus the existing attacks, in sheet order. Each item:
  `{key, name, act, attack: attackKey|null}`. `syncUpdates` stores it as
  `ddb/actions`. Characters synced before this have no `ddb/actions`: the
  card then lists the attacks only.
- `boardAttacks(ch)`: the character's visible attacks (not hidden), or, for
  a character not linked to D&D Beyond, one Unarmed Strike (5 ft, action).
- Card sections, in order, each only when it has entries: **Actions**,
  **Bonus Actions**, **Reactions**, **Other**. Attacks show their range text.
  On your own character's card, attacks are buttons that call
  `ctx.startAttack?.({kind: 'char', id}, attack)` and close the card. Other
  entries are plain text. Under Actions, one small line: "Also: Dash,
  Disengage, Dodge, Help, Hide, Ready, Search, Use an Object".

### Effects and sounds library (D1)

- `js/fx/effects.js`: `EFFECTS` (id, label, kind 'ranged'|'melee', sound)
  with at least these placeholder effects: arrow, crossbow bolt, thrown
  dagger (spins), fire bolt, fireball (orb, then burst), magic missile (three
  darts), lightning (jagged flicker), ice shard, acid splash, eldritch blast
  (purple beam), radiant beam, sword slash (arc at the target), punch
  (impact burst), claws (three scratches). `defaultEffect(attack)`: melee
  (range ≤ 10 ft) → slash, a weapon with long range → arrow, else magic
  missile. `playEffect(layerEl, id, from, to, {cellPx, hit})` draws inside a
  world-space layer (so it pans and zooms with the map) and returns a
  promise that resolves at the impact moment, then cleans up its own
  elements. Use the Web Animations API on a few DOM or SVG elements: no
  canvas loop, at most 8 effects at once (oldest dropped),
  `prefers-reduced-motion` gives a short simple version.
- `js/fx/sounds.js`: placeholder sounds made with the Web Audio API (no
  sound files): at least twang, thunk, whoosh, fire, zap, thunder, ice,
  splash, magic, swish, punch and claw for attacks, and three hit sounds.
  `playSound(id)`, `playHitSound()` (random hit sound), `setMuted()`,
  `isMuted()` (saved in localStorage `vtt_sound`). One shared
  AudioContext, resumed on the first pointer press.
- `hitReaction(tokenEl)`: CSS class for about 600 ms: shake plus red glow,
  and a hit sound. The CSS lives in `css/app.css`.
- `dev/fx-demo.html`: a page that plays every effect and sound, for checking
  them by eye.

### Aiming and firing (D2)

- **Start:** an attack button on your own character card, a ⚔ rail button
  (players) listing your attacks, or the DM's right-click menu on a monster
  ("Attack: <name>" for each of the monster's attacks).
- **Aim:** a line from the attacker's centre follows the pointer: solid up
  to normal range, dashed from there to long range. Range counts 5 ft per
  square with diagonals (the line can reach `range/5` squares along its
  longer axis). `castRay` decides where it stops. Players: walls, the first
  hidden square, or the first monster they can see. DM's monster attacks:
  walls, or the first character (fog doesn't stop them). Allies never stop a
  line. The target gets a highlight ring; a label shows the attack name and
  distance. Esc or right-click cancels.
- **Fire:** a click writes one event to `campaigns/<cid>/fx/<id>`:
  `{by, sid, mapId, from, to, effect, targetKind, targetId, at}`, and the
  firer deletes it after 5 s (plus `onDisconnect` removal). Every browser
  plays events it receives after it subscribed (never old ones), only for
  the room it is looking at: the effect and its sound at launch, then, if
  there is a target, `hitReaction` on the target's token at impact.
- **Effect choice:** the character panel lists each attack with a select of
  effects (default from `defaultEffect`), saved at
  `charDataPath(...)/attackFx/<attackKey>`. Monster library entries get an
  attack list (name, range, long range, effect) edited in the 👾 popover.
- **No game effect:** HP never changes; firing again is fine.
- 🔊 rail button toggles sound for everyone's own browser.
