// Plays the light that spreads into newly revealed squares (spread.js), for
// players only. While it goes on, ctx.revealed holds just the squares it has
// reached: what stands on the others can't be seen, pointed at or aimed at yet.
import { planSpread, spreadMs, frontAt, isReached } from './spread.js';
import { revealedArea } from './fogLogic.js';
import { sameKeys } from './walls.js';

const REACHED_EVERY_MS = 100; // tokens and panels are redrawn no more often than this

// onFrame(): the light has moved on; onReached(open): it has got to more squares.
export function createSpreadPlay({ onFrame, onReached }) {
  let goal = null, shown = ''; // everything revealed, and in which room and grid
  let run = null, frame = 0;

  function stop() {
    cancelAnimationFrame(frame);
    run = null;
  }

  function tick() {
    const now = performance.now(), { plan } = run, ms = now - run.start, over = ms >= run.ms;
    run.front = frontAt(ms, run.ms, plan.far);
    if (over || now - run.reachedAt >= REACHED_EVERY_MS) {
      const more = plan.cells.filter(k => !run.open.has(k) && (over || isReached(plan.reachedAt.get(k), run.front)));
      if (more.length) { run.open = new Set([...run.open, ...more]); run.reachedAt = now; }
      if (over) stop(); else frame = requestAnimationFrame(tick);
      if (more.length || over) onReached(over ? goal : run.open);
    } else frame = requestAnimationFrame(tick);
    onFrame();
  }

  return {
    // The room was read: revealed is what is open in it now. Squares that are
    // new since the last time light up, unless the room or its grid is new too.
    // from: where the player's character stands, in squares (see planSpread).
    // fresh: the room has just opened round it, so all of it lights up.
    // → the squares that count as revealed for now.
    next({ room, revealed, walls, grid, mapW, mapH, animate, from = null, fresh = false }) {
      const here = [room, grid?.cellPx, grid?.offX, grid?.offY, mapW, mapH].join();
      const follows = animate && (fresh || (goal && here === shown)) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (run && follows && sameKeys(goal, revealed)) return run.open;
      const before = new Set(fresh ? [] : [...(run ? run.open : goal || [])].filter(k => revealed.has(k)));
      stop();
      goal = revealed;
      shown = here;
      const plan = follows && grid?.cellPx > 0 ? planSpread({ before, after: revealed, walls, grid, mapW, mapH, from }) : null;
      if (!plan) return revealed;
      const now = performance.now();
      run = {
        plan, open: before, front: 0, start: now, reachedAt: now, ms: spreadMs(plan.far),
        from: revealedArea(before, grid, mapW, mapH), to: revealedArea(revealed, grid, mapW, mapH),
      };
      frame = requestAnimationFrame(tick);
      return before;
    },
    // What to draw over the fog now: {plan, front}, or null.
    now: () => run,
    // How far a player may look meanwhile: it widens with the light. null: no light is spreading.
    area() {
      if (!run) return null;
      const { from, to } = run, part = run.front / frontAt(1, 1, run.plan.far);
      if (!from) return to;
      return Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, from[k] + (to[k] - from[k]) * part]));
    },
    // Another role: show it all → every revealed square, or null when none was spreading.
    finish() {
      if (!run) return null;
      stop();
      return goal;
    },
    // Another room, or none.
    reset() { stop(); goal = null; },
  };
}
