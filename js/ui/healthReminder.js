// A card on the right for a player after a battle: the health to set on their
// D&D Beyond sheet. It stays, also after a reload, until they press Done or a
// Resync shows that the sheet has it.
import * as store from '../store.js';
import { ctx } from '../campaign.js';
import { esc } from './esc.js';
import { nextNote, reminder } from '../healthReminder.js';

export function createHealthReminder(charId) {
  const key = `vtt_health_${ctx.cid}_${charId}`;
  const el = document.createElement('div');
  el.id = 'healthReminder';
  el.setAttribute('role', 'status');
  el.hidden = true;
  document.querySelector('#side').prepend(el);

  let battle; // undefined until loaded
  let shown = '';
  let note = null;
  try { note = JSON.parse(localStorage.getItem(key)); } catch { /* unreadable: start afresh */ }

  function keep(next) {
    if (JSON.stringify(next) === JSON.stringify(note)) return;
    note = next;
    if (note) localStorage.setItem(key, JSON.stringify(note));
    else localStorage.removeItem(key);
  }

  // Call it when the character changed.
  function refresh() {
    const ch = ctx.characters[charId];
    if (battle === undefined || !ch) return;
    keep(nextNote(note, battle, charId, ch));
    const r = reminder(note, battle, ch);
    el.hidden = !r;
    const html = r ? `<h3>⚔ The battle is over</h3>
      <p>On D&D Beyond, set ${esc(ch.name)}’s health to</p>
      <p class="health-to-set"><b>${esc(String(r.cur))}</b> of ${esc(String(r.max))}${r.temp === null ? '' : `, temporary <b>${esc(String(r.temp))}</b>`}</p>
      <p class="help">${r.undone === null ? 'If the sheet has another number, the next Resync brings that one back.'
        : `Resync brought back ${esc(String(r.undone))}. Set the number above on the sheet, then press Resync again.`}</p>
      <a class="button" href="https://www.dndbeyond.com/characters/${esc(encodeURIComponent(ch.ddb.id))}" target="_blank" rel="noopener">Open the sheet</a>
      <button class="primary">Done</button>` : '';
    if (shown === html) return; // a click must not land on a card being redrawn
    shown = html;
    el.innerHTML = html;
  }

  el.addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    const { set, ...rest } = note || {};
    keep(rest.battle ? rest : null);
    refresh();
  });

  const unsub = store.sub(`campaigns/${ctx.cid}/battle`, b => { battle = b; refresh(); });
  ctx.unsubs.push(unsub);
  return { refresh, dispose: () => { unsub(); el.remove(); } };
}
