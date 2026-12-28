// The Dungeon Master's private pins: placing, reading, changing, moving and
// deleting them, while the player learns nothing of it.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, mapPoint, MAP, dbRead, dbPut } from './helpers.js';

const middle = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const dot = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
// Take hold of a pin by its head and let go so that its point is at `to`.
async function dragPin(page, pin, to) {
  const r = await pin.boundingBox(), end = await mapPoint(page, to.x, to.y);
  const grab = { x: r.x + r.width / 2, y: r.y + r.height * 0.3 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y - r.height * 0.67, { steps: 6 });
  await page.mouse.up();
}

test('the DM pins notes to the map and to an NPC; the player is sent nothing of it', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Pins');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  await expect(player.getByRole('button', { name: 'Private pins' })).toHaveCount(0);
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const map = `campaigns/${cid}/maps/${mapId}`, stored = `campaigns/${cid}/pins/${mapId}`;
  const pins = async () => Object.values(await dbRead(stored) || {});
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', defaultMaxHp: 7, imageB64: dot });
  await dbPut(`${map}/monsters/g1`, { libRef: 'gob', size: 1, ...middle(12, 4), hp: { cur: 7, max: 7 } });
  const heard = []; // everything the database sends the player from here on
  player.on('websocket', ws => ws.on('framereceived', f => heard.push(String(f.payload))));
  await player.reload();
  await expect(player.locator('.monster')).toHaveCount(1);

  // ---- a trap ----
  await dm.keyboard.press('n');
  await expect(dm.locator('.popover')).toContainText('No pins in this room yet.');
  await dm.getByRole('button', { name: 'Trap' }).click();
  await dm.locator('#viewport').click({ position: { x: 5, y: 400 } }); // off the map: still on the pointer
  expect(await pins()).toEqual([]);
  const spot = middle(5, 9);
  await clickMap(dm, spot.x, spot.y);
  await expect(dm.locator('#pinTitle')).toBeFocused();
  const nasty = '<img src=x onerror="window.__ran=1">';
  await dm.keyboard.type(`Pit ${nasty}`); // replaces the title it was given
  await dm.keyboard.press('Enter');
  await dm.keyboard.type(`DC 15 Quibbleshanks ${nasty}`);
  await dm.keyboard.press('Shift+Tab');
  await dm.locator('#pinDone').click(); // at once: the last letters are saved all the same
  await expect.poll(async () => (await pins())[0]?.text).toBe(`DC 15 Quibbleshanks ${nasty}`);
  const [trap] = await pins();
  expect([trap.kind, trap.title, Math.round(trap.x), Math.round(trap.y)]).toEqual(['trap', `Pit ${nasty}`, spot.x, spot.y]);
  await expect(dm.locator('.popover .mon-row')).toContainText('Quibbleshanks');

  // hover shows it, a click opens it and another closes it, a drag moves it
  const pin = dm.locator('#pins .pin').first();
  await dm.keyboard.press('n');
  await pin.hover();
  await expect(dm.locator('.tooltip')).toContainText('Quibbleshanks');
  await pin.click();
  await expect(dm.locator('#pinText')).toHaveValue(`DC 15 Quibbleshanks ${nasty}`);
  await pin.click();
  await expect(dm.locator('.popover')).toHaveCount(0);
  const next = middle(7, 9);
  await dragPin(dm, pin, next);
  await expect.poll(async () => Math.abs((await pins())[0].x - next.x) < 3).toBe(true);
  await expect(dm.locator('.popover')).toHaveCount(0); // it was a drag, not a click

  // ---- on an NPC: it goes along ----
  await dm.keyboard.press('n');
  await dm.getByRole('button', { name: 'What an NPC knows' }).click();
  await clickMap(dm, middle(12, 4).x, middle(12, 4).y);
  await expect(dm.locator('#pinWhere')).toContainText('Stuck to Goblin');
  await dm.keyboard.press('Tab');
  await dm.locator('.popover-close').click();
  const second = dm.locator('#pins .pin.on-npc');
  const fromNpc = async () => Math.round((await second.boundingBox()).x - (await dm.locator('.monster').boundingBox()).x);
  const before = await fromNpc(), stood = (await dm.locator('.monster').boundingBox()).x;
  const low = { x: middle(12, 4).x - 14, y: middle(12, 4).y + 14 }; // the token beside its pin
  await dragMap(dm, low, { x: low.x + 4 * MAP.cell, y: low.y });
  expect((await dm.locator('.monster').boundingBox()).x).toBeGreaterThan(stood + 50);
  await expect.poll(fromNpc).toBe(before);
  await dragPin(dm, second, middle(18, 10)); // and off it again
  await expect(dm.locator('#pins .pin.on-npc')).toHaveCount(0);

  // ---- delete, and take that back ----
  await pin.click();
  await dm.locator('#pinDelete').click();
  await expect(dm.locator('#pins .pin')).toHaveCount(1);
  await dm.keyboard.press('Control+z');
  await expect(dm.locator('#pins .pin')).toHaveCount(2);
  await expect.poll(async () => (await pins()).some(p => p.text.includes('Quibbleshanks'))).toBe(true);

  // ---- out of the way of a tool, and hidden for sharing the screen ----
  await dm.keyboard.press('w');
  const r = await pin.boundingBox();
  await dm.mouse.click(r.x + r.width / 2, r.y + r.height * 0.3);
  await expect.poll(async () => Object.keys(await dbRead(`${map}/walls`) || {}).length).toBe(1); // the wall tool got the click
  await dm.keyboard.press('v');
  await dm.keyboard.press('n');
  await dm.locator('#pinShow').uncheck();
  await expect(dm.locator('#pins .pin')).toHaveCount(0);
  await dm.reload();
  await expect(dm.locator('#rail button')).toHaveCount(11);
  await dm.keyboard.press('n');
  await expect(dm.locator('.popover .mon-row')).toHaveCount(2);
  await expect(dm.locator('#pins .pin')).toHaveCount(0);
  await dm.locator('#pinShow').check();
  await expect(dm.locator('#pins .pin')).toHaveCount(2);

  // ---- the player has seen and been sent nothing of it ----
  await expect(player.locator('#pins, .pin')).toHaveCount(0);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.join('')).not.toMatch(/Quibbleshanks|pins/);
  // nor does the DM's own window keep them once it is choosing another role
  await dm.getByRole('button', { name: /Switch/ }).click();
  await expect(dm.locator('.modal-backdrop')).toBeVisible();
  await expect(dm.locator('#pins .pin')).toHaveCount(0);
  for (const page of [dm, player]) expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('pins belong to their room and go with it', async ({ browser }) => {
  const dm = await (await browser.newContext()).newPage();
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Rooms');
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  await dbPut(`campaigns/${cid}/maps/second`, { ...await dbRead(`campaigns/${cid}/maps/${mapId}`), name: 'Cellar' });
  await dbPut(`campaigns/${cid}/rooms/second`, { name: 'Cellar', unlocked: false, order: 5 });
  await dbPut(`campaigns/${cid}/pins/second/p1`, { kind: 'loot', title: 'Chest', text: '40 gp', x: 200, y: 200, at: 1 });
  await dm.keyboard.press('n');
  await expect(dm.locator('#pins .pin')).toHaveCount(0);
  await dm.getByRole('button', { name: 'Cellar (1)' }).click();
  await expect(dm.locator('#pins .pin')).toHaveCount(1);
  await dm.locator('.popover .mon-open').click();
  await expect(dm.locator('#pinText')).toHaveValue('40 gp');
  await dm.locator('#pinText').fill('60 gp');
  await dm.evaluate(async id => (await import('/js/campaign.js')).ctx.setView(id), mapId); // the room changes under the open note
  await expect(dm.locator('.popover')).toContainText('No pins in this room yet.');
  await expect.poll(async () => (await dbRead(`campaigns/${cid}/pins/second/p1`)).text).toBe('60 gp');
  await dm.evaluate(async id => (await import('/js/roomOps.js')).deleteRoom(id, 'second'), cid);
  await expect.poll(() => dbRead(`campaigns/${cid}/pins`)).toBeNull();
});
