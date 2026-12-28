// Writes for handouts, by the Dungeon Master's browser (handouts.js).
import * as store from './store.js';
import { ctx } from './campaign.js';

const base = () => `campaigns/${ctx.cid}`;

export const readHandout = id => store.readOnce(`${base()}/handouts/${id}`);
export const readImage = id => store.readOnce(`${base()}/handoutImages/${id}`);

// picture: {image, thumb} for a new one, null to take it off, undefined to leave it.
// before: the stored handout being changed. → its id
export async function saveHandout(id, handout, picture, before = null) {
  const key = id || crypto.randomUUID().replaceAll('-', '');
  const thumb = picture === undefined ? before?.thumb ?? null : picture?.thumb ?? null;
  await store.multi({
    [`${base()}/handouts/${key}`]: { ...handout, thumb, at: before?.at ?? store.serverNow() },
    ...(picture === undefined ? {} : { [`${base()}/handoutImages/${key}`]: picture?.image ?? null }),
  });
  return key;
}

export const showHandout = id => store.write(`${base()}/shownHandout`, { id, at: store.serverNow() });
export const putAway = () => store.del(`${base()}/shownHandout`);

// wasShown: also takes it off the players' screens
export const deleteHandout = (id, wasShown) => store.multi({
  [`${base()}/handouts/${id}`]: null,
  [`${base()}/handoutImages/${id}`]: null,
  ...(wasShown ? { [`${base()}/shownHandout`]: null } : {}),
});
