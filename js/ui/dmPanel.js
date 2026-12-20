import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { ddbEnabled, syncCharacter } from '../ddbSync.js';

export function showDmPanel(rail) {
  rail.closeExclusive();
  rail.showPopover(async p => {
    p.innerHTML = `<h3>Rooms</h3><p class="help">Rooms are the tabs along the top.
      <b>＋</b> adds one; right-click a tab to lock or unlock it, rename it, set
      its grid or delete it. Drag tabs to reorder them.</p>`;

    // --- roster ---
    const chars = (await store.readOnce(`campaigns/${ctx.cid}/characters`)) || {};
    const roster = document.createElement('div');
    roster.innerHTML = '<h3 style="margin-top:14px">Characters</h3>';
    for (const [id, ch] of Object.entries(chars)) {
      const row = document.createElement('div');
      row.innerHTML = `<span>${esc(ch.name)}${ch.hidden ? ' (hidden)' : ''}</span>
        ${ch.ddb?.id && ddbEnabled() ? '<button data-a="sync" title="Resync from D&D Beyond">↻</button>' : ''}
        <button data-a="hide">${ch.hidden ? 'unhide' : 'hide'}</button>
        <button data-a="del">delete</button>`;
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
      row.querySelector('[data-a=del]').onclick = () => {
        if (confirm(`Permanently delete ${ch.name}?`))
          store.del(`campaigns/${ctx.cid}/characters/${id}`);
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
      const typed = prompt(`This permanently deletes ALL campaign data from Firebase.\nType the campaign name to confirm: ${meta.name}`);
      if (typed === meta.name) {
        await store.del(`campaigns/${ctx.cid}`);
        location.hash = '';
      }
    };
    p.appendChild(danger);
  });
}
