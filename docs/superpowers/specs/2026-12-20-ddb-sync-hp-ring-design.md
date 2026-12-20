# D&D Beyond sync and health ring (Phase 1) — Design Spec

Date: 2026-12-20
Status: Approved design, not yet implemented.
Builds on: `2026-07-06-dnd-vtt-design.md` (the v1 board).
Calculation rules: `docs/ddb-calculations.md` (verified on 15 characters).

## 1. Purpose

Players keep their D&D Beyond (DDB) sheet open on a second screen and roll
there. The board should know the few things that matter on the map: how far a
character can walk and jump, which attacks they have and how far each
reaches, and how healthy they are. Players link their DDB character once and
press **Resync** when something changes (most often after taking damage).

Phase 1 delivers the data and the health ring. Phase 2 (separate spec) uses
the attack list for targeting, wall-blocked attack lines, animations and the
hit shake.

## 2. Decisions (from brainstorm)

| Topic | Decision |
|---|---|
| Source | Unofficial `character-service.dndbeyond.com/character/v5/character/<id>`; character must be **Public** |
| Browser access | DDB sends no CORS header, so a free **Cloudflare Worker** passes the JSON through |
| Where the maths runs | In the browser (`js/ddb.js`); the Worker never interprets data |
| What syncs | Walk speed, jump (long/high), HP (max/current/temp), attack list with ranges |
| Not synced | Name, portrait, AC, to-hit, damage, conditions (players roll on DDB) |
| Sync timing | Manual only: **Resync** button. No polling |
| Wrong numbers | Per-number manual override that survives resyncs |
| Health display | Ring around every linked character token, visible to everyone |
| Phasing | Phase 1 = sync + ring. Phase 2 = attacks on the map, walls, animations |

## 3. Architecture

```
Player browser ──GET /character/<id>──▶ Cloudflare Worker ──▶ character-service.dndbeyond.com
      │                                      (adds CORS header)
      │ parse with js/ddb.js
      ▼
Firebase campaigns/<cid>/characters/<charId>/ddb  ──▶ every client re-renders the ring
```

- **Worker** (`workers/ddb-proxy/worker.js`, `workers/ddb-proxy/wrangler.toml`):
  - Accepts only `GET /character/<digits>`; anything else returns 404.
  - Fetches `https://character-service.dndbeyond.com/character/v5/character/<id>`
    and returns its status and body unchanged.
  - Adds `Access-Control-Allow-Origin` only for allowed origins:
    `https://kenkoshaw.github.io` and `http://localhost:8080`. Other origins
    get no CORS header, so other sites can't use the Worker from a browser.
  - Caches successful responses for 60 seconds at the edge, so a burst of
    resyncs is one upstream request.
  - Free plan limit is 100,000 requests a day; a table uses a few dozen.
- **Config:** `js/config.js` gains `ddbProxyUrl` (the Worker's
  `*.workers.dev` URL). If it is empty, the DDB controls are hidden.
- **Parser** (`js/ddb.js`): pure functions, no DOM or Firebase, so `node
  --test` covers it.
  - `parseCharacterId(input)` → id from a full sheet URL
    (`dndbeyond.com/characters/103738151`, with or without a trailing slug or
    `/builder`) or bare digits; `null` if no id is found.
  - `summarize(data)` → `{ name, walk, jump: {long, high}, hp: {max, cur, temp}, attacks: [...] }`
    following `docs/ddb-calculations.md` exactly.
- **Sync module** (`js/ddbSync.js`): `syncCharacter(charId)` fetches through
  the Worker, calls `summarize`, writes the result to Firebase, and returns a
  user-facing error string on failure.

## 4. Data model

New fields under the existing `campaigns/<cid>/characters/<charId>`:

```
ddb:
  id: "103738151"                    # DDB character id (string)
  syncedAt: 1766234400000            # ms since epoch
  name: "Seth"                       # DDB name, shown in the panel only
  walk: 35                           # synced value
  jump: {long: 8, high: 2}           # running-start values, ft
  hp: {max: 38, cur: 38, temp: 0}
  attacks/<key>:                     # key = "<kind>-<ddb id>", stable across syncs
    name: "Acupuncture Needle"       # custom name if set on DDB
    range: 20                        # ft; 5 for melee
    long: 60 | null                  # long range, ft
    act: "A" | "BA" | "R" | "S"      # action, bonus action, reaction, special
    save: bool                       # true for saving-throw damage spells
    order: 0                         # display order (sheet order)
  hiddenAttacks/<key>: true          # player choice; NOT touched by resync
  overrides: {walk?, jumpLong?, jumpHigh?, hpMax?}   # NOT touched by resync
ringColor: "#52c46a"                 # player choice, default green
speed: 35                            # existing field, now derived (see below)
```

