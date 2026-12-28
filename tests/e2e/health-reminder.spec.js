import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, agree, dbRead, dbPut } from './helpers.js';

test('after a battle a player is shown the health to set on D&D Beyond', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Health reminder');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const [charId] = Object.keys(await dbRead(`campaigns/${cid}/characters`));
  const sheet = (cur, syncedAt = 1) => dbPut(`characters/${charId}/ddb`, { id: '1234', name: 'Thorn', syncedAt, hp: { cur, max: 38, temp: 0 } });
  await sheet(30);

  const card = player.locator('#healthReminder'), number = card.locator('.health-to-set');
  const fight = async health => {
    await dm.locator('#battleBtn').click();
    await dm.getByLabel('Initiative for Thorn').fill('12');
    await dm.getByRole('button', { name: 'Begin battle' }).click();
    await expect(player.locator('#battle li.current')).toHaveText('Thorn12');
    if (health !== null) await dbPut(`characters/${charId}/ddb/hp/cur`, health);
    await expect(card).toBeHidden();
  };
  const end = async () => {
    await dm.locator('#battleBtn').click();
    await agree(dm);
    await expect(player.locator('#battle')).toBeHidden();
  };

  // unhurt: nothing to do
  await fight(null);
  await end();
  await expect(card).toBeHidden();

  // hurt: the number, also after a reload, and nothing for the DM
  await fight(23);
  await end();
  await expect(number).toHaveText('23 of 38');
  await expect(card.getByRole('link', { name: 'Open the sheet' })).toHaveAttribute('href', 'https://www.dndbeyond.com/characters/1234');
  await expect(dm.locator('#healthReminder')).toHaveCount(0);
  await player.reload();
  await expect(number).toHaveText('23 of 38');

  // Resync with the old number on the sheet: it stands; with the right one: gone
  await sheet(30, 2);
  await expect(card).toContainText('Resync brought back 30');
  await expect(number).toHaveText('23 of 38');
  await sheet(23, 3);
  await expect(card).toBeHidden();

  // away as the battle ended: told on coming back; Done puts it away for good
  await fight(9);
  await player.goto('about:blank');
  await dm.locator('#battleBtn').click();
  await agree(dm);
  await player.goto(link);
  await expect(number).toHaveText('9 of 38');
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card).toBeHidden();
  await player.reload();
  await expect(player.locator('#characters .token')).toHaveCount(1);
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});
