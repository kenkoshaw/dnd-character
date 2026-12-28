// Fog as players meet it: hidden map looks like no map, the view reaches only
// as far as the revealed squares, and changes arrive when the DM is finished.
import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, dragMap, agree, lightSettled, MAP, dbRead, dbPut } from './helpers.js';

const block = (c0, r0, c1, r1) => {
  const cells = {};
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells[`${c}_${r}`] = true;
  return cells;
};
const middle = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];

const BORDER = 124; // screen px left free round what a player or the DM may look at
// The part of the map picture inside the window and its border, in squares.
const inView = page => page.locator('#mapImg').evaluate((img, { cell, b }) => {
  const r = img.getBoundingClientRect(), k = img.naturalWidth / r.width / cell;
  return { left: (b - r.left) * k, top: (b - r.top) * k, right: (innerWidth - b - r.left) * k, bottom: (innerHeight - b - r.top) * k };
}, { cell: MAP.cell, b: BORDER });
const wheel = (page, dy) => page.locator('#viewport').evaluate((el, deltaY) => {
  for (let i = 0; i < 30; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY, ctrlKey: true, bubbles: true, cancelable: true, clientX: 640, clientY: 360 }));
}, dy);
const zoomOut = page => wheel(page, 100);

// Is every pixel of the window, apart from the given boxes, the page's background?
// slack: levels of 255 it may be off by, for a picture the browser has scaled.
async function onlyBackground(page, except = [], slack = 0) {
  await page.addStyleTag({ content: '#rail, #topbar, #tabs, #side, .toast, .hint { visibility: hidden !important; }' });
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ shot, except, slack }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (except.some(b => x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1)) continue;
      const i = (y * c.width + x) * 4;
      if ([0, 1, 2].some(n => Math.abs(d[i + n] - bg[n]) > slack)) return `pixel ${x},${y} is ${d.slice(i, i + 3)}`;
    }
    return true;
  }, { shot, except, slack });
}

