import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, dbPut, dragMap } from './helpers.js';

const heard = page => page.evaluate(async () => (await import('/js/fx/ambience.js')).heardNow());
const light = page => page.locator('.atmosphere-light');
const weather = page => page.locator('.atmosphere-weather');
const pick = (dm, name) => dm.locator('.mood').getByRole('button', { name }).click();

async function table(browser) {
  const two = await openTwo(browser);
  await signUp(two.dm, 'Dana DM');
  const link = await createCampaign(two.dm, 'Moods');
  await signUp(two.player, 'Pat Player');
  await createCharacter(two.player, 'Thorn');
  await joinCampaign(two.player, link, 'Thorn');
  const cid = link.split('#/c/')[1];
  return { ...two, link, cid, roomId: Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0] };
}

test('the DM tries an atmosphere out, and the players get it on Save', async ({ browser }) => {
  const { dm, player, errors, cid, roomId, link } = await table(browser);
  await expect(player.getByRole('button', { name: 'Atmosphere' })).toHaveCount(0);
  await dm.keyboard.press('a');
  await expect(dm.locator('#amSave')).toBeDisabled();
  await pick(dm, 'Torchlight');
  await dm.locator('[data-key=weather][data-id=rain]').click();
  await dm.locator('[data-key=sound][data-id=rain]').click();
  await pick(dm, 'Dread');
  await expect(light(dm)).toHaveAttribute('data-light', 'torch');
  await expect(weather(dm)).toHaveAttribute('data-weather', 'rain');
  await expect.poll(() => heard(dm)).toEqual({ sound: 'rain', music: 'dread' });
  await expect(light(player)).toBeHidden(); // only being tried out
  await expect(weather(player)).toBeHidden();
  expect(await heard(player)).toEqual({ sound: null, music: null });

  // closing without saving puts the old look back
  await dm.keyboard.press('a');
  await expect(light(dm)).toBeHidden();
  await expect.poll(() => heard(dm)).toEqual({ sound: null, music: null });

  await dm.keyboard.press('a');
  for (const [key, id] of [['light', 'torch'], ['weather', 'rain'], ['sound', 'rain'], ['music', 'dread']])
    await dm.locator(`[data-key=${key}][data-id=${id}]`).click();
  await dm.locator('#amSave').click();
  await expect(light(player)).toHaveAttribute('data-light', 'torch');
  await expect(weather(player)).toBeVisible();
  await expect.poll(() => heard(player)).toEqual({ sound: 'rain', music: 'dread' });
  expect(await dbRead(`campaigns/${cid}/rooms/${roomId}/atmosphere`)).toEqual({ light: 'torch', weather: 'rain', sound: 'rain', music: 'dread' });
  await expect(dm.locator('#amSave')).toBeDisabled();

  // the light goes with the character, also while it is being dragged
  const glow = () => player.locator('.atmosphere-light > div').evaluate(el => el.style.translate);
  await expect.poll(glow).toBe('425px 325px');
  await dragMap(player, { x: 425, y: 325 }, { x: 625, y: 325 });
  await expect.poll(async () => Math.round(parseFloat(await glow()))).toBe(625);
  await expect.poll(async () => Math.round(parseFloat(await dm.locator('.atmosphere-light > div').evaluate(el => el.style.translate)))).toBe(625);

  // a late joiner has it too; nothing left when it is taken off again
  await player.goto('about:blank');
  await player.goto(link);
  await expect(light(player)).toHaveAttribute('data-light', 'torch');
  for (const key of ['light', 'weather', 'sound', 'music']) await dm.locator(`[data-key=${key}][data-id=""]`).click();
  await dm.locator('#amSave').click();
  await expect(light(player)).toBeHidden();
  await expect(weather(player)).toBeHidden();
  await expect.poll(() => dbRead(`campaigns/${cid}/rooms/${roomId}/atmosphere`)).toBeNull();
  expect(errors).toEqual([]);
});

