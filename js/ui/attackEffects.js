import * as store from '../store.js';
import { ctx } from '../campaign.js';
import { charDataPath } from '../paths.js';
import { boardActions, boardAttacks, SHOVE } from '../ddb.js';
import { cleanPush, MAX_PUSH_FT } from '../knockback.js';
import { EFFECT_GROUPS } from '../fx/catalogue.js';
import { effectIcon } from '../fx/icons.js';
import { playOnHover } from '../fx/iconPreview.js';
import { chosenEffect, characterLook } from '../attack.js';
import { AREA_SHAPES } from '../area.js';
import { esc } from './esc.js';

// Every effect, in its groups, as the <option>s of a <select>.
export const effectOptions = selected => EFFECT_GROUPS.map(g => `<optgroup label="${esc(g.label)}">${g.effects.map(e =>
  `<option value="${e.id}"${e.id === selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</optgroup>`).join('');

// What an attack can cover, as <option>s.
export const areaOptions = selected => `<option value="none">One target</option>${AREA_SHAPES.map(([id, label]) =>
  `<option value="${id}"${id === selected ? ' selected' : ''}>${esc(label)}</option>`).join('')}`;

// "Attack effects" block of the character panel: one select per attack
// (including the Unarmed Strike of a character not linked to D&D Beyond).
// The choice is saved at <character data>/attackFx/<attackKey>; with none
// saved, an attack plays defaultEffect(attack). Beside it, how far the attack
// pushes its target: from the sheet, or the player's own at attackPush/<key>.
export function attackEffectsHtml(ch) {
  const synced = new Map(boardActions({ ...ch, attackPush: null }).map(a => [a.key, a.push || 0]));
  const rows = boardActions(ch).map(a => {
    const now = chosenEffect(ch.attackFx?.[a.key], a);
    return `<label>${esc(a.name)}</label><div class="fx-row"><img src="${effectIcon(now, characterLook(ch, a.key).color)}" alt=""><select data-fx="${esc(a.key)}">${effectOptions(now)}</select>
      <input type="number" min="0" max="${MAX_PUSH_FT}" step="5" data-push="${esc(a.key)}" placeholder="${synced.get(a.key)}" value="${esc(ch.attackPush?.[a.key] ?? '')}" aria-label="${esc(a.name)} pushes, in feet"></div>`;
  }).join('');
  return `<h3 class="ddb-head">Attack effects and pushes</h3>
    <div class="help">Rest the mouse on a picture to see the effect. Its colour, size and speed are on the skill's own card, under Edit. Right: how many feet it pushes the target. Leave it empty to use your sheet.</div>${rows}
    ${deletedHtml(ch)}`;
}

// Skills deleted on the board that have no switch of their own in the D&D
// Beyond list below.
function deletedHtml(ch) {
  const gone = [...boardAttacks(ch), SHOVE].filter(a => ch.attackHidden?.[a.key]);
  return gone.length ? `<label>Deleted skills</label>${gone.map(a => `<button data-restore="${esc(a.key)}">Bring back ${esc(a.name)}</button>`).join('')}` : '';
}

// reopen: draws the panel again
export function bindAttackEffects(p, charId, reopen) {
  p.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', async () => {
    await store.patch(charDataPath(ctx.cid, charId), { [`attackHidden/${b.dataset.restore}`]: null });
    reopen();
  }));
  p.querySelectorAll('[data-fx]').forEach(select => {
    const img = select.parentElement.querySelector('img');
    const look = () => characterLook(ctx.characters[charId], select.dataset.fx);
    playOnHover(img, img, () => select.value, look);
    select.addEventListener('change', () => {
      img.src = effectIcon(select.value, look().color);
      store.patch(charDataPath(ctx.cid, charId), { [`attackFx/${select.dataset.fx}`]: select.value });
    });
  });
  p.querySelectorAll('[data-push]').forEach(input => input.addEventListener('change', () => {
    const value = input.value === '' ? null : cleanPush(input.value);
    input.value = value ?? '';
    store.patch(charDataPath(ctx.cid, charId), { [`attackPush/${input.dataset.push}`]: value });
  }));
}
