// Prepared reveals: the DM gets squares and an ambush ready, the player learns
// nothing of it, and one click shows both.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, agree, MAP, dbRead, dbPut } from './helpers.js';

const middle = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const block = (c0, r0, c1, r1) => {
  const cells = {};
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells[`${c}_${r}`] = true;
  return cells;
};
const dot = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';

test('a room and its ambush are prepared unseen, revealed with one click and taken back', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Ambush');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  await expect(player.getByRole('button', { name: 'Prepared reveals' })).toHaveCount(0); // the DM's only
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const map = `campaigns/${cid}/maps/${mapId}`, stored = `campaigns/${cid}/reveals/${mapId}`;
  const nasty = '<img src=x onerror="window.__ran=1">';
  await dbPut(`campaigns/${cid}/monsterLibrary`, {
    gob: { label: `Goblin ${nasty}`, defaultMaxHp: 7, imageB64: dot }, ogre: { label: 'Ogre', defaultMaxHp: 59, imageB64: dot },
  });
  await dbPut(`${map}/fog`, block(4, 5, 11, 8));
  // everything the database sends the player from here on
  const heard = [];
  player.on('websocket', ws => ws.on('framereceived', f => heard.push(String(f.payload))));
  await player.reload();
  await expect(player.locator('#characters .token')).toHaveCount(1);

  // ---- getting it ready ----
  await dm.keyboard.press('e');
  await expect(dm.locator('.popover')).toContainText('Nothing ready in this room.');
  await dm.locator('#rvNew').click();
  for (const id of ['rail', 'topbar', 'tabs', 'side']) await expect(dm.locator(`#${id}`)).toHaveAttribute('inert', '');
  await dm.getByRole('button', { name: 'Save' }).click(); // nothing to save yet
  await expect(dm.locator('.toast', { hasText: 'Paint some squares' })).toBeVisible();
  const name = 'Crypt<img src=x onerror=__ran=1>'; // names stop at 40 letters
  await dm.locator('#rvName').fill(name);
  const [x0, y] = middle(12, 6), [x1] = middle(15, 6);
  await dragMap(dm, { x: x0, y }, { x: x1, y });
  await dragMap(dm, { x: x0, y: y + 50 }, { x: x1, y: y + 50 });
  await dm.locator('#viewport').click({ position: { x: 5, y: 400 } }); // off the map: paints nothing
  await dm.keyboard.press('Control+z'); // the second row goes again
  await dm.keyboard.down('Control');
  await clickMap(dm, ...middle(15, 6)); // rubs out one square
  await dm.keyboard.up('Control');

  await dm.locator('#rvDo').selectOption('gob');
  await clickMap(dm, ...middle(12, 6));
  await clickMap(dm, ...middle(13, 6));
  await expect(dm.locator('.reveal-npc')).toHaveCount(2);
  await dm.locator('#rvNpc').getByRole('button', { name: 'Remove' }).click();
  await expect(dm.locator('.reveal-npc')).toHaveCount(1);
  await dm.keyboard.press('Control+z');
  await expect(dm.locator('.reveal-npc')).toHaveCount(2);
  await dm.locator('#rvDo').selectOption('ogre');
  await clickMap(dm, ...middle(6, 6)); // an ambush in the open: the player must not see it either
  await dm.locator('#rvNpc select').selectOption('2');
  await dragMap(dm, { x: middle(6, 6)[0], y }, { x: middle(7, 6)[0], y }); // moved a square to the right
  expect(await dbRead(`campaigns/${cid}/reveals`)).toBeNull();
  await dm.getByRole('button', { name: 'Save' }).click();
  await expect(dm.locator('#rail')).not.toHaveAttribute('inert', '');

  const row = dm.locator('.popover .mon-row');
  await expect(row).toContainText('3 squares · 2 × Goblin');
  const [[, saved]] = Object.entries(await dbRead(stored));
  expect(Object.keys(saved.cells).sort()).toEqual(['12_6', '13_6', '14_6']);
  const ogre = Object.values(saved.npcs).find(n => n.libRef === 'ogre');
  expect([ogre.size, Math.round(ogre.x), Math.round(ogre.y)]).toEqual([2, 375, 325]);

  // ---- the player has seen and been sent nothing of it ----
  await player.waitForTimeout(300);
  await expect(player.locator('.monster, .reveal-npc, #reveals')).toHaveCount(0);
  expect(await dbRead(`${map}/monsters`)).toBeNull();
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.join('')).not.toMatch(/Crypt|reveals/);

  // ---- changing it later: Cancel asks and keeps what was saved ----
  await row.locator('.mon-open').click();
  await expect(dm.locator('#rvName')).toHaveValue(name);
  await clickMap(dm, ...middle(20, 12));
  await dm.keyboard.press('Escape');
  await agree(dm);
  await expect(row).toContainText('3 squares');

  // ---- one click ----
  await row.getByRole('button', { name: 'Reveal', exact: true }).click();
  await expect(player.locator('.monster')).toHaveCount(3);
  await expect(dm.locator('.popover')).toContainText('Nothing ready in this room.');
  expect(Object.keys(await dbRead(`${map}/fog`)).length).toBe(8 * 4 + 3);
  const placed = Object.values(await dbRead(`${map}/monsters`));
  expect(placed.find(m => m.libRef === 'gob').hp).toEqual({ cur: 7, max: 7 });
  expect(await dbRead(stored)).toBeNull();

  // ---- Ctrl+Z: hidden again, and ready again ----
  await dm.keyboard.press('Control+z');
  await expect(player.locator('.monster')).toHaveCount(0);
  expect(Object.keys(await dbRead(`${map}/fog`)).length).toBe(8 * 4);
  await expect(row).toContainText('3 squares · 2 × Goblin');
  expect(Object.values(await dbRead(stored))[0]).toEqual(saved);

  // ---- closing the panel takes them off the DM's map; deleting asks ----
  await expect(dm.locator('.reveal-npc')).toHaveCount(3);
  await dm.keyboard.press('e');
  await expect(dm.locator('.reveal-npc')).toHaveCount(0);
  await dm.keyboard.press('e');
  await row.locator('[data-a=delete]').click();
  await agree(dm);
  await expect(dm.locator('.popover')).toContainText('Nothing ready in this room.');
  for (const page of [dm, player]) expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('reveals belong to their room and go with it', async ({ browser }) => {
  const dm = await (await browser.newContext()).newPage();
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Rooms');
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  await dbPut(`campaigns/${cid}/maps/second`, { ...await dbRead(`campaigns/${cid}/maps/${mapId}`), name: 'Cellar' });
  await dbPut(`campaigns/${cid}/rooms/second`, { name: 'Cellar', unlocked: false, order: 5 });
  await dbPut(`campaigns/${cid}/reveals/second/r1`, { name: 'Trapdoor', at: 1, cells: block(1, 1, 2, 2) });
  await dm.keyboard.press('e');
  await expect(dm.locator('.popover .mon-row')).toHaveCount(0);
  await dm.getByRole('button', { name: 'Cellar (1)' }).click();
  await expect(dm.locator('.popover .mon-row')).toContainText('Trapdoor');
  await expect(dm.locator('#reveals .reveal > b')).toHaveText('Trapdoor');
  await dm.getByRole('button', { name: 'Reveal', exact: true }).click();
  await expect(dm.locator('.toast', { hasText: 'once you unlock this room' })).toBeVisible();
  await dm.keyboard.press('Control+z');
  await expect(dm.locator('.popover .mon-row')).toContainText('Trapdoor');

  // ---- deleting the room from its tab: one plain question, nothing to type ----
  const deleteRoom = async () => {
    await dm.locator('.tab', { hasText: 'Cellar' }).click({ button: 'right' });
    await dm.locator('.ctx-menu [data-a=delete]').click();
    await expect(dm.locator('.ask')).toContainText('Are you sure you want to delete "Cellar"');
    await expect(dm.locator('.ask input')).toHaveCount(0);
  };
  await deleteRoom();
  await dm.locator('.ask [data-ask=cancel]').click();
  expect(await dbRead(`campaigns/${cid}/rooms/second`)).not.toBeNull();
  await deleteRoom();
  if (process.env.SHOT) await dm.screenshot({ path: process.env.SHOT });
  await agree(dm);
  await expect.poll(() => dbRead(`campaigns/${cid}/rooms/second`)).toBeNull();
  await expect.poll(() => dbRead(`campaigns/${cid}/reveals`)).toBeNull();
});
