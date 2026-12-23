import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, dbRead, dbPut } from './helpers.js';

const pingAt = async (page, x, y) => {
  const p = await mapPoint(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('p');
};
const pinTip = async page => page.locator('.ping').first().evaluate(el => {
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top };
});

test('ping: P at the mouse, seen by others, one per player, short', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Ping');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`characters/${charId}/ringColor`, '#3366ff');
  await player.waitForTimeout(300);

  // there is no ping button, a held press is not a ping, and neither is P over a panel
  await expect(player.getByRole('button', { name: /ping/i })).toHaveCount(0);
  const a = await mapPoint(player, 300, 300);
  await player.mouse.move(a.x, a.y); await player.mouse.down(); await player.waitForTimeout(650); await player.mouse.up();
  await player.locator('#topbar').hover();
  await player.keyboard.press('p');
  await player.waitForTimeout(200);
  await expect(player.locator('.ping')).toHaveCount(0);

  // the player presses P: both windows show Thorn's blue pin on that spot
  await pingAt(player, 700, 300);
  for (const page of [player, dm]) {
    await expect(page.locator('.ping')).toHaveCount(1);
    await expect(page.locator('.ping span')).toHaveText('Thorn');
    expect(await page.locator('.ping').evaluate(el => el.style.getPropertyValue('--ping-color'))).toBe('#3366ff');
    const want = await mapPoint(page, 700, 300), got = await pinTip(page);
    expect(Math.abs(got.x - want.x)).toBeLessThan(1.5);
    expect(Math.abs(got.y - want.y)).toBeLessThan(1.5);
  }

  // a second ping from the same player replaces the first
  await player.waitForTimeout(550); // the pause between two pings
  await pingAt(player, 400, 500);
  await expect(dm.locator('.ping')).toHaveCount(1);
  const want2 = await mapPoint(dm, 400, 500);
  await expect.poll(async () => Math.abs((await pinTip(dm)).x - want2.x)).toBeLessThan(1.5);

  // the DM pings too: the player sees two pins, the DM's in yellow
  await pingAt(dm, 900, 200);
  await expect(player.locator('.ping')).toHaveCount(2);
  await expect(player.locator('.ping span', { hasText: 'DM' })).toHaveCount(1);
  const colours = await player.locator('.ping').evaluateAll(els => els.map(el => el.style.getPropertyValue('--ping-color')).sort());
  expect(colours).toEqual(['#3366ff', '#ffd23c']);

  // short: all gone 1.5 seconds later, and nothing left in the database
  await player.waitForTimeout(1800);
  await expect(player.locator('.ping')).toHaveCount(0);
  await expect(dm.locator('.ping')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/fx`)).toBeNull();
  expect(errors).toEqual([]);
});
