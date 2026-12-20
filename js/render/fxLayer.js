import { ctx } from '../campaign.js';
import * as store from '../store.js';
import { playEffect, hitReaction } from '../fx/effects.js';
import { playableEvent } from '../attack.js';
import { cellOf, cellKey } from '../geometry.js';

const HIDDEN_SHOT_DELAY_MS = 300;

// World-space layer above the tokens where attack effects play. play(ev) is
// called for every fx event this browser receives; it draws only what is
// for the room being looked at and still fresh. Idle between shots.
export function createFxLayer(worldEl) {
  const el = document.createElement('div');
  el.id = 'fx';
  worldEl.appendChild(el);

  function play(ev) {
    if (!ctx.grid || !playableEvent(ev, { now: store.serverNow(), viewMapId: ctx.viewMapId })) return;
    const mapId = ev.mapId;
    const targetId = ev.targetId == null ? null : String(ev.targetId);
    const react = () => {
      if (targetId === null || ctx.viewMapId !== mapId) return; // looking at another room by now
      const kind = ev.targetKind === 'monster' ? 'monster' : 'char';
      const attr = kind === 'monster' ? 'data-monster-id' : 'data-char-id';
      hitReaction(ctx.world.el.querySelector(`[${attr}="${CSS.escape(targetId)}"]`), `${kind}:${targetId}`); // null when not drawn (fogged)
    };
    // A shot from a fogged square would give a hidden monster away: players
    // see no projectile, only the hit land after a short delay.
    const c = cellOf(ev.from.x, ev.from.y, ctx.grid);
    if (ctx.role?.kind !== 'dm' && !ctx.revealed.has(cellKey(c.col, c.row))) {
      if (targetId !== null) setTimeout(react, HIDDEN_SHOT_DELAY_MS);
      return;
    }
    playEffect(el, ev.effect, ev.from, ev.to, { cellPx: ctx.grid.cellPx, hit: targetId !== null }).then(react);
  }

  return { el, play };
}
