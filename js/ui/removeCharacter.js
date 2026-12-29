// The DM takes a character out of the campaign, from its board or from Settings.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { askConfirm } from './ask.js';

// ch: {name, owner}. Asks first. → true once it is out.
// Only its place on this board goes; the character stays in its owner's account
// (one made before accounts has nowhere else, so it is deleted).
export async function removeCharacter(charId, ch) {
  const { cid } = ctx;
  const text = ch.owner
    ? `Remove ${ch.name} from this campaign? Its token leaves the map. The player keeps the character and can join again with the invite link.`
    : `Remove ${ch.name}? Nobody has claimed this character, so it is deleted for good.`;
  if (!await askConfirm(text, { ok: 'Remove', danger: true })) return false;
  try {
    await store.del(`campaigns/${cid}/characters/${charId}`);
  } catch (err) {
    toast(err.message);
    return false;
  }
  toast(`${ch.name} is out of the campaign.`);
  return true;
}
