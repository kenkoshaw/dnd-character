import { strokeModeFor, paint, unpaint, fogUpdates, allCellKeys } from '../fogLogic.js';
import { createBrush } from './brush.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { askConfirm } from '../ui/ask.js';

// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode).
// Turning the tool on starts a session (ctx.fogSession): it paints a copy of
// the fog that only this window shows, until Finished sends the lot to the
// players at once, or Cancel drops it. Another tool or panel asks which first
// (rail.leave); the tabs and the map's own menus are out of reach.
export function createFogTool(rail, viewport) {
  let session = null; // { mapId, before, revealed, onMap, strokes, undo, cancel, and what rail.leave needs }
  const active = () => Boolean(session) && rail === ctx.rail && ctx.grid;

  const brush = createBrush(rail, viewport, { tool: 'fog', active, opens: ctrl => ctrl });

  function pointerHandler(e) {
    // rail !== ctx.rail: stale closure from a released role must self-disable
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    const mode = strokeModeFor(e);
    const own = session;
    const stroke = { mode, changed: [] };
    own.strokes.push(stroke); // at once: Ctrl/⌘+Z mid-stroke takes back this one
    let frame = 0; // big maps: redraw at most once per screen frame
    const redraw = () => { frame = 0; ctx.layers.fog.draw(); };
    own.stopStroke?.(); // a second finger takes over
    own.stopStroke = brush.stroke(e, keys => {
      const changed = paint(mode, keys.filter(k => own.onMap.has(k)), own.revealed);
      stroke.changed.push(...changed);
      if (changed.length && !frame) frame = requestAnimationFrame(redraw);
    }, () => {
      own.stopStroke = null;
      if (!stroke.changed.length) own.strokes = own.strokes.filter(s => s !== stroke);
    });
    return true;
  }

  // ---- the session ----
  function start() {
    if (session) return;
    if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
    if (!ctx.viewMapId || !ctx.grid) {
      toast('Open a room with a map first.');
      queueMicrotask(() => { if (rail.getTool() === 'fog' && !session) rail.setTool(null); }); // after the switch in progress
      return;
    }
    session = {
      mapId: ctx.viewMapId,
      before: ctx.revealed,             // what the players see
      revealed: new Set(ctx.revealed),  // what they will see
      onMap: new Set(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h)),
      strokes: [], stopStroke: null,
      undo, cancel, finish, drop, changed,
      question: "Your fog changes aren't saved yet. The players see them once you save.",
    };
    ctx.fogSession = session;
    document.querySelector('.ctx-menu')?.remove();
    rail.lock(true, { tools: false });
    showOptions();
  }

  // Close the session. The tool goes with it.
  function end() {
    session.stopStroke?.();
    session = null;
    ctx.fogSession = null;
    brush.hide();
    rail.lock(false);
    if (rail.getTool() === 'fog') rail.setTool(null);
    ctx.layers.fog.draw();
  }

  // One write, so the players see every change at the same moment. Only what
  // changed is written, and Ctrl/⌘+Z afterwards brings the old fog back.
  function finish() {
    if (!session) return;
    const { mapId, before, revealed } = session;
    end();
    const updates = fogUpdates(before, revealed);
    if (!Object.keys(updates).length) return;
    const base = `campaigns/${ctx.cid}/maps/${mapId}`;
    store.patch(`${base}/fog`, updates).catch(err => toast(err.message));
    recordMove({
      kind: 'restore', path: `${base}/fog`, needs: `${base}/grid`, label: 'the fog change',
      value: before.size ? Object.fromEntries([...before].map(k => [k, true])) : null,
    });
    toast('Players see the new fog now. Ctrl+Z (⌘Z) undoes it.');
  }

  const changed = () => Object.keys(fogUpdates(session.before, session.revealed)).length > 0;

  async function cancel() {
    const own = session;
    if (!own) return;
    if (changed() && !await askConfirm('Throw away these fog changes? Players keep what they see now.', { ok: 'Throw away', danger: true })) return;
    if (session === own) end();
  }

  // The room went away, or the board closed, under the session.
  function drop() { if (session) end(); }

  function undo() {
    const last = session.strokes.pop();
    if (!last) { toast('Nothing to undo in this fog change.'); return; }
    session.stopStroke?.();
    unpaint(last.mode, last.changed, session.revealed);
    ctx.layers.fog.draw();
  }

  function paintAll(mode) {
    const changed = paint(mode, mode === 'addFog' ? [...session.revealed] : session.onMap, session.revealed);
    if (changed.length) session.strokes.push({ mode, changed });
    ctx.layers.fog.draw();
  }

  function showOptions() {
    rail.showOptions(p => {
      p.innerHTML = `<b>Fog</b>
        ${brush.sliderHtml()}
        <button id="fogRevealAll">Reveal all</button>
        <button id="fogHideAll">Hide all</button>
        <small>Players see it when you finish</small>
        <button id="fogCancel">Cancel</button>`;
      brush.bindSlider(p);
      p.querySelector('#fogRevealAll').onclick = () => paintAll('removeFog');
      p.querySelector('#fogHideAll').onclick = () => paintAll('addFog');
      p.querySelector('#fogCancel').onclick = cancel;
    }, { done: 'Finished', onDone: finish });
  }

  return {
    pointerHandler, start, drop,
    dispose: () => { drop(); brush.dispose(); },
  };
}
