// Dragging a token: only the Dungeon Master watches it happen, with its
// distance line. Everyone else sees the token drift to its new place once it
// is let go.
import { test, expect } from '@playwright/test';
import { RECORDING_FILES } from '../../js/fx/recordings.js';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, MAP, dbRead, dbPut, dbDelete } from './helpers.js';

const centre = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Where a token is drawn, in map pixels (with the drift it is on).
const at = (page, token) => page.locator(token).evaluate((el, w) => {
  const t = el.getBoundingClientRect(), m = document.querySelector('#mapImg').getBoundingClientRect(), k = w / m.width;
  return [(t.left + t.width / 2 - m.left) * k, (t.top + t.height / 2 - m.top) * k];
}, MAP.w);
const expectAt = (page, token, p) => expect.poll(async () => {
  const [x, y] = await at(page, token);
  return Math.hypot(x - p.x, y - p.y);
}).toBeLessThan(2);

// Records where a token is drawn on every frame, until the returned function reads it.
async function watch(page, token) {
  await page.evaluate(([sel, w]) => {
    window.seen = [];
    const run = window.watching = {};
    const look = () => {
      if (window.watching !== run) return;
      const el = document.querySelector(sel);
      if (el) {
        const t = el.getBoundingClientRect(), m = document.querySelector('#mapImg').getBoundingClientRect(), k = w / m.width;
        window.seen.push([(t.left + t.width / 2 - m.left) * k, (t.top + t.height / 2 - m.top) * k]);
      }
      requestAnimationFrame(look);
    };
    look();
  }, [token, MAP.w]);
  return () => page.evaluate(() => { window.watching = null; return window.seen; });
}
// Every place seen lies on the line from a to b, and some of them between the two.
function expectStraight(seen, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  for (const [x, y] of seen) expect(Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / len).toBeLessThan(2);
  const way = seen.map(([x, y]) => ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len);
  expect(way.filter(d => d > 5 && d < len - 5).length).toBeGreaterThan(2);
}

// The recorded sounds a page plays from now on, as their lengths in ms; the returned function hands them over.
async function listen(page) {
  await page.keyboard.press('Shift'); // sounds load at the first key or click
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.includes('/sounds/')).length)).toBe(RECORDING_FILES.length);
  await page.waitForTimeout(500); // decoding
  await page.evaluate(() => {
    window.heardMs = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { window.heardMs.push(Math.round(this.buffer.duration * 1000)); return start.apply(this, args); };
  });
  return () => page.evaluate(() => window.heardMs.splice(0));
}

