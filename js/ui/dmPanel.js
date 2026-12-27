import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { askConfirm, askText } from './ask.js';
import { ddbEnabled, syncCharacter } from '../ddbSync.js';
import { deleteCampaign } from '../accountOps.js';
import { autoDeath } from '../monsterOps.js';
import { addInviteLink } from './inviteLink.js';

export function showDmPanel(rail) {
  rail.closeExclusive();
  rail.showPopover(async p => {
    p.innerHTML = `<h3>Rooms</h3><p class="help">Rooms are the tabs along the top.
      <b>＋</b> adds one; right-click a tab to lock or unlock it, rename it, set
      its grid or delete it. Drag tabs to reorder them.</p>
      <h3 style="margin-top:14px">Invite link</h3>
      <p class="help">Players sign in, open this link and bring one of their characters.</p>`;
    addInviteLink(p);

    // --- death at 0 health ---
    const death = document.createElement('div');
    death.innerHTML = `<h3 style="margin-top:14px">Battle</h3>
      <label class="check"><input id="autoDeath" type="checkbox" ${autoDeath() ? 'checked' : ''}> NPCs die at 0 health</label>
      <p class="help">When off, an NPC stays on the map at 0 health until you press Kill.</p>`;
    death.querySelector('input').onchange = e => {
      e.target.blur();
      store.write(`campaigns/${ctx.cid}/meta/autoDeath`, e.target.checked)
        .catch(err => { e.target.checked = autoDeath(); toast(err.message); });
    };
    p.appendChild(death);

    // --- roster ---
    const chars = (await store.readOnce(`campaigns/${ctx.cid}/characters`)) || {};
    const roster = document.createElement('div');
    roster.innerHTML = '<h3 style="margin-top:14px">Characters</h3>';
    for (const [id, rec] of Object.entries(chars)) {
      // Name and D&D Beyond data live on the character (merged into ctx).
      const ch = { name: 'Unknown character', ...rec, ...ctx.characters[id] };
      const row = document.createElement('div');
      row.innerHTML = `<span>${esc(ch.name)}${ch.hidden ? ' (hidden)' : ''}</span>
        ${ch.ddb?.id && ddbEnabled() ? '<button data-a="sync" title="Resync from D&D Beyond">↻</button>' : ''}
        <button data-a="hide">${ch.hidden ? 'unhide' : 'hide'}</button>
        <button data-a="del">Remove from campaign</button>`;
      row.querySelector('[data-a=sync]')?.addEventListener('click', async e => {
        e.target.disabled = true;
        const result = await syncCharacter(ctx.cid, id, ch.ddb.id);
        e.target.disabled = false;
        toast(result.ok ? (result.warning || `${ch.name} synced ✓`) : result.error);
      });
      row.querySelector('[data-a=hide]').onclick = async () => {
        ch.hidden = !ch.hidden;
        await store.patch(`campaigns/${ctx.cid}/characters/${id}`,
          ch.hidden ? { hidden: true } : { hidden: null });
        // refresh the row in place — no popover reopen needed
        row.querySelector('span').innerHTML = `${esc(ch.name)}${ch.hidden ? ' (hidden)' : ''}`;
        row.querySelector('[data-a=hide]').textContent = ch.hidden ? 'unhide' : 'hide';
      };
      // Removes the token; the character stays in its owner's account (a
      // character made before accounts has nowhere else, so it is deleted).
      row.querySelector('[data-a=del]').onclick = async () => {
        if (await askConfirm(ch.owner ? `Remove ${ch.name} from this campaign? The character stays with its player.`
          : `Remove ${ch.name}? Nobody has claimed this character, so it is deleted.`, { ok: 'Remove' })) {
          store.del(`campaigns/${ctx.cid}/characters/${id}`);
          row.remove();
        }
      };
      roster.appendChild(row);
    }
    p.appendChild(roster);

    // --- danger zone ---
    const danger = document.createElement('div');
    danger.innerHTML = `<h3 style="margin-top:14px;color:#e07070">Danger zone</h3>
      <button id="delCampaign" style="background:#7a2a2a;color:#fff">Delete campaign</button>`;
    danger.querySelector('#delCampaign').onclick = async () => {
      const meta = await store.readOnce(`campaigns/${ctx.cid}/meta`);
      if (await askText('This permanently deletes the campaign and everything in it.', { match: meta.name, ok: 'Delete campaign', danger: true })) {
        await deleteCampaign(ctx.cid); // also its entry in my lobby
        location.hash = '#/';
      }
    };
    p.appendChild(danger);
  }, { side: 'right', name: 'settings' });
}
