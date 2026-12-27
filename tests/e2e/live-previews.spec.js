import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, testMapPng, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Thorn, linked to D&D Beyond with a portrait, at square 8,6; a goblin at 11,6.
async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`characters/${charId}/ddb`, { id: '1', name: 'Thorn', walk: 30, hp: { max: 20, cur: 15 }, avatar: DOT });
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7 });
  const goblin = `campaigns/${cid}/maps/${mapId}/monsters/g1`;
  const [x, y] = centre(11, 6);
  await dbPut(goblin, { libRef: 'gob', size: 1, x, y, hp: { cur: 7, max: 7 }, hpVisible: false });
  for (const page of [dm, player]) {
    await expect(page.locator('.token.monster')).toHaveCount(1);
    await expect(page.locator('#characters .token.linked')).toHaveCount(1);
  }
  return { dm, player, errors, charId, goblin };
}

test('character picture: cropped first, on your own token at once, shared on Save', async ({ browser }) => {
  const { dm, player, errors, charId } = await table(browser, 'Pictures');
  const picture = page => page.locator('#characters .token img').getAttribute('src');
  const shows = (page, src) => expect.poll(() => picture(page)).toBe(src);
  const stored = async () => { const c = await dbRead(`characters/${charId}`); return [c.imageChoice, c.imageB64]; };
  const edit = async () => {
    await player.keyboard.press('c');
    await player.getByRole('button', { name: 'Edit my character' }).click();
  };
  const choose = async button => {
    await player.locator('#cpImg').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: testMapPng() });
    await player.locator(button).click();
  };
  const before = await stored();
  const useDdb = player.locator('#cpDdbPic');

  await edit();
  await expect(useDdb).toBeHidden();
  await choose('#cropCancel');
  await shows(player, DOT);
  await choose('#cropOk');
  await expect.poll(() => picture(player)).not.toBe(DOT);
  const mine = await picture(player);
  await expect(player.locator('#cpPic')).toHaveAttribute('src', mine);
  await player.locator('#cpRing').fill('#3366ff'); // both at once
  await player.waitForTimeout(500); // time for a write to arrive, if there were one
  await shows(dm, DOT);
  expect(await stored()).toEqual(before);

  // closing without saving puts the old one back
  await player.getByRole('button', { name: 'Close' }).click();
  await shows(player, DOT);

  await edit();
  await choose('#cropOk');
  await player.locator('#cpRing').fill('#3366ff');
  await shows(player, mine);
  await player.locator('#cpSave').click();
  await expect(player.locator('.popover')).toHaveCount(0);
  for (const page of [dm, player]) {
    await shows(page, mine);
    await expect(page.locator('#characters .hp-ring circle').last()).toHaveAttribute('stroke', '#3366ff');
  }

  // back to the D&D Beyond picture: the same way, and the own one is kept
  await edit();
  await useDdb.click();
  await expect(useDdb).toBeHidden();
  await shows(player, DOT);
  await player.waitForTimeout(500);
  await shows(dm, mine);
  await player.locator('#cpSave').click();
  await shows(dm, DOT);
  await shows(player, DOT);
  expect(await stored()).toEqual([undefined, mine]);
  expect(errors).toEqual([]);
});

test('NPC size: the DM sees it while choosing, the players on Save', async ({ browser }) => {
  const { dm, player, errors, goblin } = await table(browser, 'Sizes');
  const width = page => page.locator('.token.monster').evaluate(el => Math.round(parseFloat(el.style.width) / 5) * 5);
  const isWide = (page, px) => expect.poll(() => width(page)).toBe(px);
  const size = dm.locator('#mbSize');
  const open = async () => { await clickMap(dm, ...centre(11, 6)); await dm.locator('.board summary').click(); };

  await open();
  await size.selectOption('2');
  await isWide(dm, 100);
  await dm.waitForTimeout(500);
  await isWide(player, 50);
  expect((await dbRead(goblin)).size).toBe(1);

  // it survives the board being drawn again, and goes when the board closes
  await dm.locator('#mbVis').check();
  await expect(player.locator('.token.monster .enemy-hp')).toHaveCount(1);
  await expect(size).toHaveValue('2');
  await isWide(dm, 100);
  await dm.getByRole('button', { name: 'Close' }).click();
  await isWide(dm, 50);

  await open();
  await expect(size).toHaveValue('1');
  await size.selectOption('2');
  await dm.locator('.board [data-b=save]').click();
  for (const page of [dm, player]) await isWide(page, 100);

  // a size saved from the token's own menu wins over one only being tried out
  await dm.locator('.board summary').click();
  await size.selectOption('0.5');
  await isWide(dm, 25);
  await dm.locator('.token.monster').click({ button: 'right' });
  await dm.locator('.ctx-menu [data-a=s1]').click();
  for (const page of [dm, player]) await isWide(page, 50);
  await expect(size).toHaveValue('1');
  expect(errors).toEqual([]);
});

test('effects play in their picture under the mouse, for you only', async ({ browser }) => {
  const { dm, player, errors } = await table(browser, 'Effect pictures');
  const stage = player.locator('.fx-stage');
  // Plays inside `box` until the mouse leaves; on a card not before a second has gone by.
  const plays = async (box, late = true) => {
    await box.hover({ force: true }); // a tile's radio button lies over its picture
    if (late) {
      await player.waitForTimeout(600);
      await expect(stage).toHaveCount(0);
    }
    await expect(stage.locator('svg, canvas')).not.toHaveCount(0);
    const [a, b] = [await stage.boundingBox(), await box.boundingBox()];
    for (const k of ['x', 'y', 'width', 'height']) expect(Math.abs(a[k] - b[k])).toBeLessThan(2);
    await player.mouse.move(300, 500);
    await expect(stage).toHaveCount(0);
  };

  // on a card, and on the pictures to choose from
  await player.keyboard.press('c');
  const strike = player.locator('.board .skill', { hasText: 'Unarmed Strike' });
  await plays(strike.locator('img'));
  await strike.click();
  await player.locator('.skill-pop').getByRole('button', { name: 'Edit' }).click();
  const magic = player.locator('.skill-groups').getByRole('button', { name: 'Magic' });
  await plays(magic.locator('img'), false);
  await magic.hover();
  await expect(stage).toHaveCount(1);
  await magic.click();
  await player.mouse.move(300, 500);
  await expect(stage).toHaveCount(0); // it doesn't play on, hidden
  await plays(player.locator('.skill-effects label[title="Fire bolt"] img'), false);
  await player.locator('.skill-effects label[title="Fire bolt"]').hover();
  await expect(stage).toHaveCount(1);
  await player.mouse.down(); await player.mouse.up(); // it can still be chosen while it plays
  await expect(player.locator('[data-s=effect]')).toHaveText('Fire bolt');
  await player.locator('[data-s=cancel]').click();

  // under "Edit my character" the picture follows the list
  await player.getByRole('button', { name: 'Edit my character' }).click();
  const row = player.locator('.fx-row').first(), before = await row.locator('img').getAttribute('src');
  await row.locator('select').selectOption('ice');
  await expect.poll(() => row.locator('img').getAttribute('src')).not.toBe(before);
  await plays(row.locator('img'));
  await expect(dm.locator('.fx-stage, #fx svg, #fx canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});
