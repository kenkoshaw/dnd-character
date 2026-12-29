// The tutorial, followed from start to end by doing only what its pop-ups say.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, clickMap, dragMap, mapPoint } from './helpers.js';

const CELL = 50; // of examples/map.png
const at = (col, row) => ({ x: (col + 0.5) * CELL, y: (row + 0.5) * CELL });
const shot = async (page, name) => { if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })); };

test('the tutorial leads a new DM from the picture to the extras, and a new player through a move and an attack', async ({ browser }) => {
  test.setTimeout(120_000);
  const { dm, player, errors } = await openTwo(browser);
  const box = page => page.locator('.tour'), press = (page, name) => box(page).getByRole('button', { name, exact: true }).click();
  const says = (page, title, text = '') => expect(async () => {
    expect(await box(page).locator('h3').textContent({ timeout: 300 })).toBe(title);
    expect(await box(page).locator('p').textContent({ timeout: 300 })).toContain(text);
  }).toPass({ timeout: 8000 });
  // The ring is round the thing the step is about.
  const rings = async (page, locator) => expect.poll(async () => {
    const r = await page.locator('.tour-ring').boundingBox(), b = await locator.boundingBox();
    return Boolean(r && b) && Math.abs(r.x + r.width / 2 - b.x - b.width / 2) < 3 && Math.abs(r.y + r.height / 2 - b.y - b.height / 2) < 3;
  }).toBe(true);

  // ---- the DM: map, grid, fog ----
  await signUp(dm, 'Dana DM', { tour: true });
  await dm.locator('#lbCampName').fill('Tutorial');
  await dm.locator('#lbCampName').press('Enter');
  await says(dm, 'Welcome! Start with a map');
  await rings(dm, dm.locator('#suFile'));
  await shot(dm, 'dm-1-upload');
  await press(dm, 'Use the example map');
  await says(dm, 'Crop it');
  await dm.locator('#rcClose').click(); // closed without a room: back to the picture
  await says(dm, 'Welcome! Start with a map');
  await press(dm, 'Use the example map');
  await says(dm, 'Crop it');
  await shot(dm, 'dm-2-crop');
  await press(dm, 'Next');
  await rings(dm, dm.locator('#rcCreate'));
  await dm.locator('#rcCreate').click();
  await says(dm, 'Check the lines', 'Click Keep');
  await rings(dm, dm.locator('#calKeep'));
  await shot(dm, 'dm-3-found');
  await dm.locator('#calScratch').click(); // by hand after all
  await says(dm, 'Line up the squares', 'two grid lines cross');
  await clickMap(dm, 15 * CELL, 8 * CELL);
  await clickMap(dm, 28 * CELL, 18 * CELL);
  await says(dm, 'Line up the squares', 'Now click OK');
  await shot(dm, 'dm-3-grid');
  await dm.locator('#calOk').click();
  await says(dm, 'Count the squares');
  await dm.locator('#calNx').fill('13');
  await dm.locator('#calNy').fill('10');
  await dm.locator('#calGo').click();
  await says(dm, 'Check the lines', 'Next: start tile');
  await dm.locator('#tNext').click();
  await says(dm, 'Where do they begin?', 'where the characters start');
  await clickMap(dm, at(6, 14).x, at(6, 14).y);
  await says(dm, 'Where do they begin?', 'Save map setup');
  await dm.locator('#calSave').click();
  await says(dm, 'Hide the map');
  await shot(dm, 'dm-4-hide');
  await dm.locator('#fogHideAll').click();
  await says(dm, 'Clear the first room');
  await dm.keyboard.down('Control');
  for (let row = 11; row < 18; row++) await dragMap(dm, at(2, row), at(9, row));
  await dm.keyboard.up('Control');
  await shot(dm, 'dm-5-clear');
  await press(dm, 'Next');
  await says(dm, 'Finish the setup');
  await dm.locator('#suDone').click();
  await says(dm, 'Invite your players');
  const link = await dm.locator('.popover input[readonly]').inputValue();
  await shot(dm, 'dm-6-invite');
  await dm.getByRole('button', { name: 'Start playing' }).click();

  // ---- the DM: an NPC, its attack and effect ----
  await says(dm, 'Add a monster', 'this button');
  await rings(dm, dm.locator('#rail').getByRole('button', { name: 'NPCs' }));
  await shot(dm, 'dm-7-npcs');
  await dm.locator('#rail').getByRole('button', { name: 'NPCs' }).click();
  await dm.locator('#monNew').click();
  await says(dm, 'Name and health', 'Choose a picture');
  await press(dm, 'Use the example goblin');
  await says(dm, 'Name and health', 'fits the circle');
  await dm.locator('#cropOk').click();
  await says(dm, 'Name and health', 'max health');
  await dm.locator('#monLabel').fill('Goblin');
  await dm.locator('#monHp').fill('7');
  await shot(dm, 'dm-8-form');
  await dm.locator('#monAdd').click();
  await says(dm, 'Give it an attack', 'to open it');
  await dm.keyboard.press('Escape'); // the panel closed: back to the button that opens it
  await says(dm, 'Add a monster', 'this button');
  await dm.locator('#rail').getByRole('button', { name: 'NPCs' }).click();
  await says(dm, 'Give it an attack', 'to open it');
  await dm.locator('#side [data-open]').click();
  await says(dm, 'Give it an attack', 'Scimitar');
  await dm.locator('#atkName').fill('Scimitar');
  await dm.locator('#atkRange').fill('5');
  await dm.locator('#atkAdd').click();
  await says(dm, 'Put it on the map');
  await dm.locator('#monPlace').click();
  await says(dm, 'Put it on the map', 'click a square'); // and the pop-up is off the map
  await clickMap(dm, at(18, 12).x, at(18, 12).y);
  await says(dm, 'Open its panel');
  await shot(dm, 'dm-9-token');
  // a reload carries on from here
  await dm.reload();
  await says(dm, 'Open its panel');
  await clickMap(dm, at(18, 12).x, at(18, 12).y);
  await says(dm, 'Its attacks');
  await shot(dm, 'dm-10-attacks');
  await dm.locator('.board .skill', { hasText: 'Scimitar' }).click();
  await says(dm, 'Change how it looks');
  await dm.locator('[data-s=edit]').click();
  await says(dm, 'Pick an effect');
  await dm.locator('.skill-groups [data-open=magic]').click();
  await shot(dm, 'dm-11-effect');
  await dm.locator('.skill-pop').getByRole('button', { name: 'Save' }).click();
  await says(dm, 'Try it');
  await dm.locator('.board .skill', { hasText: 'Scimitar' }).click();
  await clickMap(dm, at(19, 12).x, at(19, 12).y);
  await says(dm, 'When they explore');
  await rings(dm, dm.locator('#rail').getByRole('button', { name: 'Fog of war' }));
  await press(dm, 'Next');
  await says(dm, 'When a fight breaks out');
  await rings(dm, dm.locator('#battleBtn'));
  await press(dm, 'Next');
  await says(dm, 'You’re ready to play');
  await shot(dm, 'dm-12-ready');
  await press(dm, 'Show me the extras');
  for (const title of ['Walls', 'Line up the grid again', 'Move the start', 'Colour the floor', 'Spells that stay', 'Prepare an ambush', 'Your own notes', 'Letters and pictures', 'Set the mood', 'Sounds on cue', 'More maps']) {
    await says(dm, title);
    await expect(dm.locator('.tour-ring')).toBeVisible();
    if (title === 'Set the mood') await shot(dm, 'dm-13-extras');
    await press(dm, 'Next');
  }
  await says(dm, 'That’s everything');
  await press(dm, 'Finish');
  await expect(box(dm)).toHaveCount(0);

  // ---- a player ----
  await signUp(player, 'Pat Player', { tour: true });
  await createCharacter(player, 'Thorn');
  await player.goto(link);
  await says(player, 'This is you');
  await rings(player, player.locator('#characters .token'));
  await shot(player, 'player-1-move');
  await dragMap(player, at(6, 14), at(4, 13));
  await says(player, 'Look around');
  await press(player, 'Next');
  await player.getByRole('button', { name: 'My character' }).click();
  await says(player, 'Your attacks');
  await shot(player, 'player-2-attacks');
  await player.locator('.board .skill').first().click();
  await says(player, 'Change how it looks');
  await player.locator('[data-s=edit]').click();
  await says(player, 'Pick an effect');
  await player.locator('.skill-pop').getByRole('button', { name: 'Cancel' }).click();
  await says(player, 'Try it');
  await player.locator('.board .skill').first().click();
  await clickMap(player, at(5, 13).x, at(5, 13).y);
  await says(player, 'In a battle');
  await press(player, 'Next');
  await says(player, 'Point at something');
  const spot = await mapPoint(player, at(5, 15).x, at(5, 15).y);
  await player.mouse.move(spot.x, spot.y);
  await player.keyboard.press('p');
  await says(player, 'Extras');
  await press(player, 'Next');
  await press(player, 'Finish');
  await expect(box(player)).toHaveCount(0);

  // seen once: not again by itself, but from the ? list
  await player.reload();
  await expect(player.locator('#characters .token')).toHaveCount(1);
  await player.waitForTimeout(2000);
  await expect(box(player)).toHaveCount(0);
  await player.keyboard.press('?');
  await player.getByRole('button', { name: 'Show me the tutorial' }).click();
  await says(player, 'This is you');
  await press(player, 'Skip tutorial');
  await expect(box(player)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('skipping the tutorial leaves the setup as it was, and it stays away', async ({ page }) => {
  await signUp(page, 'Dana DM', { tour: true });
  const create = async name => { await page.locator('#lbCampName').fill(name); await page.locator('#lbCampName').press('Enter'); await expect(page.locator('#suFile')).toBeVisible(); };
  await create('First');
  await page.getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(page.locator('.tour, .tour-ring, .tour-line')).toHaveCount(0);
  await page.goto('/?emu#/');
  await createCampaign(page, 'Second'); // the whole setup, with nothing in the way
  await expect(page.locator('.tour')).toHaveCount(0);
});
