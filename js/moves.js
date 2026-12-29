// Movement with undo: this browser's own moves (drags and Move here), newest
// last, max 20. Ctrl/⌘+Z undoes the last one. Lives in memory only.
import * as store from './store.js';
import { ctx, toast, fallbackRoom } from './campaign.js';
import { createUndoStack, undoWrite, moveUpdate, roomOf, visibleRoomIds } from './rooms.js';
import { cameInDark } from './portals.js';
import { myMove, spendMove } from './battleOps.js';

const history = createUndoStack(20);

export const resetMoves = () => history.clear();

// entry: {kind:'char', id, label, before:{room, x, y}} | {kind:'monster', mapId, id, label, before:{x, y}, cost, turn}
//   | {kind:'restore', path, value, needs, label}   puts `value` back at `path`
//     (fog, walls, a monster or its health), if what it belongs to (path `needs`) is still there;
//     values: {path: value} instead of the two, for several places at once, or a
//     function that works them out when it is undone
export const recordMove = entry => history.push(entry);

// Put a character into `room` at (x, y), remembering where it was.
// cost: feet of battle movement the move uses up (0 outside a battle).
export async function moveCharacter(charId, room, x, y, cost = 0) {
  const ch = ctx.characters[charId];
  const from = roomOf(ch, fallbackRoom());
  const pos = from ? ch?.positions?.[from] : null;
  // Out of one dark place, into the next: its player's browser says when it can see (createDarkWatch).
  const dark = cameInDark(ch, from);
  await store.patch(`campaigns/${ctx.cid}/characters/${charId}`, moveUpdate(room, x, y, dark ? room : null));
  if (cost) await spendMove(cost);
  if (pos) recordMove({ kind: 'char', id: charId, label: ch.name, before: { room: from, x: pos.x, y: pos.y, dark }, cost });
}

export async function undoLastMove() {
  const entry = history.pop();
  if (!entry) { toast('Nothing to undo.'); return; }
  if (entry.kind === 'restore') {
    if (await store.readOnce(entry.needs) === null) { toast(`Can't undo ${entry.label}: it is gone.`); return; }
    const values = typeof entry.values === 'function' ? await entry.values() : entry.values;
    await (values ? store.multi(values) : store.write(entry.path, entry.value));
    toast(`Undid ${entry.label}.`);
    return;
  }
  // In a battle a player takes back only this turn's moves, and not once the
  // move is confirmed (a new turn empties the history: campaign.js).
  const battle = ctx.role?.kind === 'char' && entry.kind === 'char' ? myMove(entry.id) : { free: true };
  if (battle.locked) { history.push(entry); toast(battle.reason); return; }
  const { path, value } = undoWrite(ctx.cid, entry);
  // Never resurrect a deleted token, or send a player back into a locked room.
  const ok = entry.kind === 'char'
    ? Boolean(ctx.characters[entry.id])
      && visibleRoomIds(ctx.rooms, ctx.role?.kind === 'dm').includes(entry.before.room)
    : Boolean(await store.readOnce(path));
  if (!ok) { toast(`Can't undo: ${entry.label} or its room is gone or locked.`); return; }
  await store.patch(path, value);
  // A monster's move gives its feet back only while that turn is still on.
  if (entry.kind === 'monster') {
    if (entry.cost && entry.turn === ctx.battle?.turn?.n) await spendMove(-entry.cost, entry.id);
  } else if (entry.cost && !battle.free) await spendMove(-entry.cost);
  toast(`Undid move of ${entry.label}.`);
}

// Ctrl/⌘+Z, except while typing in a field.
export function bindUndoKey() {
  const onKey = e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (!ctx.role) return;
    e.preventDefault();
    if (ctx.calibration) return; // the grid is being lined up: finish or cancel that first
    if (ctx.fogSession) ctx.fogSession.undo(); // the last brush stroke, not yet sent or saved
    else undoLastMove();
  };
  addEventListener('keydown', onKey);
  return () => removeEventListener('keydown', onKey);
}
