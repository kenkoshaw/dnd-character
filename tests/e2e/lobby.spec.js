import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, testMapPng, charactersOf, agree, clickMap, MAP } from './helpers.js';

const SHEET = JSON.parse(readFileSync(new URL('../fixtures/ddb/seth.json', import.meta.url)));
// D&D Beyond is never called: the proxy's answer comes from the fixture.
const answerSheets = (page, status = 200) => page.route('**/character/*', route => (
  route.request().url().includes('workers.dev')
    ? route.fulfill({ status, json: { success: true, data: SHEET.data || SHEET }, headers: { 'access-control-allow-origin': '*' } })
    : route.continue()));
const picture = { name: 'face.png', mimeType: 'image/png', buffer: testMapPng() };

test('new character: sync fills the form in, changes stick; skip starts blank', async ({ page }) => {
  await answerSheets(page);
  await signUp(page, 'Pat Player');
  await page.locator('#lbNew').click();
  await expect(page.locator('.modal')).toContainText('Sync from your D&D Beyond sheet?');
  await page.locator('#ncSync').click();
  await expect(page.locator('#ncErr')).toContainText('or press Skip');
  await page.locator('#ncDdb').fill('not a link');
  await page.locator('#ncSync').click();
  await expect(page.locator('#ncErr')).toContainText("doesn't look like");
  await page.locator('#ncDdb').fill('https://www.dndbeyond.com/characters/1234');
  await page.locator('#ncSync').click();
  await expect(page.locator('#ncSpeed')).toHaveValue('35');
  await expect(page.locator('#ncHp')).toHaveValue('38');
  await expect(page.locator('#ncName')).not.toHaveValue('');
  expect(await charactersOf(page)).toEqual([]); // nothing is stored before Create
  await page.locator('#ncName').fill('Seth the Second');
  await page.locator('#ncSpeed').fill('40');
  await page.locator('#ncCreate').click();
  await expect(page.locator('.lobby-item', { hasText: 'Seth the Second' })).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0); // closes once everything is saved
  const [synced] = await charactersOf(page);
  expect(synced.speed).toBe(40);
  expect(synced.ddb.id).toBe('1234');
  expect(synced.ddb.walk).toBe(35);
  expect(synced.ddb.overrides).toEqual({ walk: 40 }); // a resync keeps the change
  expect(synced.ddb.hp.max).toBe(38);

  await page.locator('#lbNew').click();
  await page.locator('#ncSkip').click();
  await expect(page.locator('#ncName')).toHaveValue('');
  await expect(page.locator('#ncHp')).toHaveCount(0);
  await page.locator('#ncCreate').click();
  await expect(page.locator('#ncErr')).toHaveText('Give the character a name.');
  await page.locator('#ncName').fill('Plain');
  await page.locator('#ncImg').setInputFiles(picture);
  await page.locator('#cropOk').click();
  await expect(page.locator('#ncPic')).toHaveAttribute('src', /^data:image\/png/);
  await page.locator('#ncCreate').click();
  await expect(page.locator('.lobby-item', { hasText: 'Plain' })).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0); // closes once everything is saved
  const plain = (await charactersOf(page)).find(c => c.name === 'Plain');
  expect(plain.speed).toBe(30);
  expect(plain.imageChoice).toBe('own');
  expect(plain.ddb).toBeUndefined();
});

test('a synced character\'s board shows each attack\'s dice and bonus', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await answerSheets(player);
  await signUp(dm, 'Dana DM');
  await signUp(player, 'Pat Player');
  await player.locator('#lbNew').click();
  await player.locator('#ncDdb').fill('1234');
  await player.locator('#ncSync').click();
  await player.locator('#ncCreate').click();
  await expect(player.locator('#lbChars .lobby-item')).toHaveCount(1);
  await joinCampaign(player, await createCampaign(dm, 'Dice'), 'Seth');
  await player.keyboard.press('c');
  const attack = name => player.locator('.skill', { hasText: name });
  await expect(attack('Claws of Fury')).toHaveAttribute('aria-label', 'Claws of Fury · 1d6 + 4 · 5 ft');
  await expect(attack('Acupuncture Needle')).toHaveAttribute('aria-label', 'Acupuncture Needle · 1d4 + 4 · 20/60 ft');
  expect(errors).toEqual([]);
});

