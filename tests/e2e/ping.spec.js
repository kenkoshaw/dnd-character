import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, dbRead, dbPut } from './helpers.js';

const pingAt = async (page, x, y) => {
  const p = await mapPoint(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('p');
};
// A pin shows for 1.5 seconds only, so everything about it is read in one go: the
// pins on the page → [{ name, colour, x, y }], as soon as `ready` says yes to them.
const pinsOnce = async (page, ready) => {
  const look = ready => {
    const pins = [...document.querySelectorAll('.ping')].map(el => {
      const r = el.getBoundingClientRect();
      return { name: el.querySelector('span').textContent, colour: el.style.getPropertyValue('--ping-color'), x: r.left, y: r.top };
    });
    return new Function('pins', `return ${ready}`)(pins) && pins;
  };
  return (await page.waitForFunction(look, ready, { timeout: 3000 })).jsonValue();
};
// Pings, and again if a window stood still for so long that it missed the pin.
const until = tries => expect(tries).toPass({ intervals: [600], timeout: 30_000 }); // (and the pause between two pings)
const expectAt = (pin, want) => {
  expect(Math.abs(pin.x - want.x)).toBeLessThan(1.5);
  expect(Math.abs(pin.y - want.y)).toBeLessThan(1.5);
};

test('ping: P at the mouse, seen by others, one per player, short', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Ping');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`characters/${charId}/ringColor`, '#3366ff');
  await player.waitForTimeout(300);

  // there is no ping button, a held press is not a ping, and neither is P over a panel
  await expect(player.getByRole('button', { name: /ping/i })).toHaveCount(0);
  const a = await mapPoint(player, 300, 300);
  await player.mouse.move(a.x, a.y); await player.mouse.down(); await player.waitForTimeout(650); await player.mouse.up();
  await player.locator('#topbar').hover();
  await player.keyboard.press('p');
  await player.waitForTimeout(200);
  await expect(player.locator('.ping')).toHaveCount(0);

  // the player presses P: both windows show Thorn's blue pin on that spot
  const spots = await Promise.all([player, dm].map(page => mapPoint(page, 700, 300)));
  await until(async () => {
    const [seen] = await Promise.all([Promise.all([player, dm].map(page => pinsOnce(page, 'pins.length'))), pingAt(player, 700, 300)]);
    seen.forEach((pins, i) => {
      expect(pins).toMatchObject([{ name: 'Thorn', colour: '#3366ff' }]);
      expectAt(pins[0], spots[i]);
    });
  });

  // a second ping from the same player replaces the first
  await player.waitForTimeout(550); // the pause between two pings
  const next = await mapPoint(dm, 400, 500);
  await until(async () => {
    const [pins] = await Promise.all([pinsOnce(dm, `pins.some(p => Math.abs(p.x - ${next.x}) < 1.5)`), pingAt(player, 400, 500)]);
    expect(pins).toHaveLength(1);
    expectAt(pins[0], next);
  });

  // the DM pings too: the player sees two pins, the DM's in yellow
  await player.waitForTimeout(550);
  await until(async () => {
    const [pins] = await Promise.all([pinsOnce(player, 'pins.length === 2'), pingAt(player, 400, 500), pingAt(dm, 900, 200)]);
    expect(pins.map(p => [p.name, p.colour]).sort()).toEqual([['DM', '#ffd23c'], ['Thorn', '#3366ff']]);
  });

  // short: all gone 1.5 seconds later, and nothing left in the database
  await player.waitForTimeout(1800);
  await expect(player.locator('.ping')).toHaveCount(0);
  await expect(dm.locator('.ping')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/fx`)).toBeNull();
  expect(errors).toEqual([]);
});
