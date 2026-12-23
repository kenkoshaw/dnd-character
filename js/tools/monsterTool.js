import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { cropCircle } from '../ui/cropper.js';
import { screenToWorld } from '../geometry.js';
import { killMonster } from '../monsterOps.js';
import { esc } from '../ui/esc.js';
import { EFFECTS } from '../fx/effects.js';
import { cleanMonsterAttack, monsterAttackList, newAttackKey } from '../attack.js';

const effectOptions = selected => EFFECTS.map(e => `<option value="${e.id}"${e.id === selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('');

// getLib: () => current monster library object (campaign.js owns the subscription)
export function createMonsterTool(rail, getLib) {
  const library = () => getLib() || {};
  let attackLibId = null; // library entry whose attacks the popover is editing

  // libId: the kind whose attacks to show (the token board's "Edit attacks")
  function showPopover(libId) {
    if (library()[libId]) attackLibId = libId;
    let picture = null; // the new monster's, cropped to a circle
    rail.showPopover(p => {
      p.innerHTML = `<h3>Monsters</h3><div class="thumb-grid" id="monGrid"></div>
        <div id="monAttacks"></div>
        <h3 style="margin-top:14px">New monster</h3>
        <div class="pic-row"><img id="monPic" alt="" hidden><input id="monFile" type="file" accept="image/*" aria-label="Picture"></div>
        <input id="monLabel" placeholder="Monster name" maxlength="40">
        <input id="monHp" type="number" placeholder="Max HP" min="1">
        <input id="monAc" type="number" placeholder="Armour class (optional)" min="0">
        <input id="monSpeed" type="number" placeholder="Walk speed: 30 ft" min="0" step="5">
        <button class="primary" id="monAdd">Add to library</button>`;
      const grid = p.querySelector('#monGrid');
      for (const [libId, lib] of Object.entries(library())) {
        const img = document.createElement('img');
        img.src = lib.imageB64;
        img.title = `${lib.label} (${lib.defaultMaxHp} HP) — click to place`;
        img.onclick = () => spawn(libId, lib);
        grid.appendChild(img);
      }
      attacksSection(p.querySelector('#monAttacks'));
      p.querySelector('#monFile').onchange = async e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          picture = (await cropCircle(file)) || picture; // cancelled: keep what was there
        } catch (err) { toast(err.message); }
        const img = p.querySelector('#monPic');
        img.hidden = !picture;
        if (picture) img.src = picture;
      };
      p.querySelector('#monAdd').onclick = async () => {
        const label = p.querySelector('#monLabel').value.trim();
        const maxHp = Number(p.querySelector('#monHp').value);
        if (!picture || !label || !(maxHp > 0)) { toast('Picture, name and max HP required.'); return; }
        const number = sel => { const v = p.querySelector(sel).value; return v === '' ? null : Math.max(0, Math.round(Number(v)) || 0); };
        try {
          await store.write(`campaigns/${ctx.cid}/monsterLibrary/${crypto.randomUUID().replaceAll('-', '')}`,
            { imageB64: picture, label, defaultMaxHp: maxHp, ac: number('#monAc'), speed: number('#monSpeed') });
          showPopover(); // refresh grid
        } catch (e) { toast(e.message); }
      };
    }, { side: 'right', name: 'monsters' });
  }

  // Attacks of one library entry (attacks/<key>: {name, range, long, effect}):
  // the DM picks the monster, then adds or removes attacks.
  function attacksSection(box) {
    const entries = Object.entries(library());
    if (!entries.length) return;
    if (!library()[attackLibId]) attackLibId = entries[0][0];
    const libId = attackLibId;
    const base = `campaigns/${ctx.cid}/monsterLibrary/${libId}/attacks`;
    box.innerHTML = `<h3 style="margin-top:14px">Monster attacks</h3>
      <select id="atkMon">${entries.map(([id, l]) => `<option value="${esc(id)}"${id === libId ? ' selected' : ''}>${esc(l.label)}</option>`).join('')}</select>
      <ul class="card-attacks">${monsterAttackList(library()[libId]).map(a =>
        `<li>${esc(a.name)} · ${a.long ? `${a.range}/${a.long}` : a.range} ft${a.push ? ` · push ${a.push} ft` : ''} · ${esc(EFFECTS.find(e => e.id === a.effect)?.label || '')} <button data-rm="${esc(a.key)}" title="Remove">✕</button></li>`).join('')
        || '<li class="help">No attacks yet.</li>'}</ul>
      <input id="atkName" placeholder="Attack name">
      <input id="atkRange" type="number" min="5" step="5" placeholder="Range (ft)">
      <input id="atkLong" type="number" min="5" step="5" placeholder="Long range (ft, optional)">
      <input id="atkPush" type="number" min="0" step="5" placeholder="Pushes the target (ft, optional)">
      <select id="atkFx">${effectOptions('')}</select>
      <button id="atkAdd">Add attack</button>`;
    box.querySelector('#atkMon').onchange = e => { attackLibId = e.target.value; showPopover(); };
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      await store.del(`${base}/${b.dataset.rm}`);
      showPopover();
    });
    box.querySelector('#atkAdd').onclick = async () => {
      const q = sel => box.querySelector(sel).value;
      const attack = cleanMonsterAttack({ name: q('#atkName'), range: q('#atkRange'), long: q('#atkLong'), effect: q('#atkFx'), push: q('#atkPush') });
      if (!attack) { toast('Attack needs a name and a range of at least 5 ft.'); return; }
      try { await store.write(`${base}/${newAttackKey()}`, attack); showPopover(); } catch (e) { toast(e.message); }
    };
  }

  // Spawn at the center of the DM's current view, clamped to map bounds.
  function spawn(libId, lib) {
    if (!ctx.viewMapId) { toast('No active map.'); return; }
    const vp = document.querySelector('#viewport').getBoundingClientRect();
    const c = screenToWorld(vp.width / 2, vp.height / 2, ctx.world.view);
    const x = Math.max(0, Math.min(ctx.mapSize.w, c.x));
    const y = Math.max(0, Math.min(ctx.mapSize.h, c.y));
    store.write(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${crypto.randomUUID().replaceAll('-', '')}`,
      { libRef: libId, size: 1, x, y, hp: { cur: lib.defaultMaxHp, max: lib.defaultMaxHp }, hpVisible: false });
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
      || '<div class="disabled">No attacks<small>Add some in 👾 Monsters</small></div>'}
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
            hp: { cur: maxHp, max: maxHp } });
      }
      if (a === 'kill') killMonster(id).catch(err => toast(err.message));
      if (a === 'delete') store.del(base);
      if (a?.startsWith('s')) store.patch(base, { size: Number(a.slice(1)) });
      close();
    };
  }

  return { showPopover, bindTokenMenus };
}
