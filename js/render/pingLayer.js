import { ctx } from '../campaign.js';
import * as store from '../store.js';
import { playSound } from '../fx/sounds.js';
import { pingTimeLeft, pingColor, PING_NAME_MAX } from '../ping.js';

const MIN_SCREEN_PX = 44; // a pin never looks smaller than this, however far out the zoom
const FADE_MS = 300;

// A map pin (upside-down teardrop) whose tip is the pinged point.
const PIN = `<svg viewBox="0 0 24 32" aria-hidden="true">
  <path d="M12 31C12 31 2 18.5 2 11.5a10 10 0 1 1 20 0C22 18.5 12 31 12 31z"/>
  <circle cx="12" cy="11.5" r="4"/>
</svg>`;

// World-space layer above everything on the map. show(ev) is called for every
// ping event this browser receives; a player's new ping replaces their last.
export function createPingLayer(worldEl) {
  const el = document.createElement('div');
  el.id = 'pings';
  worldEl.appendChild(el);
  const live = new Map(); // by (uid) → { node, timer }

  function drop(by) {
    const p = live.get(by);
    if (!p) return;
    clearTimeout(p.timer);
    p.node.remove();
    live.delete(by);
  }

  function show(ev) {
    if (!ctx.grid) return;
    const left = pingTimeLeft(ev, { now: store.serverNow(), viewMapId: ctx.viewMapId });
    if (!left) return;
    drop(ev.by);
    const node = document.createElement('div');
    node.className = 'ping';
    const size = Math.max(ctx.grid.cellPx * 1.1, MIN_SCREEN_PX / ctx.world.view.zoom);
    node.style.left = `${ev.x}px`;
    node.style.top = `${ev.y}px`;
    node.style.setProperty('--ping-size', `${size}px`);
    node.style.setProperty('--ping-color', pingColor(ev.color));
    node.style.setProperty('--ping-fade-delay', `${Math.max(0, left - FADE_MS)}ms`);
    node.innerHTML = `<i></i>${PIN}<span></span>`;
    node.querySelector('span').textContent = typeof ev.name === 'string' ? ev.name.slice(0, PING_NAME_MAX) : '';
    el.appendChild(node);
    playSound('board/ping');
    live.set(ev.by, { node, timer: setTimeout(() => drop(ev.by), left) });
  }

  // Pins belong to one room: a room switch clears them.
  function clear() { [...live.keys()].forEach(drop); }

  return { show, clear };
}
