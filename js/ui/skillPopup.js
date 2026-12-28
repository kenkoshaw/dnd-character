// The small window beside a skill card on a token's board.
//   hover a card   its distance and damage roll; rest on it to see the effect
//   click it       the window stays while you aim, and goes once you fire or cancel
//   Change key     stops the aim and waits for the key to give it
//   Edit           stops the aim and turns the window into a form
//   Delete         asks first
import { toast } from '../campaign.js';
import { rangeText } from '../ddb.js';
import { helps } from '../attack.js';
import { EFFECT_GROUPS, effectById, effectColor, effectScale, MIN_SCALE, MAX_SCALE } from '../fx/catalogue.js';
import { effectIcon } from '../fx/icons.js';
import { play, playOnHover } from '../fx/iconPreview.js';
import { reducedMotion } from '../fx/effects.js';
import { playSound } from '../fx/sounds.js';
import { askConfirm } from './ask.js';
import { areaOptions } from './attackEffects.js';
import { openColorPicker } from './colorPicker.js';
import { cleanActionKey, TAKEN } from '../actionKeys.js';
import { esc } from './esc.js';

const GAP = 10; // px between the window and the board
const PICK_MS = 120; // while choosing, a picture plays almost at once

// host (tokenBoard.js):
//   find(key)          the skill now, or null when it is gone
//   card(key), cards() its card on the board; all of them
//   aim(skill, onEnd)  starts aiming → a function that cancels it, or null; no aim: look only
//   keyOf(skill) → its key, or null: none; setKey(skill, key | null) → promise
//   canEdit(skill), note (shown in the form), save(skill, typed) → promise, or null when the range is no good
//   removeText(skill), remove(skill) → promise
export function createSkillPopup(host) {
  let open = null; // { key, mode: 'hover' | 'pinned' | 'key' | 'edit', el, stopAim, and with the colour picker open: endPick, playView }

  function show(key, mode) {
    const skill = host.find(key);
    if (!skill) return;
    close();
    const el = document.createElement('div');
    el.className = 'skill-pop';
    document.body.appendChild(el);
    open = { key, mode, el, stopAim: null };
    draw(skill);
  }

  // Closing also ends the aim, unless keepAim (the board went, the aim goes on).
  function close(keepAim = false) {
    if (!open) return;
    const { el, stopAim, key, endPick } = open;
    open = null; // first: ending the aim calls back here
    endPick?.();
    el.remove();
    host.card(key)?.classList.remove('on');
    if (!keepAim) stopAim?.();
  }

  function draw(skill) {
    const { el, mode, key } = open;
    el.classList.toggle('hovering', mode === 'hover');
    el.classList.toggle('editing', mode === 'edit');
    el.classList.toggle('keying', mode === 'key');
    el.classList.toggle('aiming', mode === 'pinned' && Boolean(open.stopAim));
    el.classList.remove('faded');
    el.innerHTML = mode === 'edit' ? formHtml(skill) : infoHtml(skill);
    host.card(key)?.classList.toggle('on', mode !== 'hover');
    if (mode === 'edit') bindForm(skill);
    else if (mode === 'key') bindKey(skill);
    else if (mode === 'pinned') bindInfo(skill);
    place();
  }

  // Left of the board, level with the card; under the card where there is no
  // room for that (a phone). Always whole on the screen.
  function place() {
    const card = host.card(open.key);
    if (!card) return;
    const { el } = open;
    const c = card.getBoundingClientRect(), board = card.closest('.popover').getBoundingClientRect();
    const beside = board.left - GAP - el.offsetWidth;
    const left = beside >= 8 ? beside : innerWidth - el.offsetWidth - 8;
    const top = beside >= 8 ? c.top : c.bottom + 6;
    el.classList.toggle('on-board', beside < 8); // covers cards, not the map: no clicks through it
    el.style.left = `${Math.max(8, left)}px`;
    // The form's settings come and go, also for the colour picker: always leave
    // room for them, so that it never jumps.
    const settings = el.querySelector('.skill-settings'), away = settings?.hidden, picking = el.querySelector('.picking');
    if (away) settings.hidden = false;
    picking?.classList.remove('picking');
    el.style.top = `${Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, top))}px`;
    if (away) settings.hidden = true;
    picking?.classList.add('picking');
  }

  // ---- hover and aim ----

  function infoHtml(s) {
    const aiming = open.mode === 'pinned' && open.stopAim;
    const key = open.mode !== 'hover' && host.keyOf(s)?.toUpperCase(), buttons = open.mode === 'pinned' && (host.canEdit(s) || key);
    return `<div class="skill-head"><img src="${effectIcon(s.effect, s.color)}" alt=""><h4>${esc(s.name)}</h4></div>
      <dl class="skill-facts"><div><dt>Distance</dt><dd>${esc(rangeText(s))}</dd></div>
        <div><dt>${s.help ? 'Healing' : 'Damage'} roll</dt><dd>${esc(s.dice || '–')}</dd></div>
        ${s.push ? `<div><dt>Pushes</dt><dd>${esc(s.push)} ft</dd></div>` : ''}
        ${key ? `<div class="skill-key"><dt>Key</dt><dd>${open.mode === 'key' ? '<input readonly placeholder="…" aria-label="Press the new key">' : `<kbd>${esc(key)}</kbd>`}</dd></div>` : ''}</dl>
      ${open.mode === 'key' ? '<p>Press a letter or number. If another action has it, they swap. Backspace gives back the usual key, Esc cancels.</p>' : ''}
      ${s.save ? '<p>The target makes a saving throw.</p>' : ''}
      ${aiming ? `<p>Click ${helps(s, s.effect) ? 'an ally or yourself' : 'a target'} on the map. Esc cancels.</p>` : ''}
      ${buttons ? `<div class="skill-buttons">${key ? '<button data-s="key">Change key</button>' : ''}${host.canEdit(s) ? '<button data-s="edit">Edit</button><button class="danger" data-s="delete">Delete</button>' : ''}</div>` : ''}`;
  }

  function pin(key) {
    show(key, 'pinned');
    if (!open || !host.aim) return;
    const mine = open;
    // Esc, firing, or anything else that ends the aim takes the window along.
    open.stopAim = host.aim(host.find(key), () => { if (open === mine && mine.mode === 'pinned') close(); });
    draw(host.find(key));
  }

  function bindInfo(skill) {
    const on = (name, fn) => open.el.querySelector(`[data-s=${name}]`)?.addEventListener('click', fn);
    const turnInto = mode => {
      const { stopAim } = open;
      open.mode = mode; // first, so that ending the aim leaves the window open
      open.stopAim = null;
      stopAim?.();
      draw(host.find(skill.key) || skill);
    };
    on('key', () => turnInto('key'));
    on('edit', () => turnInto('edit'));
    on('delete', async () => {
      if (!await askConfirm(host.removeText(skill), { ok: 'Delete', danger: true })) return;
      close();
      try { await host.remove(skill); } catch (e) { toast(e.message); }
    });
  }

  // Waiting for the new key. The box has the focus, so no shortcut hears it.
  function bindKey(skill) {
    const mine = open, box = open.el.querySelector('input');
    const back = () => {
      if (open !== mine || mine.mode !== 'key') return;
      mine.mode = 'pinned';
      draw(host.find(skill.key) || skill);
    };
    box.addEventListener('keydown', async e => {
      if (e.key === 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { back(); return; }
      const key = cleanActionKey(e.key);
      if (!key && e.key !== 'Backspace') {
        if (e.key.length === 1) toast(TAKEN.includes(e.key.toLowerCase()) ? `${e.key.toUpperCase()} already does something else. Pick another key.` : 'Pick a letter or a number.');
        return;
      }
      back();
      try { await host.setKey(skill, key); } catch (err) { toast(err.message); }
    });
    box.addEventListener('blur', back);
    box.focus();
  }

  // ---- edit ----

  const percent = v => `${Math.round(v * 100)}%`;
  const slider = (name, label, value) => `<label>${label} <span>${percent(effectScale(value))}</span>
    <input name="${name}" type="range" min="${MIN_SCALE}" max="${MAX_SCALE}" step="0.1" value="${effectScale(value)}" aria-label="${label}" aria-valuetext="${percent(effectScale(value))}"></label>`;

  function formHtml(s) {
    return `<form><div class="skill-head"><img src="${effectIcon(s.effect, s.color)}" alt=""><h4>${esc(s.name)}</h4></div>
      <fieldset><legend>Effect: <b data-s="effect">${esc(effectById(s.effect).label)}</b></legend><div class="skill-picker"><div class="skill-groups">${EFFECT_GROUPS.map(g =>
        `<button type="button" data-open="${g.id}"><img src="${effectIcon(g.cover)}" alt="">${esc(g.label)}</button>`).join('')}</div><div class="skill-back" hidden><button type="button">‹ All groups</button><b></b></div>${EFFECT_GROUPS.map(g => `<div class="skill-effects" data-group="${g.id}" hidden>${g.effects.map(e =>
        `<label title="${esc(e.label)}"><input type="radio" name="effect" value="${e.id}" aria-label="${esc(e.label)}"${e.id === s.effect ? ' checked' : ''}><img src="${effectIcon(e.id, s.color)}" alt=""></label>`).join('')}</div>`).join('')}</div></fieldset>
      <div class="skill-settings"><div class="skill-colour"><button type="button" data-s="colour">Colour<i></i></button><button type="button" data-s="own-colour">Use the effect's own</button></div>
      <div class="skill-pair">${slider('fxSize', 'Effect size', s.fxSize)}${slider('fxSpeed', 'Effect speed', s.fxSpeed)}</div>
      <div class="skill-pair"><label>Distance (ft)<input name="range" type="number" min="5" step="any" value="${esc(s.range)}"></label>
        <label>Long range (ft)<input name="long" type="number" min="0" step="any" placeholder="none" value="${esc(s.long ?? '')}"></label></div>
      <div class="skill-pair"><label>Hits<select name="area">${areaOptions(s.area?.shape)}</select></label>
        <label>Area size (ft)<input name="size" type="number" min="5" step="any" value="${esc(s.area?.size ?? '')}"></label></div>
      <label>Damage roll<input name="dice" maxlength="40" autocomplete="off" placeholder="e.g. 1d8 + 3" value="${esc(s.dice ?? '')}"></label>
      </div><div class="skill-picking"></div>${host.note ? `<p>${esc(host.note)}</p>` : ''}
      <div class="skill-buttons"><button class="primary">Save</button><button type="button" data-s="cancel">Cancel</button></div></form>`;
  }

  function bindForm(skill) {
    const { el } = open;
    const form = el.querySelector('form'), field = name => form.elements[name];
    const listen = () => playSound(effectById(field('effect').value).sound);
    // No area, no size; and a size to start with once there is one.
    const sized = () => {
      const none = field('area').value === 'none';
      field('size').disabled = none;
      if (!none && !field('size').value) field('size').value = 10;
    };
    field('area').addEventListener('change', sized);
    sized();
    let color = skill.color || null; // null: the effect's own
    const swatch = el.querySelector('[data-s=colour]'), picking = el.querySelector('.skill-picking');
    const tiles = [...form.querySelectorAll('.skill-effects label')];
    const idOf = tile => tile.querySelector('input').value;
    const sliders = [field('fxSize'), field('fxSpeed')];
    // As chosen now: whatever plays keeps up with it.
    const chosen = () => ({ color, fxSize: Number(field('fxSize').value), fxSpeed: Number(field('fxSpeed').value) });
    sliders.forEach(s => s.addEventListener('input', () => {
      s.previousElementSibling.textContent = percent(s.value);
      s.setAttribute('aria-valuetext', percent(s.value));
    }));
    // Show the effect and colour as they are chosen now.
    const look = () => {
      const id = field('effect').value;
      el.querySelector('.skill-head img').src = effectIcon(id, color);
      el.querySelector('[data-s=effect]').textContent = effectById(id).label;
      swatch.style.setProperty('--now', effectColor(effectById(id), color));
      const view = picking.querySelector('img');
      if (view) view.src = effectIcon(id, color);
      el.querySelector('[data-s=own-colour]').disabled = !color;
    };
    const recolour = () => { look(); tiles.forEach(tile => { tile.querySelector('img').src = effectIcon(idOf(tile), color); }); };
    look();
    const stops = tiles.map(tile => playOnHover(tile, tile.querySelector('img'), () => idOf(tile), chosen, PICK_MS));
    const lists = [...form.querySelectorAll('.skill-effects')];
    // The chosen effect plays on for as long as it shows.
    let stopChosen = null;
    const playChosen = () => {
      stopChosen?.();
      const i = tiles.findIndex(tile => tile.querySelector('input').checked);
      stops[i](); // the pointer may have started it
      stopChosen = chosenList().hidden || reducedMotion() ? null : play(tiles[i].querySelector('img'), () => idOf(tiles[i]), chosen);
    };
    lists.forEach(list => list.addEventListener('change', () => {
      look(); showSettings(); listen(); playChosen(); open.playView?.();
    }));
    // The colour picker takes the place of the settings and buttons until Done.
    swatch.addEventListener('click', () => {
      const mine = open;
      const picker = openColorPicker(picking, {
        color: effectColor(effectById(field('effect').value), color),
        onInput(hex) { color = hex; look(); },
        onDone() { mine.endPick(); swatch.focus(); },
      });
      form.classList.add('picking');
      look();
      let stopView = null;
      mine.playView = () => {
        stopView?.();
        if (!reducedMotion()) stopView = play(picking.querySelector('img'), () => field('effect').value, chosen);
      };
      mine.playView();
      mine.endPick = () => {
        mine.endPick = mine.playView = null;
        stopView?.();
        picker.dispose();
        form.classList.remove('picking');
        recolour();
      };
      picking.querySelector('.picker-square').focus();
    });
    form.querySelector('[data-s=own-colour]').addEventListener('click', () => { color = null; recolour(); });
    // First a picture for each group; a click on one shows its effects and nothing else.
    const groups = form.querySelector('.skill-groups'), back = form.querySelector('.skill-back');
    const openers = [...groups.children];
    openers.forEach((opener, i) => stops.push(playOnHover(opener, opener.querySelector('img'), () => EFFECT_GROUPS[i].cover, undefined, PICK_MS)));
    const settings = form.querySelector('.skill-settings');
    const chosenList = () => form.querySelector('.skill-effects input:checked').closest('.skill-effects');
    // The settings belong to the chosen effect: they show only where it does.
    const showSettings = () => { settings.hidden = chosenList().hidden; };
    const showGroup = id => { // null: the groups
      open.endPick?.();
      stops.forEach(stop => stop());
      groups.hidden = Boolean(id);
      back.hidden = !id;
      back.querySelector('b').textContent = EFFECT_GROUPS.find(g => g.id === id)?.label ?? '';
      lists.forEach(list => { list.hidden = list.dataset.group !== id; });
      showSettings();
      playChosen();
      const list = chosenList(), chosen = list.querySelector('input:checked').parentElement;
      if (list.dataset.group === id) list.scrollTop = chosen.offsetTop - list.offsetTop - list.clientHeight / 2 + chosen.offsetHeight / 2;
      // the group that holds the chosen effect is marked
      openers.forEach(opener => opener.setAttribute('aria-current', String(opener.dataset.open === list.dataset.group)));
    };
    openers.forEach(opener => opener.addEventListener('click', () => { showGroup(opener.dataset.open); back.querySelector('button').focus(); }));
    back.querySelector('button').addEventListener('click', () => {
      const from = lists.find(list => !list.hidden).dataset.group;
      showGroup(null);
      openers.find(opener => opener.dataset.open === from).focus();
    });
    showGroup(null);
    // The browser can't point at a wrong number in settings that don't show.
    form.querySelector('.primary').addEventListener('click', () => { if (!form.checkValidity()) showGroup(chosenList().dataset.group); });
    form.querySelector('[data-s=cancel]').addEventListener('click', () => close());
    form.addEventListener('keydown', e => { if (e.key !== 'Escape') return; e.stopPropagation(); if (open?.endPick) { open.endPick(); swatch.focus(); } else close(); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const now = host.find(skill.key);
      if (!now) { close(); return; }
      const typed = Object.fromEntries(['effect', 'range', 'long', 'dice'].map(name => [name, field(name).value]));
      const saving = host.save(now, { ...typed, sound: now.sound, ...chosen(), area: { shape: field('area').value, size: field('size').value, width: skill.area?.width } });
      if (!saving) { toast('The distance must be at least 5 ft.'); field('range').focus(); return; }
      close();
      try { await saving; } catch (err) { toast(err.message); }
    });
  }

  // ---- the cards ----

  const cardOf = e => e.target.closest?.('.skill');
  const hoverable = () => !open || open.mode === 'hover';

  // The board was drawn again: wire its new cards, and keep up with the skill.
  function refresh() {
    host.cards().forEach(card => {
      const { key } = card.dataset;
      const enter = () => { if (hoverable()) show(key, 'hover'); };
      const leave = () => { if (open?.mode === 'hover') close(); };
      card.addEventListener('mouseenter', enter);
      card.addEventListener('mouseleave', leave);
      playOnHover(card, card.querySelector('img'), () => host.find(key)?.effect, () => host.find(key));
      card.addEventListener('focus', () => { if (card.matches(':focus-visible')) enter(); });
      card.addEventListener('blur', leave);
      card.addEventListener('click', e => {
        if (e.detail) card.blur(); // a mouse click must not leave Space or Enter pressing it again
        if (open?.key === key && open.mode !== 'hover') close(); else pin(key);
      });
    });
    if (!open) return;
    const skill = host.find(open.key);
    if (!skill || open.mode === 'hover') close();
    else if (open.mode === 'edit' || open.mode === 'key') host.card(open.key)?.classList.add('on'); // leaves what is typed
    else draw(skill);
  }

  // Pinned without an aim (it can't be aimed now): a press elsewhere closes it.
  const onPress = e => {
    if (open?.mode === 'pinned' && !open.stopAim && !open.el.contains(e.target) && !cardOf(e) && !e.target.closest('.modal-backdrop')) close();
  };
  // While aiming, the map under the window can still be hit: only its buttons
  // take the pointer, and the rest fades to show what is behind it.
  const onMove = e => {
    if (!open?.stopAim) return;
    const r = open.el.getBoundingClientRect();
    const over = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    open.el.classList.toggle('faded', over && !e.target.closest?.('.skill-pop'));
  };
  const onScroll = () => { if (open?.mode === 'hover') close(); else if (open) place(); };
  addEventListener('pointerdown', onPress, true);
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('resize', onScroll);
  addEventListener('scroll', onScroll, true);

  return {
    refresh,
    dispose() {
      close(true);
      removeEventListener('pointerdown', onPress, true);
      removeEventListener('pointermove', onMove);
      removeEventListener('resize', onScroll);
      removeEventListener('scroll', onScroll, true);
    },
  };
}
