// New character, in two steps: sync from D&D Beyond or skip, then check the
// details (filled in from the sheet after a sync) and create.
import * as store from '../store.js';
import { esc } from './esc.js';
import { cropCircle } from './cropper.js';
import { ddbEnabled, fetchSheet } from '../ddbSync.js';
import { newCharacterSheetUpdates } from '../ddb.js';
import { placeholderImage } from '../accounts.js';
import { createCharacter, deleteCharacter } from '../accountOps.js';

const DEFAULT_SPEED = 30; // 5e walk speed when the box is left empty

// parent: where the dialog goes. onNote(text): something worth telling the
// player once the character exists.
export function showNewCharacter(parent, { onNote = () => {} } = {}) {
  parent.querySelector('.modal-backdrop')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = '<div class="modal" role="dialog" aria-label="New character"></div>';
  parent.appendChild(wrap);
  const box = wrap.firstChild;
  const q = sel => box.querySelector(sel);
  const close = () => wrap.remove();
  let link = '';

  if (ddbEnabled()) askSync(); else details(null);

  function askSync() {
    box.innerHTML = `<h2>New character</h2>
      <p>Sync from your D&amp;D Beyond sheet?</p>
      <p class="help">It fills in the name, picture, walk speed, HP and attacks. You can change
        them before you create the character.</p>
      <label for="ncDdb">D&amp;D Beyond character link</label>
      <input id="ncDdb" placeholder="dndbeyond.com/characters/…" value="${esc(link)}">
      <p class="help">The character must be <b>Public</b> on D&amp;D Beyond.</p>
      <p class="err" id="ncErr"></p>
      <button class="primary" id="ncSync">Yes, sync it</button>
      <button id="ncSkip">Skip</button>
      <button id="ncCancel">Cancel</button>`;
    q('#ncDdb').focus();
    q('#ncDdb').onkeydown = e => { if (e.key === 'Enter') q('#ncSync').click(); };
    q('#ncCancel').onclick = close;
    q('#ncSkip').onclick = () => details(null);
    q('#ncSync').onclick = async () => {
      const button = q('#ncSync');
      link = q('#ncDdb').value.trim();
      if (!link) { q('#ncErr').textContent = 'Paste the link to your character first, or press Skip.'; return; }
      button.disabled = true;
      button.textContent = 'Syncing…';
      const sheet = await fetchSheet(link);
      if (!wrap.isConnected) return; // cancelled meanwhile
      if (sheet.ok) { details(sheet); return; }
      q('#ncErr').textContent = sheet.error;
      button.disabled = false;
      button.textContent = 'Yes, sync it';
    };
  }

  // sheet: fetchSheet's result, or null when skipped.
  function details(sheet) {
    const s = sheet?.summary;
    let own = null; // a picture the player cropped just now
    box.innerHTML = `<h2>${sheet ? 'Check the details' : 'New character'}</h2>
      ${sheet ? '<p class="help">Filled in from D&amp;D Beyond. Change anything you like.</p>' : ''}
      ${sheet?.warning ? `<p class="help">${esc(sheet.warning)}</p>` : ''}
      <label for="ncName">Name</label><input id="ncName" maxlength="40" value="${esc(s?.name || '')}">
      <label for="ncSpeed">Walk speed (ft)</label>
      <input id="ncSpeed" type="number" min="0" step="5" placeholder="${DEFAULT_SPEED}" value="${esc(s?.walk ?? '')}">
      ${s?.hp ? `<label for="ncHp">Max HP</label><input id="ncHp" type="number" min="1" value="${esc(s.hp.max)}">` : ''}
      <label for="ncImg">Picture ${sheet ? '' : '(optional)'}</label>
      <div class="pic-row"><img id="ncPic" alt=""><input id="ncImg" type="file" accept="image/*"></div>
      <p class="err" id="ncErr"></p>
      <button class="primary" id="ncCreate">Create character</button>
      ${ddbEnabled() ? '<button id="ncBack">Back</button>' : ''}
      <button id="ncCancel">Cancel</button>`;
    const name = () => q('#ncName').value.trim();
    const showPicture = () => { q('#ncPic').src = own || s?.avatar || placeholderImage(name()); };
    showPicture();
    q('#ncName').focus();
    q('#ncName').oninput = showPicture;
    q('#ncImg').onchange = async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        own = (await cropCircle(file)) || own; // cancelled: keep what was there
        showPicture();
      } catch (err) { q('#ncErr').textContent = err.message; }
    };
    q('#ncBack')?.addEventListener('click', askSync);
    q('#ncCancel').onclick = close;
    q('#ncCreate').onclick = async () => {
      const button = q('#ncCreate');
      if (!name()) { q('#ncErr').textContent = 'Give the character a name.'; return; }
      const typed = Number(q('#ncSpeed').value);
      const speed = Number.isFinite(typed) && typed > 0 ? typed : s?.walk ?? DEFAULT_SPEED;
      button.disabled = true;
      let id = null;
      try {
        id = await createCharacter({
          name: name(), speed, imageB64: own || placeholderImage(name()), imageChoice: own ? 'own' : null,
        });
        if (sheet) await store.patch(`characters/${id}`,
          newCharacterSheetUpdates(s, sheet.id, { walk: speed, hpMax: Number(q('#ncHp')?.value) }));
        close();
        onNote(`${name()} is ready.`);
      } catch (err) {
        if (id) await deleteCharacter(id, null).catch(() => {}); // half made: don't leave it behind
        q('#ncErr').textContent = err.message;
        button.disabled = false;
      }
    };
  }
}
