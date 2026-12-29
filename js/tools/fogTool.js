// DM-only. Press/drag hides squares; Ctrl/⌘+press/drag reveals them (the
// key state at press time fixes the mode).
// Turning the tool on starts a session (painting.js): it paints a copy of
// the fog that only this window shows, until Finished sends the lot to the
// players at once, or Cancel drops it.
import { strokeModeFor, paint, unpaint, fogUpdates } from '../fogLogic.js';
import { createBrush } from './brush.js';
import { createPainting, oncePerFrame, savePainted } from './painting.js';
import { ctx, toast } from '../campaign.js';

export function createFogTool(rail, viewport) {
  const draw = () => ctx.layers.fog.draw(), redraw = oncePerFrame(draw);
  const active = () => painting.active();
  const brush = createBrush(rail, viewport, { tool: 'fog', active, opens: ctrl => ctrl });
  const updates = () => fogUpdates(painting.session.before, painting.session.revealed);
  const painting = createPainting(rail, brush, {
    tool: 'fog', finish, undo, onEnd: draw,
    changed: () => Object.keys(updates()).length > 0,
    question: "Your fog changes aren't saved yet. The players see them once you save.",
    discard: 'Throw away these fog changes? Players keep what they see now.',
  });

  function pointerHandler(e) {
    // Not active, also when rail !== ctx.rail: a stale closure from a released role must self-disable
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    const mode = strokeModeFor(e), own = painting.session;
    const stroke = {
      mode,
      changed: painting.stroke(e, keys => paint(mode, keys, own.revealed), redraw, changed => {
        if (!changed.length) own.strokes = own.strokes.filter(s => s !== stroke);
      }),
    };
    own.strokes.push(stroke); // at once: Ctrl/⌘+Z mid-stroke takes back this one
    return true;
  }

  function start() {
    if (!painting.ready()) return;
    painting.begin({
      before: ctx.revealed,             // what the players see
      revealed: new Set(ctx.revealed),  // what they will see
      strokes: [],
    });
    showOptions();
  }

  function finish() {
    if (!painting.session) return;
    const { mapId, before } = painting.session, changes = updates();
    painting.end();
    savePainted(mapId, 'fog', changes, {
      before: before.size ? Object.fromEntries([...before].map(k => [k, true])) : null,
      label: 'the fog change', said: 'Players see the new fog now. Ctrl+Z (⌘Z) undoes it.',
    });
  }

  function undo() {
    const { session } = painting, last = session.strokes.pop();
    if (!last) { toast('Nothing to undo in this fog change.'); return; }
    session.stopStroke?.();
    unpaint(last.mode, last.changed, session.revealed);
    draw();
  }

  function paintAll(mode) {
    const { session } = painting;
    const changed = paint(mode, mode === 'addFog' ? [...session.revealed] : session.onMap, session.revealed);
    if (changed.length) session.strokes.push({ mode, changed });
    draw();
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
      p.querySelector('#fogCancel').onclick = painting.cancel;
    }, { done: 'Finished', onDone: finish });
  }

  return {
    pointerHandler, start, drop: painting.drop,
    dispose: () => { painting.drop(); redraw.cancel(); brush.dispose(); },
  };
}
