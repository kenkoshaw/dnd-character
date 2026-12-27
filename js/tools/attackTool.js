import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, toast, fallbackRoom } from '../campaign.js';
import { cellKey } from '../geometry.js';
import { roomOf } from '../rooms.js';
import {
  aimProblem, computeAim, visibleMonsterTargets, characterTargets, inTheWay, computeAreaAim, computeHelpAim, helps, chosenEffect, chosenLook, characterLook, fxEvent, FX_LIFETIME_MS,
} from '../attack.js';
import { areaText, fromSelf } from '../area.js';

const NS = 'http://www.w3.org/2000/svg';
const COLOR = '#ff6a4a';
const RING = '#ffd23f';

// A placed area (area.js) as an SVG path.
function outline({ circle: c, points }) {
  if (points) return `M${points.map(p => `${p.x},${p.y}`).join('L')}Z`;
  return `M${c.x - c.r},${c.y}a${c.r},${c.r} 0 1 0 ${2 * c.r},0a${c.r},${c.r} 0 1 0 ${-2 * c.r},0Z`;
}

// Aim mode. start(attacker, attack) (attacker {kind:'char'|'monster', id})
// puts a line from the attacker to the pointer: solid to normal range,
// dashed to long range, stopped by walls, fog (players) and the first
// target; an area attack (area.js) shows its area instead of stopping at
// tokens, and one that helps (attack.js) goes to the friend under the pointer,
// or yourself. Every token it would hit lights up. Click fires, Esc or right-click
// cancels. Nothing runs while not aiming.
// start's onEnd runs once when the aim is over, fired or not; start returns a
// function that cancels this aim, or null when it can't be aimed now.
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

  function start(attacker, attack, onEnd = null) {
    if (rail !== ctx.rail || !attack || !attacker) return null;
    const me = whereIs(attacker);
    const problem = aimProblem({ role: ctx.role, attacker, attackerMap: me?.mapId ?? null, viewMapId: ctx.viewMapId });
    if (problem || !ctx.grid) { toast(problem || 'No map to aim on yet.'); return null; }
    end();
    rail.closeExclusive(); // one thing at a time on the map
    if (rail.getTool()) rail.setTool(null);
    aim = { attacker, attack, mapId: ctx.viewMapId, last: null, frame: 0, svg: makeSvg(), off: [], onEnd };
    const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); aim.off.push(() => target.removeEventListener(type, fn, opt)); };
    aim.off.push(ctx.world.registerHandler(onPointerDown));
    on(viewport, 'pointermove', onMove, { passive: true });
    on(viewport, 'wheel', onMove, { passive: true }); // zooming moves the map under a still pointer
    on(window, 'keydown', onKey);
    on(window, 'contextmenu', onContext, true);
    viewport.classList.add('aiming');
    ctx.world.el.appendChild(aim.svg.root);
    const mine = aim;
    return () => { if (aim === mine) end(); };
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
      area: el('path', { fill: COLOR, 'fill-opacity': 0.16, stroke: COLOR, 'stroke-opacity': 0.7 }),
      hits: root.appendChild(document.createElementNS(NS, 'g')),
      label: el('text', { fill: '#fff', 'paint-order': 'stroke', stroke: '#000' }),
    };
  }

  // Everything the aim needs from the current board, for a pointer at world point p.
  // null when it can no longer be aimed (attacker gone or moved room, view changed).
  function compute(p) {
    const me = whereIs(aim.attacker);
    if (rail !== ctx.rail || !ctx.role || !me || me.mapId !== aim.mapId || ctx.viewMapId !== aim.mapId || !ctx.grid) return null;
    const player = aim.attacker.kind === 'char';
    // Nobody hits a token they can't see: a ring would give it away.
    const others = list => list.filter(t => !(t.kind === aim.attacker.kind && t.id === aim.attacker.id));
    const monsters = others(visibleMonsterTargets(ctx.monsterData, ctx.monsterLib, ctx.grid, player ? ctx.revealed : null));
    const chars = others(characterTargets(ctx.characters, ctx.viewMapId, fallbackRoom(), ctx.grid));
    const aimed = {
      from: me.pos, pointer: p, attack: aim.attack, extraCells: me.extra, grid: ctx.grid, walls: ctx.walls,
      isOpen: player ? (col, row) => ctx.revealed.has(cellKey(col, row)) : undefined, // the DM's monsters ignore fog
    };
    const { effect, look } = chosen();
    const { area } = aim.attack, help = helps(aim.attack, effect);
    const self = { ...aim.attacker, x: me.pos.x, y: me.pos.y, r: (0.45 + me.extra) * ctx.grid.cellPx };
    // A player can't push another player's character (pushOps.js).
    const pushes = t => Boolean(aim.attack.push) && !help && !(player && t.kind === 'char');
    if (area) {
      // One that helps reaches your own side only. Where you aim it, it can catch yourself.
      const reached = help ? (player ? chars : monsters) : [...monsters, ...chars];
      const result = computeAreaAim({ ...aimed, targets: help || !fromSelf(area) ? [...reached, self] : reached });
      return { me, result, lit: result.caught, push: result.caught.some(pushes) ? aim.attack.push : 0, pushes, effect, look, help, lands: true };
    }
    if (help) {
      const all = [...monsters, ...chars], result = computeHelpAim({ ...aimed, self, targets: all });
      const hit = [...all, self].find(t => t.kind === result.target?.kind && t.id === result.target?.id);
      return { me, result, hit, lit: hit ? [hit] : [], push: 0, pushes, effect, look, help, lands: false };
    }
    const targets = player ? inTheWay(monsters, chars, p) : inTheWay(chars, monsters, p);
    const result = computeAim({ ...aimed, targets });
    const hit = targets.find(t => t.kind === result.target?.kind && t.id === result.target?.id);
    return { me, result, hit, lit: hit ? [hit] : [], push: hit && pushes(hit) ? aim.attack.push : 0, pushes, effect, look, lands: !hit && result.stoppedBy === 'wall' };
  }

  // The effect it will play and how that looks, as they are now.
  function chosen() {
    const { attacker, attack } = aim;
    if (attacker.kind !== 'char') return { effect: chosenEffect(attack.effect, attack), look: chosenLook(attack) };
    const ch = ctx.characters[attacker.id];
    return { effect: chosenEffect(ch?.attackFx?.[attack.key], attack), look: characterLook(ch, attack.key) };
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
    const { solid, dashed, area, hits, label } = aim.svg;
    const { me, result: r } = c;
    const z = ctx.world.view.zoom;
    const set = (e, attrs) => { for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.style.display = ''; };
    const { attack } = aim, self = fromSelf(attack.area);
    if (self) solid.style.display = 'none';
    else set(solid, { x1: me.pos.x, y1: me.pos.y, x2: r.solidEnd.x, y2: r.solidEnd.y, 'stroke-width': 4 / z });
    if (!self && (r.solidEnd.x !== r.end.x || r.solidEnd.y !== r.end.y))
      set(dashed, { x1: r.solidEnd.x, y1: r.solidEnd.y, x2: r.end.x, y2: r.end.y, 'stroke-width': 4 / z, 'stroke-dasharray': `${10 / z} ${7 / z}` });
    else dashed.style.display = 'none';
    if (r.place) set(area, { d: outline(r.place), 'stroke-width': 2 / z });
    else area.style.display = 'none';
    const { lit } = c;
    while (hits.childElementCount > lit.length) hits.lastChild.remove();
    while (hits.childElementCount < lit.length) hits.appendChild(document.createElementNS(NS, 'circle'));
    lit.forEach((t, i) => set(hits.children[i], { cx: t.x, cy: t.y, r: t.r + 5 / z, 'stroke-width': 4 / z, stroke: RING, fill: RING, 'fill-opacity': 0.28 }));
    set(label, { x: r.end.x + 14 / z, y: r.end.y - 14 / z, 'font-size': 18 / z, 'stroke-width': 3 / z });
    label.textContent = [
      attack.name, self ? '' : `${r.ft} ft`, areaText(attack.area), r.longRange ? 'disadv.' : '',
      attack.area ? `hits ${lit.length}` : '', c.push ? `push ${c.push} ft` : '',
    ].filter(Boolean).join(' · ');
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
  // Lifting on the attacker's own token (unless it helps), or the system cancelling, cancels.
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
      if (onSelf && !c.help) end(); else fire(ev);
    });
    const cancel = ev => { if (mine(ev)) end(); };
    on('pointercancel', cancel);
    on('lostpointercapture', cancel);
    onMove(e);
  }

  // The click that follows the press must not reach the token under the pointer
  // (it would open that token's board).
  function swallowNextClick() {
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true), 500);
  }

  function fire(e) {
    const c = compute(ctx.world.toWorld(e));
    const { attack, mapId } = aim;
    if (!c) { end(); return; }
    const ev = fxEvent({
      sid: sessionId, mapId, from: c.me.pos, to: c.result.landing, effect: c.effect, ...c.look, sound: attack.sound,
      target: c.result.target, lands: c.lands, help: c.help, caught: attack.area ? c.lit.map(t => (c.pushes(t) ? t : { kind: t.kind, id: t.id })) : [], attackName: attack.name, uid: ctx.uid, at: store.serverNow(),
      push: c.push, targetAt: c.hit,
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
    const { onEnd } = aim;
    aim = null;
    onEnd?.();
  }

  return { start, cancel: end, dispose: end };
}
