// A click on the map that leaves dragging to the map: for a press handler that
// wants a point and lets everything else pan.
import { ctx } from '../campaign.js';

export const CLICK_PX = 5; // screen px the pointer may wander and still be a click

// done({x, y}): let go where it was pressed, in map px. → what the handler returns
export function clickPoint(e, done) {
  const up = ev => {
    removeEventListener('pointerup', up);
    if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK_PX) done(ctx.world.toWorld(ev));
  };
  addEventListener('pointerup', up);
  return 'pan';
}
