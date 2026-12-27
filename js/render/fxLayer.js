import { ctx } from '../campaign.js';
import * as store from '../store.js';
import { playEffect, playDeath, hitReaction } from '../fx/effects.js';
import { effectById } from '../fx/catalogue.js';
import { playSound, playWallSound } from '../fx/sounds.js';
import { playableEvent, eventHits, FX_MAX_AGE_MS } from '../attack.js';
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
    const hits = eventHits(ev);
    const hurt = ev.help ? [] : hits;
    const def = effectById(ev.effect);
    // strike: the effect's own sound for landing, if it has one.
    const react = strike => {
      if (ctx.viewMapId !== mapId) return; // looking at another room by now
      if (strike && (hits.length || ev.lands === true)) playSound(strike);
      else if (ev.wall === true && !hits.length) playWallSound(def.wall);
      hurt.forEach(({ kind, id }, i) => {
        const attr = kind === 'monster' ? 'data-monster-id' : 'data-char-id';
        hitReaction(ctx.world.el.querySelector(`[${attr}="${CSS.escape(id)}"]`), `${kind}:${id}`, i > 0 || Boolean(strike)); // null when not drawn (fogged)
      });
    };
    // A shot from a fogged square would give a hidden monster away: players
    // see no projectile, only the hit land after a short delay.
    const c = cellOf(ev.from.x, ev.from.y, ctx.grid);
    if (ctx.role?.kind !== 'dm' && !ctx.revealed.has(cellKey(c.col, c.row))) {
      if (hurt.length) setTimeout(() => react(null), HIDDEN_SHOT_DELAY_MS);
      return;
    }
    playEffect(el, ev.effect, ev.from, ev.to, { cellPx: ctx.grid.cellPx, hit: hits.length > 0 || ev.lands === true, look: ev }).then(() => react(def.strike));
  }

  // A monster was killed (monsterOps.js). Players see it only on a square they
  // can see, like the monster itself.
  function die(ev) {
    const image = ctx.monsterLib?.[ev.libRef]?.imageB64;
    if (!ctx.grid || ev.mapId !== ctx.viewMapId || !image || !(store.serverNow() - ev.at <= FX_MAX_AGE_MS)) return;
    if (![ev.x, ev.y, ev.size].every(Number.isFinite)) return;
    const c = cellOf(ev.x, ev.y, ctx.grid);
    if (ctx.role?.kind !== 'dm' && !ctx.revealed.has(cellKey(c.col, c.row))) return;
    playDeath(el, { x: ev.x, y: ev.y, side: ctx.grid.cellPx * ev.size, size: ev.size, image });
  }

  return { el, play, die };
}
