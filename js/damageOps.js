// Carries out the damage (or healing) typed for an attack. Players may not write
// monsters or each other's characters, so the campaign owner's browser does it
// for them, like a push (pushOps.js): it sees every attack event and checks it.
import * as store from './store.js';
import { ctx, toast, fallbackRoom } from './campaign.js';
import { isFighting } from './battle.js';
import { roomOf } from './rooms.js';
import { FX_MAX_AGE_MS, eventHealth } from './attack.js';
import { effective } from './ddb.js';
import { changeSheetHp } from './hp.js';
import { charDataPath } from './paths.js';
import { recordMove } from './moves.js';
import { changeMonsterHp } from './monsterOps.js';
import { blowLands } from './pushOps.js';

const ANSWER_MS = 3500; // before the event is removed (FX_LIFETIME_MS)

// Has this token health on the board? A character has with a D&D Beyond sheet.
export const hasHealth = ({ kind, id }) => (kind === 'monster'
  ? Boolean(ctx.monsterData?.[id]?.hp) : Boolean(ctx.characters?.[id]?.ddb?.hp));

// pushed: the promise of applyPush, so that a token is moved before it can die.
export async function applyDamage(eventId, ev, pushed) {
  const changes = eventHealth(ev);
  if (!changes.length || !ctx.meta?.owner || ctx.meta.owner !== ctx.uid) return;
  if (!(store.serverNow() - ev.at <= FX_MAX_AGE_MS)) return;
  // Only in a battle, from the owner or someone with a character in that room.
  // Checked at once: the battle may end while the effect plays.
  const { cid } = ctx;
  if (!isFighting(ctx.battle, ev.mapId)) return;
  if (ev.by !== ctx.uid && !Object.values(ctx.characters).some(ch => ch.owner === ev.by && !ch.hidden && roomOf(ch, fallbackRoom()) === ev.mapId)) return;
  try {
    // The owner may have the campaign open twice: only one window may do this.
    const [mine] = await Promise.all([store.claim(`campaigns/${cid}/fx/${eventId}`), blowLands(ev), pushed]);
    if (!mine) return;
    if (ctx.cid !== cid) return;
    // All at once: one after another, a fireball's last goblin would wait for every write before it.
    await Promise.all(changes.map(({ kind, id, change }) => (kind === 'monster'
      ? changeMonsterHp(id, change, ev.mapId) : changeCharacterHp(id, change))));
  } catch (err) { toast(err.message); }
}

async function changeCharacterHp(id, change) {
  const ch = ctx.characters[id], before = ch?.ddb?.hp;
  const hp = changeSheetHp(before, effective(ch?.ddb), change);
  if (!hp) return;
  const base = charDataPath(ctx.cid, id);
  const written = store.write(`${base}/ddb/hp`, hp);
  recordMove({ kind: 'restore', path: `${base}/ddb/hp`, needs: `${base}/ddb/id`, value: before, label: `the HP change of ${ch.name}` });
  await written;
}

// For whoever typed the points: says so when nobody carried them out.
export function checkApplied(cid, eventId) {
  setTimeout(async () => {
    const done = await store.readOnce(`campaigns/${cid}/fx/${eventId}/done`).catch(() => true);
    if (!done && ctx.cid === cid) toast("No health changed: the Dungeon Master's window isn't open. Tell them the number.");
  }, ANSWER_MS);
}
