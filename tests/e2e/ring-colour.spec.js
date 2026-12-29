import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, dbPut, mapPoint } from './helpers.js';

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

  // the health bar on the board has it, in both windows, and so has the line aimed with
  const bar = page => page.locator('.board .hpbar > div').first();
  await player.keyboard.press('c');
  await expect(bar(player)).toHaveCSS('background-color', 'rgb(255, 136, 0)');
  await player.keyboard.press('c');
  const c = await player.locator('#characters .token').evaluate(el => ({ x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2, r: el.offsetWidth / 2 }));
  const p = await mapPoint(player, c.x + 100, c.y);
  await player.mouse.move(p.x, p.y);
  await player.keyboard.down('q');
  const line = player.locator('#aim line').first();
  await expect(line).toHaveAttribute('stroke', SAVED);
  expect(Math.abs(Number(await line.getAttribute('x1')) - c.x - c.r)).toBeLessThanOrEqual(1); // from the ring, not the middle
  await player.keyboard.press('Escape');
  await player.keyboard.up('q');
  await dm.locator('#characters .token').click();
  await expect(bar(dm)).toHaveCSS('background-color', 'rgb(255, 136, 0)');
  expect(errors).toEqual([]);
});
