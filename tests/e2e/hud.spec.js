import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, clickMap, dragMap, agree, MAP, dbRead } from './helpers.js';

const tool = page => page.locator('#rail button[data-tool].active');

test('hud: hints on hover, hotkeys, one tool at a time, panels on the right', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  for (const page of [dm, player]) page.on('dialog', d => { errors.push(`browser pop-up: ${d.message()}`); d.dismiss(); });
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Hud');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  // who sees what
  await expect(dm.locator('#rail button')).toHaveCount(14);    // move, fog, tint, walls, calibrate grid, start tile, ruler, lingering spells, monsters, prepared reveals, private pins, handouts, atmosphere, table sounds
  for (const height of [815, 805, 720, 705, 695, 605, 595, 560]) { // all on the screen, clear of the room tabs, also in a low window
    await dm.setViewportSize({ width: 1280, height });
    const tabs = await dm.locator('#tabs').boundingBox();
    const top = await dm.locator('#rail button').first().boundingBox(), bottom = await dm.locator('#rail button').last().boundingBox();
    expect(top.y).toBeGreaterThan(tabs.y + tabs.height);
    expect(bottom.y + bottom.height).toBeLessThan(height);
    expect(await dm.locator('#rail').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  }
  await dm.setViewportSize({ width: 1280, height: 720 });
  await expect(player.locator('#rail button')).toHaveCount(2); // move, ruler
  await expect(player.getByRole('button', { name: /battle/i })).toHaveCount(0);

  // a hint on hover, gone on click and on leaving
  const fog = dm.getByRole('button', { name: 'Fog of war' });
  await fog.hover();
  await expect(dm.locator('.hint')).toContainText('brush size');
  await expect(dm.locator('.hint kbd')).toHaveText('F');
  await fog.click();
  await expect(dm.locator('.hint')).toHaveCount(0);
  await expect(tool(dm)).toHaveAttribute('data-tool', 'fog');
  await expect(dm.locator('.popover')).toHaveCount(0); // nothing over the map but the strip
  await dm.keyboard.press('Escape');
  await dm.getByRole('button', { name: 'Settings' }).hover();
  await expect(dm.locator('.hint')).toContainText('Invite link');
  await dm.mouse.move(600, 400);
  await expect(dm.locator('.hint')).toHaveCount(0);

  // hotkeys: one tool at a time, Esc back to moving
  for (const [key, name] of [['w', 'wall'], ['v', 'move'], ['w', 'wall'], ['r', 'wall'], ['Escape', 'move'], ['f', 'fog'], ['Escape', 'move']]) {
    await dm.keyboard.press(key);
    await expect(tool(dm)).toHaveCount(1);
    await expect(tool(dm)).toHaveAttribute('data-tool', name);
  }

  // panels open on the right and close again; keys do nothing while typing
  await dm.keyboard.press('m');
  await expect(dm.locator('#side .popover')).toBeVisible();
  expect((await dm.locator('#side .popover').boundingBox()).x).toBeGreaterThan(900);
  await dm.locator('#monNew').click(); // the form has the fields to type in
  await dm.locator('#side .popover input:not([type=file]):not([type=checkbox])').first().focus();
  await dm.keyboard.type('fw');
  await expect(tool(dm)).toHaveAttribute('data-tool', 'move');
  await dm.locator('.popover-close').click();
  await dm.locator('.ask [data-ask=other]').click(); // what was typed isn't saved
  await expect(dm.locator('.popover')).toHaveCount(0);
  await dm.keyboard.press('?');
  await expect(dm.locator('.shortcuts')).toContainText('Ping');
  await dm.keyboard.press('Escape');
  await expect(dm.locator('.popover')).toHaveCount(0);

  // with a tool on, a token can't be dragged; with Move it can
  const at = () => player.locator('#characters .token').boundingBox();
  const before = await at();
  const from = { x: 8.5 * MAP.cell, y: 6.5 * MAP.cell }, to = { x: 10.5 * MAP.cell, y: 6.5 * MAP.cell };
  await player.getByRole('button', { name: 'Ruler' }).click(); // it has no key
  await dragMap(player, from, to);
  await player.waitForTimeout(200);
  expect(await at()).toEqual(before);
  await player.keyboard.press('v');
  await dragMap(player, from, to);
  await expect.poll(async () => (await at()).x).toBeGreaterThan(before.x + 20);

  // B starts a battle and, once agreed in the app's own dialog, ends it
  await dm.keyboard.press('b');
  await expect(dm.locator('#battleBtn')).toHaveText('⚔ End battle');
  await expect(player.locator('#battle')).toBeVisible();
  await dm.keyboard.press('b');
  await dm.keyboard.press('f'); // no hotkeys behind the question
  await expect(tool(dm)).toHaveAttribute('data-tool', 'move');
  await agree(dm);
  await expect(dm.locator('#battleBtn')).toHaveText('⚔ Start battle');
  await expect(player.locator('#battle')).toBeHidden();
  expect(errors).toEqual([]);
});

