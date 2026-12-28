// Portals: the DM links two walls, tokens walk in on the open side only, and a
// player who comes out in a locked or fogged room sees nothing until it is revealed.
import { test, expect } from '@playwright/test';
import {
  openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, settled, mapPoint, MAP, dbRead, dbPut,
} from './helpers.js';

const middle = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const dot = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
const cellAt = p => p && [Math.floor(p.x / MAP.cell), Math.floor(p.y / MAP.cell)];

async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn'); // on the start tile, 8_6
  const base = `campaigns/${link.split('#/c/')[1]}`;
  const hall = Object.keys(await dbRead(`${base}/rooms`))[0];
  const thorn = async () => Object.values(await dbRead(`${base}/characters`))[0];
  return { dm, player, errors, base, hall, thorn };
}
const strip = dm => dm.locator('#toolopts');
async function portalMode(dm) {
  await dm.locator('#rail [data-tool="wall"]').click();
  await strip(dm).getByRole('button', { name: 'Portal' }).click();
}

test('a pair in one room: in on the open side, out at the other end, and back', async ({ browser }) => {
  const { dm, player, errors, base, hall, thorn } = await table(browser, 'Portals');
  const map = `${base}/maps/${hall}`;
  const at = async () => cellAt((await thorn()).positions[hall]);
  await portalMode(dm);
  await clickMap(dm, 504, 325); // right side of 9_6, from the square on its right: opens to the right
  await expect(strip(dm)).toContainText('Now click where it comes out');
  await clickMap(dm, 504, 325);
  await expect(dm.locator('.toast')).toContainText('another wall');
  await clickMap(dm, 825, 604); // top of 16_12, opens downwards
  await expect(strip(dm)).toContainText('Leads to this room');
  await expect.poll(async () => Object.keys(await dbRead(`${map}/portals`) || {}).sort()).toEqual(['h_16_12', 'v_10_6']);
  expect(Object.keys(await dbRead(`${map}/walls`)).sort()).toEqual(['h_16_12', 'v_10_6']);
  await expect(dm.locator('#portals [data-portal]')).toHaveCount(2);
  await expect(player.locator('#portals [data-portal]')).toHaveCount(0);

  // from its back it is a plain wall
  await dragMap(player, middle(8, 6), middle(12, 6));
  await expect.poll(at).toEqual([9, 6]);
  // turned round, that side is the way in
  await strip(dm).getByRole('button', { name: 'Done' }).click();
  await portalMode(dm);
  await clickMap(dm, 496, 325);
  await strip(dm).getByRole('button', { name: 'Turn round' }).click();
  await expect.poll(async () => (await dbRead(`${map}/portals/v_10_6`)).side).toBe(-1);
  await settled(player);
  const stood = (await thorn()).positions[hall];
  await dragMap(player, stood, middle(12, 6));
  await expect.poll(at).toEqual([16, 12]);
  await expect(player.locator('#dark')).toHaveCount(0);
  // and back
  await dragMap(player, middle(16, 12), middle(16, 10));
  await expect.poll(at).toEqual([9, 6]);
  // one undo takes back the walk and the portal
  await player.keyboard.press('Control+z');
  await expect.poll(at).toEqual([16, 12]);

  // one way: the far end lets nobody in
  await strip(dm).locator('#ptWay').selectOption('in');
  await expect.poll(async () => (await dbRead(`${map}/portals/h_16_12`)).way).toBe('out');
  await settled(player);
  await dragMap(player, middle(16, 12), middle(16, 10));
  await player.waitForTimeout(500);
  expect(await at()).toEqual([16, 12]);

  // taking one wall down ends the pair, the other wall stays; undo brings it back
  await strip(dm).getByRole('button', { name: 'Wall' }).click();
  await clickMap(dm, 496, 325);
  await expect.poll(() => dbRead(`${map}/portals`)).toBeNull();
  expect(Object.keys(await dbRead(`${map}/walls`))).toEqual(['h_16_12']);
  await dm.keyboard.press('Control+z');
  await expect.poll(async () => Object.keys(await dbRead(`${map}/portals`) || {}).length).toBe(2);
  expect(errors).toEqual([]);
});

