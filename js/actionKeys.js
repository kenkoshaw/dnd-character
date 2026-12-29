// The key of each action on a token's board. By default the first action gets
// Q, the next W, and so on along the keyboard; a person may give one another
// letter or number. Pure: no DOM, no Firebase. Held to aim: js/ui/hotkeys.js.

// Keys every player already uses for something else (ui/boardUi.js).
export const TAKEN = ['v', 'c', 'p'];
// A key down for this long is held: the aim shows. Let go before, it was a tap.
export const HOLD_MS = 200;
export const ACTION_KEYS = [...'qwertyuiopasdfghjklzxcvbnm1234567890'].filter(k => !TAKEN.includes(k));

// What was pressed, as an action's key, or null when it can't be one.
export function cleanActionKey(key) {
  const k = typeof key === 'string' ? key.toLowerCase() : '';
  return ACTION_KEYS.includes(k) ? k : null;
}

// ids: the actions' ids in the order the board shows them; saved: {id: key}, the
// chosen ones. → Map id → key. Each keeps the key of its place unless another
// was given that one; it then takes the first free key, so two swap.
export function actionKeys(ids, saved) {
  const out = new Map(), used = new Set();
  const give = (id, key) => { if (key && !out.has(id) && !used.has(key)) { out.set(id, key); used.add(key); } };
  ids.forEach(id => give(id, cleanActionKey(saved?.[id])));
  ids.forEach((id, i) => give(id, ACTION_KEYS[i]));
  ids.forEach(id => { if (!out.has(id)) give(id, ACTION_KEYS.find(k => !used.has(k))); });
  return new Map(ids.filter(id => out.has(id)).map(id => [id, out.get(id)]));
}

// The writes, as {id: key | null}, that give action `id` this key (null: the one
// of its place again) and take it from whichever had chosen it.
export function actionKeyWrites(saved, id, key) {
  const writes = { [id]: key };
  if (key) for (const [other, k] of Object.entries(saved || {})) if (other !== id && cleanActionKey(k) === key) writes[other] = null;
  return writes;
}
