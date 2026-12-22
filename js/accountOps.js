// Account writes: characters, campaigns, joining and claiming (design §3).
// The updates themselves are built in accounts.js; this file reads what it
// needs and sends them through store.
import * as store from './store.js';
import {
  newId, newCharacterDoc, isDangling, joinUpdate, leaveUpdate, deleteCharacterUpdate,
  claimCharacterUpdate, claimCampaignUpdate, createCampaignUpdate, deleteCampaignUpdate, renameUpdate,
} from './accounts.js';

// The signed-in user's display name, for meta.ownerName.
export async function myName() {
  return (await store.readOnce(`users/${store.uid()}/name`)) || 'Dungeon Master';
}

// Per screen: where is each character? resolve(charId, ch) → the name of the
// campaign that holds it, or null when it is free. A dangling campaign
// (deleted, or the DM removed the character) is cleared on the way.
export function createCampaignResolver() {
  const seen = new Map();
  return function resolve(charId, ch) {
    if (!ch?.campaign) return Promise.resolve(null);
    const key = `${charId}/${ch.campaign}`;
    if (!seen.has(key)) seen.set(key, (async () => {
      const [meta, record] = await Promise.all([
        store.readOnce(`campaigns/${ch.campaign}/meta`),
        store.readOnce(`campaigns/${ch.campaign}/characters/${charId}`),
      ]);
      if (!isDangling(meta, record)) return meta.name || 'a campaign';
      await store.multi(leaveUpdate(charId, ch.campaign, { boardExists: false })).catch(() => {});
      return null;
    })());
    return seen.get(key);
  };
}

// imageChoice 'own': an uploaded picture beats a D&D Beyond portrait.
export async function createCharacter({ name, speed, imageB64, imageChoice = null }) {
  const id = newId();
  await store.write(`characters/${id}`, { ...newCharacterDoc({ uid: store.uid(), name, speed, imageB64 }), imageChoice });
  return id;
}

export const joinCampaign = (charId, cid) => store.multi(joinUpdate(store.uid(), charId, cid));

const boardExists = async (charId, cid) =>
  Boolean(cid && await store.readOnce(`campaigns/${cid}/characters/${charId}`));

export async function leaveCampaign(charId, cid) {
  await store.multi(leaveUpdate(charId, cid, { boardExists: await boardExists(charId, cid) }));
}

export async function deleteCharacter(charId, cid) {
  await store.multi(deleteCharacterUpdate(charId, cid, { boardExists: await boardExists(charId, cid) }));
}

// "This is mine" on a legacy character on this board.
export async function claimCharacter(cid, charId) {
  const record = await store.readOnce(`campaigns/${cid}/characters/${charId}`);
  if (!record || record.owner) throw new Error('Someone has already claimed that character.');
  await store.multi(claimCharacterUpdate(store.uid(), cid, charId, record));
}

// "Claim as Dungeon Master" on a campaign made before accounts.
export async function claimCampaign(cid, campaignName) {
  await store.multi(claimCampaignUpdate(store.uid(), await myName(), cid, campaignName));
  // Made before the setup wizard existed: if it has rooms it is set up. A
  // separate write, since the rules check ownership as it was before the claim.
  if (await store.readOnce(`campaigns/${cid}/rooms`)) await store.write(`campaigns/${cid}/meta/setupDone`, true);
}

export async function createCampaign(name) {
  const cid = newId();
  await store.multi(createCampaignUpdate(store.uid(), await myName(), cid, name));
  return cid;
}

// Deletes the campaign and its entry in my lobby, and frees my own characters
// in it (myCharIds). An entry whose campaign is already gone is just removed.
export async function deleteCampaign(cid, myCharIds = []) {
  const exists = Boolean(await store.readOnce(`campaigns/${cid}/meta`));
  await store.multi(deleteCampaignUpdate(store.uid(), cid, { exists, myCharIds }));
}

// The campaigns in my lobby that still exist and are mine.
async function ownedCampaignIds(uid) {
  const cids = Object.keys((await store.readOnce(`users/${uid}/campaigns`)) || {});
  const owners = await Promise.all(cids.map(cid => store.readOnce(`campaigns/${cid}/meta/owner`)));
  return cids.filter((cid, i) => owners[i] === uid);
}

// My display name, everywhere it is kept.
export async function renameAccount(name) {
  const uid = store.uid();
  await store.multi(renameUpdate(uid, name, await ownedCampaignIds(uid)));
  await store.setDisplayName(name).catch(() => {}); // the profile above is what the app reads
}

// Deletes my characters, the campaigns I run, my profile and then the sign-in
// itself. The password is checked first: a wrong one throws before anything
// is deleted. Other players' characters in my campaigns are freed the next
// time their owners open the lobby (createCampaignResolver).
export async function deleteAccount(password) {
  await store.confirmPassword(password);
  const uid = store.uid();
  const chars = (await store.readWhere('characters', 'owner', uid)) || {};
  for (const [id, ch] of Object.entries(chars)) await deleteCharacter(id, ch.campaign || null);
  for (const cid of await ownedCampaignIds(uid)) await store.del(`campaigns/${cid}`);
  await store.del(`users/${uid}`);
  await store.deleteSignIn();
}
