// The tokens on the map: characters and NPCs, with their rings, conditions and
// looks being tried out. Where they were and how they get to a new place is in
// tokenPlaces.js, their label in tokenTip.js, dragging them in tools/dragToken.js.
import { cellRect, cellOf, cellKey, CHARACTER_SIZE } from '../geometry.js';
import * as store from '../store.js';
import { ctx, fallbackRoom } from '../campaign.js';
import { roomOf, moveUpdate } from '../rooms.js';
import { charKey, monsterKey } from '../battle.js';
import { cameInDark } from '../portals.js';
import { esc } from '../ui/esc.js';
import { ringSvg, ringColor, enemyRingSvg } from '../hpRing.js';
import { effective, tokenImage, hpText } from '../ddb.js';
import { resumeHit } from '../fx/effects.js';
import { conditionsOf } from '../conditionOps.js';
import { leftText } from '../conditions.js';
import { conditionsSvg, conditionClasses } from '../conditionArt.js';
import { driftAt, driftDone, DRIFT_EASING } from '../drift.js';
import { createTokenPlaces } from './tokenPlaces.js';
import { createTokenTip } from './tokenTip.js';
import { createTokenDrag, CLICK_SLOP_PX } from '../tools/dragToken.js';

const HOLD_MS = 500;         // on a touch screen a longer press is a ping (pingTool.js)

// onMoved(): a character may stand somewhere else now, or is about to drift there.
export function createTokenLayer(worldEl, { onMoved = () => {} } = {}) {
  const monstersEl = document.createElement('div');
  monstersEl.id = 'monsters';
  const charsEl = document.createElement('div');
  charsEl.id = 'characters';
  worldEl.appendChild(monstersEl); // fog canvas (Task 12) inserts between these
  worldEl.appendChild(charsEl);

  // While I drag a token, anyone else's change redraws the tokens; a naive full
  // re-render would move the element holding pointer capture and kill the
  // drag. draggingId guards against that.
  let draggingId = null;

  const { placeAt, putAt, stepsTo, playSteps, expectPushes, forgetOthers, forgetPlaces } = createTokenPlaces();
  const { showTip, hideTip, hideTipSoon, refreshTip, dispose } = createTokenTip(worldEl, id => Boolean(draggingId) && id === draggingId);
  const dragHandler = createTokenDrag({
    hold: id => { draggingId = id; }, jumpTo, putAt, onMoved,
    redraw: kind => (kind === 'char' ? renderCharacters(ctx.characters) : renderMonsters(ctx.monsterData)),
  });

  // A plain click on a token opens its board (tokenBoard.js); moving first is
  // a drag. Judged here, from press to release, because a press can also pan
  // the map or be replaced by a redraw. Not while a tool or an aim has the map.
  const viewport = document.querySelector('#viewport') || document;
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

  function playDrift(el, d) {
    const a = el.animate([{ translate: `${d.from.x - d.to.x}px ${d.from.y - d.to.y}px` }, { translate: '0px 0px' }],
      { duration: d.ms, easing: DRIFT_EASING, id: 'drift' });
    a.currentTime = performance.now() - d.start;
    return a;
  }
  // Put a token somewhere without a drift: it is being carried by hand.
  function jumpTo(el, key, x, y) {
    putAt(key, { x, y });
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

  return { dispose, charactersNow, renderCharacters, renderMonsters, dragHandler, monstersEl, charsEl, showTip, hideTip, select, setCarried, forgetPlaces, expectPushes, preview, ringColorOf };
}
