import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { cropCircle } from '../ui/cropper.js';
import { holdToken } from './placeTool.js';
import { killMonster } from '../monsterOps.js';
import { esc } from '../ui/esc.js';
import { effectById } from '../fx/catalogue.js';
import { areaOptions, effectOptions } from '../ui/attackEffects.js';
import { cleanMonsterAttack, chosenEffect, monsterAttackList, newAttackKey } from '../attack.js';
import { rangeText } from '../ddb.js';

// The fields a monster kind has, for the edit and the new-monster views.
const fieldsHtml = lib => `
  <div class="pic-row"><img id="monPic" alt="" ${lib?.imageB64 ? `src="${esc(lib.imageB64)}"` : 'hidden'}><input id="monFile" type="file" accept="image/*" aria-label="Picture"></div>
  <label for="monLabel">Name</label><input id="monLabel" maxlength="40" value="${esc(lib?.label ?? '')}">
  <label for="monHp">Max health</label><input id="monHp" type="number" min="1" value="${esc(lib?.defaultMaxHp ?? '')}">
  <label for="monAc">Armour class (optional)</label><input id="monAc" type="number" min="0" value="${esc(lib?.ac ?? '')}">
  <label for="monSpeed">Walk speed (ft)</label><input id="monSpeed" type="number" min="0" step="5" placeholder="30" value="${esc(lib?.speed ?? '')}">`;

