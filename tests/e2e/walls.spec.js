import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, clickMap, dragMap, dbRead, dbPut } from './helpers.js';

// The wall edges saved for the campaign's one room, sorted.
const walls = async link => {
  const maps = await dbRead(`campaigns/${link.split('#/c/')[1]}/maps`);
  return Object.keys(Object.values(maps)[0].walls || {}).sort();
};

test('walls: click toggles, a pull keeps the side pressed, players see nothing, no doors', async ({ browser }) => {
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

  // press beside a corner and pull along the line, then away from it: the side pressed stays part of the wall
  const at = (x, y) => mapPoint(dm, x, y);
  const go = async (x, y) => { const p = await at(x, y); await dm.mouse.move(p.x, p.y, { steps: 6 }); };
  const shown = () => dm.locator('#walls .wall-preview').evaluate(el => (el.getAttribute('d') || '').split('M').length - 1);
  await go(202, 215);
  await expect(dm.locator('#walls circle')).toHaveCount(0); // a line, no dot
  expect(await shown()).toBe(1);
  await dm.mouse.down();
  await go(350, 212);
  expect(await shown()).toBe(4); // that side, and three squares across
  await go(206, 350);
  expect(await shown()).toBe(3);
  await dm.mouse.up();
  await expect.poll(() => walls(link)).toEqual(['v_10_8', 'v_4_4', 'v_4_5', 'v_4_6']);
  // round the corner, and off again
  for (const erase of [false, true]) {
    if (erase) await dm.keyboard.down('Control');
    await go(302, 610);
    await dm.mouse.down();
    await go(400, 612);
    await dm.mouse.up();
    if (erase) await dm.keyboard.up('Control');
    await expect.poll(() => walls(link)).toEqual([...(erase ? [] : ['h_6_12', 'h_7_12']), 'v_10_8', 'v_4_4', 'v_4_5', 'v_4_6', ...(erase ? [] : ['v_6_12'])]);
  }
  // started on a wall, a pull only ever takes down: past the wall's end and round a corner too
  const before = await walls(link);
  await dbPut(`campaigns/${link.split('#/c/')[1]}/maps/${Object.keys(await dbRead(`campaigns/${link.split('#/c/')[1]}/rooms`))[0]}/walls/v_4_7`, 'window');
  await expect.poll(() => walls(link)).toContain('v_4_7');
  await go(202, 225);
  await dm.mouse.down();
  await go(202, 600);
  await expect(dm.locator('#walls .wall-preview')).toHaveClass(/erase/);
  await dm.mouse.up();
  await expect.poll(() => walls(link)).toEqual(['v_10_8']);
  await dm.keyboard.press('Control+z');
  await expect.poll(() => walls(link)).toEqual([...before, 'v_4_7'].sort());
  await go(202, 225);
  await dm.mouse.down();
  await go(350, 212);
  await dm.mouse.up();
  await expect.poll(() => walls(link)).toEqual(['v_10_8', 'v_4_5', 'v_4_6', 'v_4_7']);
  await dm.keyboard.press('Control+z');
  await expect.poll(() => walls(link)).toContain('v_4_4');
  await dbPut(`campaigns/${link.split('#/c/')[1]}/maps/${Object.keys(await dbRead(`campaigns/${link.split('#/c/')[1]}/rooms`))[0]}/walls/v_4_7`, null);
  await expect.poll(() => walls(link)).toEqual(before);
  // a pull that comes back is a click
  await go(302, 625);
  await dm.mouse.down();
  await go(302, 725);
  await go(302, 625);
  await dm.mouse.up();
  await expect.poll(() => walls(link)).toContain('v_6_12');
  await clickMap(dm, 302, 625);
  await expect.poll(() => walls(link)).not.toContain('v_6_12');

  // Ctrl-pull erases along the line
  await dm.keyboard.down('Control');
  await go(202, 225);
  await dm.mouse.down();
  await go(203, 300);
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

test('windows: yellow walls that stop a token, but not light', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Panes'), cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const room = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const stored = () => dbRead(`campaigns/${cid}/maps/${room}/walls`);
  await dbPut(`campaigns/${cid}/rooms/${room}/atmosphere`, { light: 'dark', lightAt: 70, torches: true, torchFt: 40 });

  // Thorn stands at 425, 325: a wall on its right, pulled down from its first side
  await dm.locator('#rail [data-tool="wall"]').click();
  await dragMap(dm, { x: 500, y: 225 }, { x: 500, y: 450 });
  await expect.poll(async () => Object.keys(await stored() || {}).length).toBe(5);
  // How far to the right the player's torch shines, from its clip path.
  const right = () => player.locator('[data-torch^=char]').evaluate(el => {
    const xs = el.style.clipPath.match(/[\d.]+px [\d.]+px/g)?.map(p => p.split(' ').map(parseFloat)) || [];
    const mid = el.offsetWidth / 2;
    return Math.round(Math.max(...xs.filter(([, y]) => Math.abs(y - mid) < 150).map(([x]) => x - mid)));
  });
  await expect.poll(right).toBe(75);

  // the middle of it turns into a window: the light gets out
  await dm.locator('[data-mode=window]').click();
  await clickMap(dm, 500, 325);
  await expect.poll(async () => (await stored()).v_10_6).toBe('window');
  await expect(dm.locator('#walls .windows')).toHaveAttribute('d', /^M[^M]+$/);
  await expect.poll(right).toBeGreaterThan(300);
  // dimmer than through a doorway: there is a shade over what came through, and none once it is a gap
  const shade = player.locator('[data-torch^=char] b');
  await expect(shade).toBeVisible();
  expect(await shade.evaluate(el => el.style.clipPath)).toContain('evenodd');
  expect(await player.locator('[data-torch^=char] s').evaluate(el => el.style.clipPath.split('M').length - 1)).toBe(4); // the frame's shadows: [+]
  await dbPut(`campaigns/${cid}/maps/${room}/walls/v_10_6`, null);
  await expect(shade).toBeHidden();
  await dbPut(`campaigns/${cid}/maps/${room}/walls/v_10_6`, 'window');
  await expect(shade).toBeVisible();

  // but Thorn doesn't, and its player sees no line
  await expect(player.locator('#walls .windows')).not.toHaveAttribute('d', /M/);
  await dragMap(player, { x: 425, y: 325 }, { x: 675, y: 325 });
  await player.waitForTimeout(500);
  const x = Object.values(await dbRead(`campaigns/${cid}/characters`))[0].positions[room].x;
  expect(x).toBeLessThan(500);

  // everything off and back again: still a window; then Wall makes it a wall, and a click in Window takes one down
  await dm.locator('[data-mode=wall]').click();
  await dm.locator('#wallsClear').click();
  await expect.poll(stored).toBeNull();
  await dm.keyboard.press('Control+z');
  await expect.poll(async () => (await stored())?.v_10_6).toBe('window');
  await clickMap(dm, 500, 325);
  await expect.poll(async () => (await stored()).v_10_6).toBe(true);
  await dm.locator('[data-mode=window]').click();
  await clickMap(dm, 500, 275);
  await expect.poll(async () => (await stored()).v_10_5).toBe('window');
  await clickMap(dm, 500, 275);
  await expect.poll(async () => Object.keys(await stored()).sort()).toEqual(['v_10_4', 'v_10_6', 'v_10_7', 'v_10_8']);
  expect(errors).toEqual([]);
});
