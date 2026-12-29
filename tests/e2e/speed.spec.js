// What keeps the board quick: a map's picture is fetched once, and one token's
// change leaves the others alone.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, dbPut, MAP } from './helpers.js';

const dot = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const at = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });

test('speed: going back to a room fetches no picture, and one token changes without the others', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Quick');
  const base = `campaigns/${link.split('#/c/')[1]}`;
  const hall = Object.keys(await dbRead(`${base}/rooms`))[0];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  // everything the database sends the player from here on, over a new connection
  let sent = '';
  player.on('websocket', ws => ws.on('framereceived', f => { sent += f.payload; }));
  const pictures = () => sent.split('"b64"').length - 1;
  await player.reload();
  await expect(player.locator('#characters .token')).toHaveCount(1);

  // ---- a second room: its picture comes the first time it is opened, and never again ----
  const map = await dbRead(`${base}/maps/${hall}`);
  await dbPut(`${base}/maps/cellar`, { ...map, name: 'Cellar' });
  await dbPut(`${base}/rooms/cellar`, { name: 'Cellar', unlocked: true, order: 1 });
  const tab = name => player.locator('#tabs .tab', { hasText: name });
  const open = async name => { await tab(name).click(); await expect(tab(name)).toHaveClass(/active/); await expect(player.locator('#mapImg')).toBeVisible(); };
  await expect(tab('Cellar')).toBeVisible();
  const before = pictures();
  await open('Cellar');
  await expect.poll(pictures).toBe(before + 1);
  await open('test-map');
  await expect(player.locator('#characters .token')).toHaveCount(1);
  await open('Cellar');
  await expect(player.locator('#characters .token')).toHaveCount(0);
  await open('test-map');
  await expect(player.locator('#characters .token')).toHaveCount(1);
  expect(pictures()).toBe(before + 1);

  // ---- a change elsewhere on a map that is kept still arrives ----
  await dbPut(`${base}/monsterLibrary/rat`, { label: 'Rat', imageB64: dot, size: 1 });
  const rat = (col, row) => ({ libRef: 'rat', ...at(col, row), size: 1, hp: { cur: 8, max: 8 }, hpVisible: true });
  await dbPut(`${base}/maps/${hall}/monsters`, { a: rat(3, 3), b: rat(5, 3) });
  const token = id => player.locator(`[data-monster-id=${id}]`);
  await expect(player.locator('#monsters .token')).toHaveCount(2);

  // ---- one NPC walks: every element stays, and it is where it should be ----
  await player.evaluate(() => document.querySelectorAll('.token').forEach(el => { el.before_ = true; }));
  const kept = () => player.evaluate(() => [...document.querySelectorAll('.token')].filter(el => el.before_).length);
  await dbPut(`${base}/maps/${hall}/monsters/a/x`, at(4, 3).x);
  await expect.poll(() => token('a').evaluate(el => parseFloat(el.style.left) + parseFloat(el.style.width) / 2)).toBeCloseTo(at(4, 3).x, 0);
  expect(await kept()).toBe(3);

  // ---- one is hurt: only that one is drawn anew ----
  const ring = await token('b').innerHTML();
  await dbPut(`${base}/maps/${hall}/monsters/b/hp/cur`, 2);
  await expect.poll(() => token('b').innerHTML()).not.toBe(ring);
  expect(await kept()).toBe(2);
  expect(errors).toEqual([]);
});

// Firebase holds back a first write below a key that isn't there yet from whoever
// follows only some of a map's keys (js/mapFeed.js).
test('speed: my own first change to a room shows at once, before the server has answered', async ({ browser }) => {
  const { dm, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'First');
  const cid = link.split('#/c/')[1], hall = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  await expect.poll(() => dm.evaluate(async () => (await import('/js/campaign.js')).ctx.mapSize?.w)).toBe(MAP.w);
  await dm.waitForTimeout(500); // everything about the room has been read
  const seen = await dm.evaluate(async at => {
    const store = await import('/js/store.js'), { ctx } = await import('/js/campaign.js');
    const counts = () => [Object.keys(ctx.tints).length, ctx.walls.size, Object.keys(ctx.monsterData).length];
    const before = counts();
    store.patch(`${at}/tints`, { '3_3': 'blue' });
    store.patch(`${at}/walls`, { v_3_3: true });
    store.patch(`${at}/monsters/a`, { libRef: 'rat', x: 75, y: 75, size: 1, hp: { cur: 8, max: 8 }, hpVisible: true });
    return { before, after: counts() };
  }, `campaigns/${cid}/maps/${hall}`);
  expect(seen).toEqual({ before: [0, 0, 0], after: [1, 1, 1] });
  // and it stays once the server has
  await expect.poll(() => dbRead(`campaigns/${cid}/maps/${hall}/monsters/a/x`)).toBe(75);
  await dm.waitForTimeout(500);
  expect(await dm.evaluate(async () => { const { ctx } = await import('/js/campaign.js'); return [Object.keys(ctx.tints).length, ctx.walls.size, Object.keys(ctx.monsterData).length]; })).toEqual([1, 1, 1]);
  expect(errors).toEqual([]);
});
