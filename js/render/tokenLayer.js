import { cellRect, cellOf, cellKey, distanceFt, CHARACTER_SIZE } from '../geometry.js';
import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, fallbackRoom, toast } from '../campaign.js';
import { roomOf, moveUpdate } from '../rooms.js';
import { recordMove } from '../moves.js';
import { myMove, monsterMoveNow, spendMove } from '../battleOps.js';
import { charKey, monsterKey, walkSpeed } from '../battle.js';
import { slideTo, wallClearance } from '../walls.js';
import { portalEntered, portalPressed, cameInDark } from '../portals.js';
import { goThrough } from '../portalOps.js';
import { esc } from '../ui/esc.js';
import { ringSvg, ringColor, enemyRingSvg } from '../hpRing.js';
import { effective, tokenImage, hpText } from '../ddb.js';
import { resumeHit } from '../fx/effects.js';
import { playMoveSound } from '../fx/sounds.js';
import { eventPushes, playableEvent, FX_MAX_AGE_MS } from '../attack.js';
import { conditionsOf } from '../conditionOps.js';
import { leftText } from '../conditions.js';
import { conditionsSvg, conditionClasses } from '../conditionArt.js';
import { drift, driftAt, driftMs, driftDone, DRIFT_EASING } from '../drift.js';

const THROTTLE_MS = 100;
const CLICK_SLOP_PX = 5;     // a press that moves further than this is a drag
const HEARD_MOVING = ['char']; // whose moves have footsteps: add 'monster' for NPCs
const HOLD_MS = 500;         // on a touch screen a longer press is a ping (pingTool.js)

