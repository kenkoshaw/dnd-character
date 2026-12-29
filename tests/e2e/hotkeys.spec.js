// The keys of actions: a tap fires towards the mouse, holding aims first; and giving one another key.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, clickMap, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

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

test('tapping a key fires towards the mouse, however near or far; holding it aims, and letting go fires once', async ({ browser }) => {
  const { dm, player, errors, cid, point, shots, keys } = await table(browser, 'Press keys');
  const last = async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {}).sort((a, b) => a.at - b.at).at(-1);
  const at = async (page, x, y) => { const p = await mapPoint(page, x, y); await page.mouse.move(p.x, p.y); };
  const [x, y] = centre(8, 6);

  // the board needn't be open; the mouse far past the goblin, or just beside the own token's middle
  await player.evaluate(() => { // when a key first went down, and when a line first showed
    addEventListener('keydown', e => { if (!e.repeat) window.keyAt = performance.now(); }, true);
    new MutationObserver(() => { if (document.querySelector('#aim')) window.aimAt ??= performance.now(); }).observe(document.querySelector('#fx').parentElement, { childList: true });
  });
  await point(player, 14, 6);
  await player.keyboard.press('q');
  await expect.poll(() => shots(dm)).toBe(1);
  expect(await player.evaluate(() => window.aimAt)).toBeUndefined(); // a tap doesn't flash it
  expect(await last()).toMatchObject({ attackName: 'Unarmed Strike', targetId: 'g1' });
  await expect(player.locator('#aim')).toHaveCount(0);
  await at(player, x + 5, y);
  await player.keyboard.down('q');
  for (let i = 0; i < 5; i++) await player.keyboard.down('q'); // held: the keyboard repeats it
  await expect(player.locator('#aim')).toHaveCount(1); // shows where it goes, and waits
  expect(await player.evaluate(() => window.aimAt - window.keyAt)).toBeGreaterThanOrEqual(190);
  await expect(player.locator('#aim g circle')).toHaveCount(1);
  expect(await shots(dm)).toBe(1);
  await at(player, x - 5, y); // follows the mouse
  await expect(player.locator('#aim g circle')).toHaveCount(0);
  await at(player, x + 5, y);
  await player.keyboard.up('q');
  await expect.poll(() => shots(dm)).toBe(2);
  await expect(player.locator('#aim')).toHaveCount(0);
  expect(await last()).toMatchObject({ targetId: 'g1' });
  // the other way there is nobody
  await at(player, x - 5, y);
  await player.keyboard.press('q');
  await expect.poll(() => shots(dm)).toBe(3);
  const miss = await last();
  expect(miss.targetId).toBeUndefined();
  expect(miss.to.x).toBeCloseTo(x - MAP.cell, 0);
  // over a panel the direction still counts, and the card aimed by a click gives way
  await player.keyboard.press('c');
  await expect(keys(player)).toHaveText(['Q', 'W']);
  await player.locator('.board .skill', { hasText: 'Unarmed Strike' }).click();
  await expect(player.locator('#aim')).toHaveCount(1);
  await player.keyboard.press('q');
  await expect.poll(() => shots(dm)).toBe(4);
  await expect(player.locator('#aim')).toHaveCount(0);
  await expect(player.locator('.skill-pop')).toHaveCount(0);
  // the ruler has no key
  await player.keyboard.press('r');
  await expect(player.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'move');

  // the DM: the NPC whose board is open, before a tool with the same key; no further than the map
  await dm.keyboard.press('w');
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'wall');
  await dm.keyboard.press('v');
  await clickMap(dm, ...centre(9, 6));
  await expect(keys(dm)).toHaveText(['Q', 'W', 'E']);
  await dbPut(`campaigns/${cid}/monsterLibrary/gob/attacks/k2/range`, 600);
  await expect(dm.locator('.board .skill', { hasText: 'Spit' })).toHaveAttribute('aria-label', /600 ft/);
  await point(dm, 9, 7);
  await dm.keyboard.press('w');
  await expect.poll(() => shots(player)).toBe(5);
  const spit = Object.values(await dbRead(`campaigns/${cid}/fx`)).find(e => e.attackName === 'Spit');
  expect(spit.to.y).toBeCloseTo(MAP.h, 0);
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'move');
  // a player sees no keys on an NPC's board
  await clickMap(player, ...centre(9, 6));
  await expect(player.locator('.board h3')).toHaveText('Goblin');
  await expect(keys(player)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a held key: Esc, a right-click or another key drops it; quick typing drops nothing', async ({ browser }) => {
  const { dm, player, errors, cid, point, shots } = await table(browser, 'Held keys');
  const aim = player.locator('#aim'), { keyboard } = player;
  const names = async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {}).sort((a, b) => a.at - b.at).map(e => e.attackName);
  await point(player, 5, 6); // nobody there
  for (const cancel of [() => keyboard.press('Escape'), () => player.mouse.click(400, 600, { button: 'right' }), () => player.evaluate(() => dispatchEvent(new Event('blur')))]) {
    await keyboard.down('q');
    await expect(aim).toHaveCount(1);
    await cancel();
    await expect(aim).toHaveCount(0);
    await keyboard.up('q');
  }
  // a click fires it, and letting go doesn't fire it again
  await point(player, 5, 6);
  await keyboard.down('q');
  await player.mouse.down();
  await player.mouse.up();
  await keyboard.up('q');
  await expect.poll(() => shots(dm)).toBe(1);
  // held for a while, it gives way to the next key
  await keyboard.down('q');
  await expect(aim).toHaveCount(1);
  await keyboard.down('w');
  await keyboard.up('q');
  await expect(aim).toHaveCount(1);
  await keyboard.up('w');
  await expect.poll(() => shots(dm)).toBe(2);
  expect((await names()).at(-1)).toBe('Shove');
  // pressed before the last one was up
  await player.evaluate(() => {
    for (const [type, key] of [['keydown', 'q'], ['keydown', 'w'], ['keyup', 'q'], ['keyup', 'w']])
      document.body.dispatchEvent(new KeyboardEvent(type, { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => shots(dm)).toBe(4);
  expect((await names()).slice(-2).sort()).toEqual(['Shove', 'Unarmed Strike']);
  expect(errors).toEqual([]);
});

test('a placed area goes to the spot the mouse is on, and needs one', async ({ browser }) => {
  const { dm, player, errors, cid, charId, shots, point } = await table(browser, 'Area keys');
  await dbPut(`characters/${charId}/attackEdits/u-1`, { range: 60, long: null, area: { shape: 'circle', size: 10 } });
  await player.keyboard.press('c');
  await expect(player.locator('.board .skill').first()).toHaveAttribute('aria-label', /60 ft/);
  await player.locator('.board h3').hover();
  await player.keyboard.press('q');
  await expect(player.locator('.toast', { hasText: 'Put the mouse where it should go' })).toBeVisible();
  await expect(player.locator('#aim')).toHaveCount(0);
  expect(await shots(dm)).toBe(0);
  await point(player, 11, 4);
  await player.keyboard.press('q');
  await expect.poll(() => shots(dm)).toBe(1);
  const [ev] = Object.values(await dbRead(`campaigns/${cid}/fx`));
  expect(ev.to.x).toBeCloseTo(centre(11, 4)[0], 0);
  expect(ev.to.y).toBeCloseTo(centre(11, 4)[1], 0);
  expect(errors).toEqual([]);
});

test('an action gets another key: the two swap, it is kept, and Backspace undoes it', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, point, keys } = await table(browser, 'Change keys');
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
  await player.keyboard.press('k');
  await expect.poll(async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {}).map(e => e.attackName)).toEqual(['Shove']);
  await player.keyboard.press('c');
  await change(player, 'Shove', 'Escape');
  await expect(keys(player)).toHaveText(['Q', 'K']);
  await change(player, 'Shove', 'Backspace');
  await expect(keys(player)).toHaveText(['Q', 'W']);

  // an NPC's too, its Shove included; editing an attack leaves its key
  const shoved = centre(10, 6);
  await expect.poll(() => dbRead(`campaigns/${cid}/maps/${mapId}/monsters/g1/x`)).toBeCloseTo(shoved[0], 0); // once the punch lands
  await dm.waitForTimeout(500); // it drifts there
  await clickMap(dm, ...shoved);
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

test('in a battle: a key asks for the damage first, and is not typed into the box', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, point, shots } = await table(browser, 'Battle keys');
  await dbPut(`campaigns/${cid}/battle`, {
    mapId, phase: 'turns', order: [{ key: `c:${charId}`, name: 'Thorn', init: 15 }, { key: 'm:gob', name: 'Goblin', init: 5 }],
    turn: { n: 1, i: 0, round: 1, key: `c:${charId}`, used: 0, dashed: false, confirmed: false, charId },
  });
  await expect(player.locator('#battle li.current')).toHaveText('Thorn15');
  await point(player, 14, 6);
  const box = player.locator('.modal input');
  await player.keyboard.down('q');
  await expect(player.locator('#aim g circle')).toBeVisible();
  await player.keyboard.down('q'); // the keyboard repeats it
  await expect(box).toHaveCount(0);
  await player.keyboard.up('q');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  expect(await shots(dm)).toBe(0);
  await expect(player.locator('#aim g circle')).toBeVisible(); // still shows who
  const line = player.locator('#aim > g').first();
  await expect(line).not.toHaveCSS('display', 'none');
  await box.fill('2');
  await player.keyboard.press('Enter');
  await expect.poll(() => shots(dm)).toBe(1);
  // a tap: only who it hits, no line
  await player.keyboard.press('q');
  await expect(box).toBeFocused();
  await expect(player.locator('#aim g circle')).toBeVisible();
  await expect(line).toHaveCSS('display', 'none');
  await player.keyboard.press('Escape');
  await expect(player.locator('.modal')).toHaveCount(0);
  await player.waitForTimeout(300);
  expect(await shots(dm)).toBe(1);
  expect(errors).toEqual([]);
});

