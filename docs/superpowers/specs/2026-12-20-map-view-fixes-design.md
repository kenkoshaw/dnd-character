# Map view fixes — Design Spec

Date: 2026-12-20
Status: Approved design, not yet implemented.
Builds on: `2026-07-06-dnd-vtt-design.md`.

Four small changes from the December playtest feedback. Each is independent
and touches one or two files.

## 1. Pan stays on the map

**Today:** zoom-out already stops when the whole map fits
(`world.js`, `minZoom`), but panning is unbounded, so the map can be dragged
off-screen into empty space.

**Change:** after every pan or zoom, clamp the view so the map always covers
the viewport:

- If the scaled map is wider than the viewport, `panX` stays between
  `viewport width − map width × zoom` and `0`. If narrower (only at the
  minimum zoom on a very wide or tall window), the map is centred on that axis.
- Same rule for `panY` with heights.
- Applies to mouse-drag pan, trackpad swipe pan, wheel/pinch zoom, and
  `fitTo`. Implemented once, inside `apply()`, as a pure function
  `clampView(view, viewport, mapSize)` in `geometry.js` (unit-tested).
- Before a map has loaded (`mapSize` 0×0) nothing is clamped.
- Window resize re-clamps.

## 2. Fog brush: press adds, Ctrl+press removes

**Today:** a click toggles one cell; a drag adds or removes depending on
whether the starting cell was revealed. Brush up to 6×6.

**Change:**

- Press or drag **adds fog** (hides squares).
- **Ctrl+press** or **Ctrl+drag** (also ⌘ on Mac) **removes fog** (reveals).
- The mode is decided when the press starts; letting go of Ctrl mid-stroke
  doesn't switch it.
- On a Mac, Ctrl+click is also the system right-click. While the fog tool is
  active the board suppresses the context menu and treats it as a remove
  stroke. `world.js` currently ignores `button === 2`; the fog handler must
  see Ctrl+clicks, so the check becomes "ignore button 2 unless Ctrl is held".
- Brush slider goes from 1×1 to **15×15**.
- The yellow brush preview turns **green while Ctrl is held** (reveal) and
  stays yellow otherwise (hide), so the DM sees which mode a press will use.
- `fogLogic.strokeMode` is replaced by
  `strokeModeFor(event) → 'addFog' | 'removeFog'` (unit-tested).
- Popover help text: "Press or drag to hide squares. Hold Ctrl (or ⌘) to
  reveal them."

## 3. Character tokens fill a square

**Rules check (5e SRD, Movement and Position):** Small and Medium creatures
occupy one 5 × 5 ft square; Tiny creatures occupy 2½ × 2½ ft (four per
square); a creature can't willingly end its move in another creature's space.

**Change:** character tokens grow from ⅓ of a cell's area (side
`cellPx / √3`) to a side of **0.9 × `cellPx`**, so one character reads as one
square with a small gap to its neighbours. Overlap is still possible (drag is
free); the board does not block it. Monster sizes (¼, 1×1, 2×2) are
unchanged.

## 4. Distance: 5 ft per square, diagonals included

**Rules:** the Player's Handbook grid rule counts every square entered as
5 ft, diagonals included. (Not in the free SRD; taken from the Player's
Handbook, not verified from a source this session.)

**Change:** `distanceFt(a, b, grid)` becomes the number of squares between the
two points' cells, counting diagonal steps as one:
`max(|Δcol|, |Δrow|) × 5`. Used by the drag ruler today and by attack range
lines later (Phase 2), so both always agree.

- Same cell → 0 ft. Moving within a cell doesn't change the number.
- The walk-speed colouring (red past speed) uses the new number.
- `tests/geometry.test.js` distance tests are rewritten for the new rule
  (straight, diagonal, mixed, same cell).

## 5. Testing

- Unit: `clampView` (wider, narrower, exact fit, no map), `strokeModeFor`
  (plain, Ctrl, ⌘), `distanceFt` (orthogonal 2 cells = 10, diagonal 3 cells =
  15, knight move 2×1 = 10, same cell = 0).
- Manual (two windows): can't drag the map off any edge at any zoom; zoom-out
  stops at fit; fog press hides, Ctrl+press reveals, brush preview colour
  follows Ctrl, 15×15 works; Mac Ctrl+click reveals without a context menu;
  character tokens nearly fill a square; ruler shows 15 ft for 3 diagonal
  squares.

## 6. Out of scope

Snapping tokens to squares; blocking overlap; per-character size
(Small vs Medium look the same).
