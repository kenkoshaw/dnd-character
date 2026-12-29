// A session of painting squares, as the fog, tint and prepared reveal tools have
// (ctx.fogSession): only this window shows it, until it is finished, cancelled or
// dropped. Another tool or panel asks to save it first (rail.leave); the tabs and
// the map's own menus are out of reach meanwhile.
import { allCellKeys } from '../fogLogic.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { askConfirm } from '../ui/ask.js';

// draw(), at most once per screen frame however often it is called: maps can be big.
export function oncePerFrame(draw) {
  let frame = 0;
  const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; draw(); }); };
  later.cancel = () => { cancelAnimationFrame(frame); frame = 0; };
  return later;
}

// tool: its name on the rail; brush: createBrush
// question: asked when something else would end it; discard: asked on Cancel
// changed(): is there anything to lose?  finish(): save it (rail.leave)
// undo(): take back the last step (Ctrl/⌘+Z)
// onEnd(): it is over, however it ended; onCancel(): after Cancel only
export function createPainting(rail, brush, { tool, question, discard, changed, finish, undo, onEnd, onCancel = () => {} }) {
  let session = null; // { mapId, onMap, stopStroke, the tool's own fields, and what rail.leave needs }

  // May it start here? Says why not, and puts the tool away again.
  function ready() {
    if (session || rail !== ctx.rail || ctx.role?.kind !== 'dm') return false;
    if (ctx.viewMapId && ctx.grid) return true;
    toast('Open a room with a map first.');
    queueMicrotask(() => { if (rail.getTool() === tool && !session) rail.setTool(null); }); // after the switch in progress
    return false;
  }

  function begin(fields) {
    session = {
      mapId: ctx.viewMapId,
      onMap: new Set(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h)),
      stopStroke: null, ...fields,
      undo, cancel, finish, drop, changed, question,
    };
    ctx.fogSession = session;
    document.querySelector('.ctx-menu')?.remove();
    rail.lock(true, { tools: false });
  }

  // Close the session. The tool goes with it.
  function end() {
    session.stopStroke?.();
    session = null;
    ctx.fogSession = null;
    brush.hide();
    rail.lock(false);
    if (rail.getTool() === tool) rail.setTool(null);
    onEnd();
  }

  // The room went away, or the board closed, under the session.
  function drop() { if (session) end(); }

  async function cancel() {
    const own = session;
    if (!own) return;
    if (changed() && !await askConfirm(discard, { ok: 'Throw away', danger: true })) return;
    if (session === own) { end(); onCancel(); }
  }

  // Follows a press with the brush. paint(keys on the map) → the squares it changed;
  // onChange(): some did; onStroke(changed): once, at the end of the press.
  function stroke(e, paint, onChange, onStroke) {
    const own = session, changed = [];
    own.stopStroke?.(); // a second finger takes over
    own.stopStroke = brush.stroke(e, keys => {
      const now = paint(keys.filter(k => own.onMap.has(k)));
      changed.push(...now);
      if (now.length) onChange();
    }, () => {
      own.stopStroke = null;
      onStroke(changed);
    });
    return changed;
  }

  return {
    get session() { return session; },
    active: () => Boolean(session) && rail === ctx.rail && ctx.grid,
    ready, begin, end, drop, cancel, stroke,
  };
}

// Saves painted squares in one write, so that the players see every change at the
// same moment. Only what changed is written, and Ctrl/⌘+Z afterwards brings back
// what was there before (null: nothing).
// field: 'fog' | 'tints'; label: what undoing it says; said: shown once it is saved
export function savePainted(mapId, field, updates, { before, label, said }) {
  if (!Object.keys(updates).length) return;
  const base = `campaigns/${ctx.cid}/maps/${mapId}`;
  store.patch(`${base}/${field}`, updates).catch(err => toast(err.message));
  recordMove({ kind: 'restore', path: `${base}/${field}`, needs: `${base}/grid`, label, value: before });
  toast(said);
}
