import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, dbPut, dragMap, clickMap, mapPoint } from './helpers.js';

const heard = page => page.evaluate(async () => (await import('/js/fx/ambience.js')).heardNow());
const light = page => page.locator('.atmosphere-light');
const weather = page => page.locator('.atmosphere-weather');
const slide = (page, key, value) => page.locator(`[data-bar=${key}]`).fill(String(value));
const carried = dm => dm.getByRole('button', { name: 'Characters carry torches' });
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
  await pick(dm, 'Darkness');
  await carried(dm).click();
  await dm.locator('[data-key=weather][data-id=rain]').click();
  await dm.locator('[data-key=sound][data-id=rain]').click();
  await pick(dm, 'Dread');
  await expect(light(dm)).toHaveAttribute('data-light', 'dark');
  await expect(weather(dm)).toHaveAttribute('data-weather', 'rain');
  await expect.poll(() => heard(dm)).toEqual({ sound: 'rain', music: 'dread' });
  await expect(light(player)).toBeHidden(); // only being tried out
  await expect(weather(player)).toBeHidden();
  expect(await heard(player)).toEqual({ sound: null, music: null });

  // closing without saving asks first, then puts the old look back
  await dm.keyboard.press('a');
  await dm.locator('.ask [data-ask=other]').click();
  await expect(light(dm)).toBeHidden();
  await expect.poll(() => heard(dm)).toEqual({ sound: null, music: null });

  await dm.keyboard.press('a');
  for (const [key, id] of [['light', 'dark'], ['weather', 'rain'], ['sound', 'rain'], ['music', 'dread']])
    await dm.locator(`[data-key=${key}][data-id=${id}]`).click();
  await carried(dm).click();
  await slide(dm, 'lightAt', 70);
  await slide(dm, 'weatherAt', 80);
  await slide(dm, 'musicAt', 30);
  await slide(dm, 'torchFt', 25);
  await dm.locator('#amSave').click();
  await expect(light(player)).toHaveAttribute('data-light', 'dark');
  await expect(weather(player)).toBeVisible();
  await expect.poll(() => heard(player)).toEqual({ sound: 'rain', music: 'dread' });
  const stored = `campaigns/${cid}/rooms/${roomId}/atmosphere`;
  expect(await dbRead(stored)).toEqual({ light: 'dark', lightAt: 70, weather: 'rain', weatherAt: 80, sound: 'rain', soundAt: 50, music: 'dread', musicAt: 30, torches: true, torchFt: 25 });
  await expect(dm.locator('#amSave')).toBeDisabled();

  // the light goes with the character, also while it is being dragged
  const glow = page => page.locator('[data-torch^=char]').evaluate(el => el.style.translate);
  await expect.poll(() => glow(player)).toBe('425px 325px');
  await expect.poll(() => player.locator('[data-torch^=char]').evaluate(el => el.offsetWidth)).toBe(500); // 25 ft each way
  await dragMap(player, { x: 425, y: 325 }, { x: 625, y: 325 });
  for (const page of [player, dm]) await expect.poll(async () => Math.round(parseFloat(await glow(page)))).toBe(625);

  // strength 0: the map's own colours, and silence
  await slide(dm, 'lightAt', 0);
  await expect(light(dm)).toBeHidden();
  await slide(dm, 'weatherAt', 0);
  await expect(weather(dm)).toBeHidden();
  await slide(dm, 'musicAt', 0);
  await expect.poll(() => heard(dm)).toEqual({ sound: 'rain', music: null });
  await dm.locator('#amUndo').click();

  // a late joiner has it too; nothing left when it is taken off again
  await player.goto('about:blank');
  await player.goto(link);
  await expect(light(player)).toHaveAttribute('data-light', 'dark');
  await carried(dm).click();
  for (const key of ['light', 'weather', 'sound', 'music']) await dm.locator(`[data-key=${key}][data-id=""]`).click();
  await dm.locator('#amSave').click();
  await expect(light(player)).toBeHidden();
  await expect(weather(player)).toBeHidden();
  await expect.poll(() => dbRead(stored)).toBeNull();
  expect(errors).toEqual([]);
});

