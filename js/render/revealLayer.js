// Prepared reveals on the Dungeon Master's map: their squares in gold and their
// NPCs half see-through. Drawn only while the panel or the tool is open.
import { ctx } from '../campaign.js';
import { areaPaths } from '../reveals.js';
import { enemyRingSvg } from '../hpRing.js';
import { esc } from '../ui/esc.js';

export function createRevealLayer() {
  const el = document.createElement('div');
  el.id = 'reveals';
  ctx.world.el.insertBefore(el, ctx.layers.tokens.charsEl); // above the fog, under the characters

  // list: [{id, name, cells, npcs}]; lit: the reveal, picked: the NPC to stand out
  function draw(list, { lit = null, picked = null } = {}) {
    if (!list.length || ctx.role?.kind !== 'dm' || !(ctx.grid?.cellPx > 0)) { clear(); return; }
    const cell = ctx.grid.cellPx;
    el.innerHTML = list.map(r => {
      const { fill, outline, corner } = areaPaths(Object.keys(r.cells), ctx.grid);
      const first = corner || Object.values(r.npcs)[0];
      const npcs = Object.entries(r.npcs).map(([id, n]) => {
        const lib = ctx.monsterLib?.[n.libRef], side = cell * Number(n.size);
        return !lib ? '' : `<div class="place-token reveal-npc${id === picked ? ' picked' : ''}" data-npc="${esc(id)}"
          style="width:${side}px;height:${side}px;left:${n.x - side / 2}px;top:${n.y - side / 2}px"><img src="${esc(lib.imageB64)}" alt="">${enemyRingSvg()}</div>`;
      }).join('');
      return `<div class="reveal${r.id === lit ? ' lit' : ''}"><svg><path class="fill" d="${fill}"/><path d="${outline}"/></svg>
        ${first && r.name ? `<b style="left:${first.x}px;top:${first.y}px;font-size:${cell * 0.36}px">${esc(r.name)}</b>` : ''}${npcs}</div>`;
    }).join('');
  }
  const clear = () => { el.replaceChildren(); };

  return { draw, clear, dispose: () => el.remove() };
}
