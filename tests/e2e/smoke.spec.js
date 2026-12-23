// Smoke test: a Dungeon Master signs up and sets up a campaign, a player
// signs up, makes a character and joins by the invite link, and each sees
// the other's side of it live.
//
// Run: npm --prefix tests/e2e test   (see docs/local-testing.md)
import { test, expect } from '@playwright/test';
import { signUp, createCharacter, createCampaign, joinCampaign, mapPoint, dragMap, MAP } from './helpers.js';

test('sign-up, campaign setup, and a player joining by invite link', async ({ browser }) => {
  const dmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const dm = await dmContext.newPage();
  const player = await playerContext.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));

  await signUp(dm, 'Dana DM');
  await expect(dm.locator('#lbName')).toHaveText('Dana DM');
  const link = await createCampaign(dm, 'Smoke Test Campaign');
  expect(link).toMatch(/#\/c\/[A-Za-z0-9]+$/);
  await expect(dm).toHaveTitle('Smoke Test Campaign');
  await expect(dm.locator('#tabs .tab.active')).toHaveText(/test-map/);

  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  // The token spawns on the start tile, and the DM's window shows it too.
  const start = await mapPoint(player, 8.5 * MAP.cell, 6.5 * MAP.cell);
  const box = await player.locator('#characters .token').boundingBox();
  expect(Math.abs(box.x + box.width / 2 - start.x)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - start.y)).toBeLessThan(2);
  await expect(dm.locator('#characters .token')).toHaveCount(1);

  // The player drags two squares right; the DM sees the token arrive.
  await dragMap(player, { x: 8.5 * MAP.cell, y: 6.5 * MAP.cell }, { x: 10.5 * MAP.cell, y: 6.5 * MAP.cell });
  const target = await mapPoint(dm, 10.5 * MAP.cell, 6.5 * MAP.cell);
  await expect.poll(async () => {
    const b = await dm.locator('#characters .token').boundingBox();
    return Math.abs(b.x + b.width / 2 - target.x);
  }).toBeLessThan(3);

  // The DM's roster lists the player's character.
  await dm.getByRole('button', { name: 'Settings' }).click();
  await expect(dm.locator('.popover')).toContainText('Thorn');

  expect(errors).toEqual([]);
  await dmContext.close();
  await playerContext.close();
});
