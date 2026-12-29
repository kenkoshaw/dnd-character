// DM-only. Press/drag colours squares; Ctrl/⌘+press/drag, or Rub out, takes the
// colour off. Like the fog tool it is a session (painting.js): only this window
// shows the painting, until Finished sends it to the players or Cancel drops it.
import { TINTS, paintTint, unpaintTint, tintUpdates } from '../tints.js';
import { createBrush } from './brush.js';
import { createPainting, oncePerFrame, savePainted } from './painting.js';
import { ctx, toast } from '../campaign.js';

const RUB = 'rub';

export function createTintTool(rail, viewport) {
  let picked = TINTS[0].id; // or RUB
  const draw = () => ctx.layers.tint.draw(), redraw = oncePerFrame(draw);
  const active = () => painting.active();
  const rubs = ctrl => ctrl || picked === RUB;
  const brush = createBrush(rail, viewport, { tool: 'tint', active, opens: ctrl => !rubs(ctrl) });
  const updates = () => tintUpdates(painting.session.before, painting.session.tints);
  const painting = createPainting(rail, brush, {
    tool: 'tint', finish, undo, onEnd: draw,
    changed: () => Object.keys(updates()).length > 0,
    question: "Your colour changes aren't saved yet. The players see them once you save.",
    discard: 'Throw away these colour changes? Players keep what they see now.',
  });

  function pointerHandler(e) {
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    const own = painting.session, id = rubs(e.ctrlKey || e.metaKey) ? null : picked;
    const stroke = painting.stroke(e, keys => paintTint(keys, id, own.tints), redraw, changed => {
      if (!changed.length) own.strokes = own.strokes.filter(s => s !== changed);
    });
    own.strokes.push(stroke); // at once: Ctrl/⌘+Z mid-stroke takes back this one
    return true;
  }

  function start() {
    if (!painting.ready()) return;
    painting.begin({ before: ctx.tints, tints: { ...ctx.tints }, strokes: [] });
    showOptions();
  }

  function finish() {
    if (!painting.session) return;
    const { mapId, before } = painting.session, changes = updates();
    painting.end();
    savePainted(mapId, 'tints', changes, {
      before: Object.keys(before).length ? before : null,
      label: 'the tint change', said: 'Players see the new colours now. Ctrl+Z (⌘Z) undoes it.',
    });
  }

  function undo() {
    const { session } = painting, last = session.strokes.pop();
    if (!last) { toast('Nothing to undo in this colour change.'); return; }
    session.stopStroke?.();
    unpaintTint(last, session.tints);
    redraw();
  }

  function clearAll() {
    const { session } = painting;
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
      p.querySelector('#tintCancel').onclick = painting.cancel;
    }, { done: 'Finished', onDone: finish });
  }

  return {
    pointerHandler, start, drop: painting.drop,
    dispose: () => { painting.drop(); redraw.cancel(); brush.dispose(); },
  };
}