test('fog: a player sees only the revealed part, as large as it grows, once the DM is finished', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Dark');
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn'); // on the start tile, 8_6
  const cid = link.split('#/c/')[1];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const fogPath = `campaigns/${cid}/maps/${mapId}/fog`;
  const seen = async () => Object.keys(await dbRead(fogPath) || {}).length;
  const world = player.locator('#world');

  // ---- one room revealed: that is all the player can zoom out to or pan to, with a border round it ----
  await dbPut(fogPath, block(4, 5, 11, 8));
  const room = async () => { const v = await inView(player); return [v.left + v.right, v.top + v.bottom].map(n => Math.round(n)); };
  await expect.poll(room).toEqual([16, 14]); // centred on squares 4–11 × 5–8
  await zoomOut(player);
  for (const key of ['ArrowLeft', 'ArrowUp']) for (let i = 0; i < 10; i++) await player.keyboard.press(key);
  let v = await inView(player);
  expect(v.top).toBeCloseTo(5, 1); // in this window the room's height is what fills it
  expect(v.bottom).toBeCloseTo(9, 1);
  expect(v.left + v.right).toBeCloseTo(16, 1); // the arrow keys moved nothing
  // zoomed in, panning stops at the border, which is as wide as before
  await wheel(player, -2);
  for (let i = 0; i < 20; i++) await player.keyboard.press('ArrowLeft');
  expect((await inView(player)).left).toBeCloseTo(4, 1);
  for (let i = 0; i < 40; i++) await player.keyboard.press('ArrowRight');
  expect((await inView(player)).right).toBeCloseTo(12, 1);
  // the DM still has the whole map, with the same border
  v = await inView(dm);
  expect(v.left).toBeLessThan(0.01);
  expect(v.bottom).toBeGreaterThan(15.9);

  // ---- a fog session: nothing reaches the player before Finished ----
  await zoomOut(player);
  const before = await seen();
  await dm.keyboard.press('f');
  for (const id of ['rail', 'topbar', 'tabs', 'side']) await expect(dm.locator(`#${id}`)).toHaveAttribute('inert', '');
  for (const key of ['w', 'm', 'b', 's', 'v']) await dm.keyboard.press(key); // no other tool, panel or battle
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'fog');
  await expect(dm.locator('.popover')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/battle`)).toBeNull();
  // a press on a dimmed button paints nothing behind it
  const wall = await dm.locator('#rail [data-tool=wall]').boundingBox();
  await dm.mouse.click(wall.x + wall.width / 2, wall.y + wall.height / 2);
  await expect(dm.locator('#rail button[data-tool].active')).toHaveAttribute('data-tool', 'fog');
  await dm.keyboard.press('Escape'); // nothing changed: no question
  await expect(dm.locator('#toolopts')).toHaveCount(0);
  await expect(dm.locator('#rail')).not.toHaveAttribute('inert', '');

  await dm.keyboard.press('f');
  await dm.keyboard.down('Control');
  const [x0, y0] = middle(12, 6), [x1] = middle(17, 6);
  await dragMap(dm, { x: x0, y: y0 }, { x: x1, y: y0 });
  await dragMap(dm, { x: x0, y: 725 }, { x: x1, y: 725 });
  await dm.keyboard.up('Control');
  await dm.keyboard.press('Control+z'); // the second stroke only
  await player.waitForTimeout(300);
  expect(await seen()).toBe(before);
  expect((await inView(player)).bottom).toBeCloseTo(9, 1);
  // Cancel asks, and going back keeps the painting
  await dm.keyboard.press('Escape');
  await dm.locator('.ask [data-ask=cancel]').click();
  await dm.getByRole('button', { name: 'Finished' }).click();
  await expect.poll(seen).toBe(before + 6);
  await expect(dm.locator('#rail')).not.toHaveAttribute('inert', '');
  // the player, who was looking at all of the room, now sees all of the larger area
  await expect.poll(async () => (await inView(player)).right).toBeCloseTo(18, 1);
  expect((await inView(player)).left).toBeCloseTo(4, 1);

  // a player zoomed in stays where they were, and can zoom out further
  await wheel(player, -2);
  const held = await inView(player);
  await dbPut(fogPath, block(4, 5, 19, 8));
  await player.waitForTimeout(300);
  expect((await inView(player)).left).toBeCloseTo(held.left, 1);
  await zoomOut(player);
  await expect.poll(async () => (await inView(player)).right).toBeCloseTo(20, 1); // it widens with the light

  // Cancel, agreed to: nothing was sent
  await dm.keyboard.press('f');
  await dm.locator('#fogHideAll').click();
  await dm.locator('#fogCancel').click();
  await agree(dm);
  expect(await seen()).toBe(16 * 4);

  // ---- rulers under fog are the DM's own business ----
  await dm.getByRole('button', { name: 'Ruler' }).click();
  const a = await mapPoint(dm, ...middle(2, 12)), b = await mapPoint(dm, ...middle(8, 12)), c = await mapPoint(dm, ...middle(9, 6));
  await dm.mouse.move(a.x, a.y);
  await dm.mouse.down();
  await dm.mouse.move(b.x, b.y, { steps: 5 });
  await expect.poll(async () => Object.keys(await dbRead(`campaigns/${cid}/drags`) || {}).length).toBe(1);
  await player.waitForTimeout(200);
  await expect(player.locator('#overlay line')).toHaveCount(0);
  await dm.mouse.up();
  await dm.mouse.move(c.x, c.y);
  await dm.mouse.down();
  await dm.mouse.move(c.x + 60, c.y, { steps: 5 });
  await expect(player.locator('#overlay line')).toHaveCount(1); // in the open they still show
  await dm.mouse.up();
  await dm.keyboard.press('v');

  // ---- hidden map, its edge and its grid lines leave no trace on the screen ----
  await dbPut(`campaigns/${cid}/maps/${mapId}/grid/visible`, true);
  await dbPut(fogPath, { ...block(0, 0, 1, 1), ...block(21, 13, 23, 15) }); // two far corners of the map
  await expect.poll(async () => (await inView(player)).left < 0).toBe(true);
  await lightSettled(player);
  // and off the map a player is told the same as on hidden map
  for (const p of [await mapPoint(player, ...middle(10, 8)), { x: 30, y: 500 }]) {
    await player.mouse.click(p.x, p.y, { button: 'right' });
    await expect(player.locator('.ctx-menu small')).toHaveText('That square is hidden');
    await player.waitForTimeout(150);
    await player.mouse.click(640, 700);
    await expect(player.locator('.ctx-menu')).toHaveCount(0);
  }
  const open = [];
  for (const [x, y, w, h] of [[0, 0, 100, 100], [1050, 650, 150, 150], [400, 300, 50, 50]]) { // the last is the player's token
    const p = await mapPoint(player, x, y), q = await mapPoint(player, x + w, y + h);
    open.push({ x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y });
  }
  expect(await onlyBackground(player, open)).toBe(true);
  // At any zoom: a large picture seen small is where its edge would show.
  await player.setViewportSize({ width: 700, height: 420 });
  await dbPut(fogPath, block(8, 5, 9, 6));
  await expect.poll(() => player.evaluate(async () => (await import('/js/campaign.js')).ctx.revealed.size)).toBe(4);
  await lightSettled(player);
  for (const zoom of [0.23, 0.261, 0.287, 0.313]) {
    await player.locator('#world').evaluate((el, z) => { el.style.transform = `translate(100.3px, 60.6px) scale(${z})`; }, zoom);
    const c = MAP.cell * zoom;
    expect(await onlyBackground(player, [{ x: 100.3 + 8 * c, y: 60.6 + 5 * c, w: 2 * c, h: 2 * c }], 1)).toBe(true);
  }
  await player.setViewportSize({ width: 1280, height: 720 });
  await dbPut(fogPath, { ...block(0, 0, 1, 1), ...block(21, 13, 23, 15) });

  // ---- nothing revealed: an empty window ----
  await expect.poll(() => dm.evaluate(async () => (await import('/js/campaign.js')).ctx.revealed.size)).toBe(13); // the fog tool starts from what this window knows
  await dm.keyboard.press('f');
  await dm.locator('#fogHideAll').click();
  await dm.getByRole('button', { name: 'Finished' }).click();
  await expect(world).toBeHidden();
  await zoomOut(player);
  expect(await onlyBackground(player)).toBe(true);
  // Ctrl+Z after Finished brings it back for everyone
  await dm.keyboard.press('Control+z');
  await expect(world).toHaveCSS('visibility', 'visible');
  await expect.poll(seen).toBe(4 + 9);
  expect(errors).toEqual([]);
});
