import { calibrate, cellOf, cellRect } from '../geometry.js';
import { toGray, detectGrid, detectWalls, gridsDisagree } from '../mapFinder.js';
import { mapPixels } from '../imageUtil.js';
import { nearestEdge } from '../walls.js';
import { sameSquares } from '../regrid.js';
import { createFoundWalls } from '../render/foundWalls.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { saveGrid } from '../regridOps.js';
import { clickPoint, CLICK_PX } from './clickPoint.js';

// Shows a room and lines up its grid: for a new one, and again whenever the
// Dungeon Master wants (the ▦ tool, a tab's menu).
export async function calibrateRoom(rail, mapId) {
  if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
  if (!mapId) { toast('Open a room with a map first.'); return; }
  rail.setTool(null); // before the map loads: no tool may draw on it meanwhile
  if (ctx.viewMapId !== mapId) ctx.setView(mapId);
  const map = await store.readOnce(`campaigns/${ctx.cid}/maps/${mapId}`);
  if (map && rail === ctx.rail && ctx.viewMapId === mapId) openCalibration(rail, mapId, map);
}

const KEEPS = `<p class="help">Fog, walls, tints and prepared reveals keep their place on the
  picture and take the new squares there. Tokens don't move. Check the fog afterwards.</p>`;
const APART = `<p class="help"><b>Parts of this picture have grids that don’t meet</b>, so one grid can’t fit
  them all. Better: add each floor as a room of its own, cropped.</p>`;
const FIND_PX = 1600; // the picture is made no larger than this for the finder
const pause = () => new Promise(done => setTimeout(done, 30)); // lets the screen catch up

