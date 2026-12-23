// The battle panel (right side, everyone): initiative entry while a battle is
// starting, then the turn order with the buttons for whoever's turn it is.
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { charKey, parseKey, initiativeOf, cleanInitiative, moveBudget, walkSpeed, INIT_MIN, INIT_MAX } from '../battle.js';
import * as ops from '../battleOps.js';

// onRender: called with every redraw (the top bar's battle button follows it).
export function createBattlePanel({ onRender } = {}) {
  const el = document.createElement('div');
  el.id = 'battle';
  el.hidden = true;
  document.querySelector('#side').prepend(el);
  let built = ''; // what the initiative form was last built for

  const isDm = () => ctx.role?.kind === 'dm';
  const myKey = () => (ctx.role?.kind === 'char' ? charKey(ctx.role.charId) : null);
  const roomName = id => ctx.rooms.find(r => r.id === id)?.name || 'the battle room';

  // Players are not told about a kind of monster they cannot see.
  const shownName = o => {
    const who = parseKey(o.key);
    return isDm() || who?.kind !== 'monster' || ops.monsterSeen(who.id) ? o.name : 'Hidden enemy';
  };

  function render() {
    onRender?.();
    const b = ctx.battle;
    if (!b || !ctx.role) { el.hidden = true; el.innerHTML = ''; built = ''; return; }
    el.hidden = false;
    if (b.phase === 'turns') renderTurns(b);
    else renderInitiative(b);
  }

  // ---- initiative ----
  // The DM (looking at the battle's room) types a number for anyone; a player
  // types their own. The form is rebuilt only when the line-up changes, so a
  // number being typed is never wiped by someone else's.
  function renderInitiative(b) {
    const dm = isDm();
    const here = ctx.viewMapId === b.mapId;
    const list = ops.fighters().filter(c => dm ? here : c.kind === 'char');
    const mine = list.find(c => c.key === myKey());
    const sig = `${dm}|${here}|${list.map(c => `${c.key}=${c.name}`).join('|')}`;
    if (sig !== built) {
      built = sig;
      el.innerHTML = `<h3>⚔ Battle: roll initiative</h3>
        ${dm && !here ? `<p class="help">Open <b>${esc(roomName(b.mapId))}</b> to set this battle up.</p>` : ''}
        <ul>${list.map(c => `<li data-key="${esc(c.key)}"><span>${esc(c.name)}</span>${dm || c === mine
          ? `<input type="number" min="${INIT_MIN}" max="${INIT_MAX}" inputmode="numeric" aria-label="Initiative for ${esc(c.name)}">`
          : '<b></b>'}</li>`).join('')}</ul>
        ${dm ? `<p class="help">Players type their own roll. You type the monsters', and can fill in anyone's.</p>
            <button class="primary" data-a="begin">Begin battle</button><button data-a="end">Cancel</button>`
          : `<p class="help">${mine ? 'Roll a d20, add your initiative bonus and type the total.'
            : 'Waiting for the Dungeon Master to begin.'}</p>`}`;
      for (const c of list) {
        const input = el.querySelector(`[data-key="${CSS.escape(c.key)}"] input`);
        if (input) input.oninput = () => ops.setInitiative(c, cleanInitiative(input.value)).catch(err => toast(err.message));
      }
    }
    for (const c of list) {
      const row = el.querySelector(`[data-key="${CSS.escape(c.key)}"]`);
      const value = initiativeOf(b, c);
      const input = row.querySelector('input');
      if (!input) row.querySelector('b').textContent = value ?? '…';
      else if (document.activeElement !== input) input.value = value ?? '';
    }
    const begin = el.querySelector('[data-a=begin]');
    if (begin) begin.disabled = !here || !list.length || list.some(c => initiativeOf(b, c) === null);
  }

  // ---- turns ----
  function renderTurns(b) {
    built = '';
    const dm = isDm();
    const t = b.turn || {};
    const order = b.order || [];
    const myTurn = t.key !== undefined && t.key === myKey();
    const current = parseKey(t.key);
    const ch = current?.kind === 'char' ? ctx.characters[current.id] : null;
    const budget = ch ? moveBudget(t, walkSpeed(ch)) : null;
    const kind = current?.kind === 'monster' ? ctx.monsterLib?.[current.id] : null; // the DM plays these
    el.innerHTML = `<h3>⚔ Battle · Round ${esc(String(t.round ?? 1))}</h3>
      <ol>${order.map((o, i) => `<li class="${i === t.i ? 'current' : ''}"><span>${esc(shownName(o))}</span><b>${esc(String(o.init))}</b></li>`).join('')}</ol>
      ${budget && (dm || myTurn) ? `<p class="battle-move">Moved <b>${budget.used}</b> of ${budget.total} ft${t.confirmed ? ' · confirmed' : ''}</p>` : ''}
      ${dm && kind ? `<p class="battle-move">Each may move <b>${moveBudget(t, walkSpeed(kind)).total}</b> ft</p>
          <button data-a="dash" ${t.dashed ? 'disabled' : ''}>Dash</button>` : ''}
      ${myTurn ? `<p class="help">${t.confirmed ? 'Move confirmed. Take your actions, then end your turn.'
          : 'Your turn. Move in as many steps as you like; Ctrl+Z takes one back.'}</p>
          <button data-a="dash" ${t.dashed || t.confirmed ? 'disabled' : ''}>Dash</button>
          <button data-a="confirm" ${t.confirmed ? 'disabled' : ''}>Confirm move</button>
          <button class="primary" data-a="endturn">End turn</button>`
        : dm ? '<button class="primary" data-a="endturn">Next turn</button><button data-a="end">End battle</button>'
        : `<p class="help">Waiting for ${esc(order[t.i] ? shownName(order[t.i]) : 'the next turn')}.</p>`}`;
  }

  el.addEventListener('click', e => {
    const action = e.target.closest('button[data-a]')?.dataset.a;
    if (!action) return;
    const run = {
      begin: ops.beginTurns,
      end: ops.askEndBattle,
      dash: ops.dash,
      confirm: ops.confirmMove,
      endturn: ops.endTurn,
    }[action];
    run().catch(err => toast(err.message));
  });

  return { render, dispose: () => el.remove() };
}
