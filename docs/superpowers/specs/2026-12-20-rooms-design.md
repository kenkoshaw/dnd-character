# Rooms as tabs — Design Spec

Date: 2026-12-20
Status: Approved design, not yet implemented.
Builds on: `2026-07-06-dnd-vtt-design.md`. Assumes the map view fixes
(`2026-12-20-map-view-fixes-design.md`) are in.

## 1. Purpose

A campaign is a set of **rooms**, each shown as a tab. Each room is one of
today's maps: its own image, grid calibration, fog, doors and monsters. The
DM decides which rooms players can see. Characters live in exactly one room
at a time; the party can split across rooms. Players move into a newly
opened room with **Move here**, and can undo their own moves.

Typical flow: the DM unlocks a new room's tab and clears fog at its entrance;
everyone Ctrl+clicks (or right-clicks) a revealed square there → **Move here**.

## 2. Decisions (from brainstorm)

| Topic | Decision |
|---|---|
| Room = | an existing map (`maps/<mapId>`), unchanged in shape |
| Player visibility | Only **unlocked** rooms appear; players don't see locked tabs or how many rooms exist |
| Viewing | Players can open any unlocked tab, even if their character is elsewhere |
| Moving between rooms | Player (own character) or DM (anyone), via **Move here** on a revealed square of an unlocked room |
| Fogged squares | Can't be a Move here target (players); the DM can place anywhere |
| Undo | Ctrl/⌘+Z undoes your own last moves (drag and Move here), per browser, movement only |
| Map images | Upload → **rectangle crop** → room. One picture can be cropped into several rooms |
| Calibration | Per room, as today |
| Security | Client-side, as in v1: dev tools can read locked rooms. Friends-only table |

## 3. Data model

Changes under `campaigns/<cid>/`:

```
maps/<mapId>:
  name, image, grid, startTile, fog, doors, monsters   # unchanged
  unlocked: bool        # NEW. DM-set. Players only see unlocked rooms
  order: number         # NEW. Tab order (DM drags to reorder)
characters/<charId>:
  room: <mapId>         # NEW. The room the character is in
  positions/<mapId>: {x, y}                             # unchanged, per room
drags/<sessionId>:
  …, mapId              # NEW. Rulers only show on the room they belong to
activeMapId             # LEGACY. Read for migration only, never written
```

**Migration (on load, no write needed):**

- A map with no `unlocked` field counts as unlocked if it is the legacy
  `activeMapId`, locked otherwise.
- A character with no `room` is in the legacy `activeMapId` room.
- A map with no `order` sorts after ordered ones, by name.
- The first DM write to a room (lock/unlock/reorder) writes the real fields.

New characters (role popup → create) get `room` = the first unlocked room by
`order`, positioned at that room's `startTile` (today's spawn logic, aimed at
`room` instead of `activeMapId`).

## 4. Viewing a room

- `ctx.activeMapId` (shared) is replaced by `ctx.viewMapId`: **local to this
  browser**, the tab being looked at. Every map-scoped read/write that used
  `activeMapId` (token layer, fog/door/monster tools, calibration, setup
  wizard, DM panel) uses `viewMapId` instead.
- **Default tab:** a player opens on their character's room; the DM on the
  last room they viewed (localStorage per campaign), else the first room.
- **Follow:** when a player's own character changes room (Move here,
  undo, or the DM moving them), their view follows to the new room.
- If the viewed room gets locked or deleted while a player is on it, the view
  jumps back to their character's room.
- Rendering on a tab: the map, grid, fog, doors and monsters of `viewMapId`,
  plus the characters whose `room` is `viewMapId`, at `positions[viewMapId]`.
- Drag rulers show only on the room in their `mapId`.

## 5. Tab bar

A row of tabs across the top of the screen (above the map, right of the rail).

- **Players:** one tab per unlocked room, in `order`. Their character's room
  has a small token dot. Clicking a tab views it.
