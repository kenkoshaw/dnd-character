import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, MAP, dbRead, dbPut, dbDelete, agree } from './helpers.js';

const centre = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('conditions: set on tokens, seen by everyone, counted down by the turn order', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Conditions');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7 });
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/g1`, { libRef: 'gob', size: 1, ...centre(12, 3), hp: { cur: 7, max: 7 }, hpVisible: false });
  await expect(player.locator('.token.monster')).toHaveCount(1);

  const thorn = page => page.locator(`.token[data-char-id="${charId}"]`);
  const goblin = page => page.locator('.token[data-monster-id="g1"]');
  const board = (page, col, row) => clickMap(page, centre(col, row).x, centre(col, row).y);
  const add = async (page, name) => {
    const grid = page.locator('.cond-grid');
    if (!await grid.count()) await page.locator('.conditions [data-c=add]').click();
    await grid.getByRole('button', { name }).click();
    await expect(page.locator('.cond-list li', { hasText: name })).toBeVisible();
  };
  const row = (page, key) => page.locator(`.cond-list li[data-key="${key}"]`);

  // ---- a player: their own character only ----
  await board(player, 8, 6);
  await add(player, 'Concentrating');
  for (const page of [dm, player]) await expect(thorn(page)).toHaveClass(/is-concentrating/);
  expect((await dbRead(`campaigns/${cid}/characters/${charId}`)).conditions).toEqual({ concentrating: true });
  await board(player, 12, 3);
  await expect(player.locator('.board h3')).toHaveText('Goblin');
  await expect(player.locator('.conditions')).toBeEmpty();

  // ---- the DM: anyone; a length given before the battle waits for it ----
  await board(dm, 12, 3);
  await add(dm, 'Poisoned');
  await row(dm, 'poisoned').locator('select').selectOption('2');
  await expect(goblin(player)).toHaveClass(/is-poisoned/);
  await expect(goblin(player).locator('.cond-left')).toHaveText('2');
  await expect(row(player, 'poisoned')).toContainText('2 rounds left');   // read only
  await expect(player.locator('.conditions button, .conditions select')).toHaveCount(0);

  await dm.getByRole('button', { name: 'Start battle' }).click();
  await dm.locator('#battle li[data-key^="c:"] input').fill('15');
  await dm.locator('#battle li[data-key="m:gob"] input').fill('5');
  await dm.locator('#battle [data-a=begin]').click();
  await expect(dm.locator('#battle h3')).toHaveText('⚔ Battle · Round 1');
  const { id } = await dbRead(`campaigns/${cid}/battle`);
  expect((await dbRead(`campaigns/${cid}/maps/${mapId}/monsters/g1`)).conditions).toEqual({ poisoned: { rounds: 2, clock: { battle: id, round: 1, i: 0 } } });

  // Stunned for a round on the goblin's turn: until the goblin's next turn.
  const next = () => dm.locator('#battle [data-a=endturn]').click();
  await next();
  await expect(dm.locator('#battle li.current')).toHaveText('Goblin5');
  await add(dm, 'Stunned');
  await row(dm, 'stunned').locator('select').selectOption('1');
  await expect(row(player, 'stunned')).toContainText('1 round left');
  await player.locator('.board h3').click();
  await next();                                                            // round 2, Thorn
  await expect(row(player, 'poisoned')).toContainText('1 round left');
  await expect(row(dm, 'poisoned').locator('select')).toHaveValue('1');
  await expect(goblin(player)).toHaveClass(/is-stunned/);
  await next();                                                            // the goblin again
  for (const page of [dm, player]) await expect(goblin(page)).not.toHaveClass(/is-stunned/);
  await expect(dm.locator('.toast').last()).toHaveText('Goblin is no longer stunned.');
  await expect(player.locator('.toast', { hasText: 'Goblin' })).toHaveCount(0);

  // Thorn's tooltip names them; one with no end outlives the battle, a countdown doesn't.
  await thorn(player).hover();
  await expect(player.locator('.tooltip')).toContainText('Concentrating');
  await dm.locator('#battle [data-a=end]').click();
  await agree(dm);
  for (const page of [dm, player]) {
    await expect(goblin(page)).not.toHaveClass(/conditioned/);
    await expect(thorn(page)).toHaveClass(/is-concentrating/);
  }
  // What is over is cleared away with the next change, and ✕ removes one.
  await add(dm, 'Prone');
  expect((await dbRead(`campaigns/${cid}/maps/${mapId}/monsters/g1`)).conditions).toEqual({ prone: true });
  await row(dm, 'prone').getByRole('button').click();
  await expect(goblin(player)).not.toHaveClass(/is-prone/);

  // A stored name the board doesn't know never reaches the page.
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/g1/conditions`, { 'x onload=1': true, stunned: { rounds: '<img src=x>' } });
  await expect(goblin(player)).toHaveClass(/is-stunned/);
  await expect(goblin(player).locator('.cond-left')).toHaveCount(0);
  await dbDelete(`campaigns/${cid}/maps/${mapId}/monsters/g1/conditions`);
  expect(errors).toEqual([]);
});
