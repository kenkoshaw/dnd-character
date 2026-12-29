import * as store from '../store.js';
import { esc } from './esc.js';
import { ctx } from '../campaign.js';
import { tokenImage } from '../ddb.js';
import { roleChoices, joinOptions, unownedIds, directRole } from '../accounts.js';
import { createCampaignResolver, joinCampaign, claimCharacter } from '../accountOps.js';

// onRole({ kind: 'dm' }) or onRole({ kind: 'char', charId }), with joined: true when they joined just now
// The campaign's owner may be the Dungeon Master; everyone plays their own
// characters on this board. Without one, the Join part lists the user's
// characters (free ones can join) and, for campaigns made before accounts,
// "This is mine" on characters nobody has claimed yet.
// auto: skip the questions when there is only one answer (accounts.js
// directRole); mayJoin: that may also bring the user's one free character.
// note: a line at the top, such as why they are back here.
export function showRolePopup(root, cid, onRole, { auto = true, mayJoin = false, note = '' } = {}) {
  root.querySelector('.modal-backdrop')?.remove(); // never stack two popups
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal">${note ? `<p id="roleNote"><b>${esc(note)}</b></p>` : ''}<div id="roleBody"><p class="help">Loading…</p></div>
    <p class="err" id="roleErr"></p></div>`;
  root.appendChild(wrap);
  const err = wrap.querySelector('#roleErr');

  let mine = null; // all my characters, wherever they are
  let names = null; // campaign id → name, for my characters held by another campaign
  const resolve = createCampaignResolver();
  const unsubs = [
    store.subWhere('characters', 'owner', ctx.uid, v => { mine = v || {}; resolveAll(); }),
  ];
  ctx.unsubs?.push(...unsubs); // popup subs die with the campaign if never closed
  ctx.refreshRolePopup = render; // characters or meta changed (campaign.js)

  // Which of my characters another campaign still holds (dangling ones are
  // cleared by the resolver and count as free).
  async function resolveAll() {
    const away = Object.entries(mine).filter(([id, ch]) => ch.campaign && !ctx.board?.[id]);
    const found = await Promise.all(away.map(async ([id, ch]) => [ch.campaign, await resolve(id, ch)]));
    names = Object.fromEntries(found.filter(([, name]) => name !== null));
    render();
  }

  let shown = null;
  function render() {
    if (!wrap.isConnected || names === null || !ctx.board) return; // not all known yet
    const isOwner = ctx.meta?.owner === ctx.uid;
    const { roles, hidden } = roleChoices({ uid: ctx.uid, isOwner, characters: ctx.characters });
    const options = joinOptions(mine, cid, Object.keys(ctx.board), names);
    const unowned = unownedIds(ctx.characters).filter(id => !ctx.characters[id].hidden);
    // A character of mine on this board whose data is still on its way.
    if (Object.keys(ctx.board).some(id => ctx.board[id].owner === ctx.uid && mine[id] && !ctx.characters[id])) return;
    const direct = auto && directRole({ isOwner, roles, hidden, options, unowned, mayJoin, remembered: localStorage.getItem(`vtt_role_${cid}`) });
    if (direct?.enter) { choose(direct.enter); return; }
    if (direct?.join) { auto = false; join(direct.join); return; } // refused: the popup says why
    // Redraw only when something shown changed (tokens move many times a second).
    const state = JSON.stringify([isOwner, roles.map(r => r.charId), hidden.map(r => r.charId),
      options.map(o => [o.id, o.free, o.campaignName, o.ch.name]), unowned,
      unowned.map(id => ctx.characters[id].name), roles.map(r => r.ch?.name)]);
    if (state === shown) return;
    shown = state;

    const body = wrap.querySelector('#roleBody');
    body.innerHTML = '';
    if (roles.length || hidden.length) {
      body.appendChild(heading('Choose your role'));
      for (const r of roles) {
        body.appendChild(r.kind === 'dm'
          ? row('👑', 'Dungeon Master', () => choose({ kind: 'dm' }))
          : row(tokenImage(r.ch), charLabel(r.ch), () => choose({ kind: 'char', charId: r.charId })));
      }
      for (const r of hidden) body.appendChild(row(tokenImage(r.ch), charLabel(r.ch), null, 'Hidden by the Dungeon Master'));
    }

    body.appendChild(heading(roles.length ? 'Bring another character' : 'Join this campaign'));
    if (!options.length) body.appendChild(help('You have no other characters yet.'));
    for (const o of options) {
      body.appendChild(o.free
        ? row(tokenImage(o.ch), charLabel(o.ch), () => join(o.id))
        : row(tokenImage(o.ch), charLabel(o.ch), null, `In ${o.campaignName}: leave it first`));
    }
    const buttons = document.createElement('div');
    buttons.innerHTML = '<button id="rpCreate">Create a character</button> <button id="rpLobby">⌂ Lobby</button>';
    buttons.querySelector('#rpCreate').onclick = () => { location.hash = '#/'; };
    buttons.querySelector('#rpLobby').onclick = () => { location.hash = '#/'; };
    body.appendChild(buttons);

    if (unowned.length) {
      body.appendChild(heading('Characters from before accounts'));
      body.appendChild(help('Is one of these yours? Claim it with <b>This is mine</b> to keep it in your account.'));
      for (const id of unowned) {
        const ch = ctx.characters[id];
        const div = row(tokenImage(ch), charLabel(ch), null);
        div.className = 'role-row';
        const claim = document.createElement('button');
        claim.textContent = 'This is mine';
        claim.onclick = async () => {
          claim.disabled = true;
          try {
            await claimCharacter(cid, id);
            choose({ kind: 'char', charId: id });
          } catch (e) { err.textContent = e.message; claim.disabled = false; }
        };
        div.appendChild(claim);
        body.appendChild(div);
      }
    }
  }

  async function join(charId) {
    err.textContent = '';
    try {
      await joinCampaign(charId, cid);
      choose({ kind: 'char', charId, joined: true });
    } catch (e) {
      err.textContent = /permission/i.test(e.message)
        ? "Couldn't join: that character is in another campaign. Leave it there first."
        : e.message;
      render();
    }
  }

  const charLabel = ch => esc(ch.name) + (ch.speed ? ` · ${esc(ch.speed)} ft` : '');
  function heading(text) {
    const h = document.createElement('h2');
    h.textContent = text;
    h.style.marginTop = '12px';
    return h;
  }
  function help(html) {
    const p = document.createElement('p');
    p.className = 'help';
    p.innerHTML = html;
    return p;
  }

  // onClick null = a disabled row; why says why.
  function row(img, label, onClick, why = '') {
    const div = document.createElement('div');
    div.className = `role-row ${onClick ? 'free' : 'taken'}`;
    div.innerHTML = (img && /^(data:|https:)/.test(img) ? `<img src="${esc(img)}">` : `<span>${esc(img || '')}</span>`)
      + `<span>${label}${why ? `<small>${esc(why)}</small>` : ''}</span>`;
    if (onClick) div.onclick = onClick;
    return div;
  }

  function choose(role) {
    if (role.kind === 'char') localStorage.setItem(`vtt_role_${cid}`, role.charId);
    close();
    onRole(role);
  }

  function close() {
    unsubs.forEach(u => u());
    if (ctx.refreshRolePopup === render) ctx.refreshRolePopup = null;
    wrap.remove();
  }
}
