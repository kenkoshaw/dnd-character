import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, mapPoint, MAP, dbRead, dbPut, dbDelete } from './helpers.js';

const at = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Thorn's turn in a battle. Thorn at 8,6, whose Unarmed Strike reaches 60 ft; an
// ally with a sheet, Bryn (20 of 30 health, 5 temporary), at 10,8; goblins with
// 7 health at 12,6 and 13,6.
async function battle(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const [charId, thorn] = Object.entries(await dbRead(`campaigns/${cid}/characters`))[0];
  const ally = `ally-${charId}`;
  await dbPut(`characters/${ally}`, { ...await dbRead(`characters/${charId}`), name: 'Bryn', owner: 'someone-else', ddb: { id: '1', syncedAt: 1, hp: { cur: 20, max: 30, temp: 5 } } });
  await dbPut(`campaigns/${cid}/characters/${ally}`, { ...thorn, owner: 'someone-else', positions: { [mapId]: at(10, 8) } });
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7, attacks: { k1: { name: 'Shout', range: 60, effect: 'gust-1' } } });
  const monsters = `campaigns/${cid}/maps/${mapId}/monsters`;
  for (const [id, col] of [['g1', 12], ['g2', 13]])
    await dbPut(`${monsters}/${id}`, { libRef: 'gob', size: 1, ...at(col, 6), hp: { cur: 7, max: 7 }, hpVisible: false });
  await dbPut(`characters/${charId}/attackEdits/u-1`, { range: 60, long: null });
  const turn = (key, n) => ({ n, i: key === 'm:gob' ? 1 : 0, round: 1, key, used: 0, dashed: false, confirmed: false, ...(key === 'm:gob' ? {} : { charId }) });
  await dbPut(`campaigns/${cid}/battle`, { mapId, phase: 'turns', order: [{ key: `c:${charId}`, name: 'Thorn', init: 15 }, { key: 'm:gob', name: 'Goblin', init: 5 }], turn: turn(`c:${charId}`, 1) });
  for (const page of [dm, player]) {
    await expect(page.locator('.token.monster')).toHaveCount(2);
    await expect(page.locator('#characters .token')).toHaveCount(2);
    await expect(page.locator('#battle li.current')).toHaveText('Thorn15');
  }
  await player.keyboard.press('c');
  return {
    dm, player, errors, cid, mapId, charId, ally,
    goblinsTurn: () => dbPut(`campaigns/${cid}/battle/turn`, turn('m:gob', 2)),
    events: async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {}),
    hpOf: async id => (await dbRead(`${monsters}/${id}`))?.hp.cur ?? null,
    sheetHp: () => dbRead(`characters/${ally}/ddb/hp`),
    box: player.locator('.ask.points'),
    aim: async (col, row) => {
      await player.locator('.board .skill', { hasText: 'Unarmed Strike' }).click();
      const p = await mapPoint(player, at(col, row).x, at(col, row).y);
      await player.mouse.move(p.x, p.y);
      await player.mouse.click(p.x, p.y);
    },
  };
}

