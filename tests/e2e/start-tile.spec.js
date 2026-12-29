import { test, expect } from '@playwright/test';
import { signUp, fromScratch, testMapPng, clickMap, mapPoint, MAP } from './helpers.js';

test('start tile is highlighted in the setup step', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signUp(page, 'Dana DM');
  await page.locator('#lbCampName').fill('Start Tile');
  await page.locator('#lbCampName').press('Enter');
  await page.locator('#suFile').setInputFiles({ name: 'test-map.png', mimeType: 'image/png', buffer: testMapPng() });
  await page.locator('#rcCreate').click();
  await fromScratch(page);
  await clickMap(page, 600, 100);
  await clickMap(page, 1100, 600);
  await page.locator('#calOk').click();
  await page.locator('#calNx').fill('10');
  await page.locator('#calNy').fill('10');
  await page.locator('#calGo').click();
  await expect(page.locator('.start-tile')).toBeHidden(); // not in the tune step
  await page.locator('#tNext').click();
  await expect(page.locator('.start-tile')).toBeHidden(); // nothing chosen yet
  for (const [col, row] of [[8, 6], [3, 2]]) {
    await clickMap(page, (col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell);
    const tl = await mapPoint(page, col * MAP.cell, row * MAP.cell);
    const br = await mapPoint(page, (col + 1) * MAP.cell, (row + 1) * MAP.cell);
    const box = await page.locator('.start-tile').boundingBox();
    expect(Math.abs(box.x - tl.x)).toBeLessThan(1.5);
    expect(Math.abs(box.y - tl.y)).toBeLessThan(1.5);
    expect(Math.abs(box.width - (br.x - tl.x))).toBeLessThan(1.5);
  }
  await page.locator('#calSave').click();
  await expect(page.locator('.start-tile')).toHaveCount(0); // gone after saving
  expect(errors).toEqual([]);
});