test('each person sets the volume, mute covers it, and leaving the board stops it', async ({ browser }) => {
  const { dm, player, errors, cid, roomId } = await table(browser);
  await dbPut(`campaigns/${cid}/rooms/${roomId}/atmosphere`, { sound: 'cave' });
  for (const page of [dm, player]) await expect.poll(() => heard(page)).toEqual({ sound: 'cave', music: null });
  await player.getByRole('button', { name: 'Music and ambience' }).click();
  await player.locator('[data-my=music]').fill('0'); // a bar each: this one is not the cave's
  await player.waitForTimeout(300);
  expect(await heard(player)).toEqual({ sound: 'cave', music: null });
  await player.locator('[data-my=sound]').fill('0');
  await expect.poll(() => heard(player)).toEqual({ sound: null, music: null });
  await player.locator('[data-my=sound]').fill('70');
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
  await dm.locator('.ask [data-ask=other]').click();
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
  await dm.locator('.ask [data-ask=other]').click();
  await expect(weather(dm)).toHaveAttribute('data-weather', 'mist');
  await expect(dm.locator('.popover h3')).toHaveText('Atmosphere: Cellar');
  await expect(dm.locator('[data-key=weather][data-id=mist]')).toHaveAttribute('aria-pressed', 'true');

  // four squares open, everything else hidden: hidden map and no map look the same
  for (const atmosphere of [{ light: 'dark', weather: 'snow' }, { light: 'dark', lightAt: 60, weather: 'rain', weatherAt: 100, torches: true, torchFt: 40, spots: { a: { x: 700, y: 300 } } }]) {
    await dbPut(`campaigns/${cid}/rooms/cellar/atmosphere`, atmosphere);
    await dbPut(`campaigns/${cid}/maps/cellar/fog`, { '8_6': true, '9_6': true, '8_7': true, '9_7': true });
    await expect(light(player)).toHaveAttribute('data-light', atmosphere.light);
    await player.addStyleTag({ content: '#rail, #topbar, #tabs, #side, .toast, .hint { visibility: hidden !important; }' });
    await player.waitForTimeout(1800); // the light has changed over
    const box = await player.locator('#mapImg').boundingBox();
    const shot = (await player.screenshot()).toString('base64');
    const wrong = await player.evaluate(async ({ shot, box }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${shot}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      const zoom = box.width / 1200;
      // the open squares, and a few pixels for their softened edge
      const open = { l: box.x + 400 * zoom - 4, t: box.y + 300 * zoom - 4, r: box.x + 500 * zoom + 4, b: box.y + 400 * zoom + 4 };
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

// Average brightness of a small patch of the map on the screen.
async function brightness(page, x, y) {
  const p = await mapPoint(page, x, y), size = 8;
  const shot = (await page.screenshot({ clip: { x: p.x - size / 2, y: p.y - size / 2, width: size, height: size } })).toString('base64');
  return page.evaluate(async shot => {
    const img = new Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4 * 3);
  }, shot);
}

test('the DM places torches; walls stop their light and a character\'s, for everyone', async ({ browser }) => {
  const { dm, player, errors, cid, roomId } = await table(browser);
  // a wall down the map at x = 550, right of the character at 425, 325
  await dbPut(`campaigns/${cid}/maps/${roomId}/walls`, Object.fromEntries(Array.from({ length: 16 }, (_, r) => [`v_11_${r}`, true])));
  await dm.keyboard.press('a');
  await dm.locator('#amPlace').click();
  await clickMap(dm, 375, 625);
  await clickMap(dm, 275, 625); // one after another
  await expect(dm.locator('.torch-mark')).toHaveCount(3); // and one on the pointer
  await dm.keyboard.press('Escape');
  await expect(dm.locator('.torch-mark')).toHaveCount(2);
  await expect(dm.locator('#amTorchHelp')).toContainText('once the map light is dimmed');
  await pick(dm, 'Darkness');
  await expect(dm.locator('#amTorchHelp')).toContainText('2 placed');
  await expect(player.locator('[data-torch]')).toHaveCount(0);

  // take one away, drag the other
  const gone = await mapPoint(dm, 275, 625);
  await dm.mouse.click(gone.x, gone.y, { button: 'right' });
  await expect(dm.locator('.ctx-menu')).toHaveCount(0);
  await expect(dm.locator('.torch-mark')).toHaveCount(1);
  await dragMap(dm, { x: 375, y: 625 }, { x: 475, y: 625 });
  await dm.locator('#amSave').click();
  await expect(player.locator('[data-torch]')).toHaveCount(1);
  const spots = Object.values((await dbRead(`campaigns/${cid}/rooms/${roomId}/atmosphere`)).spots);
  expect(spots.length).toBe(1);
  expect(Math.hypot(spots[0].x - 475, spots[0].y - 625)).toBeLessThan(3);
  await expect(player.locator('.torch-mark')).toHaveCount(0); // the handles are the DM's

  // no torch on the character: lit round the spot, dark round them and behind the wall
  await player.waitForTimeout(1800);
  const near = await brightness(player, 465, 665), behind = await brightness(player, 615, 635), away = await brightness(player, 1115, 65);
  expect(near).toBeGreaterThan(behind * 1.8);
  expect(Math.abs(behind - away)).toBeLessThan(3);
  await carried(dm).click();
  await dm.locator('#amSave').click();
  await expect(player.locator('[data-torch]')).toHaveCount(2);
  expect(await brightness(player, 515, 325)).toBeGreaterThan(behind * 1.8);
  expect(Math.abs(await brightness(player, 585, 325) - away)).toBeLessThan(3);

  // the wall opens like a door: the light comes through at once
  await dbPut(`campaigns/${cid}/maps/${roomId}/walls/v_11_6`, null);
  await expect.poll(() => brightness(player, 585, 325)).toBeGreaterThan(behind * 1.8);

  // put out and lit again with a click
  const spot = player.locator('[data-torch^=spot]');
  await clickMap(dm, 475, 625);
  await expect(dm.locator('.torch-mark')).toHaveClass(/unlit/);
  await dm.locator('#amSave').click();
  await expect(spot).toHaveCount(0);
  await clickMap(dm, 475, 625);
  await dm.locator('#amSave').click();
  await expect(spot).toHaveCount(1);

  // under fog it is out, for the DM too, until its square is revealed
  await dbPut(`campaigns/${cid}/maps/${roomId}/fog/9_12`, null);
  for (const page of [dm, player]) await expect(page.locator('[data-torch^=spot]')).toHaveCount(0);
  await expect(dm.locator('.torch-mark')).toHaveClass(/unlit/);
  await dm.keyboard.press('a');
  await dm.keyboard.press('f');
  await dm.keyboard.down('Control');
  await clickMap(dm, 475, 625);
  await dm.keyboard.up('Control');
  await expect(spot).toHaveCount(0); // not yet: the fog is still being painted
  await dm.getByRole('button', { name: 'Finished' }).click();
  for (const page of [dm, player]) await expect(page.locator('[data-torch^=spot]')).toHaveCount(1);
  await dm.keyboard.press('a');
  await expect(dm.locator('.torch-mark')).toHaveCount(1);

  // the handles go with the panel
  await dm.keyboard.press('a');
  await expect(dm.locator('.torch-mark')).toHaveCount(0);
  expect(errors).toEqual([]);
});
