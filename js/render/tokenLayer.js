import { cellRect, cellOf, cellKey, clampToRevealed, distanceFt, CHARACTER_SIZE } from '../geometry.js';
import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, fallbackRoom, toast } from '../campaign.js';
import { roomOf, moveUpdate } from '../rooms.js';
import { recordMove } from '../moves.js';
import { myMove, monsterMoveNow, spendMove } from '../battleOps.js';
import { charKey, monsterKey, walkSpeed } from '../battle.js';
import { insideMap, clampIntoMap, slideTo, wallClearance } from '../walls.js';
import { esc } from '../ui/esc.js';
import { ringSvg, enemyRingSvg } from '../hpRing.js';
import { effective, tokenImage, hpText } from '../ddb.js';
import { resumeHit } from '../fx/effects.js';

const THROTTLE_MS = 100;
const CLICK_SLOP_PX = 5;     // a press that moves further than this is a drag
const HOLD_MS = 500;         // on a touch screen a longer press is a ping (pingTool.js)
const SLIDE_MS = 320;        // a pushed token gliding to its new square
const SLIDE_WAIT_MS = 4000;  // how long after the hit its move may arrive

export function createTokenLayer(worldEl) {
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
  addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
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

  // The token whose board is open.
  let selected = null;
  function select(who) {
    if (selected) elementOf(selected)?.classList.remove('selected');
    selected = who;
    if (who) elementOf(who)?.classList.add('selected');
  }

  // A pushed token glides to its new square: expectSlide when the hit lands,
  // then the next change of its position starts the slide, which carries on
  // when a redraw replaces the element.
  const lastAt = new Map(); // key → {mapId, x, y}
  const slides = new Map(); // key → {until} waiting, or {dx, dy, from} running
  const expectSlide = (kind, id) => slides.set(`${kind}:${id}`, { until: performance.now() + SLIDE_WAIT_MS });
  function placed(el, key, x, y) {
    const before = lastAt.get(key), now = performance.now();
    lastAt.set(key, { mapId: ctx.viewMapId, x, y });
    let s = slides.get(key);
    if (!s) return;
    if (s.until && before?.mapId === ctx.viewMapId && (before.x !== x || before.y !== y)) {
      if (now < s.until) slides.set(key, s = { dx: before.x - x, dy: before.y - y, from: now });
    }
    if (s.until ? now > s.until : now - s.from > SLIDE_MS) { slides.delete(key); return; }
    if (s.until) return;
    el.animate([{ translate: `${s.dx}px ${s.dy}px` }, { translate: '0px 0px' }], { duration: SLIDE_MS, easing: 'ease-out' })
      .currentTime = now - s.from;
  }

  // While I drag a token, my own throttled writes echo back through the
  // characters subscription; a naive full re-render would destroy the element
  // holding pointer capture and kill the drag. draggingId guards against that.
  let draggingId = null;

  // Looks being tried out in an open panel (ring colour, picture, size): drawn
  // on this screen only, over what is saved, until the panel closes.
  const previews = new Map(); // 'char:<id>' | 'monster:<id>' → the fields not saved yet
  const withPreview = (key, record) => ({ ...record, ...previews.get(key) });
  const ringOf = ch => {
    const eff = effective(ch.ddb);
    return ringSvg(eff.hpCur, eff.hpMax, ch.ringColor);
  };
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
    const img = el.querySelector('img'), src = tokenImage(ch);
    if (img.getAttribute('src') !== src) img.src = src;
    const ring = el.querySelector('.hp-ring');
    if (ring && ch.ddb?.hp) ring.outerHTML = ringOf(ch);
  }

  // ---- characters ----
  function renderCharacters(chars) {
    // The dragged element must stay ATTACHED — even a detach+reappend drops
    // its pointer capture, which cancels the drag after the first write echo.
    const keep = draggingId ? charsEl.querySelector(`[data-char-id="${draggingId}"]`) : null;
    for (const child of [...charsEl.children]) if (child !== keep) child.remove();
    if (!ctx.grid) return;
    // One Small/Medium creature per 5 ft square (5e SRD), with a small gap.
    const size = ctx.grid.cellPx * CHARACTER_SIZE;
    for (const [id, saved] of Object.entries(chars || {})) {
      const ch = withPreview(`char:${id}`, saved);
      if (ch.hidden || id === draggingId) continue;
      if (roomOf(ch, fallbackRoom()) !== ctx.viewMapId) continue; // in another room
      const pos = ch.positions?.[ctx.viewMapId];
      if (!pos) { maybeSpawn(id, ch); continue; }
      const el = document.createElement('div');
      // Linked to D&D Beyond: round health bar + HP in the tooltip (spec §5–6).
      const linked = Boolean(ch.ddb?.hp);
      const eff = linked ? effective(ch.ddb) : null;
      el.className = linked ? 'token linked' : 'token';
      if (ctx.battle?.turn?.key === charKey(id)) el.classList.add('turn');
      if (selected?.kind === 'char' && selected.id === id) el.classList.add('selected');
      el.dataset.charId = id;
      el.style.cssText = `width:${size}px;height:${size}px;left:${pos.x - size / 2}px;top:${pos.y - size / 2}px`;
      el.innerHTML = `<img src="${esc(tokenImage(ch))}" draggable="false">${linked ? ringOf(ch) : ''}`;
      el.tipHtml = () => `${esc(ch.name)}${linked ? ` · ${esc(hpText(eff))}` : ''}`;
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTipSoon);
      resumeHit(el, `char:${id}`); // a rebuild must not cut a running hit shake short
      charsEl.appendChild(el);
      placed(el, `char:${id}`, pos.x, pos.y);
    }
    refreshTip();
  }

  // First arrival on a map: my own character spawns at the start tile.
  function maybeSpawn(id, ch) {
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
    // ATTACHED or its pointer capture (and the drag) dies on the write echo
    const keep = draggingId ? monstersEl.querySelector(`[data-monster-id="${draggingId}"]`) : null;
    for (const child of [...monstersEl.children]) if (child !== keep) child.remove();
    if (!ctx.grid || !(ctx.grid.cellPx > 0)) return;
    const isDm = ctx.role?.kind === 'dm';
    for (const [id, saved] of Object.entries(monsters || {})) {
      if (id === draggingId) continue;
      const m = withPreview(`monster:${id}`, saved);
      const lib = libCache[m.libRef];
      if (!lib) continue;
      if (!isDm) { // players: culled when center cell is fogged
        const c = cellOf(m.x, m.y, ctx.grid);
        if (!ctx.revealed.has(cellKey(c.col, c.row))) continue;
      }
      const side = ctx.grid.cellPx * m.size; // size: 0.5 | 1 | 2 (cells)
      const el = document.createElement('div');
      el.className = 'token monster';
      if (ctx.battle?.turn?.key === monsterKey(m.libRef)) el.classList.add('turn');
      if (selected?.kind === 'monster' && selected.id === id) el.classList.add('selected');
      el.dataset.monsterId = id;
      el.style.cssText = `width:${side}px;height:${side}px;left:${m.x - side / 2}px;top:${m.y - side / 2}px`;
      el.innerHTML = `<img src="${esc(lib.imageB64)}" draggable="false">${enemyRingSvg(m.hpVisible ? m.hp : null)}`;
      el.tipHtml = () => {
        if (!(isDm || m.hpVisible)) return esc(lib.label);
        const pct = Math.max(0, Math.min(100, (m.hp.cur / m.hp.max) * 100));
        return `${esc(lib.label)} · ${esc(m.hp.cur)}/${esc(m.hp.max)}<div class="hpbar"><div style="width:${pct}%"></div></div>`;
      };
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTipSoon);
      resumeHit(el, `monster:${id}`);
      monstersEl.appendChild(el);
      placed(el, `monster:${id}`, m.x, m.y);
    }
    refreshTip();
  }

  function showTip(el) {
    clearTimeout(hideTimer);
    tipOwner = el;
    tooltip.innerHTML = el.tipHtml();
    tooltip.style.display = 'block';
    const r = el.getBoundingClientRect();
    tooltip.style.left = `${r.right + 4}px`;
    tooltip.style.top = `${r.top + r.height / 2 - tooltip.offsetHeight / 2}px`;
  }
  function hideTipSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(hideTip, 80); }
  function hideTip() { clearTimeout(hideTimer); tooltip.style.display = 'none'; tipOwner = null; }

  // A redraw replaces the token elements, so the tooltip's token never gets
  // its mouseleave. Follow the same token if the pointer is still on it (HP
  // may have changed); otherwise close, as when undo moves it away.
  function refreshTip() {
    if (!tipOwner || tipOwner.isConnected) return;
    const { charId, monsterId } = tipOwner.dataset;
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
    const start = { x: parseFloat(el.style.left) + el.offsetWidth / 2, y: parseFloat(el.style.top) + el.offsetHeight / 2 };
    let last = { ...start };
    let lastWrite = 0;
    let moving = false; // still only a press
    draggingId = charId || monsterId;
    try { el.setPointerCapture(e.pointerId); } catch {} // inactive pointer: listeners still drive the drag
    const speed = feetLeft ?? walkSpeed(charId ? ctx.characters?.[charId] : ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]);

    // The press became a drag → false when this token may not move now.
    function begin() {
      if (battle.locked) { toast(battle.reason); return false; }
      if (feetLeft === 0) { toast(charId ? 'You have no movement left this turn.' : 'It has no movement left this turn.'); return false; }
      moving = true;
      // Presence cleanup: a killed tab mid-drag must not leave a ghost ruler.
      store.dropOnDisconnect(`campaigns/${ctx.cid}/drags/${sessionId}`);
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
      if (!isDm) {
        // Past the map edge: slide along the edge (a fast drag would otherwise
        // stop a square or more short of it).
        if (!insideMap(w.x, w.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h))
          w = clampIntoMap(w.x, w.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
        w = clampToRevealed(w.x, w.y, last, ctx.grid, ctx.revealed);
      }
      // Walls stop the token's edge, the DM's monsters too.
      w = slideTo(last, w, wallClearance(parseFloat(el.style.width)), ctx.walls, ctx.grid,
        isDm ? undefined : p => {
          const c = cellOf(p.x, p.y, ctx.grid);
          return ctx.revealed.has(cellKey(c.col, c.row));
        });
      // Out of movement: stay at the last point within it.
      if (feetLeft !== null && distanceFt(start, w, ctx.grid) > feetLeft) w = { x: last.x, y: last.y };
      last = w;
      el.style.left = `${w.x - el.offsetWidth / 2}px`;
      el.style.top = `${w.y - el.offsetHeight / 2}px`;
      ctx.onDragUpdate?.({ start, current: w, speed, active: true });
      const now = performance.now();
      if (now - lastWrite > THROTTLE_MS) {
        lastWrite = now;
        streamPosition(posPath, start, last);
      }
    };
    // cancelled = pointer lost (alt-tab, touch cancel): no final write; the next
    // render snaps the token back to its authoritative stored position.
    const finish = cancelled => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
      try { el.releasePointerCapture(e.pointerId); } catch {}
      el.classList.remove('dragging');
      const moved = !cancelled && moving;
      // A drop off the map picture (the DM can drag there) is pulled back inside it.
      if (moved && ctx.grid && ctx.mapSize.w > 0) last = clampIntoMap(last.x, last.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
      draggingId = null;
      if (moved) store.patch(posPath, { x: last.x, y: last.y });
      // A battle move costs its distance, and undoing it gives that back.
      const cost = moved && feetLeft !== null ? distanceFt(start, last, ctx.grid) : 0;
      if (cost) spendMove(cost, monsterId).catch(err => toast(err.message));
      if (moved) recordMove(charId
        ? { kind: 'char', id: charId, label: ctx.characters[charId]?.name || 'character',
            before: { room: ctx.viewMapId, x: start.x, y: start.y }, cost }
        : { kind: 'monster', mapId: ctx.viewMapId, id: monsterId,
            label: ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]?.label || 'NPC',
            before: { x: start.x, y: start.y }, cost, turn: battle.n });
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

  function streamPosition(posPath, start, w) {
    store.patch(posPath, { x: w.x, y: w.y });
    store.write(`campaigns/${ctx.cid}/drags/${sessionId}`, {
      by: ctx.uid, // the rules only accept your own uid here
      startX: start.x, startY: start.y, x: w.x, y: w.y,
      charId: draggingId,
      mapId: ctx.viewMapId, // rulers only show in their own room
    });
  }

  return { renderCharacters, renderMonsters, dragHandler, monstersEl, charsEl, showTip, hideTip, select, expectSlide, preview };
}