test('map crop: dragging on the picture draws the room, and only that part is saved', async ({ page }) => {
  await signUp(page, 'Dana DM');
  await page.locator('#lbCampName').fill('Crop');
  await page.locator('#lbCampName').press('Enter');
  await page.locator('#suFile').setInputFiles({ name: 'map.png', mimeType: 'image/png', buffer: testMapPng() });
  await expect(page.locator('#rcSize')).toHaveText('Whole picture');
  const canvas = page.locator('.rect-stage canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + x / MAP.w * box.width, box.y + y / MAP.h * box.height];
  const drag = async (a, b) => {
    await page.mouse.move(...at(...a)); await page.mouse.down();
    await page.mouse.move(...at(...b), { steps: 6 }); await page.mouse.up();
  };
  await drag([300, 200], [900, 600]);
  await expect(page.locator('#rcSize')).toHaveText(/^Cropped to (59|60)\d × (39|40)\d px$/);
  await drag([900, 400], [1000, 400]); // the right edge: wider, same height
  await expect(page.locator('#rcSize')).toHaveText(/^Cropped to (69|70)\d × (39|40)\d px$/);
  await drag([600, 400], [500, 400]);  // inside: moves, same size
  await expect(page.locator('#rcSize')).toHaveText(/^Cropped to (69|70)\d × (39|40)\d px$/);
  await page.locator('#rcCreate').click();
  await expect(page.locator('.popover h3')).toHaveText('Calibrate grid');
  await page.waitForFunction(() => document.querySelector('#mapImg')?.naturalWidth > 0);
  const size = await page.locator('#mapImg').evaluate(i => [i.naturalWidth, i.naturalHeight]);
  expect(Math.abs(size[0] - 700)).toBeLessThan(8);
  expect(Math.abs(size[1] - 400)).toBeLessThan(8);
});

test('opening a campaign: players go straight in as their own character, the owner is asked', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  await createCharacter(dm, 'Dana Own Hero');
  const link = await createCampaign(dm, 'Roles');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await player.goto(link); // one free character: joined without a question
  await expect(player.locator('#rail')).toBeVisible();
  await expect(player.locator('.modal')).toHaveCount(0);
  await expect(player.locator('#characters .token')).toHaveCount(1);
  await player.reload();
  await expect(player.locator('#rail')).toBeVisible();
  await expect(player.locator('.modal')).toHaveCount(0);
  await expect(player.locator('#rail [data-tool=fog]')).toHaveCount(0); // not a Dungeon Master

  // the owner picks: Dungeon Master, or bring their own character; never Thorn
  await dm.reload();
  await expect(dm.locator('.role-row')).toHaveCount(2);
  await expect(dm.locator('.modal')).toContainText('Dungeon Master');
  await expect(dm.locator('.modal')).toContainText('Dana Own Hero');
  await expect(dm.locator('.modal')).not.toContainText('Thorn');
  await dm.locator('.role-row', { hasText: 'Dungeon Master' }).click();

  // taken off the board by the DM: the player is asked, not walked back in
  await dm.getByRole('button', { name: 'Settings' }).click();
  await dm.locator('.popover [data-a=del]').click();
  await agree(dm);
  await expect(player.locator('.modal')).toContainText('Join this campaign');
  await player.waitForTimeout(400);
  await expect(player.locator('.modal')).toBeVisible();

  // two free characters: asked which one to bring
  await player.goto('/?emu#/');
  await createCharacter(player, 'Willow');
  await joinCampaign(player, link, 'Willow');
  expect(errors).toEqual([]);
});

test('the DM removes a character from its board: the player is told, and comes back only by choice', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Removing');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const token = dm.locator('#characters .token'), board = dm.locator('#side .board');
  const thorn = { x: 8.5 * MAP.cell, y: 6.5 * MAP.cell }; // the start tile

  await clickMap(player, thorn.x, thorn.y);
  await expect(player.locator('#side .board')).toContainText('Thorn');
  await expect(player.getByRole('button', { name: 'Remove from campaign' })).toHaveCount(0); // the DM's only

  await clickMap(dm, thorn.x, thorn.y);
  const remove = board.getByRole('button', { name: 'Remove from campaign' });
  await remove.click();
  await expect(dm.locator('.ask')).toContainText('Remove Thorn from this campaign?');
  await dm.locator('.ask [data-ask=cancel]').click();
  await expect(token).toHaveCount(1);
  await remove.click();
  await agree(dm);
  await expect(token).toHaveCount(0);
  await expect(board).toHaveCount(0);
  await expect(player.locator('#roleNote')).toHaveText('Thorn was removed from this campaign.');

  // a reload doesn't walk Thorn back in; picking them does
  await player.reload();
  await expect(player.locator('.role-row.free', { hasText: 'Thorn' })).toBeVisible();
  await player.waitForTimeout(400);
  await expect(token).toHaveCount(0);
  await player.locator('.role-row.free', { hasText: 'Thorn' }).click();
  await expect(player.locator('#rail')).toBeVisible();
  await expect(token).toHaveCount(1);
  expect(errors).toEqual([]);
});