test('to a locked, fogged room: the player sees nothing until the DM reveals it', async ({ browser }) => {
  const { dm, player, errors, base, hall, thorn } = await table(browser, 'Far portals');
  const { fog, ...plain } = await dbRead(`${base}/maps/${hall}`);
  await dbPut(`${base}/maps/crypt`, { ...plain, name: 'Quibble Crypt', walls: null });
  await dbPut(`${base}/monsterLibrary/gob`, { label: 'Goblin', defaultMaxHp: 7, imageB64: dot });
  await dbPut(`${base}/maps/${hall}/monsters/g1`, { libRef: 'gob', size: 1, ...middle(12, 9), hp: { cur: 7, max: 7 } });
  await dbPut(`${base}/pins/${hall}/p1`, { kind: 'npc', title: 'Secret', text: '', x: 1, y: 1, at: 1, npc: 'g1' });
  await dbPut(`${base}/rooms/crypt`, { name: 'Quibble Crypt', unlocked: false, order: 5 });
  const tab = name => dm.locator('#tabs .tab', { hasText: name });

  await portalMode(dm);
  await clickMap(dm, 496, 325); // right side of 9_6, opens to the left
  await tab('Quibble Crypt').click();
  await expect(strip(dm)).toContainText('for the portal in');
  await clickMap(dm, 225, 204); // top of 4_4, opens downwards
  await expect(strip(dm)).toContainText('Leads to');
  await expect.poll(() => dbRead(`${base}/maps/crypt/portals/h_4_4/to`)).toBe(hall);
  await strip(dm).getByRole('button', { name: 'Show the other end' }).click();
  await expect(tab('Quibble Crypt')).not.toHaveClass(/active/);
  await dm.keyboard.press('v');

  // ---- into the dark ----
  await dragMap(player, middle(8, 6), middle(12, 6));
  await expect.poll(async () => (await thorn()).room).toBe('crypt');
  await expect(player.locator('#dark')).toBeVisible();
  await expect(player.locator('#world')).toBeHidden();
  await expect(player.locator('#tabs .tab')).toHaveCount(0);
  await expect(player.locator('body')).not.toContainText('Quibble');
  await expect(dm.locator('.toast', { hasText: 'Thorn went through a portal to Quibble Crypt' })).toBeVisible();
  await expect(tab('Quibble Crypt').locator('.tab-dark')).toContainText('1');
  await player.reload(); // no way round it
  await expect(player.locator('#dark')).toBeVisible();
  // unlocked but fogged: still nothing
  await dbPut(`${base}/rooms/crypt/unlocked`, true);
  await player.waitForTimeout(500);
  await expect(player.locator('#dark')).toBeVisible();
  // another part of it revealed: still nothing
  await dbPut(`${base}/maps/crypt/fog/15_10`, true);
  await player.waitForTimeout(500);
  await expect(player.locator('#dark')).toBeVisible();
  await expect(player.locator('#tabs .tab')).toHaveCount(0);
  // their own square: there they are
  await dbPut(`${base}/maps/crypt/fog/4_4`, true);
  await expect(player.locator('#dark')).toHaveCount(0);
  await expect(player.locator('#characters .token')).toHaveCount(1);
  await expect(player.locator('#tabs .tab.active')).toContainText('Quibble Crypt');
  await expect.poll(async () => (await thorn()).dark ?? null).toBeNull();
  await expect(dm.locator('.tab-dark')).toHaveCount(0);

  // ---- an NPC goes too, with the DM's pin on it, and undo brings both back ----
  await dragMap(dm, middle(12, 9), middle(9, 9));
  await expect.poll(async () => cellAt(await dbRead(`${base}/maps/${hall}/monsters/g1`))).toEqual([9, 9]);
  await settled(dm);
  await dragMap(dm, { x: middle(9, 9).x - 15, y: middle(9, 9).y + 15 }, { x: middle(9, 6).x - 15, y: middle(9, 6).y + 15 });
  await settled(dm);
  await expect.poll(async () => cellAt(await dbRead(`${base}/maps/${hall}/monsters/g1`))).toEqual([9, 6]);
  await dragMap(dm, { x: middle(9, 6).x - 15, y: middle(9, 6).y + 15 }, middle(12, 6));
  await expect.poll(async () => cellAt(await dbRead(`${base}/maps/crypt/monsters/g1`))).toEqual([5, 4]); // Thorn stands in front of it
  expect(await dbRead(`${base}/maps/${hall}/monsters`)).toBeNull();
  await expect.poll(() => dbRead(`${base}/pins/crypt/p1/npc`)).toBe('g1');
  await dm.keyboard.press('Control+z');
  await expect.poll(async () => cellAt(await dbRead(`${base}/maps/${hall}/monsters/g1`))).toEqual([9, 6]);
  expect(await dbRead(`${base}/maps/crypt/monsters`)).toBeNull();
  await expect.poll(() => dbRead(`${base}/pins/${hall}/p1/npc`)).toBe('g1');

  // ---- deleting a room takes its ends out of the others ----
  await dm.evaluate(async id => (await import('/js/roomOps.js')).deleteRoom((await import('/js/campaign.js')).ctx.cid, id), 'crypt').catch(() => {});
  await expect.poll(() => dbRead(`${base}/maps/${hall}/portals`)).toBeNull();
  expect(Object.keys(await dbRead(`${base}/maps/${hall}/walls`))).toEqual(['v_10_6']);
  expect(errors).toEqual([]);
});

