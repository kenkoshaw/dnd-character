// The board that opens on the right when a token is clicked: a character's
// picture, health and actions, or a monster's. Each skill is a card with the
// picture of its effect (skillPopup.js: hover, aim, edit, delete). Players see a
// monster's numbers as *** unless the DM shows its health. It stays up to date
// while open.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { effective, tokenImage, hpText, attackText, boardActions, SHOVE, ago } from '../ddb.js';
import { monsterAttackList, chosenEffect, characterLook, lookWrites, skillEdit, cleanMonsterAttack } from '../attack.js';
import { ringColor } from '../hpRing.js';
import { effectIcon } from '../fx/icons.js';
import { charDataPath } from '../paths.js';
import { setAttackHidden } from '../ddbSync.js';
import { actionKeys, actionKeyWrites } from '../actionKeys.js';
import { createSkillPopup } from './skillPopup.js';
import { cellOf, cellKey } from '../geometry.js';
import { typedAmount } from '../hp.js';
import { changeMonsterHp, killMonster } from '../monsterOps.js';
import { walkSpeed } from '../battle.js';
import { showCharacterPanel } from './characterPanel.js';
import { createConditionList } from './conditionList.js';
import { removeCharacter } from './removeCharacter.js';

const SECTIONS = [['A', 'Actions'], ['BA', 'Bonus Actions'], ['R', 'Reactions'], ['S', 'Other']];
const ALSO = 'Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an Object';
const MASK = '***';
const CONDITIONS_HERE = '<div data-conditions></div>'; // conditionList.js goes here
const SIZES = [[0.5, '¼ square'], [1, '1×1'], [2, '2×2']];

const boardName = who => `board:${who.kind}:${who.id}`;
const isDm = () => ctx.role?.kind === 'dm';
const isMine = who => ctx.role?.kind === 'char' && who.kind === 'char' && ctx.role.charId === who.id;

// who: {kind: 'char' | 'monster', id}. The same one again closes it.
// openMonsters(libRef): the 👾 panel at that monster's attacks.
export function toggleBoard(rail, who, openMonsters) {
  if (rail !== ctx.rail || !find(who)) return;
  rail.togglePopover(boardName(who), () => open(rail, who, openMonsters));
}

// The token's record while this browser may see it, else null.
function find(who) {
  if (who.kind === 'char') {
    const ch = ctx.characters?.[who.id];
    return ch && !ch.hidden ? ch : null;
  }
  const m = ctx.monsterData?.[who.id];
  if (!m || !ctx.monsterLib?.[m.libRef] || !ctx.grid) return null;
  const c = cellOf(m.x, m.y, ctx.grid);
  return isDm() || ctx.revealed.has(cellKey(c.col, c.row)) ? m : null;
}

function open(rail, who, openMonsters) {
  let popup;
  // An NPC's size being tried out: only this screen shows it, until Save.
  let size = null; // {picked, saved: the size it had then}
  const trySize = picked => {
    size = picked && { picked, saved: find(who)?.size };
    ctx.layers?.tokens?.preview('monster', who.id, picked && { size: picked });
  };
  rail.showPopover(p => {
    const el = document.createElement('div');
    el.className = 'board';
    p.appendChild(el);
    let drawn = '';
    popup = createSkillPopup(skillHost(el, who));
    const conditions = createConditionList(who);
    const refresh = () => {
      const data = find(who);
      if (!data) { rail.closePopover('right'); return; }
      if (size && data.size !== size.saved) trySize(null); // saved, here or in the token's menu
      conditions.refresh();
      const field = document.activeElement;
      // Not under someone's fingers, nor over something typed and not used yet.
      if ((el.contains(field) && field.matches('input, select'))
        || [...el.querySelectorAll('input:not([type=checkbox])')].some(i => i.value !== i.defaultValue)) return;
      const html = who.kind === 'char' ? characterHtml(who, data) : monsterHtml(size ? { ...data, size: size.picked } : data, who);
      if (html === drawn) return;
      const wasOpen = el.querySelector('details')?.open;
      el.innerHTML = drawn = html;
      el.querySelector('[data-conditions]').replaceWith(conditions.el);
      if (wasOpen) el.querySelector('details').open = true;
      bind(rail, el, who, openMonsters, trySize);
      popup.refresh();
    };
    el.addEventListener('focusout', () => setTimeout(() => { if (el.isConnected) refresh(); }));
    refresh();
    ctx.tokenBoard = { refresh, who };
    ctx.layers.tokens.select(who);
  }, {
    side: 'right', name: boardName(who),
    onClose: () => { trySize(null); popup?.dispose(); ctx.tokenBoard = null; ctx.layers?.tokens?.select(null); },
  });
}

