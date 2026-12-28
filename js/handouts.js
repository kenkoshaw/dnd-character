// Handouts: a letter, a picture or a title card that the Dungeon Master puts on
// every player's screen. Pure logic; the writes are in handoutOps.js.
//
// campaigns/<cid>/handouts/<id>       {kind, title, text, thumb?, at}: what the DM has prepared
// campaigns/<cid>/handoutImages/<id>  its picture, apart so that the list loads fast
// campaigns/<cid>/shownHandout        {id, at}: what the players see right now

// words: what the form calls each field for this kind
export const KINDS = [
  { id: 'letter', label: 'Letter', icon: '📜', words: { text: 'What it says', picture: 'Picture (optional)' } },
  { id: 'picture', label: 'Portrait or picture', icon: '🖼', words: { text: 'Words below it (optional)', picture: 'Picture' } },
  { id: 'title', label: 'Title card', icon: '✨', words: { text: 'Line below it (optional)', picture: 'Background picture (optional)' } },
];
export const kindOf = id => KINDS.find(k => k.id === id) || KINDS[0];

export const TITLE_MAX = 80;
export const TEXT_MAX = 4000;
export const TITLE_CARD_MS = 7000; // a title card leaves by itself after this

// What was typed, tidied up → {handout} to store, or {error} to tell the DM.
export function cleanHandout({ kind, title, text, hasPicture }) {
  const h = {
    kind: kindOf(kind).id,
    title: String(title ?? '').trim().slice(0, TITLE_MAX),
    text: String(text ?? '').trim().slice(0, TEXT_MAX),
  };
  if (!h.title) return { error: 'It needs a title.' };
  if (h.kind === 'picture' && !hasPicture) return { error: 'It needs a picture.' };
  if (h.kind === 'letter' && !h.text && !hasPicture) return { error: 'A letter needs some text or a picture.' };
  return { handout: h };
}

// The DM's list, newest first.
export const handoutList = all => Object.entries(all || {})
  .map(([id, h]) => ({ id, ...h }))
  .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));

// Should this browser still put it up? A title card is only for whoever is
// there when it plays; the rest stay until the DM puts them away.
export const isUp = (shown, handout, now) =>
  Boolean(shown?.id && handout) && (handout.kind !== 'title' || now - shown.at < TITLE_CARD_MS);
