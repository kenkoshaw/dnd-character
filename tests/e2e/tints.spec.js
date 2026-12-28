// Tinted squares: the DM paints, the players get it all at once when it is
// finished, in the same shades, and hidden map stays hidden.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, agree, mapPoint, MAP, dbRead, dbPut } from './helpers.js';

const middle = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const row = (r, c0, c1) => [{ x: middle(c0, r)[0], y: middle(c0, r)[1] }, { x: middle(c1, r)[0], y: middle(c1, r)[1] }];

// The colours drawn on the tint canvas in the middle row of some squares.
const colours = (page, squares) => page.locator('.tint-multiply').evaluate((c, { squares, cell }) => c.hidden ? null
  : squares.map(([col, r]) => [...c.getContext('2d').getImageData((col + 0.03) * cell, (r + 0.03) * cell, 1, 1).data].join()), { squares, cell: MAP.cell });
// What the window really shows there.
async function shown(page, col, r) {
  const p = await mapPoint(page, (col + 0.06) * MAP.cell, (r + 0.06) * MAP.cell);
  const shot = (await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y), width: 1, height: 1 } })).toString('base64');
  return page.evaluate(async src => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
    g.drawImage(img, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, shot);
}

test('tints: painted by the DM, seen by players once finished, in the same shades and never under fog', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Colours');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  await expect(player.getByRole('button', { name: 'Tint squares' })).toHaveCount(0); // the DM's only
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const map = `campaigns/${cid}/maps/${mapId}`;
  const stored = () => dbRead(`${map}/tints`);
  const fog = {};
  for (let c = 4; c <= 11; c++) for (let r = 4; r <= 9; r++) fog[`${c}_${r}`] = true;
  await dbPut(`${map}/fog`, fog);
  const plain = await shown(dm, 5, 5);

  // ---- painting: only the DM sees it, and nothing else can be used meanwhile ----
  await dm.evaluate(() => localStorage.setItem('vtt_fog_brush', 1));
  await dm.keyboard.press('t');
  for (const id of ['rail', 'topbar', 'tabs', 'side']) await expect(dm.locator(`#${id}`)).toHaveAttribute('inert', '');
  await dm.getByRole('button', { name: 'Blue' }).click();
  await dragMap(dm, ...row(5, 5, 14)); // 12 to 14 are under fog for the player
  await dm.getByRole('button', { name: 'Green' }).click();
  await dragMap(dm, ...row(6, 5, 8));
  await dragMap(dm, ...row(7, 5, 8));
  await dm.keyboard.press('Control+z'); // the second green row goes again
  await dm.keyboard.down('Control');
  await clickMap(dm, ...middle(8, 6)); // rubs out one square
  await dm.keyboard.up('Control');
  await expect.poll(() => shown(dm, 5, 5)).not.toEqual(plain);
  expect(await stored()).toBeNull();
  expect(await colours(player, [[5, 5]])).toBeNull();

  // ---- finished: the player has it, in the very same shades ----
  await dm.getByRole('button', { name: 'Finished' }).click();
  await expect(dm.locator('#rail')).not.toHaveAttribute('inert', '');
  const want = { '5_6': 'green', '6_6': 'green', '7_6': 'green' };
  for (let c = 5; c <= 14; c++) want[`${c}_5`] = 'blue';
  await expect.poll(stored).toEqual(want);
  const squares = Object.keys(want).map(k => k.split('_').map(Number));
  await expect.poll(() => colours(player, squares)).toEqual(await colours(dm, squares));
  expect(new Set(await colours(player, squares.filter(([, r]) => r === 5))).size).toBeGreaterThan(2); // a patchwork
  // under fog there is only the page's colour
  const page = await player.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number));
  expect(await shown(player, 12, 5)).toEqual(page);
  expect(await shown(player, 11, 5)).not.toEqual(page);

  // ---- painted over, rubbed out, thrown away, undone ----
  await dm.keyboard.press('t');
  await dm.locator('#tintClear').click();
  await dm.keyboard.press('Escape'); // asks: something changed
  await agree(dm);
  expect(await stored()).toEqual(want);
  await dm.keyboard.press('t');
  await dm.getByRole('button', { name: 'Red', exact: true }).click();
  await clickMap(dm, ...middle(5, 5));
  await dm.getByRole('button', { name: 'Rub out' }).click();
  await clickMap(dm, ...middle(6, 5));
  await dm.getByRole('button', { name: 'Finished' }).click();
  const { '6_5': gone, ...rest } = want;
  await expect.poll(stored).toEqual({ ...rest, '5_5': 'red' });
  await dm.keyboard.press('Control+z');
  await expect.poll(stored).toEqual(want);

  // ---- a tint this version doesn't know, or worse, is left out ----
  await dbPut(`${map}/tints`, { '5_5': '"><img src=x onerror="window.__ran=1">', '6_5': 'blue' });
  await expect.poll(async () => (await colours(player, [[5, 5], [6, 5]])).map(c => c !== '0,0,0,0')).toEqual([false, true]);
  await dbPut(`${map}/tints`, null);
  await expect.poll(() => colours(player, [[6, 5]])).toBeNull();
  expect(errors).toEqual([]);
});
