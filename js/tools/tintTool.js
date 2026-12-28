// DM-only. Press/drag colours squares; Ctrl/⌘+press/drag, or Rub out, takes the
// colour off. Like the fog tool it is a session (ctx.fogSession): only this
// window shows the painting, until Finished sends it to the players or Cancel
// drops it. Another tool or panel asks which first (rail.leave).
import { allCellKeys } from '../fogLogic.js';
import { TINTS, paintTint, unpaintTint, tintUpdates } from '../tints.js';
import { createBrush } from './brush.js';
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { recordMove } from '../moves.js';
import { askConfirm } from '../ui/ask.js';

const RUB = 'rub';

export function createTintTool(rail, viewport) {
  let session = null; // { mapId, before, tints, onMap, strokes, stopStroke, undo, cancel, and what rail.leave needs }
  let picked = TINTS[0].id; // or RUB
  const active = () => Boolean(session) && rail === ctx.rail && ctx.grid;
  const rubs = ctrl => ctrl || picked === RUB;
  const brush = createBrush(rail, viewport, { tool: 'tint', active, opens: ctrl => !rubs(ctrl) });

  let frame = 0; // big maps: redraw at most once per screen frame
  const redraw = () => { frame ||= requestAnimationFrame(() => { frame = 0; ctx.layers.tint.draw(); }); };

  function pointerHandler(e) {
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    const own = session, id = rubs(e.ctrlKey || e.metaKey) ? null : picked;
    const stroke = [];
    own.stopStroke?.(); // a second finger takes over
    own.strokes.push(stroke); // at once: Ctrl/⌘+Z mid-stroke takes back this one
    own.stopStroke = brush.stroke(e, keys => {
      const changed = paintTint(keys.filter(k => own.onMap.has(k)), id, own.tints);
      stroke.push(...changed);
      if (changed.length) redraw();
    }, () => {
      own.stopStroke = null;
      if (!stroke.length) own.strokes = own.strokes.filter(s => s !== stroke);
    });
    return true;
  }

  // ---- the session ----
  function start() {
    if (session || rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
    if (!ctx.viewMapId || !ctx.grid) {
      toast('Open a room with a map first.');
      queueMicrotask(() => { if (rail.getTool() === 'tint' && !session) rail.setTool(null); }); // after the switch in progress
      return;
    }
    session = {
      mapId: ctx.viewMapId, before: ctx.tints, tints: { ...ctx.tints },
      onMap: new Set(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h)),
      strokes: [], stopStroke: null,
      undo, cancel, finish, drop, changed,
      question: "Your colour changes aren't saved yet. The players see them once you save.",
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
    if (rail.getTool() === 'tint') rail.setTool(null);
    ctx.layers.tint.draw();
  }
  function drop() { if (session) end(); }

  // One write of what changed. Ctrl/⌘+Z afterwards brings the old tints back.
  function finish() {
    if (!session) return;
    const { mapId, before, tints } = session, updates = tintUpdates(before, tints);
    end();
    if (!Object.keys(updates).length) return;
    const base = `campaigns/${ctx.cid}/maps/${mapId}`;
    store.patch(`${base}/tints`, updates).catch(err => toast(err.message));
    recordMove({
      kind: 'restore', path: `${base}/tints`, needs: `${base}/grid`, label: 'the tint change',
      value: Object.keys(before).length ? before : null,
    });
    toast('Players see the new colours now. Ctrl+Z (⌘Z) undoes it.');
  }

  const changed = () => Object.keys(tintUpdates(session.before, session.tints)).length > 0;

  async function cancel() {
    const own = session;
    if (!own) return;
    if (changed()
      && !await askConfirm('Throw away these colour changes? Players keep what they see now.', { ok: 'Throw away', danger: true })) return;
    if (session === own) end();
  }

  function undo() {
    const last = session.strokes.pop();
    if (!last) { toast('Nothing to undo in this colour change.'); return; }
    session.stopStroke?.();
    unpaintTint(last, session.tints);
    redraw();
  }

  function clearAll() {
    session.stopStroke?.();
    const changed = paintTint(Object.keys(session.tints), null, session.tints);
    if (changed.length) session.strokes.push(changed);
    redraw();
  }

  function showOptions() {
    rail.showOptions(p => {
      const swatch = ({ id, label, shades }) => `<button data-tint="${id}" aria-label="${label}" title="${label}"
        style="background:conic-gradient(${shades.slice(0, 4).map((c, i) => `${c} ${i * 25}% ${i * 25 + 25}%`).join(',')})"></button>`;
      p.innerHTML = `<b>Tint</b>
        <span class="tints">${TINTS.map(swatch).join('')}<button data-tint="${RUB}">Rub out</button></span>
        ${brush.sliderHtml()}
        <button id="tintClear">Clear all</button>
        <button id="tintCancel">Cancel</button>`;
      const pick = id => {
        picked = id;
        p.querySelectorAll('[data-tint]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tint === id));
        viewport.style.setProperty('--tint', TINTS.find(t => t.id === id)?.shades[3] ?? ''); // the brush's outline
      };
      p.querySelectorAll('[data-tint]').forEach(b => { b.onclick = () => { pick(b.dataset.tint); b.blur(); }; });
      pick(picked);
      brush.bindSlider(p);
      p.querySelector('#tintClear').onclick = clearAll;
      p.querySelector('#tintCancel').onclick = cancel;
    }, { done: 'Finished', onDone: finish });
  }

  return {
    pointerHandler, start, drop,
    dispose: () => { drop(); cancelAnimationFrame(frame); brush.dispose(); },
  };
}
