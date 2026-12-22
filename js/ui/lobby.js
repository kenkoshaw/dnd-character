// The lobby (#/): my characters, my campaigns, joining one, signing out.
// Returns a function that tears down its subscriptions.
import * as store from '../store.js';
import { esc } from './esc.js';
import { cropCircle } from './cropper.js';
import { charDataPath } from '../paths.js';
import { tokenImage, parseCharacterId, ago } from '../ddb.js';
import { ddbEnabled, syncCharacter, unlink } from '../ddbSync.js';
import { parseInvite, placeholderImage } from '../accounts.js';
import { showAccountDialog } from './accountDialog.js';
import {
  createCampaignResolver, createCharacter, leaveCampaign, deleteCharacter, createCampaign, deleteCampaign,
} from '../accountOps.js';

export function showLobby(root, user) {
  document.title = 'D&D Campaign Map';
  const wrap = document.createElement('div');
  wrap.className = 'lobby';
  wrap.innerHTML = `
    <header class="lobby-head">
      <h1>D&amp;D Campaign Map</h1>
      <span>Signed in as <b id="lbName">${esc(user.name || user.email)}</b></span>
      <button id="lbAccount">Account</button>
      <button id="lbSignOut">Sign out</button>
    </header>
    <section>
      <h2>My characters</h2>
      <div id="lbChars" class="lobby-list"><p class="help">Loading…</p></div>
      <details id="lbNew"><summary>New character</summary>
        <label for="ncName">Name</label><input id="ncName" maxlength="40">
        ${ddbEnabled() ? `<label for="ncDdb">D&amp;D Beyond link (optional)</label>
          <input id="ncDdb" placeholder="dndbeyond.com/characters/…">
          <p class="help">A linked character takes its name, portrait, walk speed and HP from
          D&amp;D Beyond. The character must be <b>Public</b> there.</p>` : ''}
        <label for="ncImg">Picture (optional)</label><input id="ncImg" type="file" accept="image/*">
        <label for="ncSpeed">Walk speed (ft)</label><input id="ncSpeed" type="number" min="0" step="5" placeholder="30">
        <button class="primary" id="ncCreate">Create character</button>
        <p class="err" id="ncErr"></p>
      </details>
    </section>
    <section>
      <h2>My campaigns (Dungeon Master)</h2>
      <div id="lbCamps" class="lobby-list"></div>
      <form id="lbCampForm" class="lobby-form">
        <input id="lbCampName" placeholder="Campaign name" maxlength="60" required>
        <button>Create campaign</button>
      </form>
      <p class="err" id="lbCampErr"></p>
    </section>
    <section>
      <h2>Join a campaign</h2>
      <form id="lbJoinForm" class="lobby-form">
        <input id="lbJoin" placeholder="Paste an invite link or code" required>
        <button>Join</button>
      </form>
      <p class="err" id="lbJoinErr"></p>
    </section>`;
  root.appendChild(wrap);
  const q = sel => wrap.querySelector(sel);

  let chars = {};
  let campaigns = {};
  const resolve = createCampaignResolver();
  const unsubs = [
    store.sub(`users/${user.uid}`, profile => {
      if (profile?.name) q('#lbName').textContent = profile.name;
      campaigns = profile?.campaigns || {};
      renderCampaigns();
    }),
    store.subWhere('characters', 'owner', user.uid, v => { chars = v || {}; renderCharacters(); }),
  ];

  q('#lbSignOut').onclick = () => store.signOut();
  q('#lbAccount').onclick = () => showAccountDialog(wrap, {
    name: q('#lbName').textContent,
    characterCount: Object.keys(chars).length,
    campaignCount: Object.keys(campaigns).length,
    onDeleted: () => note('Your account and everything in it were deleted.'),
  });

  // ---- my characters ----
  function renderCharacters() {
    const list = q('#lbChars');
    const entries = Object.entries(chars).sort(([, a], [, b]) => String(a.name).localeCompare(String(b.name)));
    if (!entries.length) {
      list.innerHTML = '<p class="help">No characters yet. Make one with <b>New character</b>.</p>';
      return;
    }
    list.innerHTML = entries.map(([id, ch]) => `<div class="lobby-item" data-id="${esc(id)}">
        <img src="${esc(tokenImage(ch) || placeholderImage(ch.name))}" alt="">
        <div class="lobby-main"><b>${esc(ch.name)}</b><span class="lobby-where">${ch.campaign ? 'Checking…' : 'Free'}</span></div>
        <span class="lobby-actions">
          <button data-a="open" hidden>Open</button><button data-a="leave" hidden>Leave</button>
          <button data-a="edit">Edit</button><button data-a="delete">Delete</button>
        </span>
      </div>`).join('');
    for (const [id, ch] of entries) {
      resolve(id, ch).then(name => {
        const row = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
        if (!row || chars[id]?.campaign !== ch.campaign) return; // re-rendered since
        row.querySelector('.lobby-where').textContent = name ? `In ${name}` : 'Free';
        row.querySelector('[data-a=open]').hidden = !name;
        row.querySelector('[data-a=leave]').hidden = !name;
        row.dataset.campaignName = name || '';
      });
    }
  }

  q('#lbChars').addEventListener('click', async e => {
    const button = e.target.closest('button[data-a]');
    if (!button) return;
    const row = button.closest('[data-id]');
    const id = row.dataset.id;
    const ch = chars[id];
    if (!ch) return;
    const action = button.dataset.a;
    try {
      if (action === 'open') location.hash = `#/c/${ch.campaign}`;
      if (action === 'edit') editCharacter(id);
      if (action === 'leave' && confirm(`Take ${ch.name} out of ${row.dataset.campaignName}? Its place on that map is forgotten.`)) {
        button.disabled = true;
        await leaveCampaign(id, ch.campaign);
      }
      if (action === 'delete' && confirm(`Delete ${ch.name} for good? This can't be undone.`)) {
        button.disabled = true;
        await deleteCharacter(id, ch.campaign);
      }
    } catch (err) {
      button.disabled = false;
      note(err.message);
    }
  });

  q('#ncCreate').onclick = async () => {
    const err = q('#ncErr');
    const btn = q('#ncCreate');
    err.textContent = '';
    const name = q('#ncName').value.trim();
    const link = q('#ncDdb')?.value.trim() || '';
    const file = q('#ncImg').files[0];
    const speedRaw = Number(q('#ncSpeed').value);
    const speed = Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : 30; // blank → 5e default
    if (!name && !link) { err.textContent = 'Give the character a name, or a D&D Beyond link.'; return; }
    if (link && !parseCharacterId(link)) { err.textContent = "That doesn't look like a D&D Beyond character link."; return; }
    btn.disabled = true;
    try {
      const own = file ? await cropCircle(file) : null;
      if (file && !own) return; // crop cancelled
      const id = await createCharacter({
        name: name || 'New character', speed,
        imageB64: own || placeholderImage(name), imageChoice: own ? 'own' : null,
      });
      if (link) {
        const result = await syncCharacter(null, id, link);
        if (!result.ok) { await deleteCharacter(id, null); err.textContent = result.error; return; }
        if (!name) { // name (and placeholder letter) from D&D Beyond
          const ddbName = await store.readOnce(`characters/${id}/ddb/name`);
          if (ddbName) await store.patch(`characters/${id}`, own ? { name: ddbName } : { name: ddbName, imageB64: placeholderImage(ddbName) });
        }
        if (result.warning) note(result.warning);
      }
      for (const sel of ['#ncName', '#ncDdb', '#ncImg', '#ncSpeed']) if (q(sel)) q(sel).value = '';
      q('#lbNew').open = false;
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
    }
  };

  // Edit outside a campaign: name, walk speed, picture, D&D Beyond link.
  // (Overrides and attack choices stay in the 🧝 panel on the board.)
  function editCharacter(id) {
    wrap.querySelector('.modal-backdrop')?.remove();
    const ch = chars[id];
    if (!ch) return;
    const linked = ddbEnabled() && Boolean(ch.ddb?.id);
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `<div class="modal">
      <h2>Edit ${esc(ch.name)}</h2>
      <label for="edName">Name</label><input id="edName" maxlength="40" value="${esc(ch.name)}">
      ${linked ? '' : `<label for="edSpeed">Walk speed (ft)</label>
        <input id="edSpeed" type="number" min="0" step="5" value="${esc(String(ch.speed ?? 30))}">`}
      <label for="edImg">Replace picture</label><input id="edImg" type="file" accept="image/*">
      ${ch.ddb?.avatar && ch.imageChoice === 'own' ? '<button id="edDdbPic">Use D&amp;D Beyond picture</button>' : ''}
      ${!ddbEnabled() ? '' : linked
        ? `<label>D&amp;D Beyond</label>
           <p class="help">Linked to <b>${esc(ch.ddb.name || '')}</b> · synced ${esc(ago(ch.ddb.syncedAt))}</p>
           <button id="edResync">Resync</button><button id="edUnlink">Unlink</button>`
        : `<label for="edDdb">D&amp;D Beyond link</label>
           <input id="edDdb" placeholder="dndbeyond.com/characters/…"><button id="edLink">Link</button>`}
      <p class="err" id="edErr"></p>
      <button class="primary" id="edSave">Save</button> <button id="edClose">Close</button>
    </div>`;
    wrap.appendChild(modal);
    const m = sel => modal.querySelector(sel);
    const close = () => modal.remove();
    const fail = text => { m('#edErr').textContent = text; };
    const path = charDataPath(null, id);
    m('#edClose').onclick = close;
    m('#edSave').onclick = async () => {
      const updates = { name: m('#edName').value.trim() || ch.name };
      if (!linked) updates.speed = Math.max(0, Number(m('#edSpeed').value) || ch.speed || 30);
      try {
        const file = m('#edImg').files[0];
        if (file) {
          const b64 = await cropCircle(file);
          if (!b64) return; // crop cancelled: keep editing
          updates.imageB64 = b64;
          updates.imageChoice = 'own';
        }
        await store.patch(path, updates);
        close();
      } catch (ex) { fail(ex.message); }
    };
    m('#edDdbPic')?.addEventListener('click', async () => {
      await store.patch(path, { imageChoice: null });
      editCharacter(id);
    });
    const runSync = async (button, linkOrId) => {
      button.disabled = true;
      const result = await syncCharacter(null, id, linkOrId);
      if (!result.ok) { fail(result.error); button.disabled = false; return; }
      note(result.warning || 'Synced ✓');
      editCharacter(id); // chars already holds the local write
    };
    m('#edLink')?.addEventListener('click', e => runSync(e.target, m('#edDdb').value));
    m('#edResync')?.addEventListener('click', e => runSync(e.target, ch.ddb.id));
    m('#edUnlink')?.addEventListener('click', async () => {
      if (!confirm('Unlink from D&D Beyond? The health ring and synced numbers go away.')) return;
      await unlink(null, id);
      editCharacter(id);
    });
  }

  // ---- my campaigns ----
  function renderCampaigns() {
    const list = q('#lbCamps');
    const entries = Object.entries(campaigns).sort(([, a], [, b]) => String(a?.name).localeCompare(String(b?.name)));
    list.innerHTML = entries.length
      ? entries.map(([cid, c]) => `<div class="lobby-item" data-cid="${esc(cid)}">
          <div class="lobby-main"><b>${esc(c?.name || 'Campaign')}</b></div>
          <span class="lobby-actions"><button data-a="open">Open</button><button data-a="delete">Delete</button></span>
        </div>`).join('')
      : '<p class="help">None yet. Create one to be its Dungeon Master.</p>';
  }

  q('#lbCamps').addEventListener('click', async e => {
    const button = e.target.closest('button[data-a]');
    if (!button) return;
    const cid = button.closest('[data-cid]').dataset.cid;
    const name = campaigns[cid]?.name || '';
    if (button.dataset.a === 'open') { location.hash = `#/c/${cid}`; return; }
    const typed = prompt(`This permanently deletes the campaign and everything in it.\nType the campaign name to confirm: ${name}`);
    if (typed !== name) return;
    button.disabled = true;
    const mine = Object.keys(chars).filter(id => chars[id].campaign === cid);
    try { await deleteCampaign(cid, mine); } catch (err) { button.disabled = false; note(err.message); }
  });

  q('#lbCampForm').onsubmit = async e => {
    e.preventDefault();
    const name = q('#lbCampName').value.trim();
    if (!name) return;
    try {
      // Opening it as its owner with setup not done runs the setup wizard.
      location.hash = `#/c/${await createCampaign(name)}`;
    } catch (err) { q('#lbCampErr').textContent = err.message; }
  };

  // ---- join ----
  q('#lbJoinForm').onsubmit = e => {
    e.preventDefault();
    const cid = parseInvite(q('#lbJoin').value);
    if (!cid) { q('#lbJoinErr').textContent = "That isn't an invite link or code. Ask your Dungeon Master for the link."; return; }
    location.hash = `#/c/${cid}`; // the campaign then offers your characters
  };

  return () => unsubs.forEach(u => u());
}

function note(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