- **Attack keys:** `w-<inventory id>` for weapons, `u-1` for the basic
  unarmed strike, `a-<action id>` for actions, `s-<spell id>` for spells.
  Keys stay the same across resyncs, so `hiddenAttacks` keeps working. An
  attack removed on DDB disappears on the next resync; its hidden flag is
  harmless and is cleaned up then.
- **`speed` stays the single source for the ruler.** After every sync, and
  whenever an override changes, the client writes
  `speed = overrides.walk ?? ddb.walk`. The existing ruler code
  (`tokenLayer.js`, `campaign.js`, `overlayLayer.js`) is unchanged.
- **HP override:** `overrides.hpMax` replaces `hp.max` for the ring. `hp.cur`
  is clamped to it.
- **Unlinking** removes `ddb`, keeps `speed` as last set, and removes the
  ring.

## 5. User interface

### Character panel (player, existing `characterPanel.js`)

Added below the current fields:

- **D&D Beyond link** input (URL or id) and a **Link** button. Linking runs
  the first sync.
- When linked:
  - "Linked to Seth · synced 3 min ago" with **Resync** and **Unlink** buttons.
  - Read-only summary: walk, jump long/high, HP cur/max (temp).
  - An override input beside walk, jump long, jump high and max HP. An
    empty input means "use D&D Beyond"; a filled one is marked "(manual)".
  - Attack list: name, range ("5 ft", "20/60 ft"), action type, and a
    checkbox to hide it from the board.
  - **Ring colour** picker.
- The existing walk speed input is replaced by the override input once the
  character is linked.

### DM roster (existing `dmPanel.js`)

Each linked character row gets a **↻** button that resyncs that character,
for when a player forgets.

### Token and tooltip (existing `tokenLayer.js`)

- Hovering a linked token shows:
  "Seth · 38/38 HP (+5 temp) · walk 35 ft · jump 8 ft / 2 ft".
- Unlinked tokens keep the current name-only tooltip.
- Everywhere a number is shown (tooltip, panel summary, ring), the board uses
  the effective value: the override if set, otherwise the synced value.

## 6. Health ring

- Drawn on every **linked** character token, for every viewer. Unlinked
  characters have no ring. Monsters are unchanged (the DM's existing HP
  tracking stays).
- An SVG circle on top of the token's image, stroke width 12% of the token
  size, in `ringColor`. The image is inset by the stroke width so the ring
  doesn't cover the face.
- **Arc:** the remaining arc starts at 12 o'clock and runs clockwise for
  `cur / max` of the circle. As HP drops, the arc shrinks back anticlockwise
  towards 12 o'clock. At 1 HP of 38 a sliver from 12 o'clock remains.
- A faint full-circle track (same colour, 25% opacity) sits under the arc, so
  a missing arc reads as lost health rather than a different token style.
- **0 HP:** no arc; the track turns red.
- **Temp HP** is shown in the tooltip only.
- Implemented with `stroke-dasharray` on a circle rotated −90°, so a change
  in HP is a single attribute update.
- The ring is redrawn by the existing character re-render; it must not break
  the drag guard (`draggingId` keeps the dragged element attached).

## 7. Sync flow and errors

1. Player presses **Link** or **Resync** (or the DM presses ↻).
2. `parseCharacterId` validates the input. Invalid → "That doesn't look like
   a D&D Beyond character link."
3. Fetch `${ddbProxyUrl}/character/<id>`.
4. Errors:
   - 403 or 404 → "Can't read this character. On D&D Beyond, set the
     character's privacy to Public in its Character Settings."
   - Network failure or Worker down → "Couldn't reach D&D Beyond. Try again
     in a minute."
   - `summarize` throws on a field → keep the previous value for that field,
     sync the rest, and toast "Couldn't read <field> from D&D Beyond".