test('damage: typed before the effect plays, taken off an enemy and an ally, and healed', async ({ browser }) => {
  const { dm, player, errors, charId, events, hpOf, sheetHp, box, aim, goblinsTurn, cid, mapId } = await battle(browser, 'Damage');
  const fire = box.getByRole('button', { name: 'Fire' }), input = box.locator('input');

  await aim(12, 6);
  await expect(box.locator('h2')).toHaveText('Unarmed Strike');
  await expect(input).toHaveCount(1);
  await expect(input).toBeFocused();
  await expect(fire).toBeDisabled();
  await expect(player.locator('#aim')).toHaveCount(1); // still shows who
  await input.fill('-2');
  await expect(fire).toBeDisabled();
  expect(await events()).toEqual([]);

  // cancelled: nothing plays
  await player.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(player.locator('#aim')).toHaveCount(0);
  expect(await events()).toEqual([]);

  await aim(12, 6);
  await input.fill('3');
  expect(await hpOf('g1')).toBe(7);
  await input.press('Enter');
  await expect(box).toHaveCount(0);
  for (const page of [dm, player]) await expect(page.locator('[data-monster-id=g1]')).toHaveClass(/\bhit\b/);
  await expect.poll(() => hpOf('g1')).toBe(4);
  await dm.keyboard.press('Control+z');
  await expect.poll(() => hpOf('g1')).toBe(7);

  // a miss: the effect plays, the health stays
  await aim(12, 6);
  await input.fill('0');
  await fire.click();
  await expect.poll(async () => (await events()).length).toBeGreaterThan(0);
  await player.waitForTimeout(1000);
  expect(await hpOf('g1')).toBe(7);

  // an ally: temporary points first
  await aim(10, 8);
  await expect(box.locator('label')).toHaveText('Bryn');
  await input.fill('8');
  await fire.click();
  await expect.poll(sheetHp).toEqual({ cur: 17, max: 30, temp: 0 });

  // healing; empty is allowed, for one that doesn't heal
  await dbPut(`characters/${charId}/attackFx/u-1`, 'healing-2');
  await expect(player.locator('.board')).toBeVisible();
  await aim(10, 8);
  await expect(box).toContainText('how much it heals');
  await expect(fire).toBeEnabled();
  await input.fill('50');
  await fire.click();
  await expect.poll(sheetHp).toEqual({ cur: 30, max: 30, temp: 0 });
  await dbPut(`characters/${charId}/attackFx/u-1`, 'punch-1');

  // nobody hit: no question
  await aim(8, 2);
  await expect.poll(async () => (await events()).at(-1)?.to.y).toBeLessThan(200);
  await expect(box).toHaveCount(0);

  // off your turn as well (an opportunity attack), and the DM for an NPC
  await goblinsTurn();
  await expect(player.locator('#battle li.current')).toHaveText('Goblin5');
  await aim(12, 6);
  await input.fill('2');
  await input.press('Enter');
  await expect.poll(() => hpOf('g1')).toBe(5);
  const click = async (col, row) => { const p = await mapPoint(dm, at(col, row).x, at(col, row).y); await dm.mouse.move(p.x, p.y); await dm.mouse.click(p.x, p.y); };
  await click(12, 6);
  await dm.locator('.board .skill', { hasText: 'Shout' }).click();
  await click(10, 8);
  await expect(dm.locator('.ask.points label')).toHaveText('Bryn');
  await dm.locator('.ask.points input').fill('6');
  await dm.locator('.ask.points input').press('Enter');
  await expect.poll(sheetHp).toEqual({ cur: 24, max: 30, temp: 0 });

  // the battle ends while the box is open; after it nobody is asked
  await aim(12, 6);
  await input.fill('5');
  await dbDelete(`campaigns/${cid}/battle`);
  await expect(player.locator('#battle')).toBeHidden();
  await fire.click();
  await expect(player.locator('.toast').last()).toHaveText('The battle is over, so nothing was fired.');
  await aim(12, 6);
  await expect.poll(async () => (await events()).some(e => e.attackName === 'Unarmed Strike' && !e.points)).toBe(true);
  await expect(box).toHaveCount(0);

  // An event sent by hand outside a battle changes nothing.
  await player.evaluate(async ([cid, mapId]) => {
    const store = await import('/js/store.js');
    await store.pushExpiring(`campaigns/${cid}/fx`, { sid: 'x', by: store.uid(), mapId, at: store.serverNow(), from: { x: 1, y: 1 }, to: { x: 9, y: 9 }, effect: 'punch-1', targetKind: 'monster', targetId: 'g1', points: [{ kind: 'monster', id: 'g1', n: 5 }] }, 5000);
  }, [cid, mapId]);
  await player.waitForTimeout(1500);
  expect(await hpOf('g1')).toBe(5);
  expect(errors).toEqual([]);
});

