// The new-area sound, and the DM's panel of sounds for the whole table.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, MAP, dbRead, dbPut } from './helpers.js';

// The named recordings a page plays from now on; the returned function hands them over.
async function listen(page, ids) {
  await page.keyboard.press('Shift'); // sounds load at the first key or click
  await page.evaluate(async files => {
    const { heard } = await import('/js/fx/stretch.js');
    const ac = new AudioContext(), names = new Map(); // by length, once the silence round it is cut off
    for (const id of files) {
      const [first, end] = heard((await ac.decodeAudioData(await (await fetch(`/sounds/${id}.mp3`)).arrayBuffer())).getChannelData(0));
      names.set(end - first, id);
    }
    window.played = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (names.has(this.buffer?.length)) window.played.push(names.get(this.buffer.length));
      return start.apply(this, args);
    };
  }, ids);
  await page.waitForTimeout(1500); // the board's own loading: until then it plays stand-ins
  return () => page.evaluate(() => window.played.splice(0));
}
const NEW = 'board/new-area';

async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const base = `campaigns/${link.split('#/c/')[1]}`;
  const hall = Object.keys(await dbRead(`${base}/rooms`))[0];
  const ears = [];
  for (const page of [dm, player]) ears.push(await listen(page, [NEW, 'board/treasure', 'board/death-small', 'board/death-large']));
  const heard = async () => { await dm.waitForTimeout(1200); return Promise.all(ears.map(e => e())); }; // [the DM, the player]
  return { dm, player, errors, base, hall, heard };
}

test('a new area is heard once by whoever is shown it: new squares, a new room, light after a portal', async ({ browser }) => {
  const { dm, player, errors, base, hall, heard } = await table(browser, 'Discovery');
  const map = await dbRead(`${base}/maps/${hall}`);
  expect(await heard()).toEqual([[], []]); // nothing as they came in

  // hidden, then shown again, with the fog tool
  await dm.keyboard.press('f');
  await dm.locator('#fogHideAll').click();
  await dm.getByRole('button', { name: 'Finished' }).click();
  expect(await heard()).toEqual([[], []]);
  await dm.keyboard.press('f');
  await dm.locator('#fogRevealAll').click();
  expect(await heard()).toEqual([[], []]); // the players see nothing yet
  await dm.getByRole('button', { name: 'Finished' }).click();
  expect(await heard()).toEqual([[NEW], [NEW]]);

  // a room made ready while it is locked, then unlocked
  await dbPut(`${base}/maps/crypt`, { image: map.image, grid: map.grid, startTile: { col: 8, row: 6 }, fogInit: true, fog: { '8_6': true } });
  await dbPut(`${base}/rooms/crypt`, { name: 'Crypt', unlocked: false, order: 5 });
  await dm.locator('#tabs .tab', { hasText: 'Crypt' }).click();
  await expect(dm.locator('#mapImg')).toBeVisible();
  await dm.waitForTimeout(500);
  await dbPut(`${base}/maps/crypt/fog/9_6`, true);
  expect(await heard()).toEqual([[], []]);
  await dbPut(`${base}/rooms/crypt/unlocked`, true);
  expect(await heard()).toEqual([[NEW], [NEW]]);

  // the player comes out of a portal in the dark: only their light is news to them
  await dbPut(`${base}/rooms/vault`, { name: 'Vault', unlocked: false, order: 6 });
  await dbPut(`${base}/maps/vault`, { image: map.image, grid: map.grid, fogInit: true });
  const [id, ch] = Object.entries(await dbRead(`${base}/characters`))[0];
  await dbPut(`${base}/characters/${id}`, { ...ch, room: 'vault', dark: 'vault', positions: { ...ch.positions, vault: { x: 10.5 * MAP.cell, y: 6.5 * MAP.cell } } });
  expect((await heard())[1]).toEqual([]);
  await dbPut(`${base}/rooms/vault/unlocked`, true);
  expect((await heard())[1]).toEqual([]);
  await expect(player.locator('#dark.looking')).toBeVisible({ timeout: 9000 }); // the dark screen has had its time
  await dbPut(`${base}/maps/vault/fog/10_6`, true);
  expect((await heard())[1]).toEqual([NEW]);
  expect(errors).toEqual([]);
});

test("the DM's sounds: everyone hears a press, in any room, and nobody else has the panel", async ({ browser }) => {
  const { dm, player, errors, base, heard } = await table(browser, 'Sounds');
  await expect(player.getByRole('button', { name: 'Table sounds' })).toHaveCount(0);
  await dbPut(`${base}/rooms/attic`, { name: 'Attic', unlocked: false, order: 5 });
  await dm.locator('#tabs .tab', { hasText: 'Attic' }).click(); // not the room the player is in
  await dm.keyboard.press('d');
  const press = label => dm.locator('.popover').getByRole('button', { name: label, exact: true }).click();
  for (const [label, sound] of [['💰 Treasure', 'board/treasure'], ['👹 Monster roar', 'board/death-small'], ['🐲 Large monster roar', 'board/death-large']]) {
    await press(label);
    expect(await heard()).toEqual([[sound], [sound]]);
  }
  await dm.screenshot({ path: test.info().outputPath('panel.png') });

  // a player's browser can't make one up
  await player.evaluate(async () => {
    const store = await import('/js/store.js'), { ctx } = await import('/js/campaign.js');
    await store.pushExpiring(`campaigns/${ctx.cid}/fx`, { kind: 'sound', sid: 'x', sound: 'treasure', by: ctx.uid, at: store.serverNow() }, 1000);
  });
  expect(await heard()).toEqual([[], []]);

  // muted: silent for that person only
  await player.getByRole('button', { name: 'Sound', exact: true }).click();
  await press('💰 Treasure');
  expect(await heard()).toEqual([['board/treasure'], []]);
  await dm.keyboard.press('d');
  await expect(dm.locator('.popover')).toHaveCount(0);
  expect(errors).toEqual([]);
});