test('fog: the brush follows the slider, the wheel and the keys; undo, and undo after Finished', async ({ page }) => {
  const problems = [];
  page.on('dialog', d => { problems.push(d.message()); d.dismiss(); });
  page.on('pageerror', e => problems.push(e.message));
  await signUp(page, 'Dana DM');
  const link = await createCampaign(page, 'Fog');
  const maps = `campaigns/${link.split('#/c/')[1]}/maps`;
  const revealed = async () => Object.keys(Object.values(await dbRead(maps))[0].fog || {}).length;
  const all = await revealed();
  const zoom = () => page.locator('#mapImg').evaluate(el => el.getBoundingClientRect().width);
  const brush = async () => (await page.locator('.fog-brush').boundingBox())?.width;

  await page.keyboard.press('f');
  const p = await mapPoint(page, 625, 425);
  await page.mouse.move(p.x, p.y);
  const cell = await brush();
  const start = await zoom();

  // trackpad swipe and mouse wheel: the brush changes, the zoom does not
  const wheel = (dy, ctrlKey = false) => page.locator('#viewport').evaluate((el, o) => el.dispatchEvent(new WheelEvent('wheel', {
    deltaY: o.dy, ctrlKey: o.ctrlKey, bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2,
  })), { dy, ctrlKey });
  const bigger = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 1 : -1)); // natural scrolling on a Mac
  for (let i = 0; i < 6; i++) await wheel(8 * bigger);
  await expect(page.locator('#fogBrushVal')).toHaveText('3×3');
  expect(await brush() / cell).toBeCloseTo(3, 0);
  await wheel(120 * bigger);
  await expect(page.locator('#fogBrushVal')).toHaveText('4×4');
  expect(await zoom()).toBe(start);
  await page.keyboard.press('[');
  await expect(page.locator('#fogBrushVal')).toHaveText('3×3');
  // a pinch still zooms
  await wheel(-40, true);
  expect(await zoom()).toBeGreaterThan(start);
  await wheel(400, true);

  // the slider: the square on the map grows while it is dragged, before letting go
  const s = await page.locator('#fogBrush').boundingBox();
  await page.mouse.move(s.x + 10, s.y + s.height / 2);
  await page.mouse.down();
  const sizes = [];
  for (const part of [0.3, 0.6, 0.95]) {
    await page.mouse.move(s.x + s.width * part, s.y + s.height / 2);
    sizes.push(await brush());
  }
  expect(sizes[0]).toBeLessThan(sizes[1]);
  expect(sizes[1]).toBeLessThan(sizes[2]);
  await page.mouse.up();
  await page.keyboard.press('Escape'); // keys still work with the slider focused
  await expect(tool(page)).toHaveAttribute('data-tool', 'move');

  await page.keyboard.press('f');
  await page.locator('#fogHideAll').click();
  await page.keyboard.press('Control+z'); // takes back the last step, still in the tool
  await page.getByRole('button', { name: 'Finished' }).click();
  await page.waitForTimeout(200);
  expect(await revealed()).toBe(all);
  await page.keyboard.press('f');
  await page.locator('#fogHideAll').click();
  await page.waitForTimeout(200);
  expect(await revealed()).toBe(all); // nothing is sent before Finished
  await page.getByRole('button', { name: 'Finished' }).click();
  await expect.poll(revealed).toBe(0);
  await page.keyboard.press('Control+z'); // and the whole change can be taken back
  await expect.poll(revealed).toBe(all);
  await clickMap(page, 625, 425); // no longer painting
  await page.waitForTimeout(200);
  expect(await revealed()).toBe(all);
  expect(problems).toEqual([]);
});
