# Map View Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Model note:** dispatch implementation subagents on a cheap model (sonnet); the orchestrator reviews between tasks.

**Goal:** Four playtest fixes: the view can't pan off the map, the fog brush hides on press and reveals on Ctrl+press (up to 15×15), character tokens fill a square, and distance counts 5 ft per square with diagonals.

**Architecture:** Two new pure functions (`clampView` in `geometry.js`, `strokeModeFor` in `fogLogic.js`) and a rewritten `distanceFt`, all unit-tested; small wiring changes in `world.js`, `fogTool.js` and `tokenLayer.js`.

**Tech Stack:** Vanilla ES modules (no build step), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-map-view-fixes-design.md`. Read it first.

**Conventions for every task:**
- Run tests with `node --test` from the repo root. Do **not** pass a folder (Node 25 rejects `node --test tests/`).
- Commit after each task with the message given. Don't push.
- Manual verify: start the `vtt` preview server (`.claude/launch.json`, `http://localhost:8080`), two browser windows (DM and player).

---

### Task 1: Distance counts squares, diagonals 5 ft

**Files:**
- Modify: `js/geometry.js` (`distanceFt`)
- Modify: `tests/geometry.test.js` (two distance tests)

- [ ] **Step 1: Rewrite the distance tests.** In `tests/geometry.test.js` replace:

```js
test('distanceFt: 5ft per cell, straight line, rounded to nearest 5', () => {
  assert.equal(distanceFt({ x: 0, y: 0 }, { x: 100, y: 0 }, grid), 10);   // 2 cells
  assert.equal(distanceFt({ x: 0, y: 0 }, { x: 150, y: 200 }, grid), 25); // 3-4-5 → 5 cells
  assert.equal(distanceFt({ x: 0, y: 0 }, { x: 60, y: 0 }, grid), 5);     // 1.2 cells → 5
});
```

with:

```js
test('distanceFt: 5 ft per square entered, diagonals count 5 ft', () => {
  // grid cells start at x=10, y=20 and are 50 px; (35, 45) is in cell 0_0
  const at = (col, row) => ({ x: 35 + col * 50, y: 45 + row * 50 });
  assert.equal(distanceFt(at(0, 0), at(2, 0), grid), 10);  // 2 squares straight
  assert.equal(distanceFt(at(0, 0), at(3, 3), grid), 15);  // 3 squares diagonal
  assert.equal(distanceFt(at(0, 0), at(3, 4), grid), 20);  // mixed: max(3, 4)
  assert.equal(distanceFt(at(0, 0), at(2, 1), grid), 10);  // knight move
  assert.equal(distanceFt(at(1, 1), at(-1, 0), grid), 10); // direction doesn't matter
});
```

and replace:

```js
test('distanceFt returns 0 below half a cell', () => {
  assert.equal(distanceFt({ x: 0, y: 0 }, { x: 20, y: 0 }, grid), 0); // 0.4 cells
});
```

with:

```js
test('distanceFt is 0 within one square', () => {
  assert.equal(distanceFt({ x: 11, y: 21 }, { x: 59, y: 69 }, grid), 0); // both in cell 0_0
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test`
Expected: `distanceFt: 5 ft per square entered…` fails (`at(3, 3)` gives 20, expected 15).

- [ ] **Step 3: Rewrite `distanceFt`** in `js/geometry.js`. Replace:

```js
// Straight-line distance in feet (1 cell = 5 ft), rounded to nearest 5.
export function distanceFt(a, b, grid) {
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  return Math.round(px / grid.cellPx) * 5;
}
```

with:

```js
// Feet between two points: 5 ft per square entered, diagonals included
// (Player's Handbook grid rule), counted between the two points' cells.
export function distanceFt(a, b, grid) {
  const ca = cellOf(a.x, a.y, grid), cb = cellOf(b.x, b.y, grid);
  return Math.max(Math.abs(cb.col - ca.col), Math.abs(cb.row - ca.row)) * 5;
}
```

- [ ] **Step 4: Run to see them pass**

Run: `node --test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add js/geometry.js tests/geometry.test.js
git commit -m "feat: distance counts 5 ft per square, diagonals included"
```

---

### Task 2: The view can't pan off the map

**Files:**
- Modify: `js/geometry.js` (add `clampView` after `distanceFt`)
- Modify: `tests/geometry.test.js` (import + three tests)
- Modify: `js/world.js` (`apply`, resize)

