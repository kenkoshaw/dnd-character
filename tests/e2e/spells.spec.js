import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, MAP, dbRead, dbPut, agree } from './helpers.js';

const at = (col, row) => ({ x: col * MAP.cell, y: row * MAP.cell }); // a corner of the grid
const spell = (page, name) => page.locator('#spells .spell:not(.ending)', { hasText: name });
const row = (page, name) => page.locator('#spHere li', { hasText: name });
const pick = (page, name) => page.locator('.cond-grid').getByRole('button', { name }).click();
const openPanel = async page => { await page.keyboard.press('l'); await expect(page.locator('.popover h3')).toHaveText('Lingering spells'); };
// Clicks a little beside the corner, as a hand does: it must snap.
const place = (page, col, row) => clickMap(page, at(col, row).x + 9, at(col, row).y - 7);

async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  return { dm, player, errors, cid, mapId, charId, mapSpells: () => dbRead(`campaigns/${cid}/maps/${mapId}/spells`), charSpells: () => dbRead(`campaigns/${cid}/characters/${charId}/spells`) };
}

test('lingering spells: placed, moved and ended by the DM alone, seen by everyone', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, mapSpells, charSpells } = await table(browser, 'Spells');

  // ---- a web, which snaps to the grid ----
  await openPanel(dm);
  await pick(dm, 'Web');
  await expect(dm.locator('.spell-outline')).toHaveCount(1);
  await place(dm, 5, 4);
  await expect(dm.locator('.spell-outline')).toHaveCount(0);
  for (const page of [dm, player]) await expect(spell(page, 'Web')).toHaveCount(1);
  const [web] = Object.values(await mapSpells());
  expect(web).toMatchObject({ name: 'Web', look: 'web', shape: 'square', size: 20 });
  expect(web.x).toBeCloseTo(at(5, 4).x, 0);
  expect(web.y).toBeCloseTo(at(5, 4).y, 0);
  expect(web.rounds).toBeUndefined();
  // 20 ft is four squares, on the map in both windows
  const width = await spell(player, 'Web').evaluate(el => el.offsetWidth);
  expect(Math.abs(width - 4 * MAP.cell)).toBeLessThan(3);

  // ---- a player has no such tool, by button, key or the ? list ----
  await expect(player.getByRole('button', { name: 'Lingering spells' })).toHaveCount(0);
  await player.keyboard.press('l');
  await expect(player.locator('#spHere')).toHaveCount(0);
  await player.keyboard.press('?');
  await expect(player.locator('.shortcuts')).toBeVisible();
  await expect(player.locator('.shortcuts')).not.toContainText('Lingering spells');

  // ---- a wall, pulled from end to end; never longer than it may be ----
  await pick(dm, 'Wall of Fire');
  await clickMap(dm, at(10, 10).x, at(10, 10).y); // a click is no wall: it stays on the pointer
  await expect(dm.locator('.toast').last()).toContainText('pull to the other');
  await expect(dm.locator('.spell-outline')).toHaveCount(1);
  await dragMap(dm, at(3, 10), at(17, 10));
  for (const page of [dm, player]) await expect(spell(page, 'Wall of Fire · 10 rounds left')).toHaveCount(1);
  const wall = async () => Object.values(await mapSpells()).find(s => s.look === 'fire');
  const first = await wall();
  expect(first).toMatchObject({ shape: 'wall', size: 60, rounds: 10 });
  expect(Math.hypot(first.x2 - first.x, first.y2 - first.y)).toBeCloseTo(12 * (await dbRead(`campaigns/${cid}/maps/${mapId}/grid`)).cellPx, 0);

  // ---- moved, given a new length, and Esc puts one away ----
  await row(dm, 'Wall of Fire').getByRole('button', { name: 'Move' }).click();
  await dragMap(dm, at(4, 2), at(4, 6));
  await expect.poll(async () => (await wall()).x2).toBeLessThan(at(5, 0).x);
  expect((await wall()).rounds).toBe(10);
  await row(dm, 'Wall of Fire').locator('select').selectOption('3');
  await expect(spell(player, 'Wall of Fire · 3 rounds left')).toHaveCount(1);
  await pick(dm, 'Darkness');
  await expect(dm.locator('.spell-outline')).toHaveCount(1);
  await dm.keyboard.press('Escape');
  await expect(dm.locator('.spell-outline')).toHaveCount(0);
  await expect(dm.locator('.popover h3')).toHaveText('Lingering spells');

  // ---- one of their own making ----
  await pick(dm, 'Make your own');
  await dm.locator('#spName').fill('<img src=x onerror="window.__ran=1">');
  await dm.locator('#spLook').selectOption('ice');
  await dm.locator('#spSize').fill('10');
  await dm.locator('#spPlace').click();
  await place(dm, 12, 12);
  await expect(row(dm, '<img src=x')).toBeVisible();
  await expect(spell(player, '<img src=x')).toHaveCount(1);
  for (const page of [dm, player]) expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  await row(dm, '<img src=x').getByRole('button', { name: 'End' }).click();
  await expect(spell(player, '<img src=x')).toHaveCount(0);

  // ---- one a player placed when they still could: the DM moves and ends it ----
  await dbPut(`campaigns/${cid}/characters/${charId}/spells/old`, { name: 'Silence', look: 'magic', shape: 'circle', size: 10, ...at(10, 5), at: 1, room: mapId });
  for (const page of [dm, player]) await expect(spell(page, 'Silence')).toHaveCount(1);
  await expect(row(dm, 'Silence')).toContainText('Thorn');
  await row(dm, 'Silence').getByRole('button', { name: 'Move' }).click();
  await place(dm, 12, 7);
  await expect.poll(async () => (await charSpells()).old.x).toBeCloseTo(at(12, 7).x, 0);
  await row(dm, 'Silence').getByRole('button', { name: 'End' }).click();
  await expect(spell(player, 'Silence')).toHaveCount(0);
  expect(await charSpells()).toBeNull();

  // The rest is all there after a reload.
  await player.reload();
  await expect(spell(player, 'Wall of Fire')).toHaveCount(1);
  await expect(spell(player, 'Web')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('lingering spells count down with the turn order', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, mapSpells, charSpells } = await table(browser, 'Countdown');
  await dbPut(`campaigns/${cid}/characters/${charId}/spells/old`, { name: 'Moonbeam', look: 'light', shape: 'circle', size: 5, ...at(12, 8), at: 1, rounds: 1, room: mapId });
  await expect(spell(player, 'Moonbeam · 1 round left')).toHaveCount(1);
  await openPanel(dm);
  await pick(dm, 'Fog Cloud');
  await place(dm, 6, 6);
  await pick(dm, 'Grease');
  await dm.locator('#spRounds').selectOption('2');
  await place(dm, 12, 12);
  await expect(spell(player, 'Grease · 2 rounds left')).toHaveCount(1);

  await dm.getByRole('button', { name: 'Start battle' }).click();
  await dm.locator('#battle li[data-key^="c:"] input').fill('15');
  await dm.locator('#battle [data-a=begin]').click();
  await expect(dm.locator('#battle h3')).toHaveText('⚔ Battle · Round 1');
  expect((await charSpells()).old.clock).toMatchObject({ round: 1, i: 0 });
  expect(Object.values(await mapSpells()).filter(s => s.clock)).toHaveLength(1);

  await dm.locator('#battle [data-a=endturn]').click(); // round 2
  for (const page of [dm, player]) {
    await expect(spell(page, 'Moonbeam')).toHaveCount(0);
    await expect(spell(page, 'Grease · 1 round left')).toHaveCount(1);
  }
  await expect(dm.locator('.toast', { hasText: 'Moonbeam has ended.' })).toHaveCount(1);
  // Ending the battle ends the countdown; the cloud has none, so it stays.
  await dm.locator('#battle [data-a=end]').click();
  await agree(dm);
  for (const page of [dm, player]) {
    await expect(spell(page, 'Grease')).toHaveCount(0);
    await expect(spell(page, 'Fog Cloud')).toHaveCount(1);
  }
  await expect(player.locator('.toast', { hasText: 'has ended' })).toHaveCount(0);
  // The next one cleared away the one that was over.
  await pick(dm, 'Silence');
  await place(dm, 12, 8);
  await expect(spell(player, 'Silence')).toHaveCount(1);
  expect(Object.values(await mapSpells()).map(s => s.name).sort()).toEqual(['Fog Cloud', 'Silence']);
  expect(errors).toEqual([]);
});

