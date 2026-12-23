// Fetches a D&D Beyond character through the Worker and stores it (spec §7).
// All maths is in ddb.js; this file only does network and Firebase calls.
import * as store from './store.js';
import { ddbProxyUrl } from './config.js';
import { charDataPath } from './paths.js';
import { parseCharacterId, summarize, syncUpdates, overrideUpdates } from './ddb.js';

export const ddbEnabled = () => Boolean(ddbProxyUrl);

const PRIVATE = "Can't read this character. On D&D Beyond, set the character's privacy to Public in its Character Settings.";
const UNREACHABLE = "Couldn't reach D&D Beyond. Try again in a minute.";
const charPath = charDataPath;

// Reads a sheet without storing anything.
// Returns { ok: true, id, summary, warning? } or { ok: false, error }.
export async function fetchSheet(linkOrId) {
  const id = parseCharacterId(linkOrId);
  if (!id) return { ok: false, error: "That doesn't look like a D&D Beyond character link." };
  let body;
  try {
    const res = await fetch(`${ddbProxyUrl}/character/${id}`);
    if (res.status === 403 || res.status === 404) return { ok: false, error: PRIVATE };
    if (!res.ok) return { ok: false, error: UNREACHABLE };
    body = await res.json();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
  if (!body?.success || !body.data) return { ok: false, error: PRIVATE };
  const summary = summarize(body.data);
  return summary.failed.length
    ? { ok: true, id, summary, warning: `Synced, but couldn't read ${summary.failed.join(', ')} from D&D Beyond.` }
    : { ok: true, id, summary };
}

// Fetches and stores. Returns { ok: true, warning? } or { ok: false, error }.
export async function syncCharacter(cid, charId, linkOrId) {
  const sheet = await fetchSheet(linkOrId);
  if (!sheet.ok) return sheet;
  const prev = await store.readOnce(`${charPath(cid, charId)}/ddb`);
  await store.patch(charPath(cid, charId), syncUpdates(prev, sheet.summary, sheet.id));
  return sheet;
}

// Returns false when the text isn't a number (nothing is written).
export async function setOverride(cid, charId, ddb, field, raw) {
  const updates = overrideUpdates(ddb, field, raw);
  if (updates) await store.patch(charPath(cid, charId), updates);
  return Boolean(updates);
}

export const setAttackHidden = (cid, charId, key, hidden) =>
  store.patch(charPath(cid, charId), { [`ddb/hiddenAttacks/${key}`]: hidden ? true : null });

export const setRingColor = (cid, charId, color) =>
  store.patch(charPath(cid, charId), { ringColor: color });

// Removes the ring and synced data; `speed` keeps its last value (spec §4).
export const unlink = (cid, charId) => store.del(`${charPath(cid, charId)}/ddb`);