- [ ] **Step 1: Write the failing tests.** In `tests/geometry.test.js` change the import line

```js
  distanceFt, calibrate, snapDoor, clampToRevealed,
```

to

```js
  distanceFt, clampView, calibrate, snapDoor, clampToRevealed,
```

and append at the end of the file:

```js

test('clampView keeps the map covering the viewport', () => {
  // viewport 800×600, map 1000×1000 at zoom 1: pan must stay in [-200, 0] × [-400, 0]
  assert.deepEqual(clampView({ panX: 50, panY: 30, zoom: 1 }, 800, 600, 1000, 1000), { panX: 0, panY: 0, zoom: 1 });
  assert.deepEqual(clampView({ panX: -900, panY: -900, zoom: 1 }, 800, 600, 1000, 1000), { panX: -200, panY: -400, zoom: 1 });
  assert.deepEqual(clampView({ panX: -100, panY: -100, zoom: 1 }, 800, 600, 1000, 1000), { panX: -100, panY: -100, zoom: 1 });
});

test('clampView centres an axis where the map is smaller than the viewport', () => {
  // map 1000×1000 at zoom 0.6 = 600×600 in an 800×600 viewport: x centred, y exact fit
  assert.deepEqual(clampView({ panX: -50, panY: 20, zoom: 0.6 }, 800, 600, 1000, 1000), { panX: 100, panY: 0, zoom: 0.6 });
});

test('clampView leaves the view alone before a map loads', () => {
  const v = { panX: 40, panY: 40, zoom: 0.4 };
  assert.equal(clampView(v, 800, 600, 0, 0), v);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test`
Expected: `tests/geometry.test.js` fails with `does not provide an export named 'clampView'`.

- [ ] **Step 3: Add `clampView`** to `js/geometry.js`, directly after `distanceFt`:

```js

// Keeps the map covering the viewport, so the view never pans into empty
// space. On an axis where the scaled map is smaller than the viewport (only
// at minimum zoom), the map is centred instead. No map yet → unchanged.
export function clampView(view, viewW, viewH, mapW, mapH) {
  if (!(mapW > 0 && mapH > 0)) return view;
  const axis = (pan, viewLen, mapLen) => {
    const scaled = mapLen * view.zoom;
    if (scaled <= viewLen) return (viewLen - scaled) / 2;
    return Math.min(0, Math.max(viewLen - scaled, pan));
  };
  return { ...view, panX: axis(view.panX, viewW, mapW), panY: axis(view.panY, viewH, mapH) };
}
```

- [ ] **Step 4: Run to see them pass**

Run: `node --test` → all pass.

- [ ] **Step 5: Clamp every view change in `js/world.js`.** Change the import line

```js
import { screenToWorld } from './geometry.js';
```

to

```js
import { screenToWorld, clampView } from './geometry.js';
```

and replace

```js
  const apply = () =>
    el.style.transform = `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`;
  apply();
```

with

```js
  // Every pan/zoom goes through apply(), so clamping here covers drag pan,
  // trackpad pan, wheel/pinch zoom and fitTo alike.
  const apply = () => {
    const ms = getMapSize?.() || { w: 0, h: 0 };
    Object.assign(view, clampView(view, viewport.clientWidth, viewport.clientHeight, ms.w, ms.h));
    el.style.transform = `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`;
  };
  apply();
  window.addEventListener('resize', apply); // a smaller window must re-clamp
```

- [ ] **Step 6: Manual verify.** Open a campaign with a map. Drag the map towards each edge: it stops when the map edge reaches the window edge. Zoom out fully: the map fits and is centred on the short axis. Trackpad-swipe and wheel-zoom near an edge: no empty space appears. Resize the window smaller: the view re-clamps.

- [ ] **Step 7: Commit**

```bash
git add js/geometry.js tests/geometry.test.js js/world.js
git commit -m "feat: keep the view on the map when panning and zooming"
```

---

### Task 3: Fog brush — press hides, Ctrl+press reveals, up to 15×15

**Files:**
- Modify: `js/fogLogic.js` (`strokeMode` → `strokeModeFor`)
- Modify: `tests/fogLogic.test.js`
- Modify: `js/tools/fogTool.js`
- Modify: `js/world.js` (right-click guard)
- Modify: `css/app.css` (reveal preview colour)
- Modify: `js/ui/setupWizard.js` (step 3 instructions)

