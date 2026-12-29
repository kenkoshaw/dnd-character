// Lining up the grid: with another tool on, and again on a map that is in use.
import { test, expect } from '@playwright/test';
import { openTwo, fromScratch, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, testMapPng, MAP, dbRead, dbPut } from './helpers.js';

const at = n => n * MAP.cell;
const mapsOf = link => `campaigns/${link.split('#/c/')[1]}/maps`;
const points = async (page, a, b, across, down) => {
  await clickMap(page, a[0], a[1]);
  await clickMap(page, b[0], b[1]);
  await expect(page.locator('.cal-marker')).toHaveCount(2);
  await page.locator('#calOk').click();
  await page.locator('#calNx').fill(String(across));
  await page.locator('#calNy').fill(String(down));
  await page.locator('#calGo').click();
};

for (const tool of ['wall', 'measure']) {
  test(`a new room added with the ${tool} tool on can be lined up`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await signUp(page, 'Dana DM');
    const maps = mapsOf(await createCampaign(page, 'Stuck'));
    await page.locator(`#rail [data-tool=${tool}]`).click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#tabs .add').click();
    await (await chooser).setFiles({ name: 'cellar.png', mimeType: 'image/png', buffer: testMapPng() });
    await page.locator('#rcCreate').click();
    await fromScratch(page);
    await expect(page.locator('#toolopts')).toHaveCount(0); // the tool is put away

    await dragMap(page, { x: 300, y: 300 }, { x: 420, y: 340 }); // looking around draws nothing
    await points(page, [at(4), at(4)], [at(14), at(14)], 10, 10);
    await page.locator('#tNext').click();
    await clickMap(page, at(5.5), at(5.5));
    await page.locator('#calSave').click();
    await expect(page.locator('.popover')).toHaveCount(0);
    const rooms = Object.values(await dbRead(maps));
    expect(rooms).toHaveLength(2);
    expect(rooms.filter(r => r.walls)).toEqual([]);
    const cellar = rooms.find(r => r.startTile.col === 5);
    expect(cellar.grid.cellPx).toBeCloseTo(MAP.cell, 0);
    expect(errors).toEqual([]);
  });
}

test('the grid of a map in use is lined up again: everything keeps its place, and Ctrl+Z brings it back', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Again');
  const maps = mapsOf(link), id = Object.keys(await dbRead(maps))[0], room = `${maps}/${id}`;
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  // The test picture's 50 px squares; the room below is 200..400 across and 200..400 down.
  const grid = { cellPx: 50, offX: 0, offY: 0, color: '#000000', opacity: 0.5, visible: true };
  const block = (from, to) => Object.fromEntries(from.flatMap(c => to.map(r => [`${c}_${r}`, true])));
  const four = [4, 5, 6, 7];
  await dbPut(`${room}/grid`, grid);
  await dbPut(`${room}/fog`, block(four, four));
  await dbPut(`${room}/tints`, { '4_4': 'blue', '5_4': 'blue', '4_5': 'blue', '5_5': 'blue' });
  await dbPut(`${room}/walls`, Object.fromEntries(four.map(c => [`h_${c}_4`, true])));
  const reveals = `${maps.replace('/maps', '/reveals')}/${id}`;
  await dbPut(`${reveals}/r1`, { name: 'Ambush', at: 1, cells: block([10, 11], [4, 5]) });
  const before = await dbRead(room);

  // Esc and Cancel leave everything as it was, and the tools work again.
  const open = () => dm.getByRole('button', { name: 'Calibrate grid' }).click();
  for (const away of [() => dm.keyboard.press('Escape'), () => dm.locator('#calCancel').click()]) {
    await open();
    await expect(dm.locator('#calKeep')).toBeVisible();
    expect(await dm.locator('#rail').evaluate(el => el.inert)).toBe(true);
    await away();
    await expect(dm.locator('.popover')).toHaveCount(0);
    expect(await dm.locator('#rail').evaluate(el => el.inert)).toBe(false);
  }
  expect(await dbRead(room)).toEqual(before);

  // Twice as big: ten squares become five. A key opens it, whatever tool is on.
  await dm.keyboard.press('w');
  await dm.keyboard.press('g');
  await expect(dm.locator('#rail [data-tool].active')).toHaveAttribute('data-tool', 'move');
  await fromScratch(dm);
  await dm.keyboard.press('Control+z'); // not while the grid is being lined up
  await points(dm, [at(4), at(4)], [at(14), at(14)], 5, 5);
  await dm.locator('#tCell').fill('100');
  for (const o of ['#tOffX', '#tOffY']) await dm.locator(o).fill('0');
  await expect(dm.locator('.popover')).toContainText('keep their place'); // no start tile to choose: it has one
  await dm.locator('#calSave').click();
  await expect(dm.locator('.popover')).toHaveCount(0);
  await expect.poll(async () => (await dbRead(room)).grid.cellPx).toBe(100);
  const after = await dbRead(room);
  expect(after.fog).toEqual(block([2, 3], [2, 3]));
  expect(after.tints).toEqual({ '2_2': 'blue' });
  expect(after.walls).toEqual({ h_2_2: true, h_3_2: true });
  expect(after.startTile).toEqual({ col: 4, row: 3 });
  expect((await dbRead(`${reveals}/r1`)).cells).toEqual({ '5_2': true });
  await expect(player.locator('#characters .token')).toHaveCSS('width', '90px'); // 0.9 of a square, live

  await dm.keyboard.press('Control+z');
  await expect.poll(async () => (await dbRead(room)).grid.cellPx).toBe(50);
  expect(await dbRead(room)).toEqual(before);
  expect((await dbRead(`${reveals}/r1`)).cells).toEqual(block([10, 11], [4, 5]));
  expect(errors).toEqual([]);
});

