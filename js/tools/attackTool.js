import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, toast, fallbackRoom } from '../campaign.js';
import { cellKey, CHARACTER_SIZE } from '../geometry.js';
import { cellInMap } from '../walls.js';
import { roomOf } from '../rooms.js';
import {
  aimProblem, computeAim, visibleMonsterTargets, characterTargets, inTheWay, computeAreaAim, computeHelpAim, lineStart, helps, chosenEffect, chosenLook, characterLook, fxEvent, FX_LIFETIME_MS,
} from '../attack.js';
import { areaText, fromSelf } from '../area.js';
import { isFighting } from '../battle.js';
import { SHOVE } from '../ddb.js';
import { hasHealth, checkApplied } from '../damageOps.js';
import { askPoints } from '../ui/ask.js';
import { HOLD_MS } from '../actionKeys.js';

const NS = 'http://www.w3.org/2000/svg';
const NPC_COLOR = '#ff6a4a'; // a character aims in its ring's colour
const RING = '#ffd23f';
const LINE_WIDTH = 3.2; // px on screen, at any zoom
const LINE_OPACITY = 0.75;

// A placed area (area.js) as an SVG path.
function outline({ circle: c, points }) {
  if (points) return `M${points.map(p => `${p.x},${p.y}`).join('L')}Z`;
  return `M${c.x - c.r},${c.y}a${c.r},${c.r} 0 1 0 ${2 * c.r},0a${c.r},${c.r} 0 1 0 ${-2 * c.r},0Z`;
}

