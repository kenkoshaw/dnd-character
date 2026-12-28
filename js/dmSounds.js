// The sounds the DM can play for the whole table (js/ui/soundPanel.js). One
// press is a one-shot event on the same stream as attack effects
// (campaigns/<cid>/fx), told apart by kind: 'sound'.
//
// To add one: put its recording in sounds/board/, list it in js/fx/recordings.js,
// and add a line here.
export const DM_SOUNDS = Object.freeze([
  { id: 'treasure', icon: '💰', label: 'Treasure', sound: 'board/treasure' },
  { id: 'roar-small', icon: '👹', label: 'Monster roar', sound: 'board/death-small' },
  { id: 'roar-large', icon: '🐲', label: 'Large monster roar', sound: 'board/death-large' },
]);

export const DM_SOUND_LIFETIME_MS = 5000; // the sender deletes its event after this; an older one is not played

export const soundEvent = ({ sid, id, uid, at }) => ({ kind: 'sound', sid, sound: id, by: uid, at });

// The recording to play for an event, or null. owner: the campaign's DM, whose
// presses alone count (a campaign made before accounts may have none).
export function soundToPlay(ev, { now, owner }) {
  if (ev?.kind !== 'sound' || !Number.isFinite(ev.at) || now - ev.at > DM_SOUND_LIFETIME_MS) return null;
  if (owner && ev.by !== owner) return null;
  return DM_SOUNDS.find(s => s.id === ev.sound)?.sound ?? null;
}