test('the start tile is moved with its own tool: newcomers appear there, the others stay', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Start');
  const maps = mapsOf(link), id = Object.keys(await dbRead(maps))[0], tile = async () => (await dbRead(`${maps}/${id}`)).startTile;
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const characters = async () => Object.values(await dbRead(`${maps.replace('/maps', '/characters')}`)).map(c => c.positions?.[id]);
  await expect.poll(characters).toEqual([expect.objectContaining({ x: expect.any(Number) })]);
  const [thorn] = await characters();

  await dm.keyboard.press('x');
  await expect(dm.locator('.start-tile')).toBeVisible();
  await expect(player.locator('.start-tile')).toHaveCount(0);
  await dragMap(dm, { x: at(8.5), y: at(6.5) }, { x: at(10), y: at(8) }); // over the token: looks around, moves nothing
  expect(await tile()).toEqual({ col: 8, row: 6 });
  await clickMap(dm, at(14.5), at(3.5));
  await expect.poll(tile).toEqual({ col: 14, row: 3 });
  await clickMap(dm, at(2.5), at(3.5));
  await expect.poll(tile).toEqual({ col: 2, row: 3 });
  await dm.keyboard.press('Control+z');
  await expect.poll(tile).toEqual({ col: 14, row: 3 });
  await dm.keyboard.press('Escape');
  await expect(dm.locator('.start-tile')).toBeHidden();

  const other = await (await browser.newContext()).newPage();
  await signUp(other, 'Robin Player');
  await createCharacter(other, 'Bram');
  await joinCampaign(other, link, 'Bram', 2);
  await expect.poll(async () => (await characters()).filter(Boolean).length).toBe(2);
  const all = await characters();
  expect(all).toContainEqual(thorn);
  const { cellPx, offX, offY } = (await dbRead(`${maps}/${id}`)).grid;
  const bram = all.find(p => p.x !== thorn.x);
  expect([Math.floor((bram.x - offX) / cellPx), Math.floor((bram.y - offY) / cellPx)]).toEqual([14, 3]);
  expect(errors).toEqual([]);
});

test('the points take turns wherever the clicks are, and each can be dragged', async ({ page }) => {
  await signUp(page, 'Dana DM');
  await createCampaign(page, 'Turns');
  await page.keyboard.press('g');
  await fromScratch(page);
  const spots = () => page.locator('.cal-marker').evaluateAll(all => all.map(m => [m.textContent, Math.round(parseFloat(m.style.left) / 50), Math.round(parseFloat(m.style.top) / 50)]));
  const click = async (x, y) => { await clickMap(page, at(x), at(y)); return spots(); };
  expect(await click(8, 4)).toEqual([['1', 8, 4]]);
  expect(await click(18, 14)).toEqual([['1', 8, 4], ['2', 18, 14]]);
  expect(await click(17, 13)).toEqual([['1', 17, 13], ['2', 18, 14]]); // next to point 2, yet it is point 1's turn
  expect(await click(10, 6)).toEqual([['1', 17, 13], ['2', 10, 6]]);
  await dragMap(page, { x: at(10), y: at(6) }, { x: at(12), y: at(9) }); // takes no turn
  expect(await spots()).toEqual([['1', 17, 13], ['2', 12, 9]]);
  expect(await click(12, 9)).toEqual([['1', 12, 9], ['2', 12, 9]]); // on top of point 2: a click all the same
  await page.keyboard.press('Escape');
  await expect(page.locator('.cal-marker')).toHaveCount(0);
});