const head = (image, name) => `<div class="card-head"><img class="card-portrait" src="${esc(image)}" alt=""><h3>${esc(name)}</h3></div>`;
const stats = rows => `<dl class="card-stats">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
// color: a character's bar has its ring's; without one it is an NPC's red.
const hpBar = (cur, max, color = null) => `<div class="hpbar"><div style="width:${Math.max(0, Math.min(100, cur / max * 100)) || 0}%${color ? `;background:${esc(color)}` : ''}"></div></div>`;
// keys: Map skill → its key, or null on a board that isn't theirs to use.
const cards = (skills, keys) => `<div class="skills">${skills.map(s => {
  const key = keys?.get(s.key)?.toUpperCase();
  return `<button class="skill" data-key="${esc(s.key)}" aria-label="${esc(attackText(s, false))}"${key ? ` aria-keyshortcuts="${esc(key)}"` : ''}><img src="${effectIcon(s.effect, s.color)}" alt=""><span>${esc(s.name)}</span>${key ? `<kbd>${esc(key)}</kbd>` : ''}</button>`;
}).join('')}</div>`;
const KEYS_HELP = '<div class="help keys-help">Tap a key to fire towards the mouse, or hold it to aim first.</div>';

// ---- characters ----

// Everything the character can do, as [{name, act, attack: skill | null}]. act: a section's.
function characterItems(ch) {
  const d = ch.ddb;
  const aimable = new Map(characterSkills(ch).map(a => [a.key, a]));
  // Characters synced before `ddb/actions` existed list their attacks only.
  const items = d?.actions
    ? Object.values(d.actions).sort((a, b) => a.order - b.order)
        .filter(a => !a.attack || aimable.has(a.attack)) // hidden attacks
        .map(a => ({ name: a.name, act: a.act, attack: a.attack ? aimable.get(a.attack) : null }))
    : [...aimable.values()].filter(a => a.key !== SHOVE.key).map(a => ({ name: a.name, act: a.act, attack: a }));
  if (aimable.has(SHOVE.key)) items.push({ name: SHOVE.name, act: SHOVE.act, attack: aimable.get(SHOVE.key) });
  return items.map(a => ({ ...a, act: SECTIONS.some(([k]) => k === a.act) ? a.act : 'S' }));
}

function characterHtml(who, ch) {
  const d = ch.ddb;
  const linked = Boolean(d?.hp);
  const eff = linked ? effective(d) : null;
  const mine = isMine(who);
  const items = characterItems(ch), keys = mine ? keysOf(who, ch) : null;
  const section = ([act, title]) => {
    const rows = items.filter(a => a.act === act);
    const skills = rows.filter(a => a.attack).map(a => a.attack);
    const plain = [...rows.filter(a => !a.attack).map(a => esc(a.name)), ...(act === 'A' ? [ALSO] : [])].join(', ');
    return rows.length || plain ? `<label>${title}</label>${skills.length ? cards(skills, keys) : ''}${plain ? `<div class="help">${skills.length ? 'Also: ' : ''}${plain}</div>` : ''}` : '';
  };
  return `${head(tokenImage(ch), ch.name)}
    ${linked ? hpBar(eff.hpCur, eff.hpMax, ringColor(ch.ringColor)) : ''}
    ${stats([linked && ['Health', hpText(eff)], ['Walk', `${linked ? eff.walk ?? ch.speed : ch.speed} ft`],
      linked && eff.jumpLong !== null && ['Jump', `${eff.jumpLong} ft long · ${eff.jumpHigh} ft high`]])}
    ${CONDITIONS_HERE}
    ${keys?.size ? KEYS_HELP : ''}
    ${SECTIONS.map(section).join('')}
    ${linked ? `<div class="help">From D&D Beyond · synced ${esc(ago(d.syncedAt))}</div>` : ''}
    ${isDm() ? '<button data-b="place">Move to…</button>' : ''}
    ${mine ? '<button data-b="edit">Edit my character</button>' : ''}
    ${isDm() ? '<button class="danger" data-b="remove">Remove from campaign</button>' : ''}`;
}

// ---- monsters ----

const monsterSkills = lib => [...monsterAttackList(lib), SHOVE].map(a => ({ ...a, act: null, save: false, effect: chosenEffect(a.effect, a) }));

function monsterHtml(m, who) {
  const lib = ctx.monsterLib[m.libRef];
  const top = head(lib.imageB64, lib.label);
  const hp = `${m.hp.cur}/${m.hp.max}`;
  if (!isDm()) {
    return `${top}${m.hpVisible ? hpBar(m.hp.cur, m.hp.max) : ''}
      ${stats([['Health', m.hpVisible ? hp : MASK], ['Armour class', MASK], ['Walk', MASK]])}
      ${CONDITIONS_HERE}
      <label>Actions</label><ul class="card-attacks"><li>${MASK}</li></ul>`;
  }
  return `${top}${hpBar(m.hp.cur, m.hp.max)}
    ${stats([['Health', hp], ['Armour class', lib.ac ?? '–'], ['Walk', `${walkSpeed(lib)} ft`]])}
    <div class="hp-change"><input id="mbAmount" inputmode="numeric" placeholder="Points" aria-label="Points of damage or healing">
      <button data-b="damage">Damage</button><button data-b="heal">Heal</button></div>
    <label class="check"><input id="mbVis" type="checkbox" ${m.hpVisible ? 'checked' : ''}> Players see its health</label>
    ${CONDITIONS_HERE}
    ${KEYS_HELP}
    <label>Actions</label>${cards(monsterSkills(lib), keysOf(who, m))}
    <button data-b="attacks">Edit attacks</button>
    <details><summary>Edit details</summary>
      <label for="mbName">Name</label><input id="mbName" maxlength="40" value="${esc(lib.label)}">
      <label for="mbMax">Max health</label><input id="mbMax" type="number" min="1" value="${esc(m.hp.max)}">
      <label for="mbAc">Armour class</label><input id="mbAc" type="number" min="0" value="${esc(lib.ac ?? '')}">
      <label for="mbSpeed">Walk speed (ft)</label><input id="mbSpeed" type="number" min="0" step="5" value="${esc(walkSpeed(lib))}">
      <label for="mbSize">Size</label><select id="mbSize">${SIZES.map(([v, t]) => `<option value="${v}"${v === (m.size || 1) ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <div class="help">The players see a new size once you press Save.</div>
      <div class="help">Name, armour class and speed change for every ${esc(lib.label)}.</div>
      <button class="primary" data-b="save">Save</button>
    </details>
    <button class="danger" data-b="kill">💀 Kill</button>`;
}

// ---- skills ----

const characterSkills = ch => boardActions(ch).map(a => ({ ...a, effect: chosenEffect(ch.attackFx?.[a.key], a), ...characterLook(ch, a.key) }));

// The skills in the order the board shows them, and the key of each.
const savedKeys = (who, data) => (who.kind === 'char' ? data : ctx.monsterLib?.[data.libRef])?.attackKeys;
const inOrder = (who, data) => (who.kind === 'char'
  ? SECTIONS.flatMap(([act]) => characterItems(data).filter(a => a.attack && a.act === act).map(a => a.attack))
  : monsterSkills(ctx.monsterLib[data.libRef]));
const keysOf = (who, data) => actionKeys(inOrder(who, data).map(s => s.key), savedKeys(who, data));

// An action's key was pressed: a player's own character's, board open or not, or
// for the DM one of the NPC whose board is open. hold: attackTool.js;
// before(): runs first when there is one. → { fire, cancel }, null when no action has this key.
export function pressAction(key, hold, before) {
  const who = ctx.role?.kind === 'char' ? { kind: 'char', id: ctx.role.charId } : isDm() && ctx.tokenBoard?.who;
  const data = who && (who.kind === 'monster' || isMine(who)) && find(who);
  const id = data && [...keysOf(who, data)].find(([, k]) => k === key)?.[0];
  if (!id) return null;
  before();
  // not over the form: it would lose what is being changed
  const aim = !document.querySelector('.skill-pop.editing') && hold(who, inOrder(who, data).find(s => s.key === id));
  return aim || { fire() {}, cancel() {} };
}

// What the skill popup needs to know about this board and may do with it.
function skillHost(el, who) {
  const char = who.kind === 'char';
  const lib = () => ctx.monsterLib?.[find(who)?.libRef];
  const skills = () => {
    const data = find(who);
    return !data ? [] : char ? characterSkills(data) : isDm() ? monsterSkills(lib()) : [];
  };
  const allowed = char ? isMine(who) : isDm();
  const attackPath = key => `campaigns/${ctx.cid}/monsterLibrary/${find(who).libRef}/attacks/${key}`;
  return {
    find: key => skills().find(s => s.key === key) || null,
    cards: () => [...el.querySelectorAll('.skill')],
    card: key => el.querySelector(`.skill[data-key="${CSS.escape(key)}"]`),
    aim: allowed ? (skill, onEnd) => ctx.startAttack?.(who, skill, onEnd) ?? null : null,
    // A monster's shove is the same for all of them, so it isn't theirs to change.
    canEdit: skill => allowed && (char || skill.key !== SHOVE.key),
    keyOf: skill => (allowed && find(who) ? keysOf(who, find(who)).get(skill.key) ?? null : null),
    // key null: the one of its place on the board again
    setKey(skill, key) {
      const data = find(who);
      if (!data) return Promise.resolve();
      const writes = Object.entries(actionKeyWrites(savedKeys(who, data), skill.key, key)).map(([id, k]) => [`attackKeys/${id}`, k]);
      return store.patch(char ? charDataPath(ctx.cid, who.id) : `campaigns/${ctx.cid}/monsterLibrary/${data.libRef}`, Object.fromEntries(writes));
    },
    note: char ? '' : `Changes every ${lib()?.label ?? 'one of this kind'}.`,
    // → null when the typed range is no good
    save(skill, typed) {
      if (!char) {
        const attack = cleanMonsterAttack({ ...skill, ...typed });
        return attack && store.write(attackPath(skill.key), attack);
      }
      const sheet = boardActions({ ...find(who), attackEdits: null }).find(a => a.key === skill.key);
      const edit = skillEdit(sheet, typed);
      return edit && store.patch(charDataPath(ctx.cid, who.id), { [`attackEdits/${skill.key}`]: edit, [`attackFx/${skill.key}`]: typed.effect, ...lookWrites(skill.key, typed) });
    },
    removeText: skill => `Are you sure you want to delete ${skill.name}? ${char ? 'You can bring it back under "Edit my character".'
      : `Every ${lib()?.label} loses it, and it can't be brought back.`}`,
    remove(skill) {
      if (!char) return store.del(attackPath(skill.key));
      // A synced attack has its own switch under "Edit my character".
      if (find(who).ddb?.attacks?.[skill.key]) return setAttackHidden(ctx.cid, who.id, skill.key, true);
      return store.patch(charDataPath(ctx.cid, who.id), { [`attackHidden/${skill.key}`]: true });
    },
  };
}

// ---- what the buttons do ----

function bind(rail, el, who, openMonsters, trySize) {
  const q = sel => el.querySelector(sel);
  const attempt = promise => promise.catch(err => toast(err.message));
  const on = (name, fn) => q(`[data-b=${name}]`)?.addEventListener('click', fn);
  if (who.kind === 'char') {
    on('edit', () => showCharacterPanel(rail, who.id));
    on('place', () => ctx.placeCharacter?.(who.id));
    on('remove', () => { const ch = find(who); if (ch) removeCharacter(who.id, ch); });
    return;
  }
  if (!isDm()) return;
  // "7" is 7 points of whatever the button says; a typed sign decides itself.
  const change = sign => {
    const box = q('#mbAmount');
    const n = typedAmount(box.value), signed = /^\s*[+-]/.test(box.value);
    if (n === null) { toast('Type how many points first.'); box.focus(); return; }
    box.value = '';
    box.blur();
    attempt(changeMonsterHp(who.id, signed ? n : sign * n));
  };
  q('#mbAmount').addEventListener('keydown', e => { if (e.key === 'Enter') change(-1); });
  on('damage', () => change(-1));
  on('heal', () => change(1));
  on('kill', () => attempt(killMonster(who.id)));
  on('attacks', () => openMonsters(ctx.monsterData[who.id].libRef));
  const base = `campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${who.id}`;
  q('#mbVis').addEventListener('change', e => { e.target.blur(); attempt(store.patch(base, { hpVisible: e.target.checked })); });
  q('#mbSize').addEventListener('change', e => trySize(Number(e.target.value)));
  on('save', () => {
    const m = find(who);
    const max = Math.round(Number(q('#mbMax').value));
    const ac = q('#mbAc').value === '' ? null : Math.max(0, Math.round(Number(q('#mbAc').value)));
    const label = q('#mbName').value.trim();
    if (!m || !label || !(max > 0)) { toast('It needs a name and a max health.'); return; }
    const speed = Math.max(0, Math.round(Number(q('#mbSpeed').value)) || 0), size = Number(q('#mbSize').value);
    q('details').open = false;
    el.querySelectorAll('details input').forEach(i => { i.defaultValue = i.value; }); // used: no longer holds back the redraw
    attempt(Promise.all([
      store.patch(base, { hp: { cur: Math.min(m.hp.cur, max), max }, size }),
      // the next ones placed of this kind get the new max too
      store.patch(`campaigns/${ctx.cid}/monsterLibrary/${m.libRef}`,
        { label, ac, speed, ...(max !== m.hp.max ? { defaultMaxHp: max } : {}) }),
    ]));
  });
}
