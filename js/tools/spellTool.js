// Puts the outline of a lingering spell on the pointer (hold.js). A click places
// a circle or a square; a wall is pulled from one end to the other.
import { ctx, toast } from '../campaign.js';
import { cellOf, cellKey } from '../geometry.js';
import { insideMap } from '../walls.js';
import { holdOnPointer } from './hold.js';
import { snapSpell, pullWall, spellBox } from '../spells.js';

// spell: from cleanChoice (spells.js). onPlace({x, y, x2?, y2?}) → the function
// that puts it away, or null when there is no map. onEnd as in hold.js.
export function holdSpell(rail, spell, onPlace, onEnd = () => {}) {
  if (rail !== ctx.rail || !ctx.role) return null;
  if (!ctx.viewMapId || !ctx.grid) { toast('Open a room with a map first.'); return null; }
  const outline = document.createElement('div');
  outline.className = 'spell-outline';
  outline.hidden = true;
  outline.append(document.createElement('b'));
  ctx.world.el.appendChild(outline);

  const wall = spell.shape === 'wall';
  // A player places one where they can see. The answer is the same for hidden
  // map and for no map, so trying tells them nothing.
  const mayGo = p => {
    if (ctx.role?.kind === 'dm') return insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
    const c = cellOf(p.x, p.y, ctx.grid);
    return ctx.revealed.has(cellKey(c.col, c.row));
  };

  const end = holdOnPointer(rail, {
    pull: wall,
    draw(p, from) {
      outline.hidden = !p;
      if (!p) return;
      const at = wall ? pullWall(spell, from || p, p, ctx.grid) : snapSpell(spell, p, ctx.grid);
      const box = spellBox({ ...spell, ...at }, ctx.grid);
      outline.className = `spell-outline ${spell.shape}`;
      // a wall not pulled yet shows as a dot where it would begin
      const w = Math.max(box.w, wall ? box.h : 0), x = box.x - (w - box.w) / 2;
      outline.style.cssText = `left:${x}px;top:${box.y}px;width:${w}px;height:${box.h}px;rotate:${box.turn}rad;--px:${1 / ctx.world.view.zoom}px`;
      outline.firstChild.textContent = wall && from ? `${at.ft} ft` : '';
    },
    drop(p, from) {
      if (!mayGo(p) || !mayGo(from)) {
        toast(ctx.role?.kind === 'dm' ? 'That spot is off the map.' : 'Pick a spot you can see.');
        return false;
      }
      if (!wall) { onPlace(snapSpell(spell, p, ctx.grid)); return true; }
      const { ft, ...at } = pullWall(spell, from, p, ctx.grid);
      if (ft < 5) { toast('Press at one end of the wall, pull to the other and let go.'); return false; }
      onPlace(at);
      return true;
    },
    onEnd() { outline.remove(); onEnd(); },
  });
  toast(wall ? `Press where ${spell.name} begins and pull to where it ends. Esc cancels.` : `Click the map to place ${spell.name}. Esc cancels.`);
  return end;
}
