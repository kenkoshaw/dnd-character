// The DM's panel of prepared reveals: what is ready in the room on screen, each
// with its Reveal button. While it is open the map shows them.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { askConfirm } from './ask.js';
import { revealList, factsText } from '../reveals.js';
import { runReveal, deleteReveal } from '../revealOps.js';
import { createRevealLayer } from '../render/revealLayer.js';
import { createRevealTool } from '../tools/revealTool.js';

export function createRevealPanel(rail, viewport) {
  const layer = createRevealLayer();
  const tool = createRevealTool(rail, viewport, layer, open);
  const attempt = promise => promise.catch(e => toast(e.message));
  let all = null;     // campaigns/<cid>/reveals while the panel is open
  let box = null;     // the open panel
  let shownRoom = null; // the room its list is for
  let lit = null;     // the one the mouse is on in the list

  const list = () => revealList(all?.[ctx.viewMapId]);
  const drawMap = () => layer.draw(list(), { lit });

  function open() {
    if (rail !== ctx.rail) return;
    let unsub = null;
    rail.showPopover(p => {
      box = p;
      all = null;
      p.innerHTML = `<h3>Prepared reveals</h3>
        <p class="help">Get a room and its ambush ready, then open it all with one click. Players see nothing of it before that.</p>
        <div class="mon-list"></div><button class="primary" id="rvNew">New reveal</button><div id="rvElsewhere"></div>`;
      p.querySelector('#rvNew').onclick = () => tool.edit(null, list().length + 1);
      drawList();
      unsub = store.sub(`campaigns/${ctx.cid}/reveals`, v => { all = v || {}; drawList(); drawMap(); });
      ctx.unsubs.push(unsub);
    }, { side: 'right', name: 'reveals', onClose: () => { unsub?.(); box = null; lit = null; layer.clear(); } });
  }

  function drawList() {
    shownRoom = ctx.viewMapId;
    const el = box.querySelector('.mon-list');
    box.querySelector('#rvNew').disabled = !all;
    if (!all) { el.innerHTML = '<div class="help">Loading…</div>'; return; }
    const ready = list();
    el.innerHTML = ready.map(r => `<div class="mon-row" data-id="${esc(r.id)}">
        <button class="mon-open" data-a="edit" title="Change ${esc(r.name)}"><span><b>${esc(r.name)}</b><small>${esc(factsText(r, ctx.monsterLib))}</small></span></button>
        <button class="primary" data-a="run">Reveal</button><button data-a="delete" aria-label="Delete ${esc(r.name)}">✕</button></div>`).join('')
      || '<div class="help">Nothing ready in this room.</div>';
    el.querySelectorAll('.mon-row').forEach(row => {
      const r = ready.find(x => x.id === row.dataset.id);
      const light = id => { lit = id; drawMap(); };
      row.onmouseenter = () => light(r.id);
      row.onmouseleave = () => light(null);
      const on = (a, run) => { row.querySelector(`[data-a=${a}]`).onclick = run; };
      on('edit', () => tool.edit(r, 1));
      on('run', () => { if (ctx.grid) attempt(runReveal(r)); });
      on('delete', async () => {
        const mapId = ctx.viewMapId;
        if (await askConfirm(`Delete "${r.name}"? The map stays as it is.`, { ok: 'Delete', danger: true })) attempt(deleteReveal(mapId, r.id));
      });
    });
    const elsewhere = ctx.rooms.filter(r => r.id !== ctx.viewMapId && all[r.id]);
    const more = box.querySelector('#rvElsewhere');
    more.innerHTML = elsewhere.length ? `<label>Ready in other rooms</label>${elsewhere.map(r =>
      `<button data-room="${esc(r.id)}">${esc(r.name)} (${Object.keys(all[r.id]).length})</button>`).join('')}` : '';
    more.querySelectorAll('button').forEach(b => { b.onclick = () => ctx.setView(b.dataset.room); });
  }

  return {
    toggle: () => rail.togglePopover('reveals', open),
    pointerHandler: tool.pointerHandler,
    // The room on screen changed, or its map did.
    refresh: () => {
      if (!box) return;
      if (shownRoom !== ctx.viewMapId) { lit = null; drawList(); }
      drawMap();
    },
    dispose: () => { tool.dispose(); layer.dispose(); },
  };
}