// Full calibration flow for one map. The finder looks at the picture first
// (mapFinder.js), and what it is sure of is shown to keep, to adjust (fine-tune) or
// to undo. By hand: place two points (pan/zoom stays free) →
// OK → tile counts → fine-tune → grid style → click start tile → save. A room that
// has a start tile keeps it (the 🚩 tool moves it): it is saved after fine-tuning.
// Runs as a popover + a click-vs-drag world handler. No tool is on meanwhile and
// all else is out of reach (ctx.calibration), as while fog is painted.
// onDone fires after a successful save — the setup wizard chains on it, and has no Cancel.
export function openCalibration(rail, mapId, map, onDone) {
  rail.setTool(null); // a tool that stays on would take the clicks; closes an open calibration too
  document.querySelector('.ctx-menu')?.remove();
  let clicks = [];
  let turn = 0; // which of the two points the next click sets
  const old = { cellPx: 50, offX: 0, offY: 0, ...(map.grid || {}) };
  let grid = { cellPx: 50, offX: 0, offY: 0, color: '#000000', opacity: 0.5, visible: false, ...(map.grid || {}) };
  // As a point: it stays at the same place on the picture whatever the squares become.
  let start = null;
  if (map.startTile) { const r = cellRect(map.startTile.col, map.startTile.row, old); start = { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
  const startTile = () => (start ? cellOf(start.x, start.y, grid) : null);
  let mode = 'finding'; // → 'found' (or 'clicks' → 'squares') → 'tune' → 'startTile'
  let active = true;

  // Calibrate against the bare map: hide the fog wash for the duration.
  const fogCanvas = document.querySelector('#fogCanvas');
  if (fogCanvas) fogCanvas.style.display = 'none';

  // No grid overlay while placing points — the uncalibrated default lines are
  // pure noise. From the tune step on, lines are forced visible locally
  // whatever the synced flag says: you can't align lines you can't see.
  const redraw = () => {
    drawWalls();
    if (mode === 'finding' || mode === 'clicks' || mode === 'squares') ctx.layers.grid.draw(null, map.image.w, map.image.h);
    // Blue: the picture's own lines are often black, and must show beside these.
    else if (mode === 'found') ctx.layers.grid.draw({ ...grid, visible: true, color: '#0089e0', opacity: 0.9, width: Math.max(1.5, map.image.w / 900) }, map.image.w, map.image.h);
    else ctx.layers.grid.draw({ ...grid, visible: true }, map.image.w, map.image.h);
  };

  // ---- what the finder sees ----
  let picture = null; // { gray, scale }
  let finding = null; // the squares it was sure of: { cellPx, offX, offY }
  let failed = false; // it looked and found no grid
  let apart = false;  // the picture holds grids that don't meet
  const walls = {
    layer: createFoundWalls(ctx.world.el, map.image),
    walls: [], doors: [],                        // edge keys on `for`
    for: null,                                   // the grid they were looked for on
    out: new Set(),                              // the ones clicked away
    use: { walls: !map.walls, doors: !map.walls }, // a room with walls of its own gets no others unasked
  };
  const wallsShown = () => ['found', 'tune', 'startTile'].includes(mode);
  // The walls that saving puts up.
  const chosenWalls = () => ['walls', 'doors'].flatMap(k => (walls.use[k] ? walls[k] : [])).filter(k => !walls.out.has(k));
  function drawWalls() {
    const on = k => (wallsShown() && walls.use[k] ? walls[k] : []), left = keys => keys.filter(k => !walls.out.has(k));
    walls.layer.draw(grid, left(on('walls')), left(on('doors')), [...on('walls'), ...on('doors')].filter(k => walls.out.has(k)));
  }
  function findWalls() {
    if (!picture || (walls.for && sameSquares(walls.for, grid))) return;
    const { gray, scale } = picture;
    const seen = detectWalls(gray, { cellPx: grid.cellPx * scale, offX: grid.offX * scale, offY: grid.offY * scale });
    Object.assign(walls, { walls: [...seen.walls], doors: [...seen.openings], for: { ...grid } });
  }
  // The grid is being changed: once it rests, look for the walls again.
  let waiting = null;
  function gridMoved() {
    redraw();
    clearTimeout(waiting);
    waiting = setTimeout(() => { if (active && mode === 'tune') { findWalls(); redraw(); wallChoices(); } }, 350);
  }
  async function find() {
    try {
      const pixels = await mapPixels(map.image, FIND_PX);
      await pause();
      if (!active) return;
      const gray = toGray(pixels), { scale } = pixels, seen = detectGrid(gray);
      picture = { gray, scale };
      await pause();
      if (!active) return;
      if (seen.sure) {
        const size = seen.cellPx / scale;
        // A line within a hair of the picture's edge is the edge: no sliver of a square beside it.
        const off = v => (v / scale < size / 50 || size - v / scale < size / 50 ? 0 : v / scale);
        finding = { cellPx: size, offX: off(seen.offX), offY: off(seen.offY) };
      }
      apart = gridsDisagree(toGray(await mapPixels(map.image, 1000)));
    } catch (err) { console.warn('Could not look for the grid', err); } // then it is done by hand
    if (!active) return;
    failed = !finding;
    if (finding) showFound(); else { mode = 'clicks'; redraw(); render(); }
  }
  function showFound() {
    clearMarkers();
    Object.assign(grid, finding);
    walls.use = { walls: !map.walls, doors: !map.walls };
    walls.out.clear();
    findWalls();
    mode = 'found';
    redraw(); render();
  }
  // Undo what it found: the grid of before, and no walls.
  function startAgain() {
    grid = { ...grid, cellPx: old.cellPx, offX: old.offX, offY: old.offY };
    walls.use = { walls: false, doors: false };
    mode = 'clicks';
    redraw(); render();
  }
  // Ticks for the walls, in the steps where the grid can be seen.
  function wallChoices(p = document.querySelector('#calWalls')) {
    if (!p) return;
    const tick = (k, text) => (walls[k].length ? `<label><input id="cal_${k}" type="checkbox" ${walls.use[k] ? 'checked' : ''} style="width:auto"> ${text}</label>` : '');
    p.innerHTML = walls.walls.length ? `${tick('walls', 'Add the walls it sees (red)')}${tick('doors', 'Add doors and windows, closed (orange)')}
      <p class="help">Click a line to leave it out, or to bring it back.${map.walls ? ' The walls this room has already stay.' : ''}</p>` : '';
    for (const k of ['walls', 'doors']) {
      const box = p.querySelector(`#cal_${k}`);
      if (box) box.onchange = () => { walls.use[k] = box.checked; redraw(); };
    }
  }
  function clickWall(w) {
    const key = nearestEdge(w.x, w.y, grid);
    if (!['walls', 'doors'].some(k => walls.use[k] && walls[k].includes(key))) return;
    if (!walls.out.delete(key)) walls.out.add(key);
    redraw();
  }
  redraw();

  // ---- point markers ----
  const markers = [];
  const offZoom = ctx.world.onZoom(z => ctx.world.el.style.setProperty('--cal-scale', 1 / z)); // as large at every zoom
  function renderMarkers() {
    markers.forEach(m => m.remove());
    markers.length = 0;
    for (const [i, c] of clicks.entries()) {
      const m = document.createElement('div');
      m.className = 'cal-marker';
      m.dataset.point = i;
      m.textContent = i + 1;
      m.style.left = `${c.x}px`;
      m.style.top = `${c.y}px`;
      ctx.world.el.appendChild(m);
      markers.push(m);
    }
  }
  function clearMarkers() { clicks = []; turn = 0; renderMarkers(); }
  // The points take turns, wherever the click is: the third one moves the first.
  function placeMarker(p) {
    clicks[turn] = p;
    turn = 1 - turn;
    renderMarkers();
    render();
  }
  // A press on a point: dragging moves that one, and takes no turn. Let go
  // without dragging, it is a click like any other.
  function dragMarker(e, i) {
    const m = markers[i], from = clicks[i], began = ctx.world.toWorld(e);
    let moved = false;
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    const put = p => { clicks[i] = p; m.style.left = `${p.x}px`; m.style.top = `${p.y}px`; };
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      moved = moved || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > CLICK_PX;
      if (!moved) return;
      const w = ctx.world.toWorld(ev);
      put({ x: from.x + w.x - began.x, y: from.y + w.y - began.y });
    };
    const stop = () => {
      endDrag = null;
      m.classList.remove('dragging');
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
      viewport.removeEventListener('pointercancel', undo);
      viewport.removeEventListener('lostpointercapture', undo);
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      if (!moved) placeMarker(ctx.world.toWorld(ev));
    };
    const undo = ev => { if (ev.pointerId === e.pointerId) { stop(); put(from); } };
    m.classList.add('dragging');
    endDrag = stop;
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', undo);
    viewport.addEventListener('lostpointercapture', undo);
  }
  let endDrag = null;

  // ---- start tile highlight (start-tile step only) ----
  const tileMark = document.createElement('div');
  tileMark.className = 'start-tile';
  ctx.world.el.appendChild(tileMark);
  function showStartTile() {
    if (mode !== 'startTile' || !start) { tileMark.style.display = 'none'; return; }
    const { col, row } = startTile(), r = cellRect(col, row, grid);
    tileMark.style.cssText = `display:block;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
  }

  // Click-vs-drag: every press pans the map and reaches nothing on it (tokens,
  // pins, other tools); a click places a point.
  const onDown = e => {
    if (!active) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button is not for the map behind it
    if (e.button !== 0 || mode === 'finding' || mode === 'squares') return 'pan';
    if (endDrag) return true; // a second finger does nothing
    const mark = mode === 'clicks' && e.target.closest?.('.cal-marker');
    if (mark) { dragMarker(e, Number(mark.dataset.point)); return true; }
    return clickPoint(e, p => {
      if (!active) return;
      if (mode === 'clicks') placeMarker(p);
      else if (mode !== 'startTile') clickWall(p);
      else { start = p; render(); }
    });
  };
  const unregister = ctx.world.registerHandler(onDown);
  // No "Move here" and no token menus either.
  const viewport = document.querySelector('#viewport');
  const onMenu = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  viewport.addEventListener('contextmenu', onMenu, true);
  // W A S D while fine-tuning: the grid moves one pixel of the picture, and goes on
  // while the key is held. (Tools and attacks have no keys meanwhile: hotkeys.js.)
  const NUDGE = { w: ['offY', -1], a: ['offX', -1], s: ['offY', 1], d: ['offX', 1] };
  const onKey = e => {
    const nudge = mode === 'tune' && !e.ctrlKey && !e.metaKey && !e.altKey && NUDGE[e.key.toLowerCase()];
    if (!nudge) return;
    e.preventDefault();
    const [key, by] = nudge, size = grid.cellPx;
    grid[key] = (((grid[key] + by) % size) + size) % size; // a whole square on is the same grid
    const slider = document.querySelector(key === 'offX' ? '#tOffX' : '#tOffY');
    slider.max = size;
    slider.value = grid[key];
    gridMoved();
  };
  addEventListener('keydown', onKey);
  const cancel = () => {
    if (!active) return;
    removeEventListener('keydown', onKey);
    active = false;
    clearTimeout(waiting);
    walls.layer.remove();
    endDrag?.();
    offZoom();
    unregister();
    viewport.removeEventListener('contextmenu', onMenu, true);
    if (ctx.calibration === session) ctx.calibration = null;
    rail.clearExclusive(cancel);
    rail.lock(false);
    rail.closePopover('left'); // it does nothing any more
    clearMarkers();
    tileMark.remove();
    if (fogCanvas) fogCanvas.style.display = '';
    // Repaint synced state so an abandoned calibration's preview doesn't linger.
    if (ctx.grid && ctx.mapSize.w) {
      ctx.layers.grid.draw(ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
      ctx.layers.fog.draw();
    }
  };
  const session = { mapId, redraw, drop: cancel, cancel: onDone ? () => {} : cancel };
  rail.setExclusive(cancel);
  ctx.calibration = session;
  rail.lock(true);
  const addCancel = p => {
    if (onDone) return;
    const b = document.createElement('button');
    b.id = 'calCancel';
    b.textContent = 'Cancel';
    b.onclick = cancel;
    p.appendChild(b);
  };

  function render() {
    showStartTile();
    rail.showPopover(p => { build(p); addCancel(p); });
  }

  function build(p) {
    if (mode === 'finding') {
      p.innerHTML = '<h3>Calibrate grid</h3><p class="help" id="calFinding">Looking for the grid in your picture…</p>';
      return;
    }
    if (mode === 'found') {
      p.innerHTML = `<h3>Grid found</h3>
        <p class="help">Do the <b>blue lines</b> lie on the ones in your picture? Scroll to zoom in.</p>
        ${apart ? APART : ''}
        <div id="calWalls"></div>
        ${map.startTile ? KEEPS : ''}
        <button class="primary" id="calKeep">${map.startTile ? 'Keep and save' : 'Keep'}</button>
        <button id="calAdjust">Adjust</button>
        <button id="calScratch">Undo and start from scratch</button>`;
      wallChoices(p.querySelector('#calWalls'));
      p.querySelector('#calKeep').onclick = e => { if (map.startTile) save(e); else { mode = 'startTile'; redraw(); render(); } };
      p.querySelector('#calAdjust').onclick = () => { mode = 'tune'; redraw(); render(); };
      p.querySelector('#calScratch').onclick = startAgain;
      return;
    }
    if (mode === 'clicks') {
      p.innerHTML = `<h3>Calibrate grid</h3>
        ${failed ? '<p class="help"><b>No grid found for certain in this picture</b>, so line it up by hand.</p>' : ''}
        ${failed && apart ? APART : ''}
        <p class="help">Click two corners where grid lines cross — far apart is more
        accurate, diagonal is fine. Drag to pan and pinch/scroll to zoom as usual;
        drag a point to move it.</p>
        <p class="help"><b>Points placed: ${clicks.length} / 2</b>${clicks.length === 2 ? `<br>Another click moves point ${turn + 1}.` : ''}</p>
        <button class="primary" id="calOk" ${clicks.length === 2 ? '' : 'disabled'}>OK</button>
        <button id="calSkip">Skip (keep current)</button>
        ${finding ? '<button id="calAuto">Find it for me</button>' : ''}`;
      if (finding) p.querySelector('#calAuto').onclick = showFound;
      p.querySelector('#calOk').onclick = () => { mode = 'squares'; render(); };
      p.querySelector('#calSkip').onclick = () => { clearMarkers(); findWalls(); mode = 'tune'; redraw(); render(); };
      return;
    }
    if (mode === 'squares') {
      p.innerHTML = `<h3>Tiles between your points</h3>
        <p class="help">Count the grid squares between the two markers along each
        direction. Leave one blank if the points share a row or column.</p>
        <label for="calNx">Tiles across (X)</label><input id="calNx" type="number" min="0">
        <label for="calNy">Tiles down (Y)</label><input id="calNy" type="number" min="0">
        <p class="err" id="calErr"></p>
        <button class="primary" id="calGo">Compute</button>
        <button id="calBack">Back</button>`;
      p.querySelector('#calGo').onclick = () => {
        // calibrate returns null when neither axis is usable
        const nx = Number(p.querySelector('#calNx').value);
        const ny = Number(p.querySelector('#calNy').value);
        const result = calibrate(clicks[0], clicks[1], nx, ny);
        if (!result) {
          p.querySelector('#calErr').textContent = 'Enter the tile count for at least one axis the points actually span.';
          return;
        }
        grid = { ...grid, ...result };
        clearMarkers();
        findWalls();
        mode = 'tune';
        redraw(); render();
      };
      p.querySelector('#calBack').onclick = () => { mode = 'clicks'; render(); };
      return;
    }
    if (mode === 'tune') { renderTune(p); return; }
    const tile = startTile();
    p.innerHTML = `<h3>Choose the starting tile</h3>
      <p class="help">Click the square where new characters should appear; it is
      highlighted in green. Dragging still pans the map.</p>
      <p class="help"><b>${tile ? `Start tile: column ${tile.col}, row ${tile.row}` : 'No tile chosen yet.'}</b></p>
      <button class="primary" id="calSave" ${tile ? '' : 'disabled'}>Save map setup</button>`;
    p.querySelector('#calSave').onclick = save;
  }

  function renderTune(p) {
    p.innerHTML = `<h3>Fine-tune grid</h3>
      <label>Cell size (px)</label><input id="tCell" type="number" step="0.1" min="1" value="${grid.cellPx.toFixed(1)}">
      <label>Offset X</label><input id="tOffX" type="range" min="0" max="${grid.cellPx}" step="0.5" value="${grid.offX}">
      <label>Offset Y</label><input id="tOffY" type="range" min="0" max="${grid.cellPx}" step="0.5" value="${grid.offY}">
      <p class="help"><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> move the grid one pixel at a time. Hold to keep going.</p>
      <label>Line color</label><input id="tColor" type="color" value="${grid.color}">
      <label>Opacity</label><input id="tOp" type="range" min="0" max="1" step="0.05" value="${grid.opacity}">
      <label><input id="tVis" type="checkbox" ${grid.visible ? 'checked' : ''} style="width:auto"> grid visible to everyone</label>
      <div id="calWalls"></div>
      ${map.startTile ? KEEPS : ''}
      <button id="tRedo">Redo points</button>${map.startTile ? '<button class="primary" id="calSave">Save grid</button>'
    : '<button class="primary" id="tNext">Next: start tile</button>'}`;
    wallChoices(p.querySelector('#calWalls'));
    const bind = (sel, key, num = true) => p.querySelector(sel).oninput = e => {
      grid[key] = num ? Number(e.target.value) : e.target.value; if (num) gridMoved(); else redraw();
    };
    // cellPx clamped ≥ 1: typing bypasses the min attribute, and cellPx <= 0
    // would corrupt every cell/fog computation campaign-wide
    p.querySelector('#tCell').oninput = e => { grid.cellPx = Math.max(1, Number(e.target.value) || 1); gridMoved(); };
    bind('#tOffX', 'offX'); bind('#tOffY', 'offY');
    bind('#tColor', 'color', false); bind('#tOp', 'opacity');
    p.querySelector('#tVis').onchange = e => { grid.visible = e.target.checked; redraw(); };
    p.querySelector('#tRedo').onclick = () => { clearMarkers(); mode = 'clicks'; redraw(); render(); };
    if (map.startTile) p.querySelector('#calSave').onclick = save;
    else p.querySelector('#tNext').onclick = () => { findWalls(); mode = 'startTile'; redraw(); render(); };
  }

  async function save(e) {
    e.target.disabled = true; // once
    if (mode === 'tune') findWalls(); // the grid may have moved this very moment
    let again;
    try { again = await saveGrid(mapId, { grid, startTile: startTile(), walls: chosenWalls() }, map.image); }
    catch (err) { toast(err.message); e.target.disabled = false; return; }
    cancel(); // nothing left to do here
    if (again && !onDone) toast('The grid is saved. Ctrl+Z (⌘Z) brings the old one back.');
    onDone?.();
  }

  render();
  find();
}