test('a dozen attacks at once all play to the end, on every screen', async ({ browser }) => {
  const { dm, player, errors, cid, mapId } = await table(browser, 'Many attacks');
  const [ax, ay] = centre(8, 6), [bx, by] = centre(9, 6);
  const effects = ['fire-1', 'slash-1', 'ice-1', 'arrow-1', 'arcane-1', 'claws-1', 'fire-2', 'slash-2', 'ice-2', 'arrow-2', 'arcane-2', 'fire-3'];
  // how long each one plays, by itself and among the others
  const watch = page => page.evaluate(() => { window.lived = new Promise(done => {
    const born = new Map(), lived = [];
    const seen = new MutationObserver(list => list.forEach(m => {
      m.addedNodes.forEach(n => born.set(n, performance.now()));
      m.removedNodes.forEach(n => { lived.push(performance.now() - born.get(n)); if (lived.length === 12) { seen.disconnect(); done(lived); } });
    }));
    seen.observe(document.querySelector('#fx'), { childList: true });
  }); });
  for (const page of [dm, player]) await watch(page); // before the first one starts
  // In one write: a dozen of them reach a busy machine so far apart that the first is over before the last.
  await dbPut(`campaigns/${cid}/fx`, Object.fromEntries(effects.map((effect, i) => [`many${i}`, {
    sid: 'x', mapId, from: { x: ax, y: ay }, to: { x: bx, y: by }, effect, fxSpeed: 0.5, targetKind: 'monster', targetId: 'g1', attackName: 'Many', at: Date.now(),
  }])));
  for (const lived of await Promise.all([dm, player].map(page => page.evaluate(() => window.lived)))) expect(Math.min(...lived)).toBeGreaterThan(400);
  for (const page of [dm, player]) expect(await page.evaluate(() => window.most)).toBe(12);
  expect(errors).toEqual([]);
});
