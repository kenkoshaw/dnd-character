// "Account" in the lobby: change your display name, or delete the account
// with everything in it.
import { esc } from './esc.js';
import { askConfirm } from './ask.js';
import { authMessage, cleanDisplayName } from '../accounts.js';
import { renameAccount, deleteAccount } from '../accountOps.js';

// n: null while the lobby is still loading, so no number is shown
const plural = (n, word) => `${n === null ? '' : `${n} `}${word}${n === 1 ? '' : 's'}`;

// name: the current display name, as far as it is known yet.
// Returns setCounts(characters, campaigns): what a deletion would take along; and
// setName(name): the saved one has loaded. It leaves a name being typed alone.
// onDeleted runs once the account is gone (the app then shows the sign-in screen).
export function showAccountDialog(parent, { name, onDeleted }) {
  parent.querySelector('.modal-backdrop')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  modal.innerHTML = `<div class="modal">
    <h2>Your account</h2>
    <label for="acName">Display name</label>
    <input id="acName" maxlength="40" autocomplete="nickname" value="${esc(name)}">
    <p class="help">Other players see this name, and so do the campaigns you run.</p>
    <button class="primary" id="acSave">Save name</button> <button id="acClose">Close</button>
    <p class="err" id="acNameErr"></p>
    <div class="danger-zone">
      <h2>Delete account</h2>
      <p class="help">This permanently deletes your account, your <b id="acChars"></b>
      and the <b id="acCamps"></b> you run, with every map, room and NPC in them.
      Players in those campaigns lose them too. It can't be undone.</p>
      <label for="acPw">Your password, to confirm</label>
      <input id="acPw" type="password" autocomplete="current-password">
      <button class="danger" id="acDelete">Delete my account</button>
      <p class="err" id="acErr"></p>
    </div>
  </div>`;
  parent.appendChild(modal);
  const m = sel => modal.querySelector(sel);
  m('#acClose').onclick = () => modal.remove();

  m('#acSave').onclick = async () => {
    const next = cleanDisplayName(m('#acName').value);
    m('#acNameErr').textContent = '';
    if (!next) { m('#acNameErr').textContent = 'Enter a display name.'; return; }
    m('#acSave').disabled = true;
    try {
      await renameAccount(next);
      modal.remove();
    } catch (ex) {
      m('#acNameErr').textContent = ex.message;
      m('#acSave').disabled = false;
    }
  };

  m('#acDelete').onclick = async () => {
    const err = m('#acErr');
    err.textContent = '';
    const password = m('#acPw').value;
    if (!password) { err.textContent = 'Enter your password to confirm.'; return; }
    if (!await askConfirm('Delete your account and everything in it for good?', { ok: 'Delete everything', danger: true })) return;
    modal.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
    m('#acDelete').textContent = 'Deleting…';
    try {
      await deleteAccount(password);
      modal.remove();
      onDeleted();
    } catch (ex) {
      // A wrong password stops before anything is deleted.
      err.textContent = ex.code?.startsWith('auth/') ? authMessage(ex.code) : ex.message;
      modal.querySelectorAll('button, input').forEach(el => { el.disabled = false; });
      m('#acDelete').textContent = 'Delete my account';
    }
  };

  return {
    setCounts(characters, campaigns) {
      m('#acChars').textContent = plural(characters, 'character');
      m('#acCamps').textContent = plural(campaigns, 'campaign');
    },
    setName(saved) { if (m('#acName').value === name) m('#acName').value = name = saved; },
  };
}
