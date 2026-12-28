// The lingering spells of the room on screen (js/spells.js). They lie on the map
// and the NPCs, above the room's light so that a fire shows in the dark, but
// under the fog and never past the map's edge: a player sees only the part on
// revealed squares, so one gives away nothing about hidden map.
import { ctx } from '../campaign.js';
import { spellBox } from '../spells.js';
import { roomSpells } from '../spellOps.js';
import { leftText } from '../conditions.js';
import { paintSpell } from '../spellArt.js';

const END_MS = 600; // .spell.ending in app.css

export function createSpellLayer(worldEl, fogEl) {
  const el = document.createElement('div');
  el.id = 'spells';
  worldEl.insertBefore(el, fogEl);
  const shown = new Map(); // id → { node, drawn, place }
  let room = null;

  function render() {
    el.classList.toggle('for-dm', ctx.role?.kind === 'dm'); // clouds are thinner: the DM has to find the NPCs in them
    const moved = room !== ctx.viewMapId;
    if (moved) { el.replaceChildren(); shown.clear(); room = ctx.viewMapId; }
    const cell = ctx.grid?.cellPx;
    const list = room && cell > 0 ? roomSpells() : [];
    const now = new Set(list.map(s => s.id));
    for (const [id, { node }] of shown) {
      if (now.has(id)) continue;
      shown.delete(id);
      node.classList.add('ending');
      setTimeout(() => node.remove(), END_MS);
    }
    for (const s of list) {
      const box = spellBox(s, ctx.grid);
      // Drawn again only when its looks change, so that nothing starts anew each time the map is written.
      const drawn = [s.look, s.shape, box.w.toFixed(1), box.h.toFixed(1), cell].join();
      let it = shown.get(s.id);
      if (it?.drawn !== drawn) {
        const node = build(s, box, cell);
        if (it) it.node.replaceWith(node); else el.append(node);
        it = { node, drawn };
        shown.set(s.id, it);
      }
      it.node.style.left = `${box.x}px`;
      it.node.style.top = `${box.y}px`;
      const [area, name] = it.node.children;
      area.style.rotate = `${box.turn}rad`;
      name.textContent = [s.name, leftText(s.left)].filter(Boolean).join(' · ');
    }
  }

  function build(s, box, cell) {
    const node = document.createElement('div'), area = document.createElement('div'), name = document.createElement('b');
    node.className = `spell ${s.shape}`;
    node.dataset.spell = s.id;
    node.dataset.look = s.look;
    node.style.cssText = `width:${box.w}px;height:${box.h}px;--cell:${cell}px`;
    area.append(...paintSpell(s.look, s.shape, box.w / cell, box.h / cell));
    node.append(area, name);
    return node;
  }

  return { render };
}
