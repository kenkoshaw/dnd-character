// Movement with undo: this browser's own moves (drags and Move here), newest
// last, max 20. Ctrl/⌘+Z undoes the last one. Lives in memory only.
import * as store from './store.js';
import { ctx, toast, fallbackRoom } from './campaign.js';
import { createUndoStack, undoWrite, moveUpdate, roomOf, visibleRoomIds } from './rooms.js';

const history = createUndoStack(20);

export const resetMoves = () => history.clear();

// entry: {kind:'char', id, label, before:{room, x, y}} | {kind:'monster', mapId, id, label, before:{x, y}}
export const recordMove = entry => history.push(entry);

// Put a character into `room` at (x, y), remembering where it was.
export async function moveCharacter(charId, room, x, y) {
  const ch = ctx.characters[charId];
  const from = roomOf(ch, fallbackRoom());
  const pos = from ? ch?.positions?.[from] : null;
  await store.patch(`campaigns/${ctx.cid}/characters/${charId}`, moveUpdate(room, x, y));
  if (pos) recordMove({ kind: 'char', id: charId, label: ch.name, before: { room: from, x: pos.x, y: pos.y } });
}

export async function undoLastMove() {
  const entry = history.pop();
  if (!entry) { toast('Nothing to undo.'); return; }
  const { path, value } = undoWrite(ctx.cid, entry);
  // Never resurrect a deleted token, or send a player back into a locked room.
  const ok = entry.kind === 'char'
    ? Boolean(ctx.characters[entry.id])
      && visibleRoomIds(ctx.rooms, ctx.role?.kind === 'dm').includes(entry.before.room)
    : Boolean(await store.readOnce(path));
  if (!ok) { toast(`Can't undo: ${entry.label} or its room is gone or locked.`); return; }
  await store.patch(path, value);
  toast(`Undid move of ${entry.label}.`);
}

// Ctrl/⌘+Z, except while typing in a field.
export function bindUndoKey() {
  const onKey = e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (!ctx.role) return;
    e.preventDefault();
    undoLastMove();
  };
  addEventListener('keydown', onKey);
  return () => removeEventListener('keydown', onKey);
}