test('damage: an area asks for each token it hits, and two windows of the owner take it off once', async ({ browser }) => {
  const { dm, player, errors, cid, charId, hpOf, box, aim } = await battle(browser, 'Area damage');
  await dbPut(`characters/${charId}/attackEdits/u-1`, { range: 60, long: null, area: { shape: 'circle', size: 10 } });
  const second = await dm.context().newPage();
  await second.goto(`/?emu#/c/${cid}`);
  await expect(second.locator('.token.monster')).toHaveCount(2);
  await expect(player.locator('.board')).toBeVisible();
  await aim(13, 6);
  await expect(box.locator('label')).toHaveText(['Everyone', '1. Goblin', '2. Goblin']);
  await expect(player.locator('#aim text:visible')).toHaveText(['1', '2']);
  await box.getByLabel('Everyone').fill('2');
  await expect(box.locator('[data-points]').nth(1)).toHaveValue('2');
  await box.locator('[data-points]').nth(1).fill('1'); // it saved
  await box.getByLabel('Everyone').fill('3');
  await expect(box.locator('[data-points]').first()).toHaveValue('3');
  await expect(box.locator('[data-points]').nth(1)).toHaveValue('1');
  await box.getByRole('button', { name: 'Fire' }).click();
  await expect.poll(async () => [await hpOf('g1'), await hpOf('g2')]).toEqual([4, 6]);
  await player.waitForTimeout(1000);
  expect([await hpOf('g1'), await hpOf('g2')]).toEqual([4, 6]);

  // Without the Dungeon Master nobody can change it: the player is told.
  await second.close();
  await dm.close();
  await aim(13, 6);
  await box.getByLabel('Everyone').fill('2');
  await box.getByRole('button', { name: 'Fire' }).click();
  await expect(player.locator('.toast', { hasText: 'No health changed' })).toBeVisible({ timeout: 6000 });
  expect(errors).toEqual([]);
});

test('NPCs die at 0 health, or stay until the DM kills them when that is off', async ({ browser }) => {
  const { dm, player, errors, cid, hpOf, box, aim, events } = await battle(browser, 'Death');
  const hit = async (col, n) => { await aim(col, 6); await box.locator('input').fill(String(n)); await box.locator('input').press('Enter'); };
  const token = (page, id) => page.locator(`[data-monster-id=${id}]`);

  await dm.keyboard.press('s');
  await expect(dm.getByLabel('NPCs die at 0 health')).toBeChecked(); // as before
  await dm.getByLabel('NPCs die at 0 health').uncheck();
  await expect.poll(() => dbRead(`campaigns/${cid}/meta/autoDeath`)).toBe(false);
  await hit(12, 50);
  await expect.poll(() => hpOf('g1')).toBe(0);
  await expect(dm.locator('.toast', { hasText: 'Goblin is at 0 health' })).toBeVisible();
  expect((await events()).some(e => e.kind === 'death')).toBe(false);
  for (const page of [dm, player]) await expect(token(page, 'g1')).toHaveCount(1);
  // the board's own Damage button too, then Kill
  const p = await mapPoint(dm, at(13, 6).x, at(13, 6).y);
  await dm.mouse.click(p.x, p.y);
  await dm.locator('#mbAmount').fill('9');
  await dm.locator('[data-b=damage]').click();
  await expect.poll(() => hpOf('g2')).toBe(0);
  await dm.locator('[data-b=kill]').click();
  for (const page of [dm, player]) await expect(token(page, 'g2')).toHaveCount(0);

  await dm.keyboard.press('s');
  await dm.getByLabel('NPCs die at 0 health').check();
  await expect.poll(() => dbRead(`campaigns/${cid}/meta/autoDeath`)).toBe(true);
  await hit(12, 1);
  for (const page of [dm, player]) await expect(token(page, 'g1')).toHaveCount(0);
  await dm.keyboard.press('Control+z');
  for (const page of [dm, player]) await expect(token(page, 'g1')).toHaveCount(1);
  expect(errors).toEqual([]);
});
