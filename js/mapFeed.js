// The map of a room as it changes, without fetching its picture more than once.
// The picture is nearly all of a map (up to 2.8 million characters) and never
// changes: another picture is another room. So it is read once and kept in this
// browser; what does change is followed apart from it.
import * as store from './store.js';

const KEPT = 'dnd-map-pictures';
const KEPT_MOST = 30; // pictures, the oldest go first
const pathOf = (cid, mapId) => `campaigns/${cid}/maps/${mapId}`;
const addressOf = (cid, mapId) => new URL(`/kept/${cid}/${mapId}`, location.href).href; // only a name: nothing is there

// Keep a picture {b64, w, h}. Quietly does nothing where the browser won't.
export async function keepPicture(cid, mapId, image) {
  try {
    const cache = await caches.open(KEPT);
    await cache.put(addressOf(cid, mapId), new Response(JSON.stringify(image)));
    const all = await cache.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - KEPT_MOST)).map(r => cache.delete(r)));
  } catch { /* no room, or not allowed: it is read from the database each time */ }
}

async function keptPicture(cid, mapId) {
  try {
    const image = await (await (await caches.open(KEPT)).match(addressOf(cid, mapId)))?.json();
    return typeof image?.b64 === 'string' && image.w > 0 && image.h > 0 ? image : null;
  } catch { return null; }
}

// → {b64, w, h}, or null when the room is gone
async function pictureOf(cid, mapId) {
  const kept = await keptPicture(cid, mapId);
  if (kept) return kept;
  const image = await store.readOnce(`${pathOf(cid, mapId)}/image`);
  if (image?.b64) keepPicture(cid, mapId, image);
  return image;
}

// What a room may not have yet, on either side of its picture. Firebase shows my
// own first square of fog or first NPC only once the server has answered, unless
// that key is followed by itself. (From the start: a listener that begins while a
// write is on its way is first given what was there before.)
const LATER = [['fog'], ['monsters', 'portals', 'spells', 'tints', 'walls']];

// Follow a room's map: cb(map) now and after every change, with its picture as
// `image`. Returns a function that stops it. Everything else of a map comes in
// two halves, the keys before 'image' and those after it. `grid` and `fog` are in
// the same half, so that nobody ever sees a new grid with the old fog.
export function subMap(cid, mapId, cb, onError = () => {}) {
  const halves = [undefined, undefined]; // undefined: not here yet; null: nothing there
  const firsts = {}; // key → its value, for as long as its half hasn't got it
  let image, stopped = false;
  const tell = () => {
    if (stopped || !image || halves.includes(undefined) || !(halves[0] || halves[1])) return;
    cb({ ...firsts, ...halves[0], ...halves[1], image });
  };
  pictureOf(cid, mapId).then(found => { image = found; tell(); }).catch(onError);
  const path = pathOf(cid, mapId);
  const offs = [
    ...LATER.flatMap((keys, i) => keys.map(key => store.sub(`${path}/${key}`, value => {
      const news = value !== null || key in firsts;
      if (value === null) delete firsts[key]; else firsts[key] = value;
      if (news && halves[i]?.[key] === undefined) tell(); // otherwise its half says so
    }))),
    ...['before', 'after'].map((side, i) => store.subKeys(path, side, 'image', half => { halves[i] = half; tell(); })),
  ];
  return () => { stopped = true; offs.forEach(off => off()); };
}

// The same map, once → the map, or null when the room is gone.
export async function readMap(cid, mapId) {
  const [image, before, after] = await Promise.all([
    pictureOf(cid, mapId), ...['before', 'after'].map(side => store.readKeys(pathOf(cid, mapId), side, 'image')),
  ]);
  return image && (before || after) ? { ...before, ...after, image } : null;
}
