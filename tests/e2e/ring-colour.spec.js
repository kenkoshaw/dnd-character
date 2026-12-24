import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, dbPut } from './helpers.js';

const OLD = '#52c46a', PICKED = '#3366ff', SAVED = '#ff8800';

test('ring colour: the player sees it while picking, the others once it is saved', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Ring colour');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`characters/${charId}/ddb`, { id: '1', name: 'Thorn', walk: 30, hp: { max: 20, cur: 15 } });

  const ring = page => page.locator('#characters .hp-ring circle').last();
  const shows = (page, colour) => expect(ring(page)).toHaveAttribute('stroke', colour);
  const picker = player.locator('#cpRing');
  const edit = async () => {
    await player.keyboard.press('c');
    await player.getByRole('button', { name: 'Edit my character' }).click();
  };
  const stored = () => dbRead(`characters/${charId}/ringColor`);
  for (const page of [dm, player]) await shows(page, OLD);

  // picking changes the player's own token at once, and nothing for the DM
  await edit();
  await picker.fill(PICKED);
  await shows(player, PICKED);
  await player.waitForTimeout(500); // time for a write to arrive, if there were one
  await shows(dm, OLD);
  expect(await stored()).toBeNull();

  // it survives a redraw of the tokens and of the panel itself
  await dbPut(`characters/${charId}/ddb/hp/cur`, 10);
  await expect(ring(dm)).toHaveAttribute('stroke-dasharray', /^144\.51 /);
  await expect(ring(player)).toHaveAttribute('stroke-dasharray', /^144\.51 /);
  await shows(player, PICKED);
  await player.locator('[data-override=walk]').fill('40');
  await player.locator('[data-override=walk]').press('Tab');
  await expect(player.getByText('Walk (ft) (manual)')).toBeVisible();
  await expect(picker).toHaveValue(PICKED);
  await shows(player, PICKED);
  await shows(dm, OLD);

  // closing without saving puts the old colour back
  await player.getByRole('button', { name: 'Close' }).click();
  await shows(player, OLD);
  expect(await stored()).toBeNull();

  // Save shares it
  await edit();
  await expect(picker).toHaveValue(OLD);
  await picker.fill(SAVED);
  await shows(player, SAVED);
  await shows(dm, OLD);
  await player.locator('#cpSave').click();
  await expect(player.locator('.popover')).toHaveCount(0);
  for (const page of [dm, player]) await shows(page, SAVED);
  expect(await stored()).toBe(SAVED);
  expect(errors).toEqual([]);
});
