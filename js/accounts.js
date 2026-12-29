// Accounts: characters that belong to a user, campaigns that belong to their
// Dungeon Master (design §3). Pure logic: no DOM, no Firebase, so node --test
// covers it. accountOps.js sends these updates; database.rules.json checks them.
//
//   characters/<id>                     the character (owner, campaign, name, …)
//   campaigns/<cid>/characters/<id>     its place on that board (owner, room,
//                                       positions, hidden, joinedAt, conditions,
//                                       spells, dark)
// Legacy characters (made before accounts) have no `owner`: their board
// record holds everything.

// The fields that live on the board record; everything else is character data.
export const BOARD_FIELDS = ['owner', 'room', 'positions', 'hidden', 'joinedAt', 'conditions', 'spells', 'dark'];

// ctx.characters: one object per character on the board, board record plus
// character doc, so every reader keeps working. Board fields win, so a doc
// can't unhide or move a token. A member whose doc hasn't
// loaded yet (or was deleted) is left out until it arrives.
export function mergeCharacters(board, docs) {
  const out = {};
  for (const [id, rec] of Object.entries(board || {})) {
    if (!rec) continue;
    if (!rec.owner) { out[id] = rec; continue; }
    if (docs[id]) out[id] = { ...docs[id], ...rec }; // the board's room, positions and hidden win
  }
  return out;
}

// Keeps one subscription per owned member's character doc, following the
// board: subscribes when a member joins, unsubscribes when they leave.
// sub(path, cb) → unsubscribe (store.sub). onChange(merged, board) gets the
// merged object and the raw board records. Returns a function that tears
// every subscription down.
export function createMemberWatcher(sub, cid, onChange) {
  let board = {};
  const docs = {};
  const docSubs = new Map();
  const emit = () => onChange(mergeCharacters(board, docs), board);
  const unBoard = sub(`campaigns/${cid}/characters`, v => {
    board = v || {};
    const want = new Set(Object.keys(board).filter(id => board[id]?.owner));
    for (const [id, unsub] of docSubs) {
      if (want.has(id)) continue;
      unsub();
      docSubs.delete(id);
      delete docs[id];
    }
    for (const id of want) {
      if (!docSubs.has(id)) docSubs.set(id, sub(`characters/${id}`, d => { docs[id] = d; emit(); }));
    }
    emit();
  });
  return () => {
    unBoard();
    docSubs.forEach(unsub => unsub());
    docSubs.clear();
  };
}

// A character points at a campaign that no longer has it: the campaign was
// deleted, or the DM removed its board record. The character is free again.
export const isDangling = (meta, boardRecord) => !meta || !boardRecord;

export const newId = () => crypto.randomUUID().replaceAll('-', '');

export function newCharacterDoc({ uid, name, speed, imageB64, now = Date.now() }) {
  return { owner: uid, name, speed, imageB64, createdAt: now };
}

// ---- multi-path updates, all relative to the database root ----

export function joinUpdate(uid, charId, cid, now = Date.now()) {
  return {
    [`characters/${charId}/campaign`]: cid,
    [`campaigns/${cid}/characters/${charId}`]: { owner: uid, joinedAt: now },
  };
}

// boardExists: the board record is still there (not removed by the DM, nor
// the campaign deleted). Deleting a missing record would be refused.
export function leaveUpdate(charId, cid, { boardExists }) {
  const updates = { [`characters/${charId}/campaign`]: null };
  if (cid && boardExists) updates[`campaigns/${cid}/characters/${charId}`] = null;
  return updates;
}

export function deleteCharacterUpdate(charId, cid, { boardExists }) {
  const updates = { [`characters/${charId}`]: null };
  if (cid && boardExists) updates[`campaigns/${cid}/characters/${charId}`] = null;
  return updates;
}

// "This is mine" on a legacy character: its data moves to characters/<id>
// (same id) and the board record keeps only its place on the board.
export function claimCharacterUpdate(uid, cid, charId, record, now = Date.now()) {
  const data = {};
  const board = { owner: uid, joinedAt: now };
  for (const [k, v] of Object.entries(record || {})) {
    if (k === 'owner' || k === 'joinedAt') continue;
    (BOARD_FIELDS.includes(k) ? board : data)[k] = v;
  }
  return {
    [`characters/${charId}`]: { createdAt: now, ...data, owner: uid, campaign: cid },
    [`campaigns/${cid}/characters/${charId}`]: board,
  };
}

// "Claim as Dungeon Master" on a campaign made before accounts.
export function claimCampaignUpdate(uid, ownerName, cid, campaignName) {
  return {
    [`campaigns/${cid}/meta/owner`]: uid,
    [`campaigns/${cid}/meta/ownerName`]: ownerName,
    [`users/${uid}/campaigns/${cid}`]: { name: campaignName },
  };
}

export function createCampaignUpdate(uid, ownerName, cid, name, now = Date.now()) {
  return {
    [`campaigns/${cid}/meta`]: { name, owner: uid, ownerName, createdAt: now },
    [`users/${uid}/campaigns/${cid}`]: { name },
  };
}

