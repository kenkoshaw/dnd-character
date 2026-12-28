// Saves a room's grid and start tile, and takes what is stored by square along (regrid.js).
import * as store from './store.js';
import { ctx } from './campaign.js';
import { recordMove } from './moves.js';
import { allCellKeys } from './fogLogic.js';
import { bySquare, regrid, regridBack, sameSquares } from './regrid.js';

async function readRoom(mapId) {
  const base = `campaigns/${ctx.cid}`, at = `${base}/maps/${mapId}`;
  const [grid, startTile, fogInit, fog, walls, tints, portals, reveals] = await Promise.all([
    ...['grid', 'startTile', 'fogInit', 'fog', 'walls', 'tints', 'portals'].map(k => store.readOnce(`${at}/${k}`)),
    store.readOnce(`${base}/reveals/${mapId}`),
  ]);
  return { grid, startTile, fogInit, stored: bySquare(mapId, { fog, walls, tints, portals, reveals }) };
}

// size: the map's {w, h}. One write, so nobody sees the new grid with the old fog.
// → true when there was a grid in use, which Ctrl/⌘+Z then brings back
export async function saveGrid(mapId, { grid, startTile }, size) {
  const base = `campaigns/${ctx.cid}`, at = `maps/${mapId}`;
  const was = await readRoom(mapId);
  const isNew = !was.fogInit && !was.stored[`${at}/fog`];
  const moved = !sameSquares(was.grid, grid);
  const written = moved ? regrid(was.stored, was.grid, grid, size) : {};
  // A new room begins with the whole map revealed: the DM paints fog on it afterwards.
  if (isNew) written[`${at}/fog`] = Object.fromEntries(allCellKeys(grid, size.w, size.h).map(k => [k, true]));
  await store.patch(base, { ...written, [`${at}/grid`]: grid, [`${at}/startTile`]: startTile, [`${at}/fogInit`]: true });
  if (isNew) return false;
  recordMove({
    kind: 'restore', needs: `${base}/${at}/grid`, label: 'the grid change',
    values: async () => {
      const now = moved ? await readRoom(mapId) : null;
      const back = moved ? regridBack({ before: was.stored, written, now: now.stored, grid: now.grid, old: was.grid, size }) : {};
      return Object.fromEntries(Object.entries({ ...back, [`${at}/grid`]: was.grid, [`${at}/startTile`]: was.startTile })
        .map(([path, value]) => [`${base}/${path}`, value]));
    },
  });
  return true;
}