// getLib: () => current monster library object (campaign.js owns the subscription)
// stopAim: ends an attack being aimed, before a token goes on the pointer
export function createMonsterTool(rail, getLib, stopAim) {
  const library = () => getLib() || {};
  const libPath = libId => `campaigns/${ctx.cid}/monsterLibrary/${libId}`;
  const panel = (build, work) => rail.showPopover(build, { side: 'right', name: 'monsters', work: work && { ofRoom: false, ...work } });

  // libId: open straight at that kind (the token board's "Edit attacks")
  function showPopover(libId) {
    if (library()[libId]) editView(libId); else listView();
  }

  function listView() {
    panel(p => {
      const rows = Object.entries(library()).map(([id, lib]) => {
        const n = monsterAttackList(lib).length;
        const facts = [`${lib.defaultMaxHp} HP`, lib.ac != null ? `AC ${lib.ac}` : '', `${n} attack${n === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
        return `<div class="mon-row">
          <button class="mon-open" data-open="${esc(id)}" title="Edit ${esc(lib.label)}"><img src="${esc(lib.imageB64)}" alt="">
            <span><b>${esc(lib.label)}</b><small>${esc(facts)}</small></span></button>
          <button data-place="${esc(id)}" title="Pick one up, then click the map to place it">Place</button></div>`;
      }).join('');
      p.innerHTML = `<h3>NPCs</h3>
        <div class="mon-list">${rows || '<div class="help">No NPCs yet.</div>'}</div>
        <button class="primary" id="monNew">Add NPC</button>`;
      p.querySelectorAll('[data-open]').forEach(b => b.onclick = () => editView(b.dataset.open));
      p.querySelectorAll('[data-place]').forEach(b => b.onclick = () => place(b.dataset.place));
      p.querySelector('#monNew').onclick = newView;
    });
  }

  // Wires the picture input; returns a getter for the newly cropped picture
  // (null: not changed).
  function bindPicture(p) {
    let picture = null;
    p.querySelector('#monFile').onchange = async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        picture = (await cropCircle(file)) || picture; // cancelled: keep what was there
      } catch (err) { toast(err.message); }
      if (!picture) return;
      const img = p.querySelector('#monPic');
      img.hidden = false;
      img.src = picture;
    };
    return () => picture;
  }

  // The form as {label, defaultMaxHp, ac, speed}, or null (with a toast) when
  // the name or max health is missing.
  function readFields(p) {
    const label = p.querySelector('#monLabel').value.trim();
    const maxHp = Math.round(Number(p.querySelector('#monHp').value));
    if (!label || !(maxHp > 0)) { toast('It needs a name and a max health.'); return null; }
    const number = sel => { const v = p.querySelector(sel).value; return v === '' ? null : Math.max(0, Math.round(Number(v)) || 0); };
    return { label, defaultMaxHp: maxHp, ac: number('#monAc'), speed: number('#monSpeed') };
  }

  const backButton = p => { p.querySelector('#monBack').onclick = () => rail.leave(listView); };
  const edited = (p, sel) => [...p.querySelectorAll(sel)].some(i => i.value !== i.defaultValue);
  const FIELDS = '#monLabel, #monHp, #monAc, #monSpeed';

  function newView() {
    let changed, add; // set once the form is there
    panel(p => {
      p.innerHTML = `<button id="monBack">← NPCs</button><h3 class="mon-title">New NPC</h3>
        ${fieldsHtml(null)}
        <button class="primary" id="monAdd">Add to library</button>`;
      backButton(p);
      const picture = bindPicture(p);
      changed = () => Boolean(picture()) || edited(p, FIELDS);
      add = async () => {
        if (!picture()) { toast('It needs a picture.'); return false; }
        const fields = readFields(p);
        if (!fields) return false;
        await store.write(libPath(crypto.randomUUID().replaceAll('-', '')), { imageB64: picture(), ...fields });
        return true;
      };
      p.querySelector('#monAdd').onclick = () => add().then(ok => { if (ok) listView(); }, e => toast(e.message));
    }, { question: "This NPC isn't in your library yet.", changed: () => changed(), finish: () => add() });
  }

  // One kind: its details (Save writes them) and its attacks
  // (attacks/<key>: {name, range, long, effect, push?}, written as they change).
  function editView(libId) {
    const lib = library()[libId];
    if (!lib) { listView(); return; }
    const base = `${libPath(libId)}/attacks`;
    let changed, save; // set once the form is there
    panel(p => {
      p.innerHTML = `<button id="monBack">← NPCs</button><h3 class="mon-title">${esc(lib.label)}</h3>
        ${fieldsHtml(lib)}
        <div class="help">Max health applies to the ones you place from now on.</div>
        <button class="primary" id="monSave">Save</button><button id="monPlace">Place on map</button>
        <h3 class="mon-title">Attacks</h3><div id="monAttacks"></div>`;
      backButton(p);
      const picture = bindPicture(p);
      p.querySelector('#monPlace').onclick = () => place(libId);
      const saveDetails = async () => {
        const fields = readFields(p);
        if (!fields) return false;
        await store.patch(libPath(libId), { ...fields, ...(picture() ? { imageB64: picture() } : {}) });
        toast('Saved.');
        return true;
      };
      p.querySelector('#monSave').onclick = () => saveDetails().then(ok => { if (ok) listView(); }, e => toast(e.message));
      // Drawn apart from the details, so adding or removing an attack keeps
      // what is typed there and not yet saved.
      const box = p.querySelector('#monAttacks');
      const drawAttacks = () => {
        box.innerHTML = `<ul class="card-attacks">${monsterAttackList(library()[libId]).map(a =>
          `<li>${esc(a.name)} · ${rangeText(a)}${a.push ? ` · push ${a.push} ft` : ''} · ${esc(effectById(chosenEffect(a.effect, a)).label)} <button data-rm="${esc(a.key)}" title="Remove">✕</button></li>`).join('')
          || '<li class="help">No attacks yet.</li>'}</ul>
        <input id="atkName" placeholder="Attack name" maxlength="40">
        <input id="atkRange" type="number" min="5" step="5" placeholder="Normal range (ft)">
        <input id="atkLong" type="number" min="5" step="5" placeholder="Long range (ft, optional)">
        <select id="atkArea" aria-label="What it hits">${areaOptions('')}</select>
        <input id="atkSize" type="number" min="5" step="5" placeholder="Area size (ft)" hidden>
        <input id="atkPush" type="number" min="0" step="5" placeholder="Pushes the target (ft, optional)">
        <select id="atkFx">${effectOptions('')}</select>
        <button id="atkAdd">Add attack</button>`;
        const attempt = promise => promise.then(drawAttacks, e => toast(e.message));
        box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => attempt(store.del(`${base}/${b.dataset.rm}`)));
        box.querySelector('#atkArea').onchange = e => { box.querySelector('#atkSize').hidden = e.target.value === 'none'; };
        box.querySelector('#atkAdd').onclick = () => {
          const attack = typedAttack();
          if (attack) attempt(store.write(`${base}/${newAttackKey()}`, attack));
        };
      };
      // The attack form, or null (with a toast) when something is missing.
      const typedAttack = () => {
        const q = sel => box.querySelector(sel).value;
        const attack = cleanMonsterAttack({ name: q('#atkName'), range: q('#atkRange'), long: q('#atkLong'), effect: q('#atkFx'), push: q('#atkPush'), area: { shape: q('#atkArea'), size: q('#atkSize') } });
        if (q('#atkArea') !== 'none' && !attack?.area) { toast('The area needs a size of at least 5 ft, and the attack a name and a range.'); return null; }
        if (!attack) { toast('Attack needs a name and a range of at least 5 ft.'); return null; }
        return attack;
      };
      drawAttacks();
      const details = () => Boolean(picture()) || edited(p, FIELDS), newAttack = () => edited(box, '#atkName, #atkRange, #atkLong, #atkPush');
      changed = () => details() || newAttack();
      save = async () => {
        const attack = newAttack() ? typedAttack() : null;
        if (newAttack() && !attack) return false;
        if (details() && !await saveDetails()) return false;
        if (attack) await store.write(`${base}/${newAttackKey()}`, attack);
        return true;
      };
    }, { question: `Your changes to ${lib.label} aren't saved yet.`, changed: () => changed(), finish: () => save() });
  }

  // The token goes on the pointer; a click on the map puts one there, in the
  // room on screen at that moment.
  function place(libId) {
    const lib = library()[libId];
    if (!lib) return;
    stopAim();
    holdToken(rail, {
      label: lib.label, image: lib.imageB64,
      onPlace: ({ x, y }) => {
        const maxHp = library()[libId]?.defaultMaxHp ?? lib.defaultMaxHp;
        store.write(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${crypto.randomUUID().replaceAll('-', '')}`,
          { libRef: libId, size: 1, x, y, hp: { cur: maxHp, max: maxHp }, hpVisible: false }).catch(e => toast(e.message));
      },
    });
  }

  // Right-click menu (DM only). A plain click opens the token's board.
  function bindTokenMenus(viewport) {
    const onContext = e => {
      const el = e.target.closest('.monster');
      if (!el || ctx.role?.kind !== 'dm' || rail !== ctx.rail) return;
      e.preventDefault();
      menu(e.clientX, e.clientY, el.dataset.monsterId);
    };
    viewport.addEventListener('contextmenu', onContext);
    return () => viewport.removeEventListener('contextmenu', onContext);
  }

  async function menu(x, y, id) {
    document.querySelector('.ctx-menu')?.remove();
    const base = `campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${id}`;
    const m = await store.readOnce(base);
    if (!m) return;
    const div = document.createElement('div');
    div.className = 'ctx-menu';
    div.style.left = `${x}px`; div.style.top = `${y}px`;
    const attacks = monsterAttackList(library()[m.libRef]);
    div.innerHTML = `${attacks.map(a => `<div data-atk="${esc(a.key)}">Attack: ${esc(a.name)}</div>`).join('')
      || '<div class="disabled">No attacks<small>Add some in 👾 NPCs</small></div>'}
      <div data-a="copy">Copy</div><div data-a="kill">Kill</div><div data-a="delete">Remove quietly</div>
      <div data-a="s0.5">Size ¼ cell</div><div data-a="s1">Size 1×1</div><div data-a="s2">Size 2×2</div>`;
    document.body.appendChild(div);
    const close = () => div.remove();
    setTimeout(() => addEventListener('click', close, { once: true }));
    div.onclick = ev => {
      const a = ev.target.dataset.a;
      const atk = attacks.find(x => x.key === ev.target.dataset.atk);
      if (atk) ctx.startAttack?.({ kind: 'monster', id }, atk);
      if (a === 'copy') {
        const lib = library()[m.libRef];
        const maxHp = lib?.defaultMaxHp ?? m.hp.max;
        store.write(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${crypto.randomUUID().replaceAll('-', '')}`,
          { ...m,
            x: Math.max(0, Math.min(ctx.mapSize.w, m.x + ctx.grid.cellPx / 2)),
            y: Math.max(0, Math.min(ctx.mapSize.h, m.y + ctx.grid.cellPx / 2)),
            hp: { cur: maxHp, max: maxHp }, conditions: null });
      }
      if (a === 'kill') killMonster(id).catch(err => toast(err.message));
      if (a === 'delete') store.del(base);
      if (a?.startsWith('s')) store.patch(base, { size: Number(a.slice(1)) });
      close();
    };
  }

  return { showPopover, bindTokenMenus };
}