// A display name as typed → trimmed, at most 40 characters ('' when blank).
export const cleanDisplayName = text => String(text ?? '').trim().slice(0, 40);

// A new display name: my profile, and the "run by" name on each campaign I
// own (ownedCids: only ones that still exist and are mine, or the update is
// refused).
export function renameUpdate(uid, name, ownedCids = []) {
  const updates = { [`users/${uid}/name`]: name };
  for (const cid of ownedCids) updates[`campaigns/${cid}/meta/ownerName`] = name;
  return updates;
}

// exists: false when the campaign is already gone and only the lobby's index
// entry is left (deleting a missing campaign would be refused).
// myCharIds: the DM's own characters in it, freed in the same update.
export function deleteCampaignUpdate(uid, cid, { exists, myCharIds = [] }) {
  const updates = { [`users/${uid}/campaigns/${cid}`]: null };
  if (exists) updates[`campaigns/${cid}`] = null;
  for (const id of myCharIds) updates[`characters/${id}/campaign`] = null;
  return updates;
}

// ---- what the screens offer ----

// Roles in this campaign: DM for its owner, plus my own characters on the
// board. Hidden ones are listed separately (the DM hid them).
export function roleChoices({ uid, isOwner, characters }) {
  const roles = isOwner ? [{ kind: 'dm' }] : [];
  const hidden = [];
  for (const [id, ch] of Object.entries(characters || {})) {
    if (!ch.owner || ch.owner !== uid) continue;
    (ch.hidden ? hidden : roles).push({ kind: 'char', charId: id, ch });
  }
  return { roles, hidden };
}

// My characters that aren't on this board: free ones can join; ones in
// another campaign can't until they leave it. campaignNames: cid → name,
// for campaigns known to still hold the character (others count as free).
export function joinOptions(myChars, cid, memberIds, campaignNames) {
  return Object.entries(myChars || {})
    .filter(([id]) => !memberIds.includes(id))
    .map(([id, ch]) => {
      const elsewhere = ch.campaign && ch.campaign !== cid && campaignNames[ch.campaign] !== undefined;
      return elsewhere
        ? { id, ch, free: false, campaignName: campaignNames[ch.campaign] }
        : { id, ch, free: true };
    })
    .sort((a, b) => String(a.ch.name).localeCompare(String(b.ch.name)));
}

// Can this user go straight onto the board, without the role popup?
//   roles, hidden   from roleChoices; options from joinOptions; unowned ids
//   remembered      the character this browser last played here
//   mayJoin         false after the DM took a character off the board, so it
//                   doesn't walk straight back in. Nor does the remembered one:
//                   it was here and is out now, so coming back is asked
// → { enter: role } | { join: charId } | null (ask)
// Only the owner is asked for a role: a player is their own character, and is
// asked only when several of theirs could be meant.
export function directRole({ isOwner, roles, hidden, options, unowned, remembered, mayJoin }) {
  const free = options.filter(o => o.free);
  if (isOwner) return roles.length === 1 && !hidden.length && !free.length && !unowned.length ? { enter: { kind: 'dm' } } : null;
  const enter = r => ({ enter: { kind: 'char', charId: r.charId } });
  if (roles.length === 1) return enter(roles[0]);
  const last = roles.find(r => r.charId === remembered);
  if (last) return enter(last);
  if (roles.length || hidden.length || unowned.length) return null;
  return mayJoin && free.length === 1 && free[0].id !== remembered ? { join: free[0].id } : null;
}

// Legacy characters on this board that anyone may claim with "This is mine".
export const unownedIds = board => Object.keys(board || {}).filter(id => board[id] && !board[id].owner);

// Invite link (…#/c/<cid>) or bare code → campaign id, or null.
export function parseInvite(text) {
  const t = String(text ?? '').trim();
  const m = t.match(/#\/c\/([A-Za-z0-9]+)/) || t.match(/^([A-Za-z0-9]{8,})$/);
  return m ? m[1] : null;
}

// Firebase Auth error code → a sentence for the sign-in screen.
export function authMessage(code) {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return 'Wrong email or password.';
    case 'auth/email-already-in-use': return 'An account with that email already exists. Sign in instead.';
    case 'auth/weak-password': return 'Choose a longer password (at least 6 characters).';
    case 'auth/invalid-email': return "That email address doesn't look right.";
    case 'auth/missing-password': return 'Enter your password.';
    case 'auth/too-many-requests': return 'Too many tries. Wait a minute, then try again.';
    case 'auth/network-request-failed': return "Couldn't reach the sign-in service. Check your connection.";
    case 'auth/operation-not-allowed':
      return "Accounts aren't switched on yet: the site owner must enable Email/Password sign-in in Firebase.";
    default: return 'Something went wrong. Please try again.';
  }
}

// A plain picture for characters with neither an upload nor a D&D Beyond
// portrait: the first letter of the name on a colour picked from the name.
export function placeholderImage(name) {
  const text = String(name || '?').trim() || '?';
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  const letter = [...text][0].toUpperCase().replace(/[&<>"']/g, '?');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">`
    + `<circle cx="64" cy="64" r="64" fill="hsl(${hash % 360},45%,42%)"/>`
    + `<text x="64" y="64" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="64" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
