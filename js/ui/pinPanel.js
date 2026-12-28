// The Dungeon Master's private pins: their panel (this room's list, putting down
// a new one, the note of one), and keeping them on the DM's map. Made for the DM
// only; it alone reads campaigns/<cid>/pins.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { KINDS, kindOf, pinList, pinPlaces, TITLE_MAX, TEXT_MAX } from '../pins.js';
import { addPin, movePin, savePinText, deletePin } from '../pinOps.js';
import { createPinLayer } from '../render/pinLayer.js';
import { holdPin, createPinDrag } from '../tools/pinTool.js';

const SAVE_MS = 500; // after the last letter typed
const HIDDEN = 'vtt_pins_hidden'; // for a DM who shares their screen

// stopAim: ends an attack being aimed, before a pin goes on the pointer
export function createPinPanel(rail, viewport, stopAim) {
  const attempt = promise => promise.catch(e => toast(e.message));
  const layer = createPinLayer();
  let all = null;     // campaigns/<cid>/pins
  let view = null;    // the open panel: {refresh(), pin?: the id whose note is open}
  let hovered = null; // the one the mouse is on in the list
  let carried = null; // the one being dragged
  let letGo = null;   // puts away the pin on the pointer
  let room = null;

  const list = () => pinList(all?.[ctx.viewMapId]);
  const hidden = () => localStorage.getItem(HIDDEN) === '1';
  const drawMap = () => layer.draw(hidden() ? [] : list(), { lit: hovered || view?.pin, carried });

  const drag = createPinDrag(rail, viewport, layer, {
    onClick: id => { if (view?.pin === id) rail.closePopover('right'); else openNote(id); },
    onMove: (id, p) => attempt(movePin(id, p)),
    onCarry: id => { carried = id; drawMap(); },
  });

  const show = (build, onClose = () => {}) => rail.showPopover(p => {
    view = build(p);
    drawMap();
  }, { side: 'right', name: 'pins', onClose: () => { onClose(); letGo?.(); view = hovered = null; drawMap(); } });

  function openList() {
    if (rail !== ctx.rail) return;
    if (rail.getTool()) rail.setTool(null); // the clicks are for the pin
    show(p => {
      p.innerHTML = `<h3>Private pins</h3>
        <p class="help">Your own notes on the map. Players never see them. Pick a kind, then click the map.</p>
        <div class="cond-grid pin-kinds">${KINDS.map(k => `<button data-kind="${k.id}"><span>${k.icon}</span>${k.label}</button>`).join('')}</div>
        <div class="mon-list"></div>
        <label class="check"><input type="checkbox" id="pinShow">Show pins on my map</label>
        <div class="elsewhere"></div>`;
      p.querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => take(b.dataset.kind); });
      const box = p.querySelector('#pinShow');
      box.checked = !hidden();
      box.onchange = () => { setHidden(!box.checked); drawMap(); };
      const refresh = () => { drawList(p); drawElsewhere(p); };
      refresh();
      return { refresh };
    });
  }
  const setHidden = on => localStorage.setItem(HIDDEN, on ? '1' : '0');

  function drawList(p) {
    const el = p.querySelector('.mon-list');
    const html = !all ? '<div class="help">Loading…</div>' : list().map(n => `<div class="mon-row" data-pin="${esc(n.id)}">
        <button class="mon-open" title="Open ${esc(n.title)}"><i>${kindOf(n.kind).icon}</i>
          <span><b>${esc(n.title)}</b>${n.text ? `<small>${esc(n.text)}</small>` : ''}</span></button></div>`).join('')
      || '<div class="help">No pins in this room yet.</div>';
    if (el.drawn === html) return; // an NPC moved: leave the rows under the mouse alone
    el.drawn = html;
    el.innerHTML = html;
    hovered = null; // its row is gone
    el.querySelectorAll('.mon-row').forEach(row => {
      const id = row.dataset.pin;
      row.onmouseenter = () => { hovered = id; drawMap(); };
      row.onmouseleave = () => { hovered = null; drawMap(); };
      row.firstElementChild.onclick = () => { openNote(id); lookAt(id); };
    });
  }

  function drawElsewhere(p) {
    const others = ctx.rooms.filter(r => r.id !== ctx.viewMapId && all?.[r.id]);
    const more = p.querySelector('.elsewhere');
    const html = others.length ? `<label>Pins in other rooms</label>${others.map(r =>
      `<button data-room="${esc(r.id)}">${esc(r.name)} (${Object.keys(all[r.id]).length})</button>`).join('')}` : '';
    if (more.drawn === html) return;
    more.drawn = html;
    more.innerHTML = html;
    more.querySelectorAll('button').forEach(b => { b.onclick = () => ctx.setView(b.dataset.room); });
  }

  // Bring one that was picked in the list to the middle of the screen.
  function lookAt(id) {
    if (!ctx.grid) return;
    const at = pinPlaces(list(), ctx.monsterData, ctx.grid.cellPx)[id], { panX, panY, zoom } = ctx.world.view;
    if (at) ctx.world.panBy(viewport.clientWidth / 2 - panX - at.x * zoom, viewport.clientHeight / 2 - panY - at.y * zoom);
  }

  function take(kind) {
    letGo?.();
    stopAim();
    const end = holdPin(rail, kind, p => {
      setHidden(false);
      const [id, pin, written] = addPin(kind, p);
      attempt(written);
      openNote(id, pin);
    }, () => { if (letGo === end) letGo = null; });
    letGo = end;
  }

  // fresh: the pin just put down, which may not be in `all` yet
  function openNote(id, fresh = null) {
    const mapId = ctx.viewMapId;
    const stored = () => all?.[mapId]?.[id];
    const pin = fresh || stored();
    if (!pin) return;
    const isNew = Boolean(fresh);
    let timer = null, save = () => {};
    // Saved while typing, and at once when the panel closes for whatever reason.
    const flush = () => { if (timer) { clearTimeout(timer); timer = null; save(); } };
    show(p => {
      p.innerHTML = `<button id="pinBack">← Private pins</button><h3 class="mon-title">Only you see this</h3>
        <label for="pinTitle">Title</label><input id="pinTitle" maxlength="${TITLE_MAX}" autocomplete="off" value="${esc(pin.title)}">
        <label for="pinText">Note</label><textarea id="pinText" maxlength="${TEXT_MAX}" rows="8">${esc(pin.text ?? '')}</textarea>
        <label for="pinKind">Kind</label><select id="pinKind">${KINDS.map(k =>
          `<option value="${k.id}"${k.id === kindOf(pin.kind).id ? ' selected' : ''}>${k.icon} ${k.label}</option>`).join('')}</select>
        <p class="help" id="pinWhere"></p>
        <button class="primary" id="pinDone">Done</button><button class="danger" id="pinDelete">Delete</button>`;
      const $ = sel => p.querySelector(sel);
      save = () => {
        if (stored()) attempt(savePinText(mapId, id, { kind: $('#pinKind').value, title: $('#pinTitle').value, text: $('#pinText').value }));
      };
      const later = () => { clearTimeout(timer); timer = setTimeout(flush, SAVE_MS); };
      $('#pinTitle').oninput = $('#pinText').oninput = later;
      $('#pinKind').onchange = () => { later(); flush(); };
      $('#pinTitle').onkeydown = e => { if (e.key === 'Enter') $('#pinText').focus(); };
      $('#pinBack').onclick = $('#pinDone').onclick = openList;
      $('#pinDelete').onclick = () => {
        flush(); // Ctrl+Z brings back what was typed too
        const now = stored();
        if (now) attempt(deletePin(mapId, { id, ...now }));
      };
      const refresh = () => {
        const now = stored();
        if (all && !now && !fresh) { openList(); return; } // deleted, here or in another window
        if (now) fresh = null;
        const npc = now?.npc && ctx.monsterData[now.npc], name = npc && (ctx.monsterLib[npc.libRef]?.label || 'an NPC');
        $('#pinWhere').textContent = `Saved as you type. ${name ? `Stuck to ${name}: it goes where they go. Drag it off to let go.` : 'Drag the pin to move it; drop it on an NPC to stick it to them.'}`;
      };
      refresh();
      if (isNew) setTimeout(() => { $('#pinTitle').focus(); $('#pinTitle').select(); }); // after the click on the map, which takes the focus away
      return { refresh, pin: id };
    }, flush);
  }

  // The pins, the room on screen, its NPCs or the role changed.
  function refresh() {
    if (room !== ctx.viewMapId) {
      room = ctx.viewMapId;
      letGo?.(); // the one on the pointer was for the other room
      drag.dispose();
      if (view?.pin) openList();
    }
    view?.refresh();
    drawMap();
  }

  const unsub = store.sub(`campaigns/${ctx.cid}/pins`, v => { all = v || {}; refresh(); });
  ctx.unsubs.push(unsub);
  return {
    toggle: () => rail.togglePopover('pins', openList),
    pointerHandler: drag.pointerHandler,
    refresh,
    dispose: () => { unsub(); drag.dispose(); layer.dispose(); },
  };
}
