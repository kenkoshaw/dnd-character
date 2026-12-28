// The keys of actions: hold to aim, let go to fire, and giving one another key.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, clickMap, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const HOLD = 350; // longer than a tap

// Thorn at square 8,6 (Unarmed Strike, Shove), a goblin beside it at 9,6 (Bite, Spit, Shove).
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
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, {
    label: 'Goblin', imageB64: DOT, defaultMaxHp: 7,
    attacks: { k1: { name: 'Bite', range: 5, effect: 'claws' }, k2: { name: 'Spit', range: 30, effect: 'arrow' } },
  });
  const [x, y] = centre(9, 6);
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/g1`, { libRef: 'gob', size: 1, x, y, hp: { cur: 7, max: 7 }, hpVisible: false });
  for (const page of [dm, player]) await expect(page.locator('.token.monster')).toHaveCount(1);
  // every shot this page is told of
  for (const page of [dm, player]) await page.evaluate(() => {
    window.shots = 0;
    window.most = 0;
    new MutationObserver(list => list.forEach(m => {
      window.shots += m.addedNodes.length;
      window.most = Math.max(window.most, document.querySelector('#fx').childElementCount);
    })).observe(document.querySelector('#fx'), { childList: true });
  });
  const point = async (page, col, row) => { const p = await mapPoint(page, ...centre(col, row)); await page.mouse.move(p.x, p.y); };
  const shots = page => page.evaluate(() => window.shots);
  const keys = page => page.locator('.board .skill kbd');
  return { dm, player, errors, cid, mapId, charId, point, shots, keys };
}

const hold = async (page, key, ms = HOLD) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };

test('hold a key to aim and let go to fire; a tap, Esc, a right-click or leaving the window fires nothing', async ({ browser }) => {
  const { dm, player, errors, point, shots, keys } = await table(browser, 'Hold keys');
  const aim = player.locator('#aim');
  await point(player, 9, 6);

  // the board needn't be open; the line shows at once, without moving the mouse
  await player.keyboard.down('q');
  await expect(aim.locator('text')).toHaveText('Unarmed Strike · 5 ft');
  await expect(aim.locator('g circle')).toBeVisible();
  await player.waitForTimeout(HOLD);
  expect(await shots(dm)).toBe(0);
  await player.keyboard.up('q');
  await expect(aim).toHaveCount(0);
  await expect.poll(() => shots(dm)).toBe(1);

  // nothing of this fires
  await hold(player, 'q', 20);
  await expect(aim).toHaveCount(0);
  await player.keyboard.down('q');
  await player.waitForTimeout(HOLD);
  await player.keyboard.press('Escape');
  await expect(aim).toHaveCount(0);
  await player.keyboard.up('q');
  await player.keyboard.down('q');
  await player.waitForTimeout(HOLD);
  await player.mouse.click(5, 300, { button: 'right' });
  await player.keyboard.up('q');
  await point(player, 9, 6);
  await player.keyboard.down('q');
  await player.waitForTimeout(HOLD);
  await player.evaluate(() => dispatchEvent(new Event('blur')));
  await expect(aim).toHaveCount(0);
  await player.keyboard.up('q');
  // over a panel
  await player.keyboard.press('c');
  await expect(keys(player)).toHaveText(['Q', 'W']);
  await player.keyboard.down('w');
  await expect(player.locator('.skill.on')).toContainText('Shove');
  await player.locator('.board h3').hover();
  await player.waitForTimeout(HOLD);
  await player.keyboard.up('w');
  await expect(aim).toHaveCount(0);
  await expect(player.locator('.skill.on')).toHaveCount(0);
  // the ruler has no key any more
  await player.keyboard.press('r');
  await expect(player.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'move');
  await player.waitForTimeout(300);
  expect(await shots(dm)).toBe(1);

  // the DM: the NPC whose board is open, before a tool with the same key
  await dm.keyboard.press('w');
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'wall');
  await dm.keyboard.press('v');
  await clickMap(dm, ...centre(9, 6));
  await expect(keys(dm)).toHaveText(['Q', 'W', 'E']);
  await point(dm, 8, 6);
  await dm.keyboard.down('w');
  await expect(dm.locator('#aim text')).toHaveText('Spit · 5 ft');
  await dm.waitForTimeout(HOLD);
  await dm.keyboard.up('w');
  await expect.poll(() => shots(player)).toBe(2);
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'move');
  // a player sees no keys on an NPC's board
  await clickMap(player, ...centre(9, 6));
  await expect(player.locator('.board h3')).toHaveText('Goblin');
  await expect(keys(player)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an action gets another key: the two swap, it is kept, and Backspace undoes it', async ({ browser }) => {
  const { dm, player, errors, cid, charId, point, keys } = await table(browser, 'Change keys');
  const change = async (page, skill, key) => {
    if (!await page.locator('.skill-pop').getByRole('button', { name: 'Change key' }).count()) await page.locator('.board .skill', { hasText: skill }).click();
    await page.locator('.skill-pop').getByRole('button', { name: 'Change key' }).click();
    await expect(page.locator('.skill-key input')).toBeFocused();
    await page.keyboard.press(key);
  };
  const pop = player.locator('.skill-pop');
  await player.keyboard.press('c');
  await change(player, 'Shove', 'q');
  await expect(keys(player)).toHaveText(['W', 'Q']);
  await expect(pop.locator('kbd')).toHaveText('Q');
  expect(await dbRead(`characters/${charId}/attackKeys`)).toEqual({ shove: 'q' });
  await change(player, 'Shove', 'p'); // ping
  await expect(player.locator('.toast', { hasText: 'P already does something else' })).toBeVisible();
  await player.keyboard.press('k');
  await expect(keys(player)).toHaveText(['Q', 'K']);
  await player.mouse.click(400, 600);
  await expect(pop).toHaveCount(0);

  await player.reload();
  await expect(player.locator('.token.monster')).toHaveCount(1);
  await point(player, 9, 6);
  await player.keyboard.down('k');
  await expect(player.locator('#aim text')).toContainText('Shove');
  await player.keyboard.press('Escape');
  await player.keyboard.up('k');
  await player.keyboard.press('c');
  await change(player, 'Shove', 'Escape');
  await expect(keys(player)).toHaveText(['Q', 'K']);
  await change(player, 'Shove', 'Backspace');
  await expect(keys(player)).toHaveText(['Q', 'W']);

  // an NPC's too, its Shove included; editing an attack leaves its key
  await clickMap(dm, ...centre(9, 6));
  await change(dm, 'Shove', 'g');
  await expect(keys(dm)).toHaveText(['Q', 'W', 'G']);
  await dm.mouse.click(300, 650);
  await change(dm, 'Bite', '1');
  await expect(keys(dm)).toHaveText(['1', 'W', 'G']);
  await dm.locator('.skill-pop').getByRole('button', { name: 'Edit' }).click();
  await dm.locator('.skill-pop').getByRole('button', { name: 'Save' }).click();
  await expect(dm.locator('.skill-pop')).toHaveCount(0);
  await expect(keys(dm)).toHaveText(['1', 'W', 'G']);
  expect(await dbRead(`campaigns/${cid}/monsterLibrary/gob/attackKeys`)).toEqual({ k1: '1', shove: 'g' });
  expect(errors).toEqual([]);
});

test('in a battle: the held key is not typed into the damage box, and every shot still asks', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, point, shots } = await table(browser, 'Battle keys');
  await dbPut(`campaigns/${cid}/battle`, {
    mapId, phase: 'turns', order: [{ key: `c:${charId}`, name: 'Thorn', init: 15 }, { key: 'm:gob', name: 'Goblin', init: 5 }],
    turn: { n: 1, i: 0, round: 1, key: `c:${charId}`, used: 0, dashed: false, confirmed: false, charId },
  });
  await expect(player.locator('#battle li.current')).toHaveText('Thorn15');
  await point(player, 9, 6);
  await hold(player, 'q');
  const box = player.locator('.modal input');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await player.keyboard.press('q'); // no shot behind the question
  await box.fill('2');
  await player.keyboard.press('Enter');
  await expect.poll(() => shots(dm)).toBe(1);
  // a click fires too, and the key is still down
  await player.keyboard.down('q');
  await player.waitForTimeout(HOLD);
  await clickMap(player, ...centre(9, 6));
  await expect(box).toBeFocused();
  await player.keyboard.down('q'); // the keyboard repeats it
  await player.keyboard.up('q');
  await expect(box).toHaveValue('');
  await player.keyboard.press('Escape');
  await player.waitForTimeout(300);
  expect(await shots(dm)).toBe(1);
  expect(errors).toEqual([]);
});

test('a dozen attacks at once all play to the end, on every screen', async ({ browser }) => {
  const { dm, player, errors, cid, mapId } = await table(browser, 'Many attacks');
  const [ax, ay] = centre(8, 6), [bx, by] = centre(9, 6);
  const effects = ['fire-1', 'slash-1', 'ice-1', 'arrow-1', 'arcane-1', 'claws-1', 'fire-2', 'slash-2', 'ice-2', 'arrow-2', 'arcane-2', 'fire-3'];
  // how long each one plays, by itself and among the others
  const times = page => page.evaluate(() => new Promise(done => {
    const born = new Map(), lived = [];
    const seen = new MutationObserver(list => list.forEach(m => {
      m.addedNodes.forEach(n => born.set(n, performance.now()));
      m.removedNodes.forEach(n => { lived.push(performance.now() - born.get(n)); if (lived.length === 12) { seen.disconnect(); done(lived); } });
    }));
    seen.observe(document.querySelector('#fx'), { childList: true });
  }));
  const watching = [dm, player].map(times);
  await Promise.all(effects.map((effect, i) => dbPut(`campaigns/${cid}/fx/many${i}`, {
    sid: 'x', mapId, from: { x: ax, y: ay }, to: { x: bx, y: by }, effect, fxSpeed: 0.5, targetKind: 'monster', targetId: 'g1', attackName: 'Many', at: Date.now(),
  })));
  for (const lived of await Promise.all(watching)) expect(Math.min(...lived)).toBeGreaterThan(400);
  for (const page of [dm, player]) expect(await page.evaluate(() => window.most)).toBe(12);
  expect(errors).toEqual([]);
});
