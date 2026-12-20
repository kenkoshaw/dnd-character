// Read-only card for any character: picture, HP, movement and actions.
// Opened by clicking a name in a token's tooltip; your own card links to
// the editable character panel.
import { ctx } from '../campaign.js';
import { esc } from './esc.js';
import { effective, tokenImage, hpText, attackText, boardAttacks, ago } from '../ddb.js';
import { showCharacterPanel } from './characterPanel.js';

const SECTIONS = [['A', 'Actions'], ['BA', 'Bonus Actions'], ['R', 'Reactions'], ['S', 'Other']];
const ALSO = 'Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an Object';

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
  const visible = new Map(boardAttacks(ch).map(a => [a.key, a]));
  // Characters synced before `ddb/actions` existed list their attacks only.
  const items = d?.actions
    ? Object.values(d.actions).sort((a, b) => a.order - b.order)
        .map(a => ({ name: a.name, act: a.act, attack: a.attack ? visible.get(a.attack) : null, hidden: a.attack && !visible.has(a.attack) }))
        .filter(a => !a.hidden)
    : [...visible.values()].map(a => ({ name: a.name, act: a.act, attack: a }));
  const mine = ctx.role?.kind === 'char' && ctx.role.charId === charId;
  const attackByKey = new Map();
  const line = a => {
    if (!a.attack) return `<li>${esc(a.name)}</li>`;
    attackByKey.set(a.attack.key, a.attack);
    const text = esc(attackText(a.attack, false)); // the section heading says the action type
    return `<li>${mine ? `<button class="card-attack" data-key="${esc(a.attack.key)}">${text}</button>` : text}</li>`;
  };
  const section = ([act, title]) => {
    const rows = items.filter(a => (SECTIONS.some(([k]) => k === a.act) ? a.act : 'S') === act);
    const also = act === 'A' ? `<div class="help">Also: ${ALSO}</div>` : '';
    return rows.length || also ? `<label>${title}</label>${rows.length ? `<ul class="card-attacks">${rows.map(line).join('')}</ul>` : ''}${also}` : '';
  };
  rail.showPopover(p => {
    p.innerHTML = `<div class="card-head"><img class="card-portrait" src="${esc(tokenImage(ch))}" alt=""><h3>${esc(ch.name)}</h3></div>
      <dl class="card-stats">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${SECTIONS.map(section).join('')}
      ${linked ? `<div class="help">From D&D Beyond · synced ${esc(ago(d.syncedAt))}</div>` : ''}
      ${mine ? '<button id="cardEdit">Edit my character</button>' : ''}
      <button id="cardClose">Close</button>`;
    p.querySelectorAll('.card-attack').forEach(b => b.addEventListener('click', () => {
      rail.closePopover();
      ctx.startAttack?.({ kind: 'char', id: charId }, attackByKey.get(b.dataset.key));
    }));
    p.querySelector('#cardEdit')?.addEventListener('click', () => showCharacterPanel(rail, charId));
    p.querySelector('#cardClose').addEventListener('click', () => rail.closePopover());
  });
}