- [ ] **Step 1: Write the failing test.** In `tests/fogLogic.test.js` change the import to

```js
import { strokeModeFor, strokeUpdates, allCellKeys } from '../js/fogLogic.js';
```

and replace the `strokeMode` test with:

```js
test('strokeModeFor: press hides, Ctrl or ⌘ + press reveals', () => {
  assert.equal(strokeModeFor({ ctrlKey: false, metaKey: false }), 'addFog');
  assert.equal(strokeModeFor({ ctrlKey: true, metaKey: false }), 'removeFog');
  assert.equal(strokeModeFor({ ctrlKey: false, metaKey: true }), 'removeFog');
});
```

- [ ] **Step 2: Run to see it fail**

Run: `node --test`
Expected: `tests/fogLogic.test.js` fails with `does not provide an export named 'strokeModeFor'`.

- [ ] **Step 3: Replace `strokeMode`** in `js/fogLogic.js`:

```js
export function strokeMode(startKey, revealedSet) {
  return revealedSet.has(startKey) ? 'addFog' : 'removeFog';
}
```

with:

```js
// Press = hide squares; Ctrl (or ⌘ on Mac) + press = reveal them.
// Decided once, when the press starts.
export function strokeModeFor(event) {
  return event.ctrlKey || event.metaKey ? 'removeFog' : 'addFog';
}
```

- [ ] **Step 4: Run to see it pass**

Run: `node --test` → all pass.

- [ ] **Step 5: Use it in `js/tools/fogTool.js`.**

1. Import line: change `import { strokeMode, strokeUpdates, allCellKeys } from '../fogLogic.js';` to

```js
import { strokeModeFor, strokeUpdates, allCellKeys } from '../fogLogic.js';
```

2. Header comment: replace

```js
// DM-only. Click toggles a cell; drag paints. The starting cell fixes the
// stroke mode. Other clients see the result only on commit (pointer release).
```

with

```js
// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode). Other clients see the result
// only on commit (pointer release).
```

3. In `pointerHandler`, replace

```js
    // The CENTER cell under the pointer decides the stroke mode.
    const mode = strokeMode(cellKey(startCell.col, startCell.row), ctx.revealed);
```

with

```js
    const mode = strokeModeFor(e);
```

4. Brush preview colour follows Ctrl. Replace

```js
  const onMove = e => {
    if (rail !== ctx.rail || rail.getTool() !== 'fog' || ctx.role?.kind !== 'dm' || !ctx.grid) {
      hidePreview();
      return;
    }
```

with

```js
  const setRevealLook = on => preview.classList.toggle('reveal', on);
  const onKey = e => setRevealLook(e.ctrlKey || e.metaKey);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  // On a Mac, Ctrl+click is also right-click: no context menu while painting.
  const onContextMenu = e => { if (rail === ctx.rail && rail.getTool() === 'fog') e.preventDefault(); };
  viewport.addEventListener('contextmenu', onContextMenu);
  const onMove = e => {
    if (rail !== ctx.rail || rail.getTool() !== 'fog' || ctx.role?.kind !== 'dm' || !ctx.grid) {
      hidePreview();
      return;
    }
    setRevealLook(e.ctrlKey || e.metaKey);
```

5. Popover help and slider: replace

```js
        <p class="help">Click a square to toggle it. Drag to paint —
        starting on a clear square adds fog, starting on fog reveals.</p>
        <label for="fogBrush">Brush size: <b id="fogBrushVal">${brush}×${brush}</b></label>
        <input id="fogBrush" type="range" min="1" max="6" step="1" value="${brush}">
```

with

```js
        <p class="help">Press or drag to <b>hide</b> squares. Hold <b>Ctrl</b>
        (or ⌘) to <b>reveal</b> them; the brush turns green.</p>
        <label for="fogBrush">Brush size: <b id="fogBrushVal">${brush}×${brush}</b></label>
        <input id="fogBrush" type="range" min="1" max="15" step="1" value="${brush}">
```

6. Dispose the new listeners: replace

```js
    dispose: () => { viewport.removeEventListener('pointermove', onMove); preview.remove(); },
```

with