// Aim mode. start(attacker, attack) (attacker {kind:'char'|'monster', id})
// puts a line from the edge of the attacker's token towards the pointer, as far as it reaches: solid
// to normal range, dashed to long range, stopped by walls, fog (players) and the first
// target; an area attack (area.js) shows its area instead of stopping at
// tokens, and one that helps (attack.js) goes to the friend under the pointer,
// or yourself. Every token it would hit lights up. Click fires, Esc or right-click
// cancels. Nothing runs while not aiming.
// In a battle, whoever hits something types the points they rolled before it
// fires (askRolled), on their turn or not, the DM for the NPCs.
// start's onEnd runs once when the aim is over, fired or not; start returns a
// function that cancels this aim, or null when it can't be aimed now. hold aims
// for as long as an action's key is down (ui/hotkeys.js).
export function createAttackTool(rail) {
  const viewport = document.querySelector('#viewport');
  let aim = null; // while aiming: everything below, dropped in end()
  // Where the mouse is, on the map or a panel; null until it has moved.
  let mouse = null;
  const track = e => { if (e.pointerType === 'mouse') mouse = { clientX: e.clientX, clientY: e.clientY }; };
  addEventListener('pointermove', track, { passive: true, capture: true });

  // Where the attacker is now: {mapId, pos, extra, side} or null (gone or not on a map).
  // extra: squares a big token reaches beyond the usual one-square reach. side: its token's, in squares.
  function whereIs(attacker) {
    if (attacker.kind === 'char') {
      const ch = ctx.characters?.[attacker.id];
      const mapId = ch && !ch.hidden ? roomOf(ch, fallbackRoom()) : null;
      const pos = mapId && ch.positions?.[mapId];
      return pos ? { mapId, pos, extra: 0, side: CHARACTER_SIZE } : null;
    }
    const m = ctx.monsterData?.[attacker.id];
    return m ? { mapId: ctx.viewMapId, pos: { x: m.x, y: m.y }, extra: Math.max(0, ((m.size || 1) - 1) / 2), side: m.size || 1 } : null;
  }

  function start(attacker, attack, onEnd = null) {
    if (rail !== ctx.rail || !attack || !attacker) return null;
    if (ctx.inDark) { toast('Your character is in the dark.'); return null; } // an aim would show where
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

  // An action's key is down: aims towards the mouse wherever it is, a panel included.
  // Nothing shows until it has been held for a while: a tap doesn't flash the line.
  // → { fire, cancel } for when the key is let go; null when it can't be aimed.
  // One that is put on a spot (an area, healing) needs the mouse on the map.
  function hold(attacker, attack) {
    const cancel = start(attacker, attack);
    if (!cancel) return null;
    const mine = aim;
    addEventListener('pointermove', onMove, { passive: true });
    mine.off.push(() => removeEventListener('pointermove', onMove));
    const { root } = mine.svg;
    root.remove();
    const show = setTimeout(() => ctx.world.el.appendChild(root), HOLD_MS);
    mine.off.push(() => clearTimeout(show));
    if (mouse) { mine.last = mouse; draw(); }
    return {
      cancel,
      fire() {
        if (aim !== mine) return; // fired by a click, or cancelled
        const onSpot = (attack.area && !fromSelf(attack.area)) || helps(attack, chosen().effect);
        if (!mouse || (onSpot && !viewport.contains(document.elementFromPoint(mouse.clientX, mouse.clientY)))) {
          end();
          toast(onSpot ? 'Put the mouse where it should go, then press the key.' : 'Point with the mouse first, then press the key.');
          return;
        }
        aim.last = mouse;
        draw(); // it stays on the map while the damage is asked for
        if (aim) fire(mouse);
      },
    };
  }

  function makeSvg() {
    const root = document.createElementNS(NS, 'svg');
    root.id = 'aim';
    // Both parts of the line in one group, so that they don't show darker where they meet.
    const line = root.appendChild(document.createElementNS(NS, 'g'));
    line.setAttribute('opacity', LINE_OPACITY);
    const el = (tag, attrs, parent = root) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      e.style.display = 'none';
      parent.appendChild(e);
      return e;
    };
    return {
      root,
      line,
      solid: el('line', { 'stroke-linecap': 'round' }, line),
      dashed: el('line', { 'stroke-linecap': 'round' }, line),
      area: el('path', { 'fill-opacity': 0.16, 'stroke-opacity': 0.7 }),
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
      // The map's edge stops it as fog does; the DM's monsters ignore fog.
      mapSize: ctx.mapSize,
      isOpen: (col, row) => cellInMap(col, row, ctx.grid, ctx.mapSize.w, ctx.mapSize.h) && (!player || ctx.revealed.has(cellKey(col, row))),
    };
    const { effect, look } = chosen();
    const { area } = aim.attack, help = helps(aim.attack, effect);
    const self = { ...aim.attacker, x: me.pos.x, y: me.pos.y, r: (0.45 + me.extra) * ctx.grid.cellPx };
    // A player can't push another player's character (pushOps.js).
    const { push } = aim.attack; // asked again once the aim is over (fire)
    const pushes = t => Boolean(push) && !help && !(player && t.kind === 'char');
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
    const p = ctx.world.toWorld(aim.last), c = compute(p);
    if (!c) { end(); return; }
    const { solid, dashed, area, hits, label } = aim.svg;
    const { me, result: r } = c;
    const z = ctx.world.view.zoom;
    const set = (e, attrs) => { for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.style.display = ''; };
    const { attack } = aim, self = fromSelf(attack.area);
    const color = aim.attacker.kind === 'char' ? ctx.layers.tokens.ringColorOf(aim.attacker.id) : NPC_COLOR;
    const start = self ? null : lineStart(me.pos, r.solidEnd, me.side / 2 * ctx.grid.cellPx);
    if (!start) solid.style.display = 'none';
    else set(solid, { stroke: color, x1: start.x, y1: start.y, x2: r.solidEnd.x, y2: r.solidEnd.y, 'stroke-width': LINE_WIDTH / z });
    if (!self && (r.solidEnd.x !== r.end.x || r.solidEnd.y !== r.end.y))
      set(dashed, { stroke: color, x1: r.solidEnd.x, y1: r.solidEnd.y, x2: r.end.x, y2: r.end.y, 'stroke-width': LINE_WIDTH / z, 'stroke-dasharray': `${10 / z} ${7 / z}` });
    else dashed.style.display = 'none';
    if (r.place) set(area, { d: outline(r.place), fill: color, stroke: color, 'stroke-width': 2 / z });
    else area.style.display = 'none';
    const { lit } = c;
    while (hits.childElementCount > lit.length) hits.lastChild.remove();
    while (hits.childElementCount < lit.length) hits.appendChild(document.createElementNS(NS, 'circle'));
    lit.forEach((t, i) => set(hits.children[i], { cx: t.x, cy: t.y, r: t.r + 5 / z, 'stroke-width': 4 / z, stroke: RING, fill: RING, 'fill-opacity': 0.28 }));
    // By the pointer, unless the line stops before it: its far end may be off the screen.
    const far = q => Math.hypot(q.x - me.pos.x, q.y - me.pos.y), at = far(p) < far(r.end) ? p : r.end;
    set(label, { x: at.x + 14 / z, y: at.y - 14 / z, 'font-size': 18 / z, 'stroke-width': 3 / z });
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

  // Who the points must be typed for: everyone hit that has health on the board.
  function rolledFor(c) {
    if (aim.attack.key === SHOVE.key || !isFighting(ctx.battle, aim.mapId)) return [];
    return c.lit.filter(hasHealth);
  }

  // Asks for the points → [{kind, id, n}], or null when cancelled or too late.
  // The aim (svg) stays on the map meanwhile; several targets get a number there.
  async function askRolled({ attacker, attack, mapId, svg }, targets, help) {
    const nameOf = ({ kind, id }) => (kind === 'monster' ? ctx.monsterLib?.[ctx.monsterData?.[id]?.libRef]?.label || 'NPC'
      : `${ctx.characters[id]?.name || 'Character'}${attacker.kind === 'char' && id === attacker.id ? ' (you)' : ''}`);
    const z = ctx.world.view.zoom;
    if (targets.length > 1) targets.forEach((t, i) => {
      const n = svg.root.appendChild(document.createElementNS(NS, 'text'));
      for (const [k, v] of Object.entries({ x: t.x, y: t.y, fill: '#fff', stroke: '#000', 'paint-order': 'stroke', 'stroke-width': 5 / z, 'font-size': 24 / z, 'font-weight': 700, 'text-anchor': 'middle', 'dominant-baseline': 'central' })) n.setAttribute(k, v);
      n.textContent = i + 1;
    });
    svg.label.style.display = 'none';
    ctx.world.el.appendChild(svg.root);
    await new Promise(r => setTimeout(r)); // the rest of the press would take the focus from the box
    const roll = attack.dice ? ` (${attack.dice})` : '';
    const points = await askPoints(attack.name, help ? `Type how much it heals${roll}. Leave it empty if it doesn't heal.` : `Type the damage you rolled${roll}. Type 0 for a miss.`,
      targets.map(nameOf), { ok: 'Fire', optional: help });
    svg.root.remove();
    if (!points) return null;
    if (rail !== ctx.rail || !isFighting(ctx.battle, mapId)) { toast('The battle is over, so nothing was fired.'); return null; }
    return targets.map(({ kind, id }, i) => ({ kind, id, n: points[i] }));
  }

  async function fire(e) {
    const c = compute(ctx.world.toWorld(e));
    const mine = aim, { attack, mapId } = aim;
    if (!c) { end(); return; }
    const targets = rolledFor(c), { cid } = ctx;
    // A tap: while the points are typed, the rings show who is hit, without the line.
    if (!mine.svg.root.isConnected) mine.svg.line.style.display = 'none';
    end();
    const points = targets.length ? await askRolled(mine, targets, Boolean(c.help)) : [];
    if (!points) return;
    const ev = fxEvent({
      sid: sessionId, mapId, from: c.me.pos, to: c.result.landing, effect: c.effect, ...c.look,
      target: c.result.target, lands: c.lands, wall: c.lands && c.result.stoppedBy === 'wall', help: c.help, caught: attack.area ? c.lit.map(t => (c.pushes(t) ? t : { kind: t.kind, id: t.id })) : [], attackName: attack.name, uid: ctx.uid, at: store.serverNow(),
      push: c.push, targetAt: c.hit, points,
    });
    store.pushExpiring(`campaigns/${cid}/fx`, ev, FX_LIFETIME_MS)
      .then(id => { if (points.some(p => p.n)) checkApplied(cid, id); }, err => toast(err.message));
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

  function dispose() {
    end();
    removeEventListener('pointermove', track, true);
  }

  return { start, hold, cancel: end, dispose };
}
