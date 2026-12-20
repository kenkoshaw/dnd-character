// Read-only card for any character: picture, HP, movement and attacks.
// Opened by clicking a name in a token's tooltip; your own card links to
// the editable character panel.
import { ctx } from '../campaign.js';
import { esc } from './esc.js';
import { effective, tokenImage, hpText, attackText, ago } from '../ddb.js';
import { showCharacterPanel } from './characterPanel.js';

export function showCharacterCard(rail, charId) {
  const ch = ctx.characters?.[charId];
  if (!ch || !rail) return;
  const d = ch.ddb;
  const linked = Boolean(d?.hp);
  const eff = linked ? effective(d) : null;
  const rows = linked
    ? [['Health', hpText(eff)], ['Walk', `${eff.walk ?? ch.speed} ft`],
       eff.jumpLong === null ? null : ['Jump', `${eff.jumpLong} ft long · ${eff.jumpHigh} ft high`]]
    : [['Walk', `${ch.speed} ft`]];
  const attacks = Object.entries(d?.attacks || {})
    .filter(([key]) => !d.hiddenAttacks?.[key])
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([, a]) => `<li>${esc(attackText(a))}</li>`);
  const mine = ctx.role?.kind === 'char' && ctx.role.charId === charId;
  rail.showPopover(p => {
    p.innerHTML = `<div class="card-head"><img class="card-portrait" src="${esc(tokenImage(ch))}" alt=""><h3>${esc(ch.name)}</h3></div>
      <dl class="card-stats">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${attacks.length ? `<label>Attacks</label><ul class="card-attacks">${attacks.join('')}</ul>` : ''}
      ${linked ? `<div class="help">From D&D Beyond · synced ${esc(ago(d.syncedAt))}</div>` : ''}
      ${mine ? '<button id="cardEdit">Edit my character</button>' : ''}
      <button id="cardClose">Close</button>`;
    p.querySelector('#cardEdit')?.addEventListener('click', () => showCharacterPanel(rail, charId));
    p.querySelector('#cardClose').addEventListener('click', () => rail.closePopover());
  });
}
