// The lingering spells panel: the ones in this room, and putting a new one on
// the map. The DM may change all of them, a player their own.
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { PRESETS, OWN, SHAPES, LOOKS, NAME_MAX, SIZE_MAX, cleanChoice } from '../spells.js';
import { roomSpells, mayChangeSpell, addSpell, moveSpell, setSpellRounds, endSpell } from '../spellOps.js';
import { MAX_ROUNDS, leftText } from '../conditions.js';
import { holdSpell } from '../tools/spellTool.js';

const attempt = promise => promise.catch(e => toast(e.message));
const iconOf = s => PRESETS.find(p => p.name === s.name)?.icon || PRESETS.find(p => p.look === s.look)?.icon || OWN.icon;
const sizeText = s => (s.shape === 'wall' ? 'wall' : `${s.size} ft ${s.shape === 'circle' ? 'radius' : 'square'}`);
const roundsHtml = left => `<option value="">Until you end it</option>${[...new Set([...Array(MAX_ROUNDS).keys()].map(n => n + 1).concat(left ?? []))].map(n =>
  `<option value="${n}"${n === left ? ' selected' : ''}>${n} round${n === 1 ? '' : 's'}${n === MAX_ROUNDS ? ' (1 minute)' : ''}</option>`).join('')}`;

export function createSpellPanel(rail) {
  let list = null;   // the list's element, while the panel is open
  let picked = null; // the preset whose settings are open
  let letGo = null;  // puts away the spell on the pointer

  function open() {
    if (!ctx.viewMapId) { toast('Open a room first.'); return; }
    if (rail.getTool()) rail.setTool(null); // the clicks are for the spell
    rail.showPopover(p => {
      p.innerHTML = `<h3>Lingering spells</h3><ul class="cond-list" id="spHere"></ul>
        <p class="help">Pick a spell, then click the map. It stays there, for everyone to see, until it ends. The board only shows it: saves and damage are up to the table.</p>
        <div class="cond-grid">${[...PRESETS, OWN].map((s, i) => `<button data-i="${i}"><span>${s.icon}</span>${esc(s.own ? 'Make your own' : s.name)}</button>`).join('')}</div>
        <div id="spForm"></div>`;
      list = p.querySelector('#spHere');
      list.addEventListener('focusout', () => setTimeout(refresh));
      picked = null;
      p.querySelectorAll('[data-i]').forEach(b => {
        b.onclick = () => {
          picked = [...PRESETS, OWN][b.dataset.i];
          p.querySelectorAll('[data-i]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
          drawForm(p.querySelector('#spForm'));
        };
      });
      refresh();
    }, { side: 'right', name: 'spells', onClose: () => { letGo?.(); list = null; } });
  }

  function drawForm(form) {
    const options = (from, id) => from.map(o => `<option value="${o.id}"${o.id === id ? ' selected' : ''}>${o.label}</option>`).join('');
    form.innerHTML = `${picked.own ? `<label for="spName">Name (everyone sees it)</label><input id="spName" maxlength="${NAME_MAX}" autocomplete="off" value="${esc(picked.name)}">
        <label for="spShape">Shape</label><select id="spShape">${options(SHAPES, picked.shape)}</select>
        <label for="spLook">Look</label><select id="spLook">${options(LOOKS, picked.look)}</select>` : ''}
      <label for="spSize"></label><input id="spSize" type="number" min="5" max="${SIZE_MAX}" step="5" value="${picked.size}">
      <label for="spRounds">Lasts</label><select id="spRounds">${roundsHtml(picked.rounds)}</select>
      <button class="primary" id="spPlace">Place ${picked.own ? 'it' : esc(picked.name)}</button>`;
    const $ = sel => form.querySelector(sel);
    const words = () => { $('[for=spSize]').textContent = `${SHAPES.find(s => s.id === ($('#spShape')?.value || picked.shape)).size} (ft)`; };
    const hold = () => {
      const spell = cleanChoice({ ...picked, size: $('#spSize').value, name: $('#spName')?.value ?? picked.name, shape: $('#spShape')?.value ?? picked.shape, look: $('#spLook')?.value ?? picked.look });
      if (!spell) { letGo?.(); toast('Type a size of 5 ft or more.'); return; }
      // How long it lasts is read as it is put down: it may be changed meanwhile.
      take(spell, at => attempt(addSpell({ ...spell, ...at }, Number($('#spRounds').value) || null)));
    };
    words();
    form.scrollIntoView({ block: 'nearest' }); // it may be below a long list
    $('#spPlace').onclick = hold;
    for (const id of ['#spSize', '#spShape', '#spLook', '#spName']) if ($(id)) $(id).onchange = () => { words(); hold(); };
    if (!picked.own) hold(); // your own needs a name first
  }

  function take(spell, onPlace) {
    letGo?.();
    const end = holdSpell(rail, spell, onPlace, () => { if (letGo === end) letGo = null; });
    letGo = end;
  }

  let room = null;
  function refresh() {
    if (room !== ctx.viewMapId) { room = ctx.viewMapId; letGo?.(); } // the one on the pointer was for the other room
    if (!list?.isConnected || (list.contains(document.activeElement) && document.activeElement.tagName === 'SELECT')) return; // someone is choosing in it
    list.innerHTML = roomSpells().map(s => {
      const mine = mayChangeSpell(s), caster = ctx.characters[s.charId]?.name;
      return `<li data-id="${esc(s.id)}"><span class="spell-icon">${iconOf(s)}</span>
        <div><b>${esc(s.name)}</b><small>${esc([sizeText(s), caster].filter(Boolean).join(' · '))}</small>
        ${mine || s.left === null ? '' : `<em>${leftText(s.left)}</em>`}</div>
        ${mine ? `<span><button data-do="move">Move</button> <button data-do="end">End</button></span>
          <select aria-label="How long ${esc(s.name)} lasts">${roundsHtml(s.left)}</select>` : ''}</li>`;
    }).join('');
    list.querySelectorAll('li').forEach(li => {
      const it = () => roomSpells().find(s => s.id === li.dataset.id);
      li.onclick = e => {
        const act = e.target.dataset.do, s = act && it();
        if (!s) return;
        if (act === 'end') attempt(endSpell(s));
        else take(s, at => { if (it()) attempt(moveSpell(s, at)); else toast(`${s.name} has ended.`); });
      };
      if (li.querySelector('select')) li.querySelector('select').onchange = e => {
        e.target.blur();
        const s = it();
        if (s) attempt(setSpellRounds(s, Number(e.target.value) || null));
      };
    });
  }

  return { refresh, toggle: () => rail.togglePopover('spells', open) };
}
