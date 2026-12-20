import * as store from '../store.js';
import { ctx } from '../campaign.js';
import { charDataPath } from '../paths.js';
import { boardAttacks } from '../ddb.js';
import { EFFECTS } from '../fx/effects.js';
import { chosenEffect } from '../attack.js';
import { esc } from './esc.js';

// "Attack effects" block of the character panel: one select per attack
// (including the Unarmed Strike of a character not linked to D&D Beyond).
// The choice is saved at <character data>/attackFx/<attackKey>; with none
// saved, an attack plays defaultEffect(attack).
export function attackEffectsHtml(ch) {
  const rows = boardAttacks(ch).map(a => {
    const now = chosenEffect(ch.attackFx?.[a.key], a);
    return `<label>${esc(a.name)}</label><select data-fx="${esc(a.key)}">${
      EFFECTS.map(e => `<option value="${e.id}"${e.id === now ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</select>`;
  }).join('');
  return `<h3 class="ddb-head">Attack effects</h3>${rows}`;
}

export function bindAttackEffects(p, charId) {
  p.querySelectorAll('[data-fx]').forEach(select => select.addEventListener('change',
    () => store.patch(charDataPath(ctx.cid, charId), { [`attackFx/${select.dataset.fx}`]: select.value })));
}