test('going in: let go against the wall, at the map’s edge under fog, and sent by the DM', async ({ browser }) => {
  const { dm, player, errors, base, hall, thorn } = await table(browser, 'Ways in');
  const map = `${base}/maps/${hall}`;
  const at = async () => { const t = await thorn(); return [t.room, ...cellAt(t.positions[t.room])]; };
  const { fog, ...plain } = await dbRead(map);
  await dbPut(`${base}/maps/crypt`, { ...plain, name: 'Crypt' });
  await dbPut(`${base}/rooms/crypt`, { name: 'Crypt', unlocked: false, order: 5 });
  // Only the row Thorn stands in is revealed, out to the left edge of the map.
  await dbPut(`${map}/fog`, Object.fromEntries([...Array(9)].map((_, c) => [`${c}_6`, true])));
  const pair = (id, to) => ({ pair: id, to, way: 'both', tint: 0 });
  await dbPut(`${map}/walls`, { v_9_6: true, v_0_6: true, h_20_2: true });
  await dbPut(`${map}/portals`, {
    v_9_6: { ...pair('a', 'crypt'), side: -1 }, v_0_6: { ...pair('b', hall), side: 1 }, h_20_2: { ...pair('b', hall), side: 1 },
  });
  await dbPut(`${base}/maps/crypt/walls`, { h_4_4: true });
  await dbPut(`${base}/maps/crypt/portals`, { h_4_4: { ...pair('a', hall), side: 1 } });
  await expect(dm.locator('#portals [data-portal]')).toHaveCount(3);

  // the pointer stops short of the wall, but the token is against it
  await dragMap(player, middle(8, 6), { x: 445, y: 325 });
  await expect.poll(at).toEqual(['crypt', 4, 4]);
  await expect(player.locator('#dark')).toBeVisible();
  await player.keyboard.press('Control+z');
  await expect.poll(at).toEqual([hall, 8, 6]);
  await expect(player.locator('#dark')).toHaveCount(0);

  // the edge of the map, to a square under fog on the same page
  await dragMap(player, middle(8, 6), { x: -40, y: 350 }, 20);
  await expect.poll(at).toEqual([hall, 20, 2]);
  await expect(player.locator('#dark')).toBeVisible();

  // the DM, who doesn't drag characters, sends it
  const spot = await mapPoint(dm, middle(8, 6).x, middle(8, 6).y);
  await dm.mouse.click(spot.x, spot.y, { button: 'right' });
  await dm.locator('.ctx-menu').getByText('Send Thorn through the portal').click();
  await expect.poll(at).toEqual(['crypt', 4, 4]);
  await dm.keyboard.press('Control+z');
  await expect.poll(at).toEqual([hall, 20, 2]);
  const away = await mapPoint(dm, middle(4, 9).x, middle(4, 9).y);
  await dm.mouse.click(away.x, away.y, { button: 'right' });
  await expect(dm.locator('.ctx-menu')).toContainText('Move Thorn here');
  await expect(dm.locator('.ctx-menu')).not.toContainText('portal');
  expect(errors).toEqual([]);
});
