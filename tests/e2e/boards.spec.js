import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, mapPoint, dragMap, testMapPng, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const click = (page, col, row) => clickMap(page, centre(col, row).x, centre(col, row).y);
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// A campaign with Thorn at square 8,6 and the given goblins {id: [col, row]}.
async function table(browser, name, goblins) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, {
    label: 'Goblin', imageB64: DOT, defaultMaxHp: 7, ac: 15, speed: 30,
    attacks: { k1: { name: 'Ram', range: 5, long: null, effect: 'punch', push: 10 } },
  });
  const base = `campaigns/${cid}/maps/${mapId}/monsters`;
  await dbPut(base, Object.fromEntries(Object.entries(goblins).map(([id, [col, row]]) =>
    [id, { libRef: 'gob', size: 1, ...centre(col, row), hp: { cur: 7, max: 7 }, hpVisible: false }])));
  for (const page of [dm, player]) await expect(page.locator('.token.monster')).toHaveCount(Object.keys(goblins).length);
  const squareOf = p => (p ? [Math.floor(p.x / MAP.cell), Math.floor(p.y / MAP.cell)] : null);
  return {
    dm, player, errors, cid, mapId, charId,
    monster: id => dbRead(`${base}/${id}`),
    monsterAt: async id => squareOf(await dbRead(`${base}/${id}`)),
    charAt: async () => squareOf(await dbRead(`campaigns/${cid}/characters/${charId}/positions/${mapId}`)),
  };
}

test('boards: a click opens one, a drag does not; players see *** for a monster', async ({ browser }) => {
  const { dm, player, errors, monster, monsterAt, charAt } = await table(browser, 'Boards', { g1: [11, 6] });
  const board = page => page.locator('#side .board');

  // hovering names the token; the label is gone when the mouse leaves
  await player.locator('.token.monster').hover();
  await expect(player.locator('.tooltip')).toContainText('Goblin');

  await click(player, 11, 6);
  await expect(board(player).locator('h3')).toHaveText('Goblin');
  await expect(board(player).locator('dd')).toHaveText(['***', '***', '***']);
  await expect(board(player).locator('.card-attacks')).toHaveText('***');
  await expect(board(player)).not.toContainText('15');
  await expect(board(player).locator('button, input')).toHaveCount(0);
  await expect(player.locator('.token.monster')).toHaveClass(/selected/);
  // another token takes its place, the same one closes it
  await click(player, 8, 6);
  await expect(board(player).locator('h3')).toHaveText('Thorn');
  await expect(player.locator('.token.monster')).not.toHaveClass(/selected/);
  await click(player, 8, 6);
  await expect(board(player)).toHaveCount(0);
  // a drag moves and opens nothing
  await dragMap(player, centre(8, 6), centre(9, 6));
  await expect.poll(charAt).toEqual([9, 6]);
  await expect(board(player)).toHaveCount(0);

  // the DM sees the numbers and can show the health
  await click(dm, 11, 6);
  await expect(board(dm).locator('dd')).toHaveText(['7/7', '15', '30 ft']);
  await expect(board(dm).locator('.skill', { hasText: 'Ram' })).toHaveAttribute('aria-label', 'Ram · 5 ft · push 10 ft');
  await dragMap(dm, centre(11, 6), centre(12, 6));
  await expect.poll(() => monsterAt('g1')).toEqual([12, 6]);
  await expect(board(dm).locator('h3')).toHaveText('Goblin');
  await click(player, 12, 6);
  await expect(player.locator('.token.monster .enemy-hp')).toHaveCount(0); // a plain black ring
  await board(dm).locator('#mbVis').check();
  await expect(board(player).locator('dd').first()).toHaveText('7/7');
  await expect(player.locator('.token.monster .enemy-hp')).toHaveCount(1);

  // details
  await board(dm).locator('summary').click();
  await board(dm).locator('#mbName').fill('Goblin boss');
  await board(dm).locator('#mbMax').fill('20');
  await board(dm).locator('#mbAc').fill('17');
  await board(dm).getByRole('button', { name: 'Save' }).click();
  await expect(board(dm).locator('dd')).toHaveText(['7/20', '17', '30 ft']);
  await expect(board(player).locator('h3')).toHaveText('Goblin boss');
  expect((await monster('g1')).hp).toEqual({ cur: 7, max: 20 });

  // the DM moves a character with its board: Move to…, then a square
  await click(dm, 9, 6);
  await board(dm).getByRole('button', { name: 'Move to…' }).click();
  await click(dm, 9, 9);
  await expect.poll(charAt).toEqual([9, 9]);
  await expect(board(dm).locator('h3')).toHaveText('Thorn');
  // the player's own board leads to the editor
  await player.keyboard.press('c');
  await board(player).getByRole('button', { name: 'Edit my character' }).click();
  await expect(player.locator('#cpName')).toHaveValue('Thorn');
  expect(errors).toEqual([]);
});