test('a spell tells a player nothing about hidden map', async ({ browser }) => {
  const { dm, player, errors, cid, mapId } = await table(browser, 'Hidden');
  const saved = (look, more) => ({ name: look, look, shape: 'circle', size: 20, at: 1, ...more });
  await dbPut(`campaigns/${cid}/maps/${mapId}/fog`, { '8_6': true, '9_6': true, '8_7': true, '9_7': true, '0_0': true });
  await dbPut(`campaigns/${cid}/maps/${mapId}/spells`, {
    a: saved('fire', at(11, 7)),                        // half in the open squares
    b: saved('fog', at(1, 1)),                          // over the map's corner
    c: saved('web', at(20, 12)),                        // wholly under fog
  });
  await expect(player.locator('#spells .spell')).toHaveCount(2);
  await expect(dm.locator('#spells .spell')).toHaveCount(3);
  // Outside the open squares every pixel is the empty page.
  await player.addStyleTag({ content: '#rail, #topbar, #tabs, #side, #characters, .toast, .hint { visibility: hidden !important; }' });
  await player.waitForTimeout(900);
  const box = await player.locator('#mapImg').boundingBox();
  const shot = (await player.screenshot()).toString('base64');
  const { wrong, burning } = await player.evaluate(async ({ shot, box }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const zoom = box.width / 1200;
    const open = (x0, y0, x1, y1) => ({ l: box.x + x0 * zoom - 4, t: box.y + y0 * zoom - 4, r: box.x + x1 * zoom + 4, b: box.y + y1 * zoom + 4 });
    const areas = [open(400, 300, 500, 400), open(0, 0, 50, 50)];
    let wrong = 0, burning = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (areas.some(o => x > o.l && x < o.r && y > o.t && y < o.b)) { if (d[i] > 150 && d[i + 2] < 90) burning++; continue; }
      if (d[i] !== 0x14 || d[i + 1] !== 0x14 || d[i + 2] !== 0x1a) wrong++;
    }
    return { wrong, burning };
  }, { shot, box });
  expect(wrong).toBe(0);
  expect(burning).toBeGreaterThan(100); // the part in the open does show
  expect(errors).toEqual([]);
});
