import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, clickMap, dbRead } from './helpers.js';

// The wall edges saved for the campaign's one room, sorted.
const walls = async link => {
  const maps = await dbRead(`campaigns/${link.split('#/c/')[1]}/maps`);
  return Object.keys(Object.values(maps)[0].walls || {}).sort();
};

test('walls: click toggles, a pull can turn, players see nothing, no doors', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Walls');
  await expect(dm.getByRole('button', { name: 'Doors' })).toHaveCount(0);
  await dm.locator('#rail [data-tool="wall"]').click();
  await expect(dm.locator('#toolopts')).toContainText('Walls');

  // hover preview on the side a click would change
  const h = await mapPoint(dm, 425, 303);
  await dm.mouse.move(h.x, h.y);
  await expect(dm.locator('#walls .wall-preview')).toHaveAttribute('d', /M/);
  await expect(dm.locator('#walls .wall-preview')).not.toHaveClass(/erase/);

  // click → one wall; hover now says "remove"; click again → gone
  await clickMap(dm, 425, 303);
  await expect.poll(() => walls(link)).toEqual(['h_8_6']);
  await dm.mouse.move(h.x + 1, h.y);
  await expect(dm.locator('#walls .wall-preview')).toHaveClass(/erase/);
  await clickMap(dm, 425, 303);
  await expect.poll(() => walls(link)).toEqual([]);

  // vertical side
  await clickMap(dm, 502, 425);
  await expect.poll(() => walls(link)).toEqual(['v_10_8']);

  // pull right three squares, then swing down three: ends as a wall running down only
  const a = await mapPoint(dm, 200, 200), b = await mapPoint(dm, 350, 206), c = await mapPoint(dm, 206, 350);
  await dm.mouse.move(a.x, a.y);
  await dm.mouse.down();
  await dm.mouse.move(b.x, b.y, { steps: 6 });
  await dm.mouse.move(c.x, c.y, { steps: 6 });
  await dm.mouse.up();
  await expect.poll(() => walls(link)).toEqual(['v_10_8', 'v_4_4', 'v_4_5', 'v_4_6']);

  // Ctrl-pull erases along the line
  await dm.keyboard.down('Control');
  await dm.mouse.move(a.x, a.y);
  await dm.mouse.down();
  const d = await mapPoint(dm, 203, 300);
  await dm.mouse.move(d.x, d.y, { steps: 5 });
  await dm.mouse.up();
  await dm.keyboard.up('Control');
  await expect.poll(() => walls(link)).toEqual(['v_10_8', 'v_4_6']);

  const width = await dm.locator('#walls path').first().evaluate(el => getComputedStyle(el).strokeWidth);
  expect(width).toBe('4px');
  // off the map: no preview, and a click does nothing
  const off = await mapPoint(dm, 1230, 400);
  await dm.mouse.move(off.x, off.y);
  await expect(dm.locator('#walls .wall-preview')).not.toHaveAttribute('d', /M/);
  await dm.mouse.click(off.x, off.y);
  await dm.mouse.move(700, 600);
  await dm.waitForTimeout(300);
  expect(await walls(link)).toEqual(['v_10_8', 'v_4_6']);

  // Remove all walls, and undo it
  await dm.locator('#wallsClear').click();
  await expect.poll(() => walls(link)).toEqual([]);
  await dm.keyboard.press('Control+z');
  await expect.poll(() => walls(link)).toEqual(['v_10_8', 'v_4_6']);

  // the player sees no walls
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  await expect(player.locator('#walls path').first()).not.toHaveAttribute('d', /M/);
  await expect(player.locator('#rail [data-tool="wall"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
