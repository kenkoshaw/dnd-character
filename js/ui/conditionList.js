// The Conditions part of a token's board: what it has, how long each lasts,
// and the pictures to add one. Everyone can read it; the DM changes anyone's, a
// player their own character's. Kept apart from the board's own redraw, so it
// follows the battle while someone is typing there.
import { toast } from '../campaign.js';
import { CONDITIONS, MAX_ROUNDS, leftText } from '../conditions.js';
import { conditionsOf, mayChange, setCondition, removeCondition } from '../conditionOps.js';
import { conditionIcon } from '../conditionArt.js';
import { esc } from './esc.js';

export function createConditionList(who) {
  const el = document.createElement('div');
  el.className = 'conditions';
  let adding = false, drawn = '';

  function refresh() {
    if (el.contains(document.activeElement) && document.activeElement.matches('select')) return; // its list may be open
    const active = conditionsOf(who), mine = mayChange(who);
    const html = !mine && !active.length ? '' : `<label>Conditions</label>
      ${mine ? `<button data-c="add" aria-expanded="${adding}">${adding ? 'Done' : '＋ Add a condition'}</button>
        ${adding ? `<div class="cond-grid">${CONDITIONS.map(c => `<button data-pick="${c.key}" aria-pressed="${active.some(a => a.key === c.key)}" title="${esc(c.note)}">${conditionIcon(c)}<span>${c.label}</span></button>`).join('')}</div>` : ''}` : ''}
      ${active.length ? `<ul class="cond-list">${active.map(c => row(c, mine)).join('')}</ul>` : ''}`; // below the pictures, which must not move under the mouse
    if (html !== drawn) el.innerHTML = drawn = html;
  }

  const row = (c, mine) => `<li data-key="${c.key}">${conditionIcon(c)}
    <div><b>${c.label}</b><small>${esc(c.note)}</small>
    ${mine ? `<select aria-label="How long ${c.label.toLowerCase()} lasts"><option value="">Until removed</option>${lengths(c.left).map(n =>
      `<option value="${n}"${n === c.left ? ' selected' : ''}>${n} round${n === 1 ? '' : 's'}${n === MAX_ROUNDS ? ' (1 minute)' : ''}</option>`).join('')}</select>`
      : c.left === null ? '' : `<em>${leftText(c.left)}</em>`}</div>
    ${mine ? `<button data-c="remove" title="Remove" aria-label="Remove ${c.label.toLowerCase()}">✕</button>` : ''}</li>`;
  const lengths = left => [...new Set([...Array(MAX_ROUNDS).keys()].map(n => n + 1).concat(left ?? []))];

  const attempt = promise => promise.catch(err => toast(err.message));
  el.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.c === 'add') { adding = !adding; refresh(); }
    if (button.dataset.c === 'remove') attempt(removeCondition(who, button.closest('li').dataset.key));
    const key = button.dataset.pick;
    if (key) attempt(conditionsOf(who).some(c => c.key === key) ? removeCondition(who, key) : setCondition(who, key));
  });
  el.addEventListener('change', e => {
    e.stopPropagation();
    e.target.blur();
    attempt(setCondition(who, e.target.closest('li').dataset.key, Number(e.target.value) || null));
  });
  el.addEventListener('focusout', () => setTimeout(() => { if (el.isConnected) refresh(); }));

  return { el, refresh };
}