test('each person sets the volume, mute covers it, and leaving the board stops it', async ({ browser }) => {
  const { dm, player, errors, cid, roomId } = await table(browser);
  await dbPut(`campaigns/${cid}/rooms/${roomId}/atmosphere`, { sound: 'cave' });
  for (const page of [dm, player]) await expect.poll(() => heard(page)).toEqual({ sound: 'cave', music: null });
  await player.getByRole('button', { name: 'Music and ambience' }).click();
  await player.locator('#amVolume').fill('0');
  await expect.poll(() => heard(player)).toEqual({ sound: null, music: null });
  await player.locator('#amVolume').fill('70');
  await expect.poll(() => heard(player)).toEqual({ sound: 'cave', music: null });
  await player.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect.poll(() => heard(player)).toEqual({ sound: null, music: null });
  await player.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect.poll(() => heard(player)).toEqual({ sound: 'cave', music: null });
  // the DM leaves with the panel open and something unsaved
  await dm.keyboard.press('a');
  await pick(dm, 'Wonder');
  await expect.poll(() => heard(dm)).toEqual({ sound: 'cave', music: 'wonder' });
  await dm.getByRole('button', { name: 'Lobby' }).click();
  await expect(dm.locator('.lobby')).toBeVisible();
  await dm.waitForTimeout(500);
  expect(await heard(dm)).toEqual({ sound: null, music: null });
  expect(errors).toEqual([]);
});

test('each room has its own, and what a player sees gives nothing away about hidden map', async ({ browser }) => {
  const { dm, player, errors, cid, roomId } = await table(browser);
  const map = await dbRead(`campaigns/${cid}/maps/${roomId}`);
  await dbPut(`campaigns/${cid}/maps/cellar`, { ...map, name: 'Cellar' });
  await dbPut(`campaigns/${cid}/rooms/cellar`, { name: 'Cellar', unlocked: true, order: 1, atmosphere: { light: 'moon', weather: 'mist' } });
  await player.locator('.tab', { hasText: 'Cellar' }).click();
  await expect(light(player)).toHaveAttribute('data-light', 'moon');
  await expect(light(dm)).toBeHidden(); // still in the first room
  // something unsaved in one room does not go along to another
  await dm.keyboard.press('a');
  await pick(dm, 'Snow');
  await dm.locator('.tab', { hasText: 'Cellar' }).click();
  await expect(weather(dm)).toHaveAttribute('data-weather', 'mist');
  await expect(dm.locator('.popover h3')).toHaveText('Atmosphere: Cellar');
  await expect(dm.locator('[data-key=weather][data-id=mist]')).toHaveAttribute('aria-pressed', 'true');

  // four squares open, everything else hidden: hidden map and no map look the same
  for (const atmosphere of [{ light: 'dark', weather: 'snow' }, { light: 'torch', weather: 'rain' }]) {
    await dbPut(`campaigns/${cid}/rooms/cellar/atmosphere`, atmosphere);
    await dbPut(`campaigns/${cid}/maps/cellar/fog`, { '8_6': true, '9_6': true, '8_7': true, '9_7': true });
    await expect(light(player)).toHaveAttribute('data-light', atmosphere.light);
    await player.addStyleTag({ content: '#rail, #topbar, #tabs, #side, .toast, .hint { visibility: hidden !important; }' });
    await player.waitForTimeout(1800); // the light has changed over
    const box = await player.locator('#fogCanvas').boundingBox();
    const shot = (await player.screenshot()).toString('base64');
    const wrong = await player.evaluate(async ({ shot, box }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${shot}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      const zoom = box.width / 1204; // the fog reaches 2 px past the 1200 px picture
      // the open squares, and a few pixels for their softened edge
      const open = { l: box.x + 402 * zoom - 4, t: box.y + 302 * zoom - 4, r: box.x + 502 * zoom + 4, b: box.y + 402 * zoom + 4 };
      let wrong = 0;
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        if (x > open.l && x < open.r && y > open.t && y < open.b) continue;
        const i = (y * img.width + x) * 4;
        if (d[i] !== 0x14 || d[i + 1] !== 0x14 || d[i + 2] !== 0x1a) wrong++;
      }
      return wrong;
    }, { shot, box });
    expect(wrong).toBe(0);
  }
  expect(errors).toEqual([]);
});
