import { ctx } from '../campaign.js';
import * as store from '../store.js';
import { playEffect, hitReaction } from '../fx/effects.js';
import { playableEvent } from '../attack.js';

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
    playEffect(el, ev.effect, ev.from, ev.to, { cellPx: ctx.grid.cellPx, hit: targetId !== null }).then(() => {
      if (targetId === null || ctx.viewMapId !== mapId) return; // looking at another room by now
      const kind = ev.targetKind === 'monster' ? 'monster' : 'char';
      const attr = kind === 'monster' ? 'data-monster-id' : 'data-char-id';
      hitReaction(ctx.world.el.querySelector(`[${attr}="${CSS.escape(targetId)}"]`), `${kind}:${targetId}`); // null when not drawn (fogged)
    });
  }

  return { el, play };
}