- **DM:** every room. Locked rooms show 🔒 and a dimmed label.
  - Click: view the room.
  - Right-click (Ctrl+click on Mac) a tab: Unlock/Lock, Rename,
    Recalibrate grid, Delete room (typed confirmation; characters in it
    move to the first other unlocked room's start tile).
  - Drag a tab sideways to reorder (writes `order`).
  - **+** at the end: add a room (§7).
- The DM ⚙ Settings map list ("activate" buttons) is removed; the tab bar
  replaces it.

## 6. Move here and undo

### Move here

- **Trigger:** right-click, or Ctrl/⌘+click, on the map (not on a token, and
  not while a DM tool like fog or doors is active; those tools own Ctrl).
- **Player menu:** "Move <character> here".
  - Disabled with a reason if the square is fogged ("That square is hidden"),
    or the role is not a character.
  - Works on any unlocked tab, including a room the character isn't in.
- **DM menu:** "Move <name> here" for each non-hidden character, plus the
  existing monster menu entries when the click is on a monster. The DM can
  target fogged squares.
- **Result:** one Firebase update on the character:
  `{ room: viewMapId, 'positions/<viewMapId>': {x, y} }`, at the centre of the
  clicked square. Everyone sees the token leave the old room and appear in the
  new one.

### Undo

- **Ctrl/⌘+Z** (ignored while typing in an input) undoes this browser's last
  movement action.
- Each drag end, Move here, and DM token move pushes
  `{ path, before }` onto a per-browser stack (max 20), where `before` is the
  character's (or monster's) previous `room` and position. Undo writes
  `before` back.
- Players only ever push their own character's moves; the DM pushes the
  moves they made, characters or monsters.
- The stack lives in memory: a page reload clears it. Undo after someone else
  moved the same token still restores the remembered position (last write
  wins); the toast says what was undone: "Undid move of Seth".
- Fog, doors, monsters added/removed and room changes by the DM are not
  undoable (movement only).

## 7. Adding a room (map crop)

1. DM presses **+** on the tab bar and picks an image (PNG/JPG, ≤ 8 MB, as
   today).
2. A **rectangle cropper** opens (modal, like the token cropper): the whole
   image with a draggable, resizable rectangle (corner handles), defaulting to
   the whole image. Fields: room name.
3. **Create room**: the crop is re-encoded with the existing
   `processMapImage` pipeline (JPEG ≤ ~2 MB), saved as a new map with
   `unlocked: false` and `order` = last + 1, and the calibration flow opens on
   it.
4. The cropper then offers **Crop another room from this image**, which
   reopens it on the same picture, so one image becomes several rooms.

The first-run setup wizard uses the same cropper for its first room and
creates it `unlocked: true`.

## 8. Error handling

- Move here on a locked room can't happen for players (they don't see it);
  if the room was locked between menu and click, the write is skipped with
  "That room was just locked".
- Undo of a move into a room that no longer exists is skipped with a toast.
- Cropper: a rectangle smaller than 2 × 2 grid cells' worth of pixels
  (100 px) is refused: "Make the room bigger".

## 9. Testing

- **Unit** (pure helpers in a new `js/rooms.js`):
  - `visibleRooms(maps, isDm, legacyActiveId)` — unlocked filter, order and
    migration fallbacks.
  - `roomOf(character, legacyActiveId)`.
  - `canMoveHere(role, room, cellKey, revealed)` with reasons.
  - Undo stack: push, pop, cap at 20, empty pop.
  - `cropRect` clamping (rectangle inside the image, minimum size).
- **Manual** (three windows: DM, player A, player B):
  - DM adds two rooms from one image via crop; both locked; players see no
    new tabs.
  - DM unlocks room 2, clears fog at the entrance; players see the tab; A
    views it without moving; A Move-heres onto a revealed square; B stays in
    room 1 (split party); a fogged square shows the disabled reason.
  - A presses Ctrl+Z: back in room 1 at the old spot; view follows.
  - DM moves B into room 2 from the DM menu; B's view follows.
  - DM locks room 2 while A views it: A's view jumps back to A's room.
  - Legacy campaign (made before this change) opens with its active map as
    the only unlocked room and everyone in it.

## 10. Out of scope

Links/doors that move players between rooms automatically; per-room player
lists in the tab bar; redo; undo for non-movement actions; server-side
enforcement of locked rooms.