```js
    dispose: () => {
      viewport.removeEventListener('pointermove', onMove);
      viewport.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      preview.remove();
    },
```

- [ ] **Step 6: Let Ctrl+right-click reach the fog tool** (Mac reports Ctrl+click as a right-click in some browsers). In `js/world.js` replace

```js
    if (e.button === 2) return; // right-click → context menus
```

with

```js
    if (e.button === 2 && !e.ctrlKey) return; // right-click → context menus; Mac Ctrl+click → tools
```

- [ ] **Step 7: Add the reveal colour** to `css/app.css`, right after the `.fog-brush { … }` rule:

```css
.fog-brush.reveal { background: rgba(80, 200, 120, .25); border-color: rgba(80, 200, 120, .75); }
```

- [ ] **Step 8: Update the setup wizard's fog instructions** in `js/ui/setupWizard.js`. Replace

```js
        party shouldn't see yet: <b>click</b> a square to toggle it, <b>drag</b> to
        paint an area. Starting a drag on fog erases instead. You can change fog
        any time during play with the ☁ tool.</p>
```

with

```js
        party shouldn't see yet: <b>press or drag</b> to hide squares; hold
        <b>Ctrl</b> (or ⌘) to reveal them again. You can change fog any time
        during play with the ☁ tool.</p>
```

- [ ] **Step 9: Manual verify** (DM window + player window). Fog tool on:
  - Press on revealed squares: they turn to fog for the player on release. Press on fog: nothing changes.
  - Hold Ctrl: the brush preview turns green; press/drag reveals. Release Ctrl mid-drag: the stroke keeps revealing.
  - Slider reaches 15×15 and paints a 15×15 block.
  - On a Mac, Ctrl+click reveals and no context menu appears. With the fog tool off, right-click on a monster still opens its menu.

- [ ] **Step 10: Commit**

```bash
git add js/fogLogic.js tests/fogLogic.test.js js/tools/fogTool.js js/world.js css/app.css js/ui/setupWizard.js
git commit -m "feat: fog brush hides on press, reveals on Ctrl+press, up to 15x15"
```

---

### Task 4: Character tokens fill a square

**Files:**
- Modify: `js/render/tokenLayer.js` (one line in `renderCharacters`)

- [ ] **Step 1: Change the size.** Replace

```js
    const size = ctx.grid.cellPx / Math.sqrt(3); // ⅓ of a cell's area ≈ 0.58 of its side
```

with

```js
    // One Small/Medium creature per 5 ft square (5e SRD), with a small gap.
    const size = ctx.grid.cellPx * 0.9;
```

- [ ] **Step 2: Manual verify.** Character tokens nearly fill one grid square; two characters on neighbouring squares don't touch. Dragging still works and the ruler starts from the token centre.

- [ ] **Step 3: Run tests, commit**

Run: `node --test` → all pass.

```bash
git add js/render/tokenLayer.js
git commit -m "feat: character tokens fill a grid square"
```

---

### Task 5: Docs

**Files:**
- Modify: `README.md`, `docs/manual-test-checklist.md`

- [ ] **Step 1: `README.md`.** In "How it works", replace the sentence

```markdown
  fully revealed with the grid hidden — paint fog ON and toggle the grid as
  you like.
```

with

```markdown
  fully revealed with the grid hidden — press to paint fog on, Ctrl+press
  (⌘ on Mac) to reveal, and toggle the grid as you like.
```

and in the "Players:" bullet replace `the label shows
  distance in feet` with `the label shows
  distance in feet, 5 ft per square including diagonals,`.

- [ ] **Step 2: `docs/manual-test-checklist.md`.** Replace the fog line

```markdown
- [ ] Fog: click toggles; drag from clear start adds fog; drag from fog start
      reveals; player updates only on release; reveal all / hide all
```

with

```markdown
- [ ] Fog: press/drag hides; Ctrl/⌘+press reveals (green preview); 15×15 brush;
      Mac Ctrl+click no context menu; player updates only on release; reveal all / hide all
- [ ] View can't pan off the map at any zoom; zoom-out stops at fit; window resize re-clamps
- [ ] Character tokens nearly fill a square; ruler counts diagonals as 5 ft
```

- [ ] **Step 3: Commit**

```bash
git add README.md docs/manual-test-checklist.md
git commit -m "docs: fog controls, view bounds and square distance"
```
