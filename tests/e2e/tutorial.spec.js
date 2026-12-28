// The beginner's tutorial: reachable from where a newcomer is, and whole.
import { test, expect } from '@playwright/test';
import { signUp, createCampaign } from './helpers.js';

test('the tutorial opens from sign-in, the lobby and the ? list, with every picture and link', async ({ page }) => {
  const follow = async link => {
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await expect(tab.locator('h1')).toHaveText('Your first game on the map');
    await page.bringToFront(); // in the background it would run slowly
    return tab;
  };
  await page.goto('/?emu');
  const tab = await follow(page.getByRole('link', { name: 'See how it works' }));
  const broken = await tab.evaluate(async () => {
    const files = [...document.images].flatMap(i => [i.src, i.closest('a').href]);
    const missing = (await Promise.all(files.map(async f => ((await fetch(f)).ok ? null : f)))).filter(Boolean);
    const anchors = [...document.querySelectorAll('a[href^="#"]')].filter(a => !document.querySelector(a.hash)).map(a => a.hash);
    return [...missing, ...anchors];
  });
  expect(broken).toEqual([]);
  await signUp(page, 'Dana DM');
  await follow(page.getByRole('link', { name: 'Tutorial' }));
  await createCampaign(page, 'Tutorial link');
  await page.keyboard.press('?');
  const dmPart = await follow(page.getByRole('link', { name: 'Open the step-by-step tutorial' }));
  await expect(dmPart).toHaveURL(/tutorial\/#dm$/);
});
