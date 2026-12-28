// DM-only. Getting a prepared reveal ready: paint the squares it opens, and
// place the NPCs that come with it. Like the fog tool it is a session
// (ctx.fogSession): only this window shows it, and another tool or panel asks
// to save it first (rail.leave).
import { squareCentre } from '../geometry.js';
import { paint, unpaint, allCellKeys } from '../fogLogic.js';
import { insideMap } from '../walls.js';
import { ctx, toast } from '../campaign.js';
import { newId } from '../accounts.js';
import { cleanReveal, stillHidden, npcAt, NAME_MAX } from '../reveals.js';
import { saveReveal } from '../revealOps.js';
import { createBrush } from './brush.js';
import { askConfirm } from '../ui/ask.js';
import { esc } from '../ui/esc.js';

const SIZES = [[0.5, '¼ square'], [1, '1×1'], [2, '2×2']];

// layer: createRevealLayer. onClosed: runs after Save and Cancel.
export function createRevealTool(rail, viewport, layer, onClosed) {
  let session = null;  // { mapId, id, at, number, name, cells, npcs, onMap, placing, picked, steps, stopStroke, … }
  let opening = null;  // what edit() was asked for, until the tool is on
  const active = () => Boolean(session) && rail === ctx.rail && ctx.grid;
  const placing = () => Boolean(session?.placing);
  const brush = createBrush(rail, viewport, { tool: 'reveal', active, opens: ctrl => !ctrl, single: placing });

  let frame = 0;
  const redraw = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (session) layer.draw([{ id: '', name: '', cells: Object.fromEntries([...session.cells].map(k => [k, true])), npcs: session.npcs }], { picked: session.picked });
    });
  };
  // A change that undo() can take back.
  const did = takeBack => { session.steps.push(takeBack); redraw(); };

  function pick(id) {
    session.picked = id;
    const n = session.npcs[id], box = document.querySelector('#rvNpc');
    if (box) {
      box.hidden = !n;
      if (n) {
        box.querySelector('b').textContent = ctx.monsterLib?.[n.libRef]?.label || 'NPC';
        box.querySelector('select').value = n.size;
      }
    }
    redraw();
  }
  // Puts an NPC in the session, changes it, or (null) takes it out.
  function setNpc(id, npc) {
    const own = session, before = own.npcs[id];
    const put = n => { if (n) own.npcs[id] = n; else delete own.npcs[id]; };
    put(npc);
    did(() => { put(before); pick(before ? id : null); });
    pick(npc ? id : null);
  }

  function pointerHandler(e) {
    if (!active()) return false;
    if (rail.covers(e)) return true; // a press on a dimmed button must not paint the map behind it
    session.stopStroke?.(); // a second finger takes over
    const own = session, p = ctx.world.toWorld(e), erase = e.ctrlKey || e.metaKey;
    const hit = own.placing || !erase ? npcAt(own.npcs, p.x, p.y, ctx.grid.cellPx) : null;
    if (hit) { carry(e, hit); return true; }
    if (own.placing) {
      if (!onMap(p)) { toast('That spot is off the map'); return true; }
      setNpc(newId(), { libRef: own.placing, size: 1, ...squareCentre(p.x, p.y, ctx.grid) });
      return true;
    }
    pick(null);
    const mode = erase ? 'addFog' : 'removeFog', changed = [];
    own.stopStroke = brush.stroke(e, keys => {
      const now = paint(mode, keys.filter(k => own.onMap.has(k)), own.cells);
      changed.push(...now);
      if (now.length) redraw();
    }, () => {
      own.stopStroke = null;
      if (changed.length) did(() => unpaint(mode, changed, own.cells));
    });
    return true;
  }
  const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);

  // An NPC that is pressed is picked, and follows the pointer from square to square.
  function carry(e, id) {
    const own = session, before = own.npcs[id];
    pick(id);
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const p = ctx.world.toWorld(ev), from = ctx.world.toWorld(e);
      const at = squareCentre(p.x, p.y, ctx.grid), start = squareCentre(from.x, from.y, ctx.grid);
      if (!onMap(p)) return;
      own.npcs[id] = at.x === start.x && at.y === start.y ? before : { ...before, ...at };
      redraw();
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      own.stopStroke = null;
      if (own.npcs[id] !== before) did(() => { own.npcs[id] = before; pick(id); });
    };
    const up = ev => { if (ev.pointerId === e.pointerId) stop(); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    own.stopStroke = stop;
  }

  // ---- the session ----
  // reveal: a saved one to change, or null for a new one; number: for its name
  function edit(reveal, number) {
    if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
    if (!ctx.viewMapId || !ctx.grid) { toast('Open a room with a map first.'); return; }
    opening = { reveal, number };
    rail.setTool('reveal'); // → start()
  }
  function start() {
    const { reveal, number } = opening;
    opening = null;
    session = {
      mapId: ctx.viewMapId, id: reveal?.id ?? null, at: reveal?.at, number,
      name: reveal?.name ?? '', cells: new Set(Object.keys(reveal?.cells ?? {})), npcs: { ...reveal?.npcs },
      onMap: new Set(allCellKeys(ctx.grid, ctx.mapSize.w, ctx.mapSize.h)),
      placing: null, picked: null, steps: [], stopStroke: null,
      undo, cancel, finish, drop, changed,
      question: "This prepared reveal isn't saved yet.",
    };
    ctx.fogSession = session;
    document.querySelector('.ctx-menu')?.remove();
    rail.lock(true, { tools: false });
    showOptions();
    redraw();
  }

  function end() {
    session.stopStroke?.();
    session = null;
    ctx.fogSession = null;
    brush.hide();
    layer.clear();
    rail.lock(false);
    if (rail.getTool() === 'reveal') rail.setTool(null);
  }
  function drop() { if (session) end(); }

  // → false when something is missing: it stays open then
  function finish() {
    const own = session;
    if (!own) return false;
    own.stopStroke?.();
    const { reveal, error } = cleanReveal({ ...own, name: typedName() });
    if (error) { toast(error); return false; }
    const hidden = stillHidden(reveal, ctx.revealed, ctx.grid).length;
    end();
    onClosed();
    saveReveal(own.mapId, own.id, reveal, own.at).then(() => {
      toast(hidden ? `Saved. ${hidden === 1 ? 'One NPC stands' : `${hidden} NPCs stand`} outside the squares, so players won't see ${hidden === 1 ? 'it' : 'them'}.`
        : 'Saved. Players see nothing until you press Reveal.');
    }).catch(err => toast(err.message));
    return true;
  }

  const changed = () => session.steps.length > 0 || typedName() !== session.name;

  async function cancel() {
    const own = session;
    if (!own) return;
    if (changed()
      && !await askConfirm('Throw away these changes?', { ok: 'Throw away', danger: true })) return;
    if (session === own) { end(); onClosed(); }
  }

  function undo() {
    session.stopStroke?.();
    const last = session.steps.pop();
    if (!last) { toast('Nothing to undo here.'); return; }
    last();
    redraw();
  }

  const typedName = () => document.querySelector('#rvName')?.value.trim() ?? '';

  function showOptions() {
    const kinds = Object.entries(ctx.monsterLib || {});
    rail.showOptions(p => {
      p.innerHTML = `<input id="rvName" maxlength="${NAME_MAX}" autocomplete="off" aria-label="Name (only you see it)" placeholder="Name, e.g. Crypt" value="${esc(session.name)}">
        <select id="rvDo" aria-label="What a click does"><option value="">Paint squares</option>${kinds.map(([id, lib]) =>
          `<option value="${esc(id)}">Place ${esc(lib.label)}</option>`).join('') || '<option disabled>No NPCs yet: add them under 👾</option>'}</select>
        <span id="rvBrush">${brush.sliderHtml()}</span>
        <span id="rvNpc" hidden><b></b><select aria-label="Size">${SIZES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><button>Remove</button></span>
        <button id="rvCancel">Cancel</button>`;
      brush.bindSlider(p);
      p.querySelector('#rvDo').onchange = e => {
        session.placing = e.target.value || null;
        p.querySelector('#rvBrush').hidden = placing();
        pick(null);
        e.target.blur(); // Esc, [ and ] belong to the map again
      };
      p.querySelector('#rvNpc select').onchange = e => {
        setNpc(session.picked, { ...session.npcs[session.picked], size: Number(e.target.value) });
        e.target.blur();
      };
      p.querySelector('#rvNpc button').onclick = () => setNpc(session.picked, null);
      p.querySelector('#rvCancel').onclick = cancel;
    }, { done: 'Save', onDone: finish });
  }

  rail.onToolChange(t => { if (t === 'reveal' && opening) start(); else drop(); });
  return { edit, pointerHandler, dispose: () => { drop(); cancelAnimationFrame(frame); brush.dispose(); } };
}
