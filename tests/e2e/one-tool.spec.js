// One tool or panel at a time, and the question before unsaved work is left.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCampaign, dbRead } from './helpers.js';

const on = page => page.locator('#rail button[data-tool].active');
const answer = (page, which) => page.locator(`.ask [data-ask=${which}]`).click(); // ok: Save, other: Don't save, cancel: Stay

async function board(browser, name) {
  const { dm, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const cid = (await createCampaign(dm, name)).split('#/c/')[1];
  const roomId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  return { dm, errors, room: `campaigns/${cid}/rooms/${roomId}`, map: `campaigns/${cid}/maps/${roomId}` };
}

test('a tool closes the open panel and a panel puts the tool away, by key and by button', async ({ browser }) => {
  const { dm, errors } = await board(browser, 'One');
  const panels = { l: 'Lingering spells', m: 'NPCs', e: 'Prepared reveals', n: 'Private pins', h: 'Handouts', a: 'Atmosphere', d: 'Table sounds', s: 'Settings' };
  for (const [key, name] of Object.entries(panels)) {
    await dm.keyboard.press('w');
    await expect(on(dm)).toHaveAttribute('data-tool', 'wall');
    await expect(dm.locator('.popover')).toHaveCount(0);
    await dm.keyboard.press(key);
    await expect(dm.locator('#side .popover')).toHaveCount(1);
    await expect(on(dm)).toHaveAttribute('data-tool', 'move');
    await expect(dm.locator('#toolopts')).toHaveCount(0);
    await dm.locator('#rail [data-tool=start]').click();
    await expect(dm.locator('.popover')).toHaveCount(0);
    await dm.getByRole('button', { name, exact: true }).click();
    await expect(dm.locator('#side .popover')).toHaveCount(1);
    await expect(on(dm)).toHaveAttribute('data-tool', 'move');
  }
  // a spell on the pointer: a tool's key puts it away
  await dm.keyboard.press('l');
  await dm.locator('.cond-grid button').first().click();
  await expect(dm.locator('.spell-outline')).toHaveCount(1);
  await dm.keyboard.press('w');
  await expect(dm.locator('.spell-outline')).toHaveCount(0);
  await expect(on(dm)).toHaveAttribute('data-tool', 'wall');
  await expect(dm.locator('.ask')).toHaveCount(0); // nothing was unsaved in any of it
  expect(errors).toEqual([]);
});

test('unsaved work: save, throw away or stay', async ({ browser }) => {
  const { dm, errors, room, map } = await board(browser, 'Ask');
  const fog = async () => Object.keys(await dbRead(`${map}/fog`) || {}).length;
  const all = await fog();

  // ---- atmosphere ----
  await dm.keyboard.press('a');
  await dm.locator('[data-key=weather][data-id=rain]').click();
  await dm.keyboard.press('w');
  await answer(dm, 'cancel');
  await expect(dm.locator('[data-key=weather][data-id=rain]')).toHaveAttribute('aria-pressed', 'true');
  await expect(on(dm)).toHaveAttribute('data-tool', 'move');
  await dm.locator('#rail [data-tool=wall]').click();
  await answer(dm, 'ok');
  await expect(on(dm)).toHaveAttribute('data-tool', 'wall');
  await expect(dm.locator('.popover')).toHaveCount(0);
  expect((await dbRead(`${room}/atmosphere`)).weather).toBe('rain');
  await dm.keyboard.press('a');
  await dm.locator('[data-key=weather][data-id=snow]').click();
  await dm.keyboard.press('h');
  await answer(dm, 'other');
  await expect(dm.locator('.popover h3')).toHaveText('Handouts');
  await expect(dm.locator('.atmosphere-weather')).toHaveAttribute('data-weather', 'rain');
  expect((await dbRead(`${room}/atmosphere`)).weather).toBe('rain');

  // ---- fog ----
  await dm.keyboard.press('f');
  await dm.keyboard.press('t'); // nothing painted: no question
  await expect(on(dm)).toHaveAttribute('data-tool', 'tint');
  await dm.keyboard.press('f');
  await dm.locator('#fogHideAll').click();
  await dm.keyboard.press('a');
  await answer(dm, 'cancel');
  await expect(on(dm)).toHaveAttribute('data-tool', 'fog');
  await dm.keyboard.press('Control+z'); // still the same painting
  await dm.locator('#fogHideAll').click();
  await dm.locator('#rail [data-tool=wall]').click();
  await answer(dm, 'other');
  await expect(on(dm)).toHaveAttribute('data-tool', 'wall');
  expect(await fog()).toBe(all);
  await dm.keyboard.press('f');
  await dm.locator('#fogHideAll').click();
  await dm.waitForTimeout(200);
  expect(await fog()).toBe(all); // nothing before Save
  await dm.locator('#rail [data-tool=fog]').click(); // its own button puts it away
  await answer(dm, 'ok');
  await expect(on(dm)).toHaveAttribute('data-tool', 'move');
  await expect.poll(fog).toBe(0);
  await expect(dm.locator('#side')).not.toHaveAttribute('inert', '');

  // ---- a prepared reveal with nothing in it can't be saved: it stays ----
  await dm.keyboard.press('e');
  await dm.locator('#rvNew').click();
  await dm.locator('#rvName').fill('Crypt');
  await dm.locator('#rail [data-tool=wall]').click();
  await answer(dm, 'ok');
  await expect(dm.locator('#rvName')).toHaveValue('Crypt');
  await dm.locator('#rail [data-tool=wall]').click();
  await answer(dm, 'other');
  await expect(on(dm)).toHaveAttribute('data-tool', 'wall');

  // ---- forms ----
  await dm.keyboard.press('h');
  await dm.locator('#hoNew').click();
  await dm.locator('#hoTitle').fill('A letter');
  await dm.locator('#hoText').fill('Come at once.');
  await dm.locator('#rail [data-tool=wall]').click();
  await answer(dm, 'ok');
  await expect(on(dm)).toHaveAttribute('data-tool', 'wall');
  await dm.keyboard.press('h');
  await expect(dm.locator('.mon-row')).toContainText('A letter');
  await dm.keyboard.press('m');
  await dm.locator('#monNew').click();
  await dm.locator('#monLabel').fill('Ogre');
  await dm.locator('.popover-close').click();
  await answer(dm, 'cancel');
  await expect(dm.locator('#monLabel')).toHaveValue('Ogre');
  await dm.locator('#monBack').click();
  await answer(dm, 'other');
  await expect(dm.locator('#monNew')).toBeVisible();
  expect(errors).toEqual([]);
});
