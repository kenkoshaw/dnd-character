import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, mapPoint, dbRead, dbPut } from './helpers.js';

// Stored values are written by other people's browsers, so they must reach the
// page as text. Each value below would run a script if it were read as HTML,
// and the script leaves its name in window.__ran.
const script = name => `window.__ran=(window.__ran||'')+'${name} '`;
const asAttribute = name => `x" onerror="${script(name)}`;
const asElement = name => `"><img src=x onerror="${script(name)}">`;
const ran = page => page.evaluate(() => window.__ran || '');

test('stored values never run as HTML', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Escaping');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];

  // what a Dungeon Master's browser may write: a monster's picture and HP
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', defaultMaxHp: 7, imageB64: asAttribute('monster-picture') });
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/g1`,
    { libRef: 'gob', size: 1, x: 625, y: 175, hpVisible: true, hp: { cur: asElement('monster-hp'), max: 7 } });
  // what a character's owner (or its DM) may write: walk speed and picture
  await dbPut(`characters/${charId}/speed`, asElement('walk-speed'));
  await dbPut(`characters/${charId}/imageB64`, asElement('character-picture'));

  for (const page of [dm, player]) {
    await expect(page.locator('.token.monster')).toHaveCount(1);
    const p = await mapPoint(page, 625, 175);
    await page.mouse.move(p.x, p.y);
    await expect(page.locator('.tooltip')).toContainText('onerror'); // shown, as text
    await page.mouse.click(p.x, p.y); // its board shows them too
    await expect(page.locator('.board')).toContainText('onerror');
  }
  // the player's own character panel shows the walk speed
  await player.getByRole('button', { name: 'My character' }).click();
  await expect(player.locator('.board')).toContainText('onerror');
  await player.getByRole('button', { name: 'Edit my character' }).click();
  await expect(player.locator('#cpSpeed')).toBeVisible();
  await dm.waitForTimeout(300); // a broken image fires its error handler a moment after it is added
  expect(await ran(dm)).toBe('');
  expect(await ran(player)).toBe('');

  // the role picker lists your own characters with their picture and speed
  await player.getByRole('button', { name: 'Switch character' }).click();
  await expect(player.locator('.role-row', { hasText: 'Thorn' })).toContainText('onerror');
  await player.waitForTimeout(300);
  expect(await ran(player)).toBe('');
  expect(errors).toEqual([]);
});