test('W A S D shift the grid pixel by pixel while fine-tuning, and start no tool', async ({ page }) => {
  await signUp(page, 'Dana DM');
  const maps = mapsOf(await createCampaign(page, 'Nudge'));
  const saved = async () => Object.values(await dbRead(maps))[0].grid;
  await dbPut(`${maps}/${Object.keys(await dbRead(maps))[0]}/grid`, { cellPx: 50, offX: 10, offY: 1, color: '#000000', opacity: 0.5, visible: false });
  await expect.poll(() => page.evaluate(async () => (await import('/js/campaign.js')).ctx.grid.offX)).toBe(10);
  await page.keyboard.press('g');
  await fromScratch(page);
  await page.keyboard.press('d'); // not in this step
  await page.locator('#calSkip').click();
  const offsets = () => page.evaluate(() => ['#tOffX', '#tOffY'].map(s => Number(document.querySelector(s).value)));
  expect(await offsets()).toEqual([10, 1]);
  await page.locator('#tVis').click(); // the keys go on working with a field in use
  for (const k of ['d', 'd', 'd', 'a', 's']) await page.keyboard.press(k);
  expect(await offsets()).toEqual([12, 2]);
  for (let i = 0; i < 5; i++) await page.keyboard.down('w'); // held: it repeats, past the edge of a square
  await page.keyboard.up('w');
  expect(await offsets()).toEqual([12, 47]);
  await expect(page.locator('#rail [data-tool].active')).toHaveAttribute('data-tool', 'move');
  await page.locator('#calSave').click();
  await expect.poll(saved).toMatchObject({ cellPx: 50, offX: 12, offY: 47, visible: true });
  await expect(page.locator('.popover')).toHaveCount(0);
  await page.keyboard.press('w'); // the tools have their keys back
  await expect(page.locator('#rail [data-tool].active')).toHaveAttribute('data-tool', 'wall');
});

test('the grid and walls of a new map are found: kept, left out, undone, and found again on a map in use', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signUp(page, 'Dana DM');
  await page.locator('#lbCampName').fill('Found');
  await page.locator('#lbCampName').press('Enter');
  await page.locator('#suFile').setInputFiles(new URL('../../examples/map.png', import.meta.url).pathname); // 50 px squares
  await page.locator('#rcCreate').click();
  await expect(page.locator('.popover h3')).toHaveText('Grid found');
  const drawn = name => page.locator(`#foundWalls .${name}`).evaluate(el => (el.getAttribute('d').match(/M/g) || []).length);
  expect(await drawn('walls')).toBe(142);

  // undone, then found again; a click leaves a wall out
  await fromScratch(page);
  expect(await drawn('walls')).toBe(0);
  await page.locator('#calAuto').click();
  await expect(page.locator('.popover h3')).toHaveText('Grid found');
  await clickMap(page, 325, 100); // the top wall of the first room
  await clickMap(page, 325, 300); // no wall there: nothing
  expect([await drawn('walls'), await drawn('out')]).toEqual([141, 1]);

  // adjusted: the walls go along, and the one left out stays out
  await page.locator('#calAdjust').click();
  await page.keyboard.press('d');
  await page.waitForTimeout(700); // the lines rest: it looks again
  expect([await drawn('walls'), await drawn('out')]).toEqual([141, 1]);
  await page.keyboard.press('a');
  await page.locator('#tNext').click();
  await clickMap(page, 325, 725);
  await page.locator('#calSave').click();
  await page.locator('#suDone').click();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.locator('#foundWalls')).toHaveCount(0);

  const maps = `campaigns/${page.url().split('#/c/')[1]}/maps`, id = Object.keys(await dbRead(maps))[0];
  const room = async () => dbRead(`${maps}/${id}`);
  await dbPut(`${maps}/${id}/walls/h_7_2`, 'window');
  const first = await room();
  expect(first.grid.cellPx).toBeCloseTo(50, 1);
  expect(Object.keys(first.walls)).toHaveLength(141);
  expect(first.walls.h_6_2).toBeUndefined();
  expect(first.walls.h_8_2).toBe(true);

  // Again, on the map in use: its own walls stay, no others unless asked for, and Ctrl+Z takes them back.
  await page.keyboard.press('g');
  await expect(page.locator('#cal_walls')).not.toBeChecked();
  await page.locator('#cal_walls').check();
  await page.locator('#calKeep').click();
  await expect(page.locator('.popover')).toHaveCount(0);
  await expect.poll(async () => Object.keys((await room()).walls).length).toBe(142);
  expect((await room()).walls.h_7_2).toBe('window');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Object.keys((await room()).walls).length).toBe(141);
  expect(await room()).toEqual(first);
  expect(errors).toEqual([]);
});

test('no grid in the picture: straight on to doing it by hand', async ({ page }) => {
  await signUp(page, 'Dana DM');
  await page.locator('#lbCampName').fill('Plain');
  await page.locator('#lbCampName').press('Enter');
  await page.locator('#suFile').setInputFiles(new URL('../../examples/goblin.png', import.meta.url).pathname);
  await page.locator('#rcCreate').click();
  await expect(page.locator('.popover')).toContainText('No grid found for certain');
  await expect(page.locator('#calOk')).toBeVisible();
  await expect(page.locator('#calAuto')).toHaveCount(0);
});
