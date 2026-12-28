import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, dragMap, mapPoint, settled, MAP, dbRead, dbPut, agree } from './helpers.js';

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

test('lingering spells: placed, moved and ended by the DM and by a player, seen by both', async ({ browser }) => {
  const { dm, player, errors, mapId, mapSpells, charSpells, cid } = await table(browser, 'Spells');

  // ---- the DM: a web, which snaps to the grid ----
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

  // ---- a player: a wall, pulled from end to end; never longer than it may be ----
  await openPanel(player);
  await expect(row(player, 'Web')).toBeVisible();
  await expect(row(player, 'Web').locator('button, select')).toHaveCount(0); // not theirs
  await pick(player, 'Wall of Fire');
  await clickMap(player, at(10, 10).x, at(10, 10).y); // a click is no wall: it stays on the pointer
  await expect(player.locator('.toast').last()).toContainText('pull to the other');
  await expect(player.locator('.spell-outline')).toHaveCount(1);
  await dragMap(player, at(3, 10), at(23, 10));
  for (const page of [dm, player]) await expect(spell(page, 'Wall of Fire · 10 rounds left')).toHaveCount(1);
  const [wall] = Object.values(await charSpells());
  expect(wall).toMatchObject({ look: 'fire', shape: 'wall', size: 60, rounds: 10, room: mapId });
  expect(Math.hypot(wall.x2 - wall.x, wall.y2 - wall.y)).toBeCloseTo(12 * (await dbRead(`campaigns/${cid}/maps/${mapId}/grid`)).cellPx, 0);
  await expect(row(dm, 'Wall of Fire')).toContainText('Thorn');

  // ---- moved by its caster, a new length by the DM, and Esc puts one away ----
  await row(player, 'Wall of Fire').getByRole('button', { name: 'Move' }).click();
  await dragMap(player, at(4, 2), at(4, 6));
  await expect.poll(async () => Object.values(await charSpells())[0].x2).toBeLessThan(at(5, 0).x);
  expect(Object.values(await charSpells())[0].rounds).toBe(10);
  await row(dm, 'Wall of Fire').locator('select').selectOption('3');
  await expect(spell(player, 'Wall of Fire · 3 rounds left')).toHaveCount(1);
  await pick(player, 'Darkness');
  await expect(player.locator('.spell-outline')).toHaveCount(1);
  await player.keyboard.press('Escape');
  await expect(player.locator('.spell-outline')).toHaveCount(0);
  await expect(player.locator('.popover h3')).toHaveText('Lingering spells');

  // ---- one of their own making, and ended ----
  await pick(player, 'Make your own');
  await player.locator('#spName').fill('<img src=x onerror="window.__ran=1">');
  await player.locator('#spLook').selectOption('ice');
  await player.locator('#spSize').fill('10');
  await player.locator('#spPlace').click();
  await place(player, 16, 8);
  for (const page of [dm, player]) await expect(row(page, '<img src=x')).toBeVisible();
  expect(await dm.evaluate(() => window.__ran)).toBeUndefined();
  await row(dm, '<img src=x').getByRole('button', { name: 'End' }).click(); // the DM ends anyone's
  await expect(row(player, '<img src=x')).toHaveCount(0);
  await row(dm, 'Web').getByRole('button', { name: 'End' }).click();
  await expect(player.locator('#spells .spell')).toHaveCount(1);
  expect(await mapSpells()).toBeNull();

  // It is all there after a reload.
  await player.reload();
  await expect(spell(player, 'Wall of Fire')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('lingering spells count down with the turn order', async ({ browser }) => {
  const { dm, player, errors, cid, charId, mapSpells, charSpells } = await table(browser, 'Countdown');
  await openPanel(player);
  await pick(player, 'Moonbeam');
  await player.locator('#spRounds').selectOption('1');
  await place(player, 12, 8);
  await expect(spell(player, 'Moonbeam · 1 round left')).toHaveCount(1);
  await openPanel(dm);
  await pick(dm, 'Fog Cloud');
  await place(dm, 6, 6);
  await pick(dm, 'Grease');
  await dm.locator('#spRounds').selectOption('2');
  await place(dm, 18, 8);
  await expect(spell(player, 'Grease · 2 rounds left')).toHaveCount(1);

  await dm.getByRole('button', { name: 'Start battle' }).click();
  await dm.locator('#battle li[data-key^="c:"] input').fill('15');
  await dm.locator('#battle [data-a=begin]').click();
  await expect(dm.locator('#battle h3')).toHaveText('⚔ Battle · Round 1');
  expect(Object.values(await charSpells())[0].clock).toMatchObject({ round: 1, i: 0 });
  expect(Object.values(await mapSpells()).filter(s => s.clock)).toHaveLength(1);

  await dm.locator('#battle [data-a=endturn]').click(); // round 2
  for (const page of [dm, player]) {
    await expect(spell(page, 'Moonbeam')).toHaveCount(0);
    await expect(spell(page, 'Grease · 1 round left')).toHaveCount(1);
    await expect(page.locator('.toast', { hasText: 'Moonbeam has ended.' })).toHaveCount(1);
  }
  // Ending the battle ends the countdown; the cloud has none, so it stays.
  await dm.locator('#battle [data-a=end]').click();
  await agree(dm);
  for (const page of [dm, player]) {
    await expect(spell(page, 'Grease')).toHaveCount(0);
    await expect(spell(page, 'Fog Cloud')).toHaveCount(1);
  }
  await expect(player.locator('.toast', { hasText: 'Grease' })).toHaveCount(0); // not theirs
  // The next one cleared away the one that was over.
  await pick(player, 'Silence');
  await place(player, 12, 8);
  await expect(spell(dm, 'Silence')).toHaveCount(1);
  expect(Object.keys(await dbRead(`campaigns/${cid}/characters/${charId}/spells`))).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a spell tells a player nothing about hidden map', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charSpells } = await table(browser, 'Hidden');
  const saved = (look, more) => ({ name: look, look, shape: 'circle', size: 20, at: 1, ...more });
  await dbPut(`campaigns/${cid}/maps/${mapId}/fog`, { '8_6': true, '9_6': true, '8_7': true, '9_7': true, '0_0': true });
  await dbPut(`campaigns/${cid}/maps/${mapId}/spells`, {
    a: saved('fire', at(11, 7)),                        // half in the open squares
    b: saved('fog', at(1, 1)),                          // over the map's corner
    c: saved('web', at(20, 12)),                        // wholly under fog
  });
  await expect(player.locator('#spells .spell')).toHaveCount(2);
  await expect(dm.locator('#spells .spell')).toHaveCount(3);
  await openPanel(player);
  await expect(player.locator('#spHere li')).toHaveCount(2);

  // They can't place one on hidden map, nor past its edge, and hear the same.
  await pick(player, 'Silence');
  for (const [col, r] of [[14, 10], [-1.5, 3]]) {
    await settled(player);
    const p = await mapPoint(player, at(col, r).x, at(col, r).y);
    await player.locator('.toast').evaluateAll(all => all.forEach(t => t.remove()));
    await player.mouse.click(p.x, p.y);
    await expect(player.locator('.toast')).toHaveText('Pick a spot you can see.');
  }
  await player.keyboard.press('Escape');
  expect(await charSpells()).toBeNull();
  await player.keyboard.press('l');

  // Outside the open squares every pixel is the empty page.
  await player.addStyleTag({ content: '#rail, #topbar, #tabs, #side, #characters, .toast, .hint { visibility: hidden !important; }' });
  await player.waitForTimeout(900);
  const box = await player.locator('#fogCanvas').boundingBox();
  const shot = (await player.screenshot()).toString('base64');
  const { wrong, burning } = await player.evaluate(async ({ shot, box }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const zoom = box.width / 1204; // the fog reaches 2 px past the 1200 px picture
    const open = (x0, y0, x1, y1) => ({ l: box.x + (x0 + 2) * zoom - 4, t: box.y + (y0 + 2) * zoom - 4, r: box.x + (x1 + 2) * zoom + 4, b: box.y + (y1 + 2) * zoom + 4 });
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
