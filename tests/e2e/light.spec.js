// Light spreads into newly revealed squares on a player's screen: from the gaps
// of a wall, and what stands there shows once the light has got to it.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, MAP, dbRead, dbPut } from './helpers.js';

const block = (c0, r0, c1, r1) => {
  const cells = {};
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells[`${c}_${r}`] = true;
  return cells;
};
// How dark the fog over the middle of a square is now, 0 to 1.
const dark = (page, squares) => page.locator('#fogCanvas').evaluate((canvas, { squares, cell }) =>
  squares.map(([c, r]) => canvas.getContext('2d').getImageData((c + 0.5) * cell - canvas.offsetLeft, (r + 0.5) * cell - canvas.offsetTop, 1, 1).data[3] / 255), { squares, cell: MAP.cell });
const dot = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';

test('a revealed room lights up from the gap in its wall, for players only', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Lantern');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0], map = `campaigns/${cid}/maps/${mapId}`;
  const seen = block(4, 4, 9, 9), room = block(10, 4, 19, 9);
  await dbPut(`campaigns/${cid}/monsterLibrary`, { gob: { label: 'Goblin', defaultMaxHp: 7, imageB64: dot } });
  await dbPut(`${map}/fog`, seen);
  await dbPut(`${map}/walls`, Object.fromEntries([4, 5, 7, 8, 9].map(r => [`v_10_${r}`, true]))); // open at row 6
  const npc = x => ({ libRef: 'gob', size: 1, x, y: 325, hp: { cur: 7, max: 7 }, hpVisible: false });
  await dbPut(`${map}/monsters`, { far: npc(925) });
  await expect(dm.locator('.monster')).toHaveCount(1);
  await expect.poll(() => dark(player, [[10, 6], [9, 6]])).toEqual([1, 0]);

  // Every frame: how dark a few squares are, and whether the NPC shows.
  await player.evaluate(({ cell }) => {
    const log = window.__log = [];
    const look = () => {
      const fog = document.querySelector('#fogCanvas'), g = fog.getContext('2d');
      const at = (c, r) => g.getImageData((c + 0.5) * cell - fog.offsetLeft, (r + 0.5) * cell - fog.offsetTop, 1, 1).data[3] / 255;
      log.push({ gap: at(10, 6), corner: at(10, 4), middle: at(14, 6), far: at(18, 6), npc: document.querySelectorAll('.monster').length });
      requestAnimationFrame(look);
    };
    look();
  }, { cell: MAP.cell });
  await dbPut(`${map}/fog`, { ...seen, ...room });
  await expect.poll(async () => (await dark(player, [[18, 6]]))[0], { timeout: 8000 }).toBe(0);
  await expect(player.locator('.monster')).toHaveCount(1);
  const log = await player.evaluate(() => window.__log);
  // Never the farther one first. (Not that each has a frame of its own: a busy machine draws few.)
  const way = ['gap', 'corner', 'middle', 'far'];
  expect(log.filter(f => way.some((what, i) => i && f[what] < f[way[i - 1]]))).toEqual([]);
  expect(log[0]).toMatchObject({ gap: 1, far: 1 });
  expect(log.some(f => f.gap < 0.5 && f.far > 0.5)).toBe(true);
  expect(log.some(f => way.some(what => f[what] > 0.05 && f[what] < 0.95))).toBe(true); // gradually
  expect(log.filter(f => f.npc && f.far > 0.6)).toEqual([]); // never before the light
  expect(log.at(-1).corner).toBe(0);

  // Who opens the board later finds it lit; hiding is at once; and a second change in mid-light is no trouble.
  await player.reload();
  await expect(player.locator('.monster')).toHaveCount(1);
  expect(await dark(player, [[10, 4], [18, 6]])).toEqual([0, 0]);
  await dbPut(`${map}/fog`, seen);
  await expect(player.locator('.monster')).toHaveCount(0);
  expect(await dark(player, [[10, 6], [18, 6]])).toEqual([1, 1]);
  await dbPut(`${map}/fog`, { ...seen, ...room });
  await player.waitForTimeout(500);
  await dbPut(`${map}/fog`, { ...seen, ...room, ...block(0, 12, 2, 14) });
  await expect.poll(() => dark(player, [[18, 6], [1, 13], [0, 12]]), { timeout: 8000 }).toEqual([0, 0, 0]);
  await expect(player.locator('.monster')).toHaveCount(1);
  const p = await mapPoint(player, 25, 625);
  expect(p.x).toBeGreaterThan(100); // the view has widened to the last of it
  expect(errors).toEqual([]);
});