test('monster health: typed points, never past the maximum, and death at 0', async ({ browser }) => {
  const { dm, player, errors, monster } = await table(browser, 'Health', { g1: [11, 6], g2: [13, 6] });
  const box = dm.locator('.board #mbAmount'), hp = dm.locator('.board dd').first();
  await click(dm, 11, 6);
  await box.fill('3');
  await dm.locator('.board [data-b=damage]').click();
  await expect(hp).toHaveText('4/7');
  await box.fill('50');
  await dm.locator('.board [data-b=heal]').click();
  await expect(hp).toHaveText('7/7');
  await box.fill('-2');
  await box.press('Enter');
  await expect(hp).toHaveText('5/7');
  await dm.keyboard.press('Control+z');
  await expect(hp).toHaveText('7/7');

  // more than it has: it dies in front of everyone, and its board closes
  await click(player, 11, 6);
  await box.fill('99');
  const dying = [dm, player].map(page => expect(page.locator('.dying')).toHaveCount(1));
  await box.press('Enter');
  await Promise.all(dying);
  for (const page of [dm, player]) {
    await expect(page.locator('.token.monster')).toHaveCount(1);
    await expect(page.locator('.board')).toHaveCount(0);
    await expect(page.locator('.dying')).toHaveCount(0); // the effect cleans up
  }
  expect(await monster('g1')).toBeNull();
  // Ctrl+Z brings it back with the health it had before the blow
  await dm.keyboard.press('Control+z');
  await expect(player.locator('.token.monster')).toHaveCount(2);
  expect((await monster('g1')).hp).toEqual({ cur: 7, max: 7 });

  await click(dm, 13, 6);
  await dm.locator('.board [data-b=kill]').click();
  await expect(player.locator('.token.monster')).toHaveCount(1);
  expect(await monster('g2')).toBeNull();
  expect(errors).toEqual([]);
});

