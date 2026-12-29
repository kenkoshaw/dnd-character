// Portals: the DM links two walls, tokens walk in on the open side only, and a
// player who comes out in a locked or fogged room sees nothing until it is revealed.
import { test, expect } from '@playwright/test';
import {
  openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, settled, lightSettled, mapPoint, MAP, dbRead, dbPut,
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
  test.slow(); // it sits out the dark screen, and loads the board twice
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
  await expect(player.locator('#dark')).toBeVisible({ timeout: 20000 });
  // after a while they may look round the open rooms, without a hint of where Thorn is
  await expect(player.locator('#dark')).not.toHaveClass(/looking/);
  await expect(player.locator('#dark.looking')).toBeVisible({ timeout: 9000 });
  await expect(player.locator('#world')).toBeVisible();
  await expect(player.locator('#tabs .tab')).toHaveCount(1);
  await expect(player.locator('.tab-dot')).toHaveCount(0);
  await expect(player.locator('#characters .token')).toHaveCount(0);
  await expect(player.locator('body')).not.toContainText('Quibble');
  const open = await mapPoint(player, middle(8, 6).x, middle(8, 6).y);
  await player.mouse.click(open.x, open.y, { button: 'right' });
  await expect(player.locator('.ctx-menu')).toContainText('Your character is in the dark');
  await player.keyboard.press('Escape');
  await player.mouse.click(open.x, open.y);
  // the DM moves it on, in the dark there and to another dark room, and undoes that: no second dark screen
  await dbPut(`${base}/maps/cave`, { ...plain, name: 'Cave', walls: null });
  await dbPut(`${base}/rooms/cave`, { name: 'Cave', unlocked: false, order: 6 });
  await player.evaluate(() => {
    window.again = 0;
    new MutationObserver(() => { if (document.querySelector('#dark:not(.looking)') || !document.querySelector('#dark')) window.again++; })
      .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  const send = async (room, col, row) => {
    await tab(room).click();
    const p = await mapPoint(dm, middle(col, row).x, middle(col, row).y);
    await dm.mouse.click(p.x, p.y, { button: 'right' });
    await dm.locator('.ctx-menu').getByText('Move Thorn here').click();
  };
  const where = async () => { const t = await thorn(); return [t.room, t.dark, ...cellAt(t.positions[t.room])]; };
  await expect(dm.locator('.toast', { hasText: 'went through a portal' })).toHaveCount(0, { timeout: 10000 });
  await tab('Quibble Crypt').click();
  await settled(dm);
  await send('Quibble Crypt', 6, 6);
  await expect.poll(where).toEqual(['crypt', 'crypt', 6, 6]);
  await tab('Cave').click();
  await settled(dm);
  await send('Cave', 9, 9);
  await expect.poll(where).toEqual(['cave', 'cave', 9, 9]);
  await player.waitForTimeout(500);
  await dm.keyboard.press('Control+z');
  await expect.poll(where).toEqual(['crypt', 'crypt', 6, 6]);
  await dm.keyboard.press('Control+z');
  await expect.poll(where).toEqual(['crypt', 'crypt', 4, 4]);
  await player.waitForTimeout(500);
  expect(await player.evaluate(() => window.again)).toBe(0);
  await expect(player.locator('#dark.looking')).toBeVisible();
  await expect(dm.locator('.toast', { hasText: 'went through a portal' })).toHaveCount(0);
  await tab('test-map').click();
  // unlocked but fogged, and with another part of it revealed: one more tab, and nothing about Thorn
  await dbPut(`${base}/rooms/crypt/unlocked`, true);
  await expect(player.locator('#tabs .tab')).toHaveCount(2);
  await dbPut(`${base}/maps/crypt/fog/15_10`, true);
  await player.waitForTimeout(500);
  await expect(player.locator('#dark.looking')).toBeVisible();
  await expect(player.locator('#tabs .tab.active')).not.toContainText('Quibble');
  await expect(player.locator('.tab-dot')).toHaveCount(0);
  await dbPut(`${base}/rooms/crypt/unlocked`, false);
  await dbPut(`${base}/rooms/crypt/atmosphere`, { light: 'dark', lightAt: 60 });
  // their own square, and more of the room, shown as the room is unlocked: light spreads
  // out from Thorn, in the room's own light from the first moment
  await dbPut(`${base}/maps/crypt/fog`, Object.fromEntries([...Array(12)].flatMap((_, c) => [...Array(8)].map((__, r) => [`${c}_${r}`, true]))));
  await player.evaluate(async () => {
    const { ctx } = await import('/js/campaign.js');
    window.seen = [];
    const look = () => {
      if (ctx.viewMapId === 'crypt' && ctx.spread?.now()) window.seen.push({
        light: getComputedStyle(document.querySelector('.atmosphere-light')).backgroundColor, near: ctx.revealed.has('5_5'), far: ctx.revealed.has('11_7'),
      });
      requestAnimationFrame(look);
    };
    look();
  });
  await dbPut(`${base}/rooms/crypt/unlocked`, true);
  await expect(player.locator('#dark')).toHaveCount(0);
  await expect.poll(() => player.evaluate(() => window.seen.length)).toBeGreaterThan(3);
  await lightSettled(player);
  const seen = await player.evaluate(() => window.seen);
  expect(new Set(seen.map(s => s.light)).size).toBe(1);
  expect(seen[0].light).not.toBe('rgb(255, 255, 255)');
  expect(seen.some(s => s.near && !s.far)).toBe(true);
  expect(seen.some(s => s.far && !s.near)).toBe(false);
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
