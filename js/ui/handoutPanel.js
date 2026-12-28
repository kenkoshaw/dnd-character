// The DM's handouts panel: the list of prepared ones, and the form to write one.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { askConfirm } from './ask.js';
import { processHandoutImage } from '../imageUtil.js';
import { KINDS, kindOf, cleanHandout, handoutList, TITLE_MAX, TEXT_MAX } from '../handouts.js';
import { saveHandout, showHandout, putAway, deleteHandout, readImage } from '../handoutOps.js';

// view: createHandoutView, which knows what the players see now
export function createHandoutPanel(rail, view) {
  const attempt = promise => promise.catch(e => toast(e.message));

  function listView() {
    let all = null;
    let unsub = null;
    rail.showPopover(p => {
      p.innerHTML = `<h3>Handouts</h3>
        <p class="help">Show a letter, a portrait or a title card on every player's screen.</p>
        <div class="mon-list"></div><button class="primary" id="hoNew">New handout</button>`;
      const box = p.querySelector('.mon-list');
      const draw = () => {
        if (!all) { box.innerHTML = '<div class="help">Loading…</div>'; return; }
        const list = handoutList(all);
        const shown = view.shownId();
        box.innerHTML = list.map(h => `<div class="mon-row">
          <button class="mon-open" data-open="${esc(h.id)}" title="Edit ${esc(h.title)}">
            ${h.thumb ? `<img src="${esc(h.thumb)}" alt="">` : `<i>${kindOf(h.kind).icon}</i>`}
            <span><b>${esc(h.title)}</b><small>${esc(kindOf(h.kind).label)}</small></span></button>
          ${h.id === shown ? '<button class="primary" data-away>Put away</button>' : `<button data-show="${esc(h.id)}">Show</button>`}</div>`).join('')
          || '<div class="help">None yet. Prepare them before the session, so that showing one is a single click.</div>';
        box.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => editView(b.dataset.open, all[b.dataset.open]); });
        box.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => attempt(showHandout(b.dataset.show)); });
        box.querySelectorAll('[data-away]').forEach(b => { b.onclick = () => attempt(putAway()); });
      };
      draw();
      unsub = store.sub(`campaigns/${ctx.cid}/handouts`, v => { all = v || {}; draw(); });
      ctx.unsubs.push(unsub);
      view.onChange(draw);
      p.querySelector('#hoNew').onclick = () => editView(null, null);
    }, { side: 'right', name: 'handouts', onClose: () => { unsub?.(); view.onChange(() => {}); } });
  }

  // id and h: the one to change, or null for a new one
  function editView(id, h) {
    let picture; // {image, thumb} chosen here, null: taken off, undefined: as it was
    let fields, atFirst, finish; // set once the form is there
    rail.showPopover(p => {
      p.innerHTML = `<button id="hoBack">← Handouts</button><h3 class="mon-title">${id ? 'Edit handout' : 'New handout'}</h3>
        <label for="hoKind">Kind</label><select id="hoKind">${KINDS.map(k =>
          `<option value="${k.id}" ${k.id === kindOf(h?.kind).id ? 'selected' : ''}>${k.icon} ${k.label}</option>`).join('')}</select>
        <label for="hoTitle">Title (players see it)</label><input id="hoTitle" maxlength="${TITLE_MAX}" autocomplete="off" value="${esc(h?.title ?? '')}">
        <label for="hoText"></label><textarea id="hoText" maxlength="${TEXT_MAX}" rows="7">${esc(h?.text ?? '')}</textarea>
        <label for="hoFile"></label><div class="handout-pic"><img id="hoPic" alt=""><input id="hoFile" type="file" accept="image/*"><button id="hoNoPic">Remove</button></div>
        <p class="help" id="hoHelp"></p>
        <button class="primary" id="hoShow">Save and show</button><button id="hoSave">Save</button><button id="hoLook">Preview</button>
        ${id ? '<button class="danger" id="hoDelete">Delete</button>' : ''}`;
      const $ = sel => p.querySelector(sel);
      const thumb = () => (picture === undefined ? h?.thumb : picture?.thumb) || null;
      const drawPicture = () => {
        $('#hoPic').hidden = $('#hoNoPic').hidden = !thumb();
        if (thumb()) $('#hoPic').src = thumb();
      };
      const drawKind = () => {
        const { id: kind, words } = kindOf($('#hoKind').value);
        $('[for=hoText]').textContent = words.text;
        $('[for=hoFile]').textContent = words.picture;
        $('#hoHelp').textContent = kind === 'title' ? 'Fills every screen for a few seconds, then goes by itself.'
          : 'Stays up until you put it away. Players can close it and open it again.';
      };
      drawPicture();
      drawKind();
      $('#hoKind').onchange = drawKind;
      $('#hoBack').onclick = () => rail.leave(listView);
      $('#hoNoPic').onclick = () => { picture = null; drawPicture(); };

      const buttons = ['#hoShow', '#hoSave', '#hoLook', '#hoDelete'].map($).filter(Boolean);
      const busy = async work => {
        buttons.forEach(b => { b.disabled = true; });
        try { await work(); } catch (e) { toast(e.message); } finally { buttons.forEach(b => { b.disabled = false; }); }
      };
      $('#hoFile').onchange = e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) busy(async () => { picture = await processHandoutImage(file); drawPicture(); });
      };
      // The form as a handout, or null (with a toast) when something is missing.
      const typed = () => {
        const { handout, error } = cleanHandout({ kind: $('#hoKind').value, title: $('#hoTitle').value, text: $('#hoText').value, hasPicture: Boolean(thumb()) });
        if (error) toast(error);
        return handout || null;
      };
      const write = async () => {
        const handout = typed();
        return handout && saveHandout(id, handout, picture, h); // → its key
      };
      const save = then => busy(async () => {
        const key = await write();
        if (!key) return;
        await then?.(key);
        if (p.isConnected) listView();
      });
      fields = () => JSON.stringify(['#hoKind', '#hoTitle', '#hoText'].map(sel => $(sel).value));
      atFirst = fields();
      finish = async () => Boolean(await write());
      $('#hoSave').onclick = () => save();
      $('#hoShow').onclick = () => save(showHandout);
      $('#hoLook').onclick = () => busy(async () => {
        const handout = typed();
        if (handout) view.preview(handout, !thumb() ? null : picture ? picture.image : await readImage(id));
      });
      if (id) $('#hoDelete').onclick = async () => {
        if (!await askConfirm(`Delete "${h.title}"?`, { ok: 'Delete', danger: true })) return;
        busy(async () => { await deleteHandout(id, view.shownId() === id); if (p.isConnected) listView(); });
      };
    }, { side: 'right', name: 'handouts', work: {
      ofRoom: false,
      question: "This handout isn't saved yet.",
      changed: () => picture !== undefined || fields() !== atFirst,
      finish: () => finish(),
    } });
  }

  return { toggle: () => rail.togglePopover('handouts', listView) };
}
