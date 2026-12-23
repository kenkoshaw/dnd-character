import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, toast, fallbackRoom } from '../campaign.js';
import { cellKey } from '../geometry.js';
import { roomOf } from '../rooms.js';
import { boardAttacks, attackText } from '../ddb.js';
import { esc } from '../ui/esc.js';
import {
  aimProblem, computeAim, visibleMonsterTargets, characterTargets, chosenEffect, fxEvent, FX_LIFETIME_MS,
} from '../attack.js';

const NS = 'http://www.w3.org/2000/svg';
const COLOR = '#ff6a4a';
const RING = '#ffd23f';

// Aim mode. start(attacker, attack) (attacker {kind:'char'|'monster', id})
// puts a line from the attacker to the pointer: solid to normal range,
// dashed to long range, stopped by walls, fog (players) and the first
// target. Click fires, Esc or right-click cancels. Nothing runs while not aiming.
export function createAttackTool(rail) {
  const viewport = document.querySelector('#viewport');
  let aim = null; // while aiming: everything below, dropped in end()

  // Where the attacker is now: {mapId, pos, extra} or null (gone or not on a map).
  // extra: squares a big token reaches beyond the usual one-square reach.
  function whereIs(attacker) {
    if (attacker.kind === 'char') {
      const ch = ctx.characters?.[attacker.id];
      const mapId = ch && !ch.hidden ? roomOf(ch, fallbackRoom()) : null;
      const pos = mapId && ch.positions?.[mapId];
      return pos ? { mapId, pos, extra: 0 } : null;
    }
    const m = ctx.monsterData?.[attacker.id];
    return m ? { mapId: ctx.viewMapId, pos: { x: m.x, y: m.y }, extra: Math.max(0, ((m.size || 1) - 1) / 2) } : null;
  }

  function start(attacker, attack) {
    if (rail !== ctx.rail || !attack || !attacker) return;
    const me = whereIs(attacker);
    const problem = aimProblem({ role: ctx.role, attacker, attackerMap: me?.mapId ?? null, viewMapId: ctx.viewMapId });
    if (problem || !ctx.grid) { toast(problem || 'No map to aim on yet.'); return; }
    end();
    if (rail.getTool()) rail.setTool(null); // one thing at a time on the map
    aim = { attacker, attack, mapId: ctx.viewMapId, last: null, frame: 0, svg: makeSvg(), off: [] };
    const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); aim.off.push(() => target.removeEventListener(type, fn, opt)); };
    aim.off.push(ctx.world.registerHandler(onPointerDown));
    on(viewport, 'pointermove', onMove, { passive: true });
    on(viewport, 'wheel', onMove, { passive: true }); // zooming moves the map under a still pointer
    on(window, 'keydown', onKey);
    on(window, 'contextmenu', onContext, true);
    viewport.classList.add('aiming');
    ctx.world.el.appendChild(aim.svg.root);
  }

  function makeSvg() {
    const root = document.createElementNS(NS, 'svg');
    root.id = 'aim';
    const el = (tag, attrs) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      e.style.display = 'none';
      root.appendChild(e);
      return e;
    };
    return {
      root,
      solid: el('line', { stroke: COLOR, 'stroke-linecap': 'round' }),
      dashed: el('line', { stroke: COLOR, 'stroke-linecap': 'round' }),
      ring: el('circle', { fill: 'none', stroke: RING }),
      label: el('text', { fill: '#fff', 'paint-order': 'stroke', stroke: '#000' }),
    };
  }

  // Everything the aim needs from the current board, for a pointer at world point p.
  // null when it can no longer be aimed (attacker gone or moved room, view changed).
  function compute(p) {
    const me = whereIs(aim.attacker);
    if (rail !== ctx.rail || !ctx.role || !me || me.mapId !== aim.mapId || ctx.viewMapId !== aim.mapId || !ctx.grid) return null;
    const player = aim.attacker.kind === 'char';
    const targets = player
      ? visibleMonsterTargets(ctx.monsterData, ctx.monsterLib, ctx.grid, ctx.revealed)
      : characterTargets(ctx.characters, ctx.viewMapId, fallbackRoom(), ctx.grid);
    const result = computeAim({
      from: me.pos, pointer: p, attack: aim.attack, extraCells: me.extra, grid: ctx.grid, walls: ctx.walls,
      isOpen: player ? (col, row) => ctx.revealed.has(cellKey(col, row)) : undefined, // the DM's monsters ignore fog
      targets,
    });
    return { me, result, hit: targets.find(t => t.kind === result.target?.kind && t.id === result.target?.id) };
  }

  // Pointer moves are collected and drawn at most once per frame.
  function onMove(e) {
    if (e.type === 'pointermove') aim.last = { clientX: e.clientX, clientY: e.clientY };
    if (aim.last && !aim.frame) aim.frame = requestAnimationFrame(draw);
  }

  function draw() {
    if (!aim) return;
    aim.frame = 0;
    const c = compute(ctx.world.toWorld(aim.last));
    if (!c) { end(); return; }
    const { solid, dashed, ring, label } = aim.svg;
    const { me, result: r, hit } = c;
    const z = ctx.world.view.zoom;
    const set = (e, attrs) => { for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.style.display = ''; };
    set(solid, { x1: me.pos.x, y1: me.pos.y, x2: r.solidEnd.x, y2: r.solidEnd.y, 'stroke-width': 4 / z });
    if (r.solidEnd.x !== r.end.x || r.solidEnd.y !== r.end.y)
      set(dashed, { x1: r.solidEnd.x, y1: r.solidEnd.y, x2: r.end.x, y2: r.end.y, 'stroke-width': 4 / z, 'stroke-dasharray': `${10 / z} ${7 / z}` });
    else dashed.style.display = 'none';
    if (hit) set(ring, { cx: hit.x, cy: hit.y, r: hit.r + 5 / z, 'stroke-width': 3 / z });
    else ring.style.display = 'none';
    set(label, { x: r.end.x + 14 / z, y: r.end.y - 14 / z, 'font-size': 18 / z, 'stroke-width': 3 / z });
    label.textContent = `${aim.attack.name} · ${r.ft} ft${r.longRange ? ' · long range' : ''}`;
  }

  // Mouse: a press fires (left button) or is swallowed: no pan, no token drag.
  // Touch has no hover, so a press starts the aim, moving the finger updates
  // the line and lifting fires (see aimWithFinger).
  function onPointerDown(e) {
    if (!aim) return false;
    if (e.pointerType !== 'mouse') { aimWithFinger(e); return true; }
    if (e.button === 0 && !e.ctrlKey) fire(e);
    // (Mac Ctrl+click is a right-click: the contextmenu event that follows cancels.)
    swallowNextClick();
    return true;
  }

  // Touch/pen aiming for the pointer that pressed. The viewport captures it, so
  // moves (already drawn by onMove) and the release keep arriving off the map.
  // Lifting on the attacker's own token, or the system cancelling, cancels.
  function aimWithFinger(e) {
    if (aim.finger != null) return; // a second finger does nothing
    aim.finger = e.pointerId;
    aim.last = { clientX: e.clientX, clientY: e.clientY };
    try { viewport.setPointerCapture(e.pointerId); } catch {}
    const mine = ev => ev.pointerId === aim?.finger;
    const on = (type, fn) => { viewport.addEventListener(type, fn); aim.off.push(() => viewport.removeEventListener(type, fn)); };
    on('pointerup', ev => {
      if (!mine(ev)) return;
      swallowNextClick();
      const w = ctx.world.toWorld(ev);
      const c = compute(w);
      const onSelf = c && Math.hypot(w.x - c.me.pos.x, w.y - c.me.pos.y) < (0.45 + c.me.extra) * ctx.grid.cellPx;
      if (onSelf) end(); else fire(ev);
    });
    const cancel = ev => { if (mine(ev)) end(); };
    on('pointercancel', cancel);
    on('lostpointercapture', cancel);
    onMove(e);
  }

  // The click that follows the press must not reach the token under the pointer
  // (it would open a monster's HP panel).
  function swallowNextClick() {
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true), 500);
  }

  function fire(e) {
    const c = compute(ctx.world.toWorld(e));
    const { attacker, attack, mapId } = aim;
    if (!c) { end(); return; }
    const saved = attacker.kind === 'char' ? ctx.characters[attacker.id]?.attackFx?.[attack.key] : attack.effect;
    const ev = fxEvent({
      sid: sessionId, mapId, from: c.me.pos, to: c.result.end, effect: chosenEffect(saved, attack),
      target: c.result.target, attackName: attack.name, uid: ctx.uid, at: store.serverNow(),
    });
    end();
    store.pushExpiring(`campaigns/${ctx.cid}/fx`, ev, FX_LIFETIME_MS).catch(err => toast(err.message));
  }

  const onKey = e => { if (e.key === 'Escape') end(); };
  const onContext = e => { e.preventDefault(); e.stopPropagation(); end(); }; // right-click cancels; no menu

  function end() {
    if (!aim) return;
    cancelAnimationFrame(aim.frame);
    aim.off.forEach(f => f());
    aim.svg.root.remove();
    viewport.classList.remove('aiming');
    aim = null;
  }

  // ⚔ top bar button (players): my attacks as buttons.
  function showPopover() {
    const charId = ctx.role?.kind === 'char' ? ctx.role.charId : null;
    const ch = ctx.characters?.[charId];
    if (!ch) return;
    const list = boardAttacks(ch);
    rail.showPopover(p => {
      p.innerHTML = `<h3>Attack</h3>
        <ul class="card-attacks">${list.map(a =>
          `<li><button class="card-attack" data-key="${esc(a.key)}">${esc(attackText(a))}</button></li>`).join('')}</ul>
        <div class="help">Pick an attack, aim with the mouse and click to fire. Esc or right-click cancels. On touch, press and drag to aim, lift to fire, or lift on your own token to cancel.</div>`;
      p.querySelectorAll('.card-attack').forEach(b => b.addEventListener('click', () => {
        rail.closePopover();
        start({ kind: 'char', id: charId }, list.find(a => a.key === b.dataset.key));
      }));
    }, { side: 'right', name: 'attack' });
  }

  return { start, cancel: end, showPopover, dispose: end };
}