// onMoved(): a character may stand somewhere else now, or is about to drift there.
export function createTokenLayer(worldEl, { onMoved = () => {} } = {}) {
  const monstersEl = document.createElement('div');
  monstersEl.id = 'monsters';
  const charsEl = document.createElement('div');
  charsEl.id = 'characters';
  worldEl.appendChild(monstersEl); // fog canvas (Task 12) inserts between these
  worldEl.appendChild(charsEl);

  const tooltip = document.createElement('div');
  tooltip.className = 'tooltip';
  tooltip.style.display = 'none';
  document.body.appendChild(tooltip);
  let tipOwner = null;
  let hideTimer = null;
  let pointer = { x: -1, y: -1 };
  const track = e => { pointer = { x: e.clientX, y: e.clientY }; };
  addEventListener('pointermove', track, { passive: true });
  // Panning, zooming and dragging move tokens away from a tooltip.
  const viewport = document.querySelector('#viewport') || document;
  viewport.addEventListener('pointerdown', () => hideTip());
  viewport.addEventListener('wheel', () => hideTip(), { passive: true });

  // A plain click on a token opens its board (tokenBoard.js); moving first is
  // a drag. Judged here, from press to release, because a press can also pan
  // the map or be replaced by a redraw. Not while a tool or an aim has the map.
  let press = null;
  viewport.addEventListener('pointerdown', e => {
    press = null;
    const el = e.target.closest?.('.token');
    if (!el || e.button !== 0 || e.ctrlKey || e.metaKey || viewport.classList.contains('aiming')
      || !ctx.role || ctx.rail?.getTool() || ctx.rail?.hasExclusive()) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), who: whoIs(el) };
  }, true);
  viewport.addEventListener('pointerup', e => {
    const p = press;
    press = null;
    if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP_PX) return;
    if (e.pointerType === 'touch' && performance.now() - p.at > HOLD_MS) return;
    ctx.openBoard?.(p.who);
  }, true);
  const whoIs = el => (el.dataset.charId ? { kind: 'char', id: el.dataset.charId } : { kind: 'monster', id: el.dataset.monsterId });
  const elementOf = who => worldEl.querySelector(`[data-${who.kind === 'char' ? 'char' : 'monster'}-id="${CSS.escape(who.id)}"]`);

  // What each token on the map was last drawn from. Every change to any token or
  // to the map comes by here, so an element is built anew only when its own looks
  // changed; one that only moved is moved.
  const drawn = new Map(); // 'char:<id>' | 'monster:<id>' → { el, look: [values], drift, playing: its animation }
  // look: everything its element is made of but its place. build() → a new element.
  // tip: what its tooltip says; d: its drift, or null. → { el, drift, playing }
  function show(layer, key, look, { x, y, side, turn, tip, build }, d) {
    let it = drawn.get(key);
    if (!it?.el.isConnected || it.look?.length !== look.length || it.look.some((v, i) => v !== look[i])) {
      it?.el.remove();
      it = { el: build(), look, drift: null, playing: null };
      drawn.set(key, it);
      const { el } = it;
      el.style.width = el.style.height = `${side}px`;
      layer.append(el);
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTipSoon);
      resumeHit(el, key); // a rebuild must not cut a running hit shake short
    }
    const { el } = it, [kind, ...id] = key.split(':');
    el.tipHtml = tip;
    el.classList.toggle('turn', turn);
    el.classList.toggle('selected', selected?.kind === kind && selected.id === id.join(':'));
    el.style.left = `${x - side / 2}px`;
    el.style.top = `${y - side / 2}px`;
    if (it.drift !== d) {
      it.playing?.cancel();
      it.drift = d;
      it.playing = d && playDrift(el, d);
    }
    return it;
  }
  // All of one kind have been shown: the others come off the map, and these lie
  // over each other in the order of `shown` (their keys). Only what is out of
  // place is moved, as that starts an element's loops anew. The dragged one,
  // which isn't among them, stays where it is.
  function finishLayer(layer, kind, shown) {
    const held = draggingId ? drawn.get(`${kind}:${draggingId}`)?.el : null, past = el => (el && el === held ? el.nextSibling : el);
    for (const [key, { el }] of drawn) if (key.startsWith(`${kind}:`) && !shown.has(key) && el !== held) { el.remove(); drawn.delete(key); }
    let at = past(layer.firstChild);
    for (const key of shown) {
      const { el } = drawn.get(key);
      if (el === at) at = past(at.nextSibling); else layer.insertBefore(el, at);
    }
  }

  // The token whose board is open.
  let selected = null;
  function select(who) {
    if (selected) elementOf(selected)?.classList.remove('selected');
    selected = who;
    if (who) elementOf(who)?.classList.add('selected');
  }

  // A token whose place changes drifts there in a straight line, whoever moved
  // it and however. The drift carries on when a redraw replaces the element.
  let lastAt = new Map();    // 'char:<id>' | 'monster:<id>' → {x, y}, as last drawn
  const drifts = new Map();  // same keys → the drift under way (drift.js)
  // Note where a token belongs now → its drift, or null when it stands still.
  // hop: a new one says that it came out of a portal, and is there at once.
  const hops = new Map(); // same keys → the hop last seen
  function placeAt(key, x, y, hop = null) {
    const hopped = hop && hop !== hops.get(key);
    hops.set(key, hop);
    if (hopped) { drifts.delete(key); lastAt.set(key, { x, y }); savedAt.delete(key); return null; }
    const before = lastAt.get(key), now = performance.now();
    lastAt.set(key, { x, y });
    let d = drifts.get(key);
    if (before && (before.x !== x || before.y !== y))
      drifts.set(key, d = drift(d ? driftAt(d, now) : before, { x, y }, ctx.grid.cellPx, now));
    if (d && driftDone(d, now)) { drifts.delete(key); d = null; }
    return d || null;
  }
  function playDrift(el, d) {
    const a = el.animate([{ translate: `${d.from.x - d.to.x}px ${d.from.y - d.to.y}px` }, { translate: '0px 0px' }],
      { duration: d.ms, easing: DRIFT_EASING, id: 'drift' });
    a.currentTime = performance.now() - d.start;
    return a;
  }
  // Put a token somewhere without a drift: it is being carried by hand.
  function jumpTo(el, key, x, y) {
    drifts.delete(key);
    lastAt.set(key, { x, y });
    const it = drawn.get(key);
    if (it?.el === el) { it.playing?.cancel(); it.playing = it.drift = null; }
    el.style.left = `${x - parseFloat(el.style.width) / 2}px`;
    el.style.top = `${y - parseFloat(el.style.height) / 2}px`;
    onMoved();
  }
  // Where the characters on the map are at this moment → [{ id, x, y }], and
  // whether any is still on its way there.
  function charactersNow() {
    const now = performance.now(), list = [];
    let moving = false;
    for (const [key, { el, drift: d }] of drawn) {
      if (!key.startsWith('char:')) continue;
      const half = parseFloat(el.style.width) / 2, x = parseFloat(el.style.left) + half, y = parseFloat(el.style.top) + half;
      const on = d && !driftDone(d, now) ? driftAt(d, now) : null;
      if (on) moving = true;
      list.push({ id: key.slice(5), x: x + (on ? on.x - d.to.x : 0), y: y + (on ? on.y - d.to.y : 0) });
    }
    return { list, moving };
  }
  // Footsteps, once a character's saved place has changed: also for whoever
  // dragged it, who sees no drift. Being pushed isn't walking: that makes none.
  let savedAt = new Map();   // same keys → {x, y}, as last saved
  const pushedAt = new Map(); // same keys → {x, y, until}: where a push will find it
  let steppedAt = -Infinity;
  // Note where a token is saved now → how long its move takes, or 0 for no steps.
  function stepsTo(key, { x, y }) {
    const before = savedAt.get(key), push = pushedAt.get(key);
    savedAt.set(key, { x, y });
    if (!before || (before.x === x && before.y === y)) return 0;
    pushedAt.delete(key);
    if (!HEARD_MOVING.includes(key.split(':')[0])) return 0;
    if (push && performance.now() < push.until && Math.hypot(push.x - before.x, push.y - before.y) <= 1) return 0;
    return driftMs(Math.hypot(x - before.x, y - before.y), ctx.grid.cellPx);
  }
  function playSteps(ms) {
    const now = performance.now();
    if (!ms || now - steppedAt < 50) return; // several at once sound like one
    steppedAt = now;
    playMoveSound(ms);
  }
  // An attack event came in: the tokens it pushes are about to move.
  function expectPushes(ev) {
    if (!playableEvent(ev, { now: store.serverNow(), viewMapId: ctx.viewMapId })) return;
    for (const { kind, id, x, y } of eventPushes(ev)) pushedAt.set(`${kind}:${id}`, { x, y, until: performance.now() + FX_MAX_AGE_MS });
  }

  // Tokens that were not drawn this time (gone, or in another room) start
  // afresh when they come back, instead of drifting from an old place.
  function forgetOthers(kind, seen) {
    for (const key of [...lastAt.keys()])
      if (key.startsWith(`${kind}:`) && !seen.has(key)) { lastAt.delete(key); savedAt.delete(key); drifts.delete(key); }
  }
  // Another room is opening: nothing drifts from where it was in this one.
  function forgetPlaces() { lastAt = new Map(); savedAt = new Map(); drifts.clear(); pushedAt.clear(); }

  // Tokens other people are dragging right now, for the Dungeon Master only:
  // drawn in their hand. What is saved changes when they let go.
  let carried = new Map(); // id → {x, y}
  function setCarried(next) {
    const ended = [...carried.keys()].filter(id => !next.has(id));
    carried = next;
    for (const [id, p] of carried) {
      const key = drawn.has(`char:${id}`) ? `char:${id}` : `monster:${id}`, el = drawn.get(key)?.el;
      if (el && id !== draggingId) jumpTo(el, key, p.x, p.y);
    }
    if (!ended.length) return;
    renderCharacters(ctx.characters);
    renderMonsters(ctx.monsterData);
  }

  // While I drag a token, anyone else's change redraws the tokens; a naive full
  // re-render would move the element holding pointer capture and kill the
  // drag. draggingId guards against that.
  let draggingId = null;

  // Looks being tried out in an open panel (ring colour, picture, size): drawn
  // on this screen only, over what is saved, until the panel closes.
  const previews = new Map(); // 'char:<id>' | 'monster:<id>' → the fields not saved yet
  const withPreview = (key, record) => ({ ...record, ...previews.get(key) });
  const ringOf = ch => {
    const eff = effective(ch.ddb);
    return ringSvg(eff.hpCur, eff.hpMax, ch.ringColor);
  };
  // The colour of a character's ring on this screen, one being tried out included.
  const ringColorOf = id => ringColor(withPreview(`char:${id}`, ctx.characters?.[id]).ringColor);
  // changes: the fields to show instead of the saved ones, or null to stop.
  function preview(kind, id, changes) {
    const key = `${kind}:${id}`;
    if (!changes && !previews.has(key)) return;
    if (changes) previews.set(key, changes); else previews.delete(key);
    if (kind === 'monster') { renderMonsters(ctx.monsterData); return; }
    // Changed in place: picking a colour sends many a second.
    const el = elementOf({ kind, id });
    if (!el || !ctx.characters?.[id]) return;
    const ch = withPreview(key, ctx.characters[id]);
    if (drawn.has(key)) drawn.get(key).look = null; // no longer what it was built from
    const img = el.querySelector('img'), src = tokenImage(ch);
    if (img.getAttribute('src') !== src) img.src = src;
    const ring = el.querySelector('.hp-ring');
    if (ring && ch.ddb?.hp) ring.outerHTML = ringOf(ch);
  }

  // Draws a token's conditions on it, as conditionsOf gives them.
  function dressToken(el, active) {
    if (!active.length) return;
    el.classList.add(...conditionClasses(active));
    // It may be drawn again at any time: every loop carries on as if it had always been playing.
    el.style.setProperty('--since', `${-Math.round(performance.now())}ms`);
    el.insertAdjacentHTML('beforeend', conditionsSvg(active));
  }
  const conditionsTip = active => active.map(c => `<div class="tip-cond">${[c.label, leftText(c.left)].filter(Boolean).join(' · ')}</div>`).join('');

  const isOpen = p => { const c = cellOf(p.x, p.y, ctx.grid); return ctx.revealed.has(cellKey(c.col, c.row)); };

  // ---- characters ----
  function renderCharacters(chars) {
    // The dragged element must stay ATTACHED — even a detach+reappend drops
    // its pointer capture, which cancels the drag at the next redraw.
    const shown = new Set(), arriving = [];
    onMoved();
    if (!ctx.grid) { finishLayer(charsEl, 'char', shown); return; }
    // One Small/Medium creature per 5 ft square (5e SRD), with a small gap.
    const size = ctx.grid.cellPx * CHARACTER_SIZE;
    const seen = new Set(draggingId ? [`char:${draggingId}`] : []);
    for (const [id, record] of Object.entries(chars || {})) {
      const ch = withPreview(`char:${id}`, record);
      if (ch.hidden || id === draggingId) continue;
      if (roomOf(ch, fallbackRoom()) !== ctx.viewMapId) continue; // in another room
      const saved = ch.positions?.[ctx.viewMapId];
      if (!saved) { arriving.push(id); continue; }
      // Came out of a portal under fog: the other players aren't shown where.
      if (ctx.role?.kind !== 'dm' && cameInDark(ch, ctx.viewMapId) && !isOpen(saved)) continue;
      const pos = carried.get(id) || saved;
      const key = `char:${id}`;
      seen.add(key);
      shown.add(key);
      // Linked to D&D Beyond: round health bar + HP in the tooltip (spec §5–6).
      const linked = Boolean(ch.ddb?.hp);
      const eff = linked ? effective(ch.ddb) : null;
      const image = tokenImage(ch), ring = linked ? ringOf(ch) : '', active = conditionsOf({ kind: 'char', id });
      show(charsEl, key, [size, image, ring, JSON.stringify(active)], {
        x: pos.x, y: pos.y, side: size, turn: ctx.battle?.turn?.key === charKey(id),
        tip: () => `${esc(ch.name)}${linked ? ` · ${esc(hpText(eff))}` : ''}${conditionsTip(active)}`,
        build() {
          const el = document.createElement('div');
          el.className = linked ? 'token linked' : 'token';
          el.dataset.charId = id;
          el.innerHTML = `<img src="${esc(image)}" draggable="false">${ring}`;
          dressToken(el, active);
          return el;
        },
      }, placeAt(key, pos.x, pos.y, saved.hop));
      playSteps(stepsTo(key, saved));
    }
    finishLayer(charsEl, 'char', shown);
    forgetOthers('char', seen);
    refreshTip();
    arriving.forEach(maybeSpawn); // last: a write comes straight back, and draws the characters again
  }

  // First arrival on a map: my own character spawns at the start tile.
  function maybeSpawn(id) {
    // Deliberately redundant: the DM and the character's player may both
    // spawn-write; the value is deterministic (start-tile center) so the
    // writes converge.
    const mine = ctx.role?.kind === 'char' && ctx.role.charId === id;
    const dm = ctx.role?.kind === 'dm';
    if (!(mine || dm) || !ctx.startTile || !ctx.grid) return;
    const r = cellRect(ctx.startTile.col, ctx.startTile.row, ctx.grid);
    // Writes the room too, so a character with no room yet settles here.
    store.patch(`campaigns/${ctx.cid}/characters/${id}`,
      moveUpdate(ctx.viewMapId, r.x + r.w / 2, r.y + r.h / 2));
  }

  // ---- monsters ----
  let libCache = {};
  function renderMonsters(monsters, library) {
    if (library) libCache = library;
    // same dragging guard as renderCharacters: the dragged element must stay
    // ATTACHED or its pointer capture (and the drag) dies at the next redraw
    const shown = new Set();
    if (!ctx.grid || !(ctx.grid.cellPx > 0)) { finishLayer(monstersEl, 'monster', shown); return; }
    const isDm = ctx.role?.kind === 'dm';
    const seen = new Set(draggingId ? [`monster:${draggingId}`] : []);
    for (const [id, saved] of Object.entries(monsters || {})) {
      if (id === draggingId) continue;
      const m = { ...withPreview(`monster:${id}`, saved), ...carried.get(id) };
      const lib = libCache[m.libRef];
      if (!lib) continue;
      const key = `monster:${id}`;
      seen.add(key);
      const d = placeAt(key, m.x, m.y, saved.hop), steps = stepsTo(key, saved);
      // Players: culled when its centre cell is fogged, once it has drifted
      // there from open ground (the fog covers it on the way).
      const leaving = !isDm && !isOpen(m);
      if (leaving && !(d && isOpen(d.from))) continue;
      const side = ctx.grid.cellPx * m.size; // size: 0.5 | 1 | 2 (cells)
      shown.add(key);
      const ring = enemyRingSvg(m.hpVisible ? m.hp : null), active = conditionsOf({ kind: 'monster', id });
      const tip = () => {
        const conditions = conditionsTip(active);
        if (!(isDm || m.hpVisible)) return esc(lib.label) + conditions;
        const pct = Math.max(0, Math.min(100, (m.hp.cur / m.hp.max) * 100));
        return `${esc(lib.label)} · ${esc(m.hp.cur)}/${esc(m.hp.max)}<div class="hpbar"><div style="width:${pct}%"></div></div>${conditions}`;
      };
      const it = show(monstersEl, key, [side, lib.imageB64, ring, JSON.stringify(active)], {
        x: m.x, y: m.y, side, turn: ctx.battle?.turn?.key === monsterKey(m.libRef), tip,
        build() {
          const el = document.createElement('div');
          el.className = 'token monster';
          el.dataset.monsterId = id;
          el.innerHTML = `<img src="${esc(lib.imageB64)}" draggable="false">${ring}`;
          dressToken(el, active);
          return el;
        },
      }, d);
      playSteps(steps); // only what is seen is heard
      it.el.style.pointerEvents = leaving ? 'none' : '';
      if (it.playing) it.playing.onfinish = leaving ? () => it.el.remove() : null;
    }
    finishLayer(monstersEl, 'monster', shown);
    forgetOthers('monster', seen);
    refreshTip();
  }

  function showTip(el) {
    clearTimeout(hideTimer);
    tipOwner = el;
    tooltip.innerHTML = el.tipHtml();
    tooltip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const w = tooltip.offsetWidth;
    tooltip.style.left = `${r.right + 4 + w > innerWidth ? Math.max(4, r.left - 4 - w) : r.right + 4}px`;
    tooltip.style.top = `${r.top + r.height / 2 - tooltip.offsetHeight / 2}px`;
  }
  function hideTipSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(hideTip, 80); }
  function hideTip() { clearTimeout(hideTimer); tooltip.style.display = 'none'; tipOwner = null; }

  // A redraw can replace or move the tooltip's token, which then never gets
  // its mouseleave. Follow the same token if the pointer is still on it (HP
  // may have changed); otherwise close, as when undo moves it away.
  function refreshTip() {
    if (!tipOwner) return;
    const { charId, monsterId } = tipOwner.dataset;
    if (!charId && !monsterId) { if (!tipOwner.isConnected) hideTip(); return; } // a pin's (pinLayer.js)
    if (draggingId && (charId || monsterId) === draggingId) return;
    const next = worldEl.querySelector(charId ? `[data-char-id="${charId}"]` : `[data-monster-id="${monsterId}"]`);
    const under = el => {
      const r = el.getBoundingClientRect();
      return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
    };
    if (next && under(next)) showTip(next);
    else hideTip();
  }

  // ---- dragging (registered as a world pointer handler) ----
  // Players drag their own character; the DM drags monsters. The DM moves a
  // character on purpose only: "Move <name> here" (moveHere.js).
  function dragHandler(e) {
    const el = e.target.closest('.token');
    if (!el) return false;
    const isDm = ctx.role?.kind === 'dm';
    const charId = el.dataset.charId;
    const monsterId = el.dataset.monsterId;
    if (isDm ? !monsterId : !(charId && ctx.role?.kind === 'char' && ctx.role.charId === charId)) return false;
    // In a battle a token moves only on its own turn, and only as far as the
    // movement it has left (battle.js).
    const battle = charId ? myMove(charId) : monsterMoveNow(monsterId);
    const feetLeft = battle.free || battle.locked ? null : battle.left;

    const posPath = charId
      ? `campaigns/${ctx.cid}/characters/${charId}/positions/${ctx.viewMapId}`
      : `campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${monsterId}`;
    const key = charId ? `char:${charId}` : `monster:${monsterId}`;
    const start = { x: parseFloat(el.style.left) + el.offsetWidth / 2, y: parseFloat(el.style.top) + el.offsetHeight / 2 };
    let last = { ...start };
    let pointed = last;  // where the pointer was last
    let moving = false; // still only a press
    draggingId = charId || monsterId;
    const stream = createStream(start);
    try { el.setPointerCapture(e.pointerId); } catch {} // inactive pointer: listeners still drive the drag
    const speed = feetLeft ?? walkSpeed(charId ? ctx.characters?.[charId] : ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]);

    // The press became a drag → false when this token may not move now.
    function begin() {
      if (battle.locked) { toast(battle.reason); return false; }
      if (feetLeft === 0) { toast(charId ? 'You have no movement left this turn.' : 'It has no movement left this turn.'); return false; }
      moving = true;
      // Presence cleanup: a killed tab mid-drag must not leave a ghost ruler.
      store.dropOnDisconnect(`campaigns/${ctx.cid}/drags/${sessionId}`);
      jumpTo(el, key, start.x, start.y); // it may still be drifting from its last move
      el.classList.add('dragging');
      return true;
    }

    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moving) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= CLICK_SLOP_PX) return;
        if (!begin()) { finish(true); return; }
      }
      let w = ctx.world.toWorld(ev);
      // Walls stop the token's edge, the DM's monsters too. Fog stops a player's
      // token: only Move here gets to the far side of it. The map's edge is as fog.
      pointed = w;
      const from = last, aim = w, clearance = wallClearance(parseFloat(el.style.width));
      const open = isDm ? null : (col, row) => ctx.revealed.has(cellKey(col, row));
      w = slideTo(last, w, clearance, ctx.walls, ctx.grid, open, ctx.mapSize.w > 0 ? ctx.mapSize : null);
      let portal = portalEntered(from, aim, { portals: ctx.portals, walls: ctx.walls, grid: ctx.grid, clearance, isOpen: open, at: w });
      // Out of movement: stay at the last point within it.
      if (feetLeft !== null && distanceFt(start, w, ctx.grid) > feetLeft) { w = { x: last.x, y: last.y }; portal = null; }
      last = w;
      el.style.left = `${w.x - el.offsetWidth / 2}px`;
      el.style.top = `${w.y - el.offsetHeight / 2}px`;
      onMoved();
      ctx.onDragUpdate?.({ start, current: w, speed, active: true });
      stream.send(last);
      if (portal) finish(false, portal); // into it: the drag is over, and the token comes out at the other end
    };
    // cancelled = pointer lost (alt-tab, touch cancel): nothing is saved, and the
    // token drifts back to where it was.
    // portal: the one it was dragged into.
    const finish = (cancelled, portal = null) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
      try { el.releasePointerCapture(e.pointerId); } catch {}
      el.classList.remove('dragging');
      const moved = !cancelled && moving;
      // Let go right up against a portal is into it, too.
      if (moved) portal ||= portalPressed(last, pointed, { portals: ctx.portals, clearance: wallClearance(parseFloat(el.style.width)), grid: ctx.grid });
      draggingId = null;
      if (moving) lastAt.set(key, { x: last.x, y: last.y }); // where I let go: no drift there
      stream.stop();
      if (moved) store.patch(posPath, { x: last.x, y: last.y });
      // A battle move costs its distance, and undoing it gives that back.
      const cost = moved && feetLeft !== null ? distanceFt(start, last, ctx.grid) : 0;
      if (cost) spendMove(cost, monsterId).catch(err => toast(err.message));
      const entry = moved && (charId
        ? { kind: 'char', id: charId, label: ctx.characters[charId]?.name || 'character',
            before: { room: ctx.viewMapId, x: start.x, y: start.y }, cost }
        : { kind: 'monster', mapId: ctx.viewMapId, id: monsterId,
            label: ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]?.label || 'NPC',
            before: { x: start.x, y: start.y }, cost, turn: battle.n });
      if (entry && portal) goThrough(portal, ctx.viewMapId, { charId, monsterId, entry });
      else if (entry) recordMove(entry);
      if (moving) {
        store.del(`campaigns/${ctx.cid}/drags/${sessionId}`);
        ctx.onDragUpdate?.({ active: false });
      }
      // Not moved: draw whatever changed under the held token meanwhile.
      if (!moved) { if (charId) renderCharacters(ctx.characters); else renderMonsters(ctx.monsterData); }
    };
    const onUp = ev => { if (ev.pointerId === e.pointerId) finish(false); };
    const onCancel = ev => { if (ev.pointerId === e.pointerId) finish(true); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onCancel);
    return true;
  }

  // Sends where the token I drag is, for the Dungeon Master's window. The saved
  // position is written on release only, so players see nothing until then.
  function createStream(start) {
    const mapId = ctx.viewMapId, tokenId = draggingId;
    let lastWrite = 0;
    let pending = null; // timer for the newest place not yet sent
    return {
      send(w) {
        const write = () => {
          lastWrite = performance.now();
          store.write(`campaigns/${ctx.cid}/drags/${sessionId}`, {
            by: ctx.uid, // the rules only accept your own uid here
            startX: start.x, startY: start.y, x: w.x, y: w.y,
            charId: tokenId, // a character's or an NPC's
            mapId, // rulers only show in their own room
          });
        };
        clearTimeout(pending);
        const wait = THROTTLE_MS - (performance.now() - lastWrite);
        if (wait <= 0) write();
        else pending = setTimeout(write, wait);
      },
      stop() { clearTimeout(pending); },
    };
  }

  const dispose = () => { removeEventListener('pointermove', track); clearTimeout(hideTimer); tooltip.remove(); };

  return { dispose, charactersNow, renderCharacters, renderMonsters, dragHandler, monstersEl, charsEl, showTip, hideTip, select, setCarried, forgetPlaces, expectPushes, preview, ringColorOf };
}