5. Success: one `store.patch` writing `ddb.*` (except `hiddenAttacks` and
   `overrides`) and `speed`. A "Synced ✓" toast confirms it.

Any role can sync any character. As in v1, roles only decide which controls a
browser shows; nothing is enforced server-side.

## 8. Testing

- **Unit (`tests/ddb.test.js`, `node --test`):**
  - Fixtures in `tests/fixtures/ddb/`: Seth (real sheet, 2014 rules, Monk,
    custom names), trimmed to the fields `summarize` reads with no account
    identifiers; and a hand-built 2024 Cleric (no other player's character
    goes in the public repo) covering background ability scores, Tough,
    heavy armour, a reach weapon, damage and non-damage save spells, and an
    unprepared spell.
  - Seth → walk 35, jump 8/2, HP 38/38/0; attacks include "Acupuncture
    Needle" 20/60 A, "Claws of Fury" 5 A, "Mantis Kick" 5 A, "Kung Fu jab"
    5 BA (the sheet also lists Flurry of Blows and others; all are kept).
  - Cleric → walk 35, HP 29/24/3, Glaive 10 ft (reach), Sacred Flame 60
    (save), Guiding Bolt 120, no Command or unprepared Inflict Wounds.
  - `parseCharacterId` for a sheet URL, a URL with a slug, `/builder`, bare
    digits, and junk.
  - Override precedence: `overrides.walk` beats `ddb.walk`; the `speed`
    derivation is tested as a pure function.
- **Worker:** manual. `curl -H "Origin: https://kenkoshaw.github.io"` returns
  200 with the CORS header; another origin gets no header; a non-matching
  path returns 404.
- **Manual checklist additions** (`docs/manual-test-checklist.md`): link,
  resync after taking damage on DDB, ring shrinks anticlockwise, private
  sheet error message, override survives resync, hidden attack survives
  resync, DM ↻ from the roster, ruler uses the synced speed.

## 9. Setup (one-off, by the repo owner)

1. Create a free Cloudflare account.
2. From `workers/ddb-proxy/`, run `npx wrangler login`, then
   `npx wrangler deploy`.
3. Put the printed `https://ddb-proxy.<account>.workers.dev` URL into
   `js/config.js` as `ddbProxyUrl`, then push.

These steps go in `docs/ddb-proxy-setup.md`.

## 10. Risks

- **Unofficial endpoint:** DDB can change or block it at any time. The board
  keeps the last synced values and keeps working without sync.
- **Terms of service:** reading public character data is a grey area. The
  Worker only passes through single character lookups made by a player.
- **Untested rules** (`docs/ddb-calculations.md` §7): magic items that change
  scores, Tough/Hill Dwarf HP, reach weapons, heavy armour, multiclass. Overrides
  cover a wrong number until the rule is fixed.

## 11. Out of scope for Phase 1

Attack targeting and range lines, the wall tool, attack animations, hit
reactions (shake/glow), monster attacks from the DM library (all Phase 2);
name and portrait sync; AC, to-hit and damage; automatic or scheduled sync;
other speeds (fly, swim, climb).

## 12. Phase 2 decisions so far (for its own spec)

Collected 2026-12-20; Phase 2 gets a full design before it is built.

- **Aiming:** pick an attack, then a line comes out from the centre of your
  own token and turns to follow the mouse (no dragging). It shows the normal
  range (solid) and long range (dashed, if the attack has one) at once.
- **Distance:** the same 5-ft-per-square rule as movement, diagonals
  included (`2026-12-20-map-view-fixes-design.md` §4).
- **Stops at:** the first fogged square, DM-drawn wall, or enemy token along
  the line. Only one enemy is ever targeted and highlighted. Walls come from
  a new DM wall tool drawn along grid lines, like doors.
- **Firing:** click to fire. A ranged attack plays its animation up to the
  target (or to full range if nothing is hit); players choose an animation
  per attack. A hit makes the target glow red and shake.
- **Who:** players attack enemies; the DM attacks allies from monsters using
  a per-monster attack list in the monster library (name, range, animation).
- **No game effect:** HP is never changed by an attack; the DM and D&D
  Beyond handle that. Firing again for fun is allowed.
