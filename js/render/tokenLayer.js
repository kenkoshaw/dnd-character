import { cellRect, cellOf, cellKey, clampToRevealed, distanceFt, dragMoved } from '../geometry.js';
import * as store from '../store.js';
import { sessionId } from '../session.js';
import { ctx, fallbackRoom, toast } from '../campaign.js';
import { roomOf, moveUpdate } from '../rooms.js';
import { recordMove } from '../moves.js';
import { myMove, spendMove } from '../battleOps.js';
import { charKey, monsterKey } from '../battle.js';
import { insideMap, clampIntoMap, segmentBlocked } from '../walls.js';
import { esc } from '../ui/esc.js';
import { ringSvg } from '../hpRing.js';
import { effective, tokenImage, hpText } from '../ddb.js';
import { showCharacterCard } from '../ui/characterCard.js';
import { resumeHit } from '../fx/effects.js';

const THROTTLE_MS = 100;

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
  // The tooltip sits beside its token and stays open while the pointer is on
  // either, so a character's name in it can be clicked.
  let tipOwner = null;
  let hideTimer = null;
  let pointer = { x: -1, y: -1 };
  addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  tooltip.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  tooltip.addEventListener('mouseleave', hideTipSoon);
  tooltip.addEventListener('click', e => {
    const id = e.target.closest('[data-card]')?.dataset.card;
    if (!id) return;
    hideTip();
    showCharacterCard(ctx.rail, id);
  });
  // Panning, zooming and dragging move tokens away from a tooltip.
  const viewport = document.querySelector('#viewport') || document;
  viewport.addEventListener('pointerdown', () => hideTip());
  viewport.addEventListener('wheel', () => hideTip(), { passive: true });

  // While I drag a token, my own throttled writes echo back through the
  // characters subscription; a naive full re-render would destroy the element
  // holding pointer capture and kill the drag. draggingId guards against that.
  let draggingId = null;

  // ---- characters ----
  function renderCharacters(chars) {
    // The dragged element must stay ATTACHED — even a detach+reappend drops
    // its pointer capture, which cancels the drag after the first write echo.
    const keep = draggingId ? charsEl.querySelector(`[data-char-id="${draggingId}"]`) : null;
    for (const child of [...charsEl.children]) if (child !== keep) child.remove();
    if (!ctx.grid) return;
    // One Small/Medium creature per 5 ft square (5e SRD), with a small gap.
    const size = ctx.grid.cellPx * 0.9;
    for (const [id, ch] of Object.entries(chars || {})) {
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
      el.dataset.charId = id;
      el.style.cssText = `width:${size}px;height:${size}px;left:${pos.x - size / 2}px;top:${pos.y - size / 2}px`;
      el.innerHTML = `<img src="${esc(tokenImage(ch))}" draggable="false">${linked ? ringSvg(eff.hpCur, eff.hpMax, ch.ringColor) : ''}`;
      // The name opens the character card (stats and attacks) for anyone.
      el.tipHtml = () => `<button class="tip-name" data-card="${esc(id)}">${esc(ch.name)}</button>${linked ? ` · ${esc(hpText(eff))}` : ''}`;
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTipSoon);
      resumeHit(el, `char:${id}`); // a rebuild must not cut a running hit shake short
      charsEl.appendChild(el);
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
    for (const [id, m] of Object.entries(monsters || {})) {
      if (id === draggingId) continue;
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
      el.dataset.monsterId = id;
      el.style.cssText = `width:${side}px;height:${side}px;left:${m.x - side / 2}px;top:${m.y - side / 2}px`;
      el.innerHTML = `<img src="${esc(lib.imageB64)}" draggable="false">`;
      el.tipHtml = () => {
        if (!(isDm || m.hpVisible)) return esc(lib.label);
        const pct = Math.max(0, Math.min(100, (m.hp.cur / m.hp.max) * 100));
        return `${esc(lib.label)} · ${esc(m.hp.cur)}/${esc(m.hp.max)}<div class="hpbar"><div style="width:${pct}%"></div></div>`;
      };
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTipSoon);
      resumeHit(el, `monster:${id}`);
      monstersEl.appendChild(el);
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
  function hideTipSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(hideTip, 250); }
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
    if (next && (under(next) || under(tooltip))) showTip(next);
    else hideTip();
  }

  // ---- dragging (registered as a world pointer handler) ----
  function dragHandler(e) {
    const el = e.target.closest('.token');
    if (!el) return false;
    const isDm = ctx.role?.kind === 'dm';
    const charId = el.dataset.charId;
    const monsterId = el.dataset.monsterId; // Task 15 tokens
    if (!isDm && !(charId && ctx.role?.kind === 'char' && ctx.role.charId === charId)) return false;
    // In a battle a player moves only on their own turn, and only as far as
    // the movement they have left (battle.js). The DM is never limited.
    const battle = isDm ? { free: true } : myMove(charId);
    if (battle.locked) { toast(battle.reason); return true; }
    const feetLeft = battle.free ? null : battle.left;
    if (feetLeft === 0) { toast('You have no movement left this turn.'); return true; }

    const posPath = charId
      ? `campaigns/${ctx.cid}/characters/${charId}/positions/${ctx.viewMapId}`
      : `campaigns/${ctx.cid}/maps/${ctx.viewMapId}/monsters/${monsterId}`;
    const start = { x: parseFloat(el.style.left) + el.offsetWidth / 2, y: parseFloat(el.style.top) + el.offsetHeight / 2 };
    let last = { ...start };
    let lastWrite = 0;
    draggingId = charId || monsterId;
    // Presence cleanup: a killed tab mid-drag must not leave a ghost ruler.
    store.dropOnDisconnect(`campaigns/${ctx.cid}/drags/${sessionId}`);
    el.classList.add('dragging');
    try { el.setPointerCapture(e.pointerId); } catch {} // inactive pointer: listeners still drive the drag

    const speed = feetLeft ?? (charId ? ctx.characters?.[charId]?.speed : null);
    ctx.onDragUpdate?.({ start, current: start, speed, active: true }); // ruler hook (Task 13)

    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      let w = ctx.world.toWorld(ev);
      if (!isDm) {
        // Past the map edge: slide along the edge (a fast drag would otherwise
        // stop a square or more short of it).
        if (!insideMap(w.x, w.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h))
          w = clampIntoMap(w.x, w.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
        w = clampToRevealed(w.x, w.y, last, ctx.grid, ctx.revealed);
        // Walls refuse a step like fog does: stay at the last allowed point.
        if (segmentBlocked(last, w, ctx.walls, ctx.grid)) w = { x: last.x, y: last.y };
        // Out of movement: stay at the last point within it.
        if (feetLeft !== null && distanceFt(start, w, ctx.grid) > feetLeft) w = { x: last.x, y: last.y };
      }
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
      // moved tokens suppress the click that follows pointerup (see monster
      // HP panel in Task 15, which opens on plain clicks). Decided on the raw
      // pointer path, before the drop clamp below.
      const moved = !cancelled && dragMoved(start, last);
      if (moved) el.dataset.dragged = '1';
      // A drop off the map picture (the DM can drag there) is pulled back inside it.
      if (moved && ctx.grid && ctx.mapSize.w > 0) last = clampIntoMap(last.x, last.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);
      draggingId = null;
      // A plain click writes nothing, unless streaming already moved the stored
      // position: then it goes back to where the press started.
      if (moved) store.patch(posPath, { x: last.x, y: last.y });
      else if (!cancelled && lastWrite) store.patch(posPath, { x: start.x, y: start.y });
      // A battle move costs its distance, and undoing it gives that back.
      const cost = moved && feetLeft !== null ? distanceFt(start, last, ctx.grid) : 0;
      if (cost) spendMove(cost).catch(err => toast(err.message));
      if (moved) recordMove(charId
        ? { kind: 'char', id: charId, label: ctx.characters[charId]?.name || 'character',
            before: { room: ctx.viewMapId, x: start.x, y: start.y }, cost }
        : { kind: 'monster', mapId: ctx.viewMapId, id: monsterId,
            label: ctx.monsterLib?.[ctx.monsterData?.[monsterId]?.libRef]?.label || 'monster',
            before: { x: start.x, y: start.y } });
      store.del(`campaigns/${ctx.cid}/drags/${sessionId}`);
      ctx.onDragUpdate?.({ active: false });
      if (cancelled) renderCharacters(ctx.characters);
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

  return { renderCharacters, renderMonsters, dragHandler, monstersEl, charsEl, showTip, hideTip };
}