import { test, expect } from '@playwright/test';
import { signUp, createCharacter, createCampaign, joinCampaign, mapPoint, MAP, dbRead } from './helpers.js';

const hold = async (page, x, y, ms = 650) => {
  const p = await mapPoint(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
};
const pinTip = async (page, nth = 0) => page.locator('.ping').nth(nth).evaluate(el => {
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top };
});

test('ping: hold or rail button, seen by others, one per player, short', async ({ browser }) => {
  const dmCtx = await browser.newContext(), plCtx = await browser.newContext();
  const dm = await dmCtx.newPage(), player = await plCtx.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Ping');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await fetch(`${DB}/characters/${charId}.json?${NS}`, { method: 'PATCH', headers: admin, body: JSON.stringify({ ringColor: '#3366ff' }) });
  await player.waitForTimeout(300);

  // a drag (pan) is not a ping
  const a = await mapPoint(player, 300, 300);
  await player.mouse.move(a.x, a.y); await player.mouse.down();
  await player.mouse.move(a.x + 40, a.y + 10, { steps: 4 }); await player.waitForTimeout(650); await player.mouse.up();
  await expect(player.locator('.ping')).toHaveCount(0);
  await player.mouse.move(a.x + 40, a.y + 10); await player.mouse.down();
  await player.mouse.move(a.x, a.y, { steps: 4 }); await player.mouse.up(); // pan back

  // the player holds on the map: both windows show Thorn's blue pin on that spot
  await hold(player, 700, 300);
  for (const page of [player, dm]) {
    await expect(page.locator('.ping')).toHaveCount(1);
    await expect(page.locator('.ping span')).toHaveText('Thorn');
    expect(await page.locator('.ping').evaluate(el => el.style.getPropertyValue('--ping-color'))).toBe('#3366ff');
    const want = await mapPoint(page, 700, 300), got = await pinTip(page);
    expect(Math.abs(got.x - want.x)).toBeLessThan(1.5);
    expect(Math.abs(got.y - want.y)).toBeLessThan(1.5);
  }

  // a second ping from the same player replaces the first
  await player.waitForTimeout(500);
  await hold(player, 400, 500);
  await expect(dm.locator('.ping')).toHaveCount(1);
  const want2 = await mapPoint(dm, 400, 500);
  await expect.poll(async () => Math.abs((await pinTip(dm)).x - want2.x)).toBeLessThan(1.5);

  // the DM pings from the rail button: the player sees two pins, the DM's in yellow
  await dm.locator('#rail [data-tool="ping"]').click();
  await expect(dm.locator('#viewport')).toHaveClass(/pinging/);
  const d = await mapPoint(dm, 900, 200);
  await dm.mouse.click(d.x, d.y);
  await expect(dm.locator('#viewport')).not.toHaveClass(/pinging/);
  await expect(player.locator('.ping')).toHaveCount(2);
  await expect(player.locator('.ping span', { hasText: 'DM' })).toHaveCount(1);
  const colours = await player.locator('.ping').evaluateAll(els => els.map(el => el.style.getPropertyValue('--ping-color')).sort());
  expect(colours).toEqual(['#3366ff', '#ffd23c']);

  // short: all gone a few seconds later, and nothing left in the database
  await player.waitForTimeout(3300);
  await expect(player.locator('.ping')).toHaveCount(0);
  await expect(dm.locator('.ping')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/fx`)).toBeNull();
  expect(errors).toEqual([]);
});