test('a 20/60 attack: 20 ft is not a minimum, and past it the label says disadv.', async ({ browser }) => {
  const { dm, player, errors, cid } = await table(browser, 'Ranges', { near: [9, 6], far: [16, 6] }); // Thorn is at 8,6
  await dbPut(`campaigns/${cid}/monsterLibrary/gob/attacks/k2`, { name: 'Dagger', range: 20, long: 60, effect: 'arrow' });
  const dagger = dm.locator('.skill', { hasText: 'Dagger' });
  const label = dm.locator('#aim text'), ring = dm.locator('#aim g circle');
  const pointAt = async (col, row) => { const p = await mapPoint(dm, centre(col, row).x, centre(col, row).y); await dm.mouse.move(p.x, p.y); };

  // the far goblin aims: 3 squares is normal range, 6 squares is long range
  await click(dm, 16, 6);
  await expect(dagger).toHaveAttribute('aria-label', 'Dagger · 20/60 ft');
  await dagger.click();
  await pointAt(15, 6); // only the direction counts: Thorn, past the other goblin
  await expect(label).toHaveText('Dagger · 40 ft · disadv.');
  await expect(ring).toBeVisible();
  await pointAt(16, 7); // nobody there: as far as the map goes
  const reach = await dm.locator('#aim line').evaluateAll(lines => Math.max(...lines.map(l => Number(l.getAttribute('y2')))));
  expect(reach).toBeGreaterThan(centre(16, 11).y);
  expect(reach).toBeLessThanOrEqual(MAP.h + 1);
  await expect(ring).toHaveCount(0);
  await dm.keyboard.press('Escape');

  // right beside the target: it aims and fires
  await click(dm, 9, 6);
  await dagger.click();
  await pointAt(8, 6);
  await expect(label).toHaveText('Dagger · 5 ft');
  await expect(ring).toBeVisible();
  await click(dm, 8, 6);
  await expect(dm.locator('#aim')).toHaveCount(0);
  await expect(player.locator('.token.hit')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('walls stop a monster the DM drags outside a battle; it can go round', async ({ browser }) => {
  const { dm, errors, cid, mapId, monsterAt } = await table(browser, 'Monster walls', { g1: [9, 6] });
  await dbPut(`campaigns/${cid}/maps/${mapId}/walls/v_11_6`, true); // between squares 10 and 11 of row 6
  await expect(dm.locator('#walls path').first()).toHaveAttribute('d', /M/);
  await dragMap(dm, centre(9, 6), centre(13, 6));
  await expect.poll(() => monsterAt('g1')).toEqual([10, 6]);
  // its edge stops at the wall: the centre stays 45% of a square short of it
  const square = centre(1, 0).x - centre(0, 0).x;
  const x = async () => Object.values(await dbRead(`campaigns/${cid}/maps/${mapId}/monsters`))[0].x;
  await expect.poll(async () => Math.abs(await x() - (centre(10, 6).x + square * 0.05))).toBeLessThan(1);
  // round the end of the wall
  await dragMap(dm, centre(10, 6), centre(10, 8));
  await expect.poll(() => monsterAt('g1')).toEqual([10, 8]);
  await dragMap(dm, centre(10, 8), centre(13, 8));
  await expect.poll(() => monsterAt('g1')).toEqual([13, 8]);
  expect(errors).toEqual([]);
});

test('knockback: a shove moves the target, a wall stops it, monsters push too', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, monsterAt, charAt } = await table(browser, 'Knockback', { g1: [9, 6] });
  const shove = async (col, row) => {
    if (!await player.locator('.board .skill').count()) await player.keyboard.press('c');
    await player.locator('.board .skill', { hasText: 'Shove' }).click();
    await click(player, col, row);
  };
  await shove(9, 6);
  await expect.poll(() => monsterAt('g1')).toEqual([10, 6]);
  await dm.waitForTimeout(800); // pushed once, however many windows heard of it
  expect(await monsterAt('g1')).toEqual([10, 6]);
  await dm.keyboard.press('Control+z');
  await expect.poll(() => monsterAt('g1')).toEqual([9, 6]);

  // the player's own distance, cut short by a wall one square on
  await dbPut(`characters/${charId}/attackPush/shove`, 20);
  await dbPut(`campaigns/${cid}/maps/${mapId}/walls/v_11_6`, true);
  await expect(player.locator('.board .skill[aria-label*="push 20 ft"]')).toBeVisible();
  await shove(9, 6);
  await expect.poll(() => monsterAt('g1')).toEqual([10, 6]);
  // one square and then on to the wall: the centre ends 45% of a square short of it
  const square = centre(1, 0).x - centre(0, 0).x;
  const x = async () => Object.values(await dbRead(`campaigns/${cid}/maps/${mapId}/monsters`))[0].x;
  await expect.poll(async () => Math.abs(await x() - (centre(10, 6).x + square * 0.05))).toBeLessThan(1);

  // the goblin rams Thorn 10 ft the other way
  await dragMap(dm, centre(10, 6), centre(9, 6));
  await expect.poll(() => monsterAt('g1')).toEqual([9, 6]);
  // being pushed isn't walking: it makes no footsteps
  await player.evaluate(() => {
    window.lengths = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { window.lengths.push(Math.round(this.buffer.duration * 1000)); return start.apply(this, args); };
  });
  await click(dm, 9, 6);
  await dm.locator('.board .skill', { hasText: 'Ram' }).click();
  await click(dm, 8, 6);
  await expect.poll(charAt).toEqual([6, 6]);
  await player.waitForTimeout(500);
  const lengths = await player.evaluate(() => window.lengths);
  expect(lengths.length).toBeGreaterThan(0); // the blow itself
  expect(lengths).not.toContain(300); // how long a 10 ft move is heard
  expect(errors).toEqual([]);
});

test('a new monster: its picture is cropped to a circle, with armour class and speed', async ({ browser }) => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signUp(page, 'Dana DM');
  const cid = (await createCampaign(page, 'Monsters')).split('#/c/')[1];
  await page.keyboard.press('m');
  await page.locator('#monNew').click();
  await page.locator('#monFile').setInputFiles({ name: 'orc.png', mimeType: 'image/png', buffer: testMapPng() });
  await page.locator('.modal button.primary').click();
  await expect(page.locator('#monPic')).toBeVisible();
  await page.locator('#monLabel').fill('Orc');
  await page.locator('#monHp').fill('15');
  await page.locator('#monAc').fill('13');
  await page.locator('#monSpeed').fill('40');
  await page.locator('#monAdd').click();
  await expect.poll(async () => Object.values(await dbRead(`campaigns/${cid}/monsterLibrary`) || {})[0])
    .toMatchObject({ label: 'Orc', defaultMaxHp: 15, ac: 13, speed: 40, imageB64: expect.stringMatching(/^data:image\//) });
  expect(errors).toEqual([]);
});

test('the monster library: a row per kind, click one to edit and save it, add an attack', async ({ browser }) => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signUp(page, 'Dana DM');
  const cid = (await createCampaign(page, 'Library')).split('#/c/')[1];
  await page.keyboard.press('m');
  await expect(page.locator('.mon-list .help')).toHaveText('No NPCs yet.');
  await page.locator('#monNew').click();
  await page.locator('#monFile').setInputFiles({ name: 'orc.png', mimeType: 'image/png', buffer: testMapPng() });
  await page.locator('.modal button.primary').click();
  await page.locator('#monLabel').fill('Orc');
  await page.locator('#monHp').fill('15');
  await page.locator('#monAdd').click();
  await expect(page.locator('.mon-row')).toHaveCount(1);
  await expect(page.locator('.mon-open')).toContainText('Orc');
  await expect(page.locator('.mon-open')).toContainText('15 HP · 0 attacks');
  await page.locator('.mon-open').click();
  await page.locator('#monLabel').fill('Orc chief');
  await page.locator('#monHp').fill('30');
  await page.locator('#monAc').fill('16');
  await page.locator('#atkName').fill('Greataxe');
  await page.locator('#atkRange').fill('5');
  await page.locator('#atkAdd').click();
  await expect(page.locator('.card-attacks li')).toContainText('Greataxe · 5 ft');
  await expect(page.locator('#monLabel')).toHaveValue('Orc chief'); // typed, not saved yet: still there
  await page.locator('#monSave').click();
  await expect(page.locator('.mon-open')).toContainText('Orc chief');
  await expect(page.locator('.mon-open')).toContainText('30 HP · AC 16 · 1 attack');
  await expect.poll(async () => Object.values(await dbRead(`campaigns/${cid}/monsterLibrary`) || {})[0])
    .toMatchObject({ label: 'Orc chief', defaultMaxHp: 30, ac: 16 });
  await page.locator('[data-place]').click();
  await clickMap(page, 625, 425);
  await expect(page.locator('.monster')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Place: the token follows the pointer until a click puts it on a square', async ({ browser }) => {
  const { dm, errors, cid, mapId } = await table(browser, 'Placing', {});
  const placed = async () => Object.values(await dbRead(`campaigns/${cid}/maps/${mapId}/monsters`) || {});
  const held = dm.locator('.place-token'), square = dm.locator('.place-square');
  const pointAt = async (x, y) => { const p = await mapPoint(dm, x, y); await dm.mouse.move(p.x, p.y); return p; };
  const middle = async locator => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const near = (a, b) => { expect(a.x).toBeCloseTo(b.x, 0); expect(a.y).toBeCloseTo(b.y, 0); };
  const pickUp = () => dm.locator('[data-place=gob]').click();

  await dm.keyboard.press('m');
  await pickUp();
  expect(await placed()).toEqual([]); // nothing is placed yet
  const pointer = await pointAt(610, 435); // square 12,8, away from its centre
  await expect(held).toBeVisible();
  near(await middle(held), pointer);
  near(await middle(square), await mapPoint(dm, 625, 425));

  // zooming under a still pointer keeps it there
  await dm.mouse.wheel(0, -300);
  await expect.poll(async () => (await middle(held)).x - pointer.x).toBeCloseTo(0, 0);

  // Esc and right-click put it away; a tool takes over
  await dm.keyboard.press('Escape');
  await expect(held).toHaveCount(0);
  await expect(dm.locator('.mon-list')).toBeVisible(); // the panel stays for the next one
  await pickUp();
  await pointAt(610, 435);
  await dm.mouse.click(pointer.x, pointer.y, { button: 'right' });
  await expect(held).toHaveCount(0);
  await expect(dm.locator('.ctx-menu')).toHaveCount(0);
  await pickUp();
  await dm.locator('#rail [data-tool=measure]').click();
  await expect(held).toHaveCount(0);
  await dm.keyboard.press('Escape');
  expect(await placed()).toEqual([]);

  // a click places one, in the middle of the square, and only one
  await dm.keyboard.press('m');
  await pickUp();
  await clickMap(dm, 610, 435);
  await expect(dm.locator('.token.monster')).toHaveCount(1);
  await expect(held).toHaveCount(0);
  await clickMap(dm, 410, 435);
  await expect.poll(async () => (await placed()).length).toBe(1);
  const [gob] = await placed();
  expect(gob).toMatchObject({ libRef: 'gob', size: 1, hp: { cur: 7, max: 7 }, hpVisible: false });
  expect(gob.x).toBeCloseTo(625, 0);
  expect(gob.y).toBeCloseTo(425, 0);

  // off the map (zoomed out, there is a strip beside it): nothing is placed
  await dm.mouse.move(600, 400);
  await dm.mouse.wheel(0, 2000);
  await pickUp();
  await dm.mouse.click(85, 650);
  await expect(dm.locator('.toast', { hasText: 'off the map' })).toBeVisible();
  await expect(held).toHaveCount(0);

  // touch: press shows it, moving the finger moves it, lifting places it
  await pickUp();
  const cdp = await dm.context().newCDPSession(dm);
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await touch('touchStart', await mapPoint(dm, 325, 325));
  await expect(held).toBeVisible();
  const lift = await mapPoint(dm, 440, 210);
  await touch('touchMove', lift);
  await expect.poll(async () => (await middle(held)).x - lift.x).toBeCloseTo(0, 0);
  expect((await placed()).length).toBe(1);
  await touch('touchEnd');
  await expect.poll(async () => (await placed()).map(m => [Math.round(m.x), Math.round(m.y)]).sort()).toEqual([[425, 225], [625, 425]]);
  await expect(held).toHaveCount(0);
  expect(errors).toEqual([]);
});