async function pull(page, ...points) {
  const [from, ...rest] = points;
  const p = await mapPoint(page, from.x, from.y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(300); // as people do; see battle.spec.js
  for (const to of rest) { const q = await mapPoint(page, to.x, to.y); await page.mouse.move(q.x, q.y, { steps: 12 }); }
}

test('drags: the DM sees them live, the other players only the finished move', async ({ browser }) => {
  const pages = [], errors = [];
  for (let i = 0; i < 3; i++) {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => performance.setResourceTimingBufferSize(1000)); // listen() counts loads; the browser stops noting them at 250
    pages.push(page);
  }
  const [dm, player, other] = pages;
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Drags');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await signUp(other, 'Olly Other');
  await createCharacter(other, 'Moss');
  await joinCampaign(other, link, 'Moss', 2);
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const otherId = Object.keys(await dbRead(`campaigns/${cid}/characters`)).find(id => id !== charId);
  await dbPut(`campaigns/${cid}/characters/${otherId}/positions/${mapId}`, centre(4, 2)); // off the shared start square
  const thorn = `[data-char-id="${charId}"]`, line = page => page.locator('#overlay line');
  const saved = () => dbRead(`campaigns/${cid}/characters/${charId}/positions/${mapId}`);
  const a = centre(8, 6), corner = centre(8, 10), b = centre(14, 10);

  // ---- a player drags round a corner ----
  await expectAt(other, thorn, a);
  const heard = [];
  for (const page of pages) heard.push(await listen(page));
  const steps = async () => Promise.all(heard.map(h => h()));
  let seen = await watch(other, thorn);
  await pull(player, a, corner, b);
  await expect(line(player)).toHaveCount(1);
  await expect(line(dm)).toHaveCount(1);
  await expect(dm.locator('#overlay text')).toHaveText(await player.locator('#overlay text').textContent());
  await expectAt(dm, thorn, b); // in the player's hand, for the DM
  await expect(line(other)).toHaveCount(0);
  await expectAt(other, thorn, a);
  const kept = await saved(); // nothing is saved yet
  expect(Math.hypot(kept.x - a.x, kept.y - a.y)).toBeLessThan(1);
  expect(await steps()).toEqual([[], [], []]); // no footsteps while it is dragged
  await player.mouse.up();
  await expectAt(other, thorn, b);
  await expectAt(dm, thorn, b);
  for (const lengths of await steps()) { expect(lengths).toHaveLength(1); expect(Math.abs(lengths[0] - 865)).toBeLessThan(10); }
  await expect(line(dm)).toHaveCount(0);
  expectStraight(await seen(), a, b); // not round the corner
  expect(await dbRead(`campaigns/${cid}/drags`)).toBeNull();

  // ---- a drag that is broken off changes nothing ----
  await pull(player, b, centre(10, 10));
  await expectAt(dm, thorn, centre(10, 10));
  await player.locator(thorn).evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
  for (const page of pages) await expectAt(page, thorn, b);
  await expect(line(dm)).toHaveCount(0);
  await player.mouse.up();
  expect((await saved()).x).toBeCloseTo(b.x, 0);
  expect(await steps()).toEqual([[], [], []]);

  // ---- undo drifts back too ----
  seen = await watch(other, thorn);
  await player.keyboard.press('Control+z');
  await expectAt(other, thorn, a);
  expectStraight(await seen(), b, a);
  expect((await steps()).map(s => s.length)).toEqual([1, 1, 1]);

  // ---- the DM drags an NPC, then into the fog ----
  await dbPut(`campaigns/${cid}/monsterLibrary`, { gob: { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7 } });
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters`, { g1: { libRef: 'gob', size: 1, ...centre(12, 3), hp: { cur: 7, max: 7 }, hpVisible: false } });
  const gob = '[data-monster-id="g1"]';
  for (const page of pages) await expectAt(page, gob, centre(12, 3));
  seen = await watch(player, gob);
  await pull(dm, centre(12, 3), centre(12, 8), centre(17, 8));
  await expect(line(dm)).toHaveCount(1);
  await dm.waitForTimeout(300);
  for (const page of [player, other]) {
    await expect(line(page)).toHaveCount(0);
    await expectAt(page, gob, centre(12, 3));
  }
  await dm.mouse.up();
  for (const page of pages) await expectAt(page, gob, centre(17, 8));
  expectStraight(await seen(), centre(12, 3), centre(17, 8));
  expect(await steps()).toEqual([[], [], []]); // NPCs move silently

  await dbDelete(`campaigns/${cid}/maps/${mapId}/fog/20_8`);
  seen = await watch(player, gob);
  await pull(dm, centre(17, 8), centre(20, 8));
  await dm.mouse.up();
  await expect(player.locator(gob)).toHaveCount(0);
  await expectAt(dm, gob, centre(20, 8));
  expectStraight(await seen(), centre(17, 8), centre(20, 8));

  // ---- revealed again: it is simply there ----
  await dbPut(`campaigns/${cid}/maps/${mapId}/fog/20_8`, true);
  await expectAt(player, gob, centre(20, 8));
  expect(errors).toEqual([]);
  for (const page of pages) await page.context().close();
});

test('drags: fog stops a player, and Move here still reaches the far side', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Fog drags');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const thorn = `[data-char-id="${charId}"]`;
  const a = centre(8, 6), far = centre(14, 6);

  // a hidden strip from the top of the map to the bottom, one square wide
  const fog = await dbRead(`campaigns/${cid}/maps/${mapId}/fog`);
  for (const key of Object.keys(fog)) if (key.startsWith('11_')) delete fog[key];
  await dbPut(`campaigns/${cid}/maps/${mapId}/fog`, fog);
  await expectAt(player, thorn, a);
  await player.waitForTimeout(500); // the new fog has arrived

  // one jump of the mouse, straight to the other side
  const from = await mapPoint(player, a.x, a.y), to = await mapPoint(player, far.x, far.y);
  await player.mouse.move(from.x, from.y);
  await player.mouse.down();
  await player.waitForTimeout(300);
  await player.mouse.move(to.x, to.y);
  await player.mouse.up();
  const edge = { x: 11 * MAP.cell - 0.5, y: a.y };
  await expectAt(player, thorn, edge);
  await expectAt(dm, thorn, edge);

  await player.mouse.click(to.x, to.y, { button: 'right' });
  await player.locator('.ctx-menu [data-id]').click();
  await expectAt(player, thorn, far);
  await expectAt(dm, thorn, far);

  // the DM's own drags of an NPC cross it as before
  await dbPut(`campaigns/${cid}/monsterLibrary`, { gob: { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7 } });
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters`, { g1: { libRef: 'gob', size: 1, ...centre(9, 3), hp: { cur: 7, max: 7 }, hpVisible: false } });
  await expectAt(dm, '[data-monster-id="g1"]', centre(9, 3));
  await pull(dm, centre(9, 3), centre(14, 3));
  await dm.mouse.up();
  await expectAt(player, '[data-monster-id="g1"]', centre(14, 3));

  // the edge of the map stops both as fog does, and they slide along it
  await pull(player, far, { x: MAP.w + 60, y: centre(0, 4).y });
  await player.mouse.up();
  for (const page of [dm, player]) await expectAt(page, thorn, { x: MAP.w - 0.5, y: centre(0, 4).y });
  await pull(dm, centre(14, 3), { x: centre(16, 0).x, y: -60 });
  await dm.mouse.up();
  for (const page of [dm, player]) await expectAt(page, '[data-monster-id="g1"]', { x: centre(16, 0).x, y: 0.5 });
  expect(errors).toEqual([]);
  for (const page of [dm, player]) await page.context().close();
});
