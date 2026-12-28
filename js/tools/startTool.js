// DM-only. Moves the start tile, where a character who comes into the room is
// put. It is marked while the tool is on; a click on another square moves it.
// Whoever is in the room already stays where they are.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { cellOf, cellRect } from '../geometry.js';
import { insideMap } from '../walls.js';
import { recordMove } from '../moves.js';
import { clickPoint } from './clickPoint.js';

export function createStartTool(rail) {
  const active = () => rail === ctx.rail && rail.getTool() === 'start' && ctx.role?.kind === 'dm' && Boolean(ctx.grid);
  const mark = document.createElement('div');
  mark.className = 'start-tile';
  mark.hidden = true;
  ctx.world.el.appendChild(mark);

  // The tool, the room on screen, its grid or its start tile changed.
  function refresh() {
    mark.hidden = !active() || !ctx.startTile;
    if (mark.hidden) return;
    const r = cellRect(ctx.startTile.col, ctx.startTile.row, ctx.grid);
    mark.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
  }

  function pointerHandler(e) {
    if (!active()) return false;
    const mapId = ctx.viewMapId;
    return clickPoint(e, p => {
      if (!active() || ctx.viewMapId !== mapId) return;
      if (!insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h)) { toast('That spot is off the map.'); return; }
      const tile = cellOf(p.x, p.y, ctx.grid), before = ctx.startTile;
      if (before && before.col === tile.col && before.row === tile.row) return;
      const at = `campaigns/${ctx.cid}/maps/${mapId}`;
      store.write(`${at}/startTile`, tile).catch(err => toast(err.message));
      recordMove({ kind: 'restore', path: `${at}/startTile`, needs: `${at}/grid`, value: before, label: 'moving the start tile' });
    });
  }

  const showOptions = () => rail.showOptions(p => {
    p.innerHTML = '<b>Start tile</b><small>Click the square where characters who join or come into this room appear</small>';
  });

  return { pointerHandler, showOptions, refresh, dispose: () => mark.remove() };
}
