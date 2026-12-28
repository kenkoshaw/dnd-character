import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Thorn at square 8,6 with a goblin beside it at 9,6.
async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, {
    label: 'Goblin', imageB64: DOT, defaultMaxHp: 7, attacks: { k1: { name: 'Bite', range: 5, effect: 'claws' } },
  });
  const [x, y] = centre(9, 6);
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/g1`, { libRef: 'gob', size: 1, x, y, hp: { cur: 7, max: 7 }, hpVisible: false });
  for (const page of [dm, player]) await expect(page.locator('.token.monster')).toHaveCount(1);
  const on = page => ({
    skill: text => page.locator('.board .skill', { hasText: text }),
    pop: page.locator('.skill-pop'),
    aim: page.locator('#aim'),
    button: text => page.locator('.skill-pop').getByRole('button', { name: text }),
    answer: text => page.locator('.modal').getByRole('button', { name: text }),
  });
  return { dm, player, errors, cid, charId, on };
}

test('a skill card: hover tells, a click aims with the window open, firing closes it', async ({ browser }) => {
  const { player, errors, on } = await table(browser, 'Skill cards');
  const { skill, pop, aim, button } = on(player);
  await player.keyboard.press('c');
  await expect(skill('Unarmed Strike').locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml/); // drawn by the browser

  await skill('Unarmed Strike').hover();
  await expect(pop.locator('dd')).toHaveText(['5 ft', '–']);
  await expect(pop.getByRole('button')).toHaveCount(0);
  await skill('Shove').hover();
  await expect(pop.locator('h4')).toHaveText('Shove');
  await player.mouse.move(300, 400);
  await expect(pop).toHaveCount(0);

  // it stays while aiming, away from the card too, and goes with the shot
  await skill('Unarmed Strike').click();
  await player.mouse.move(300, 400);
  await expect(aim).toHaveCount(1);
  await expect(button('Edit')).toBeVisible();
  await expect(button('Delete')).toBeVisible();
  await clickMap(player, ...centre(9, 6));
  await expect(pop).toHaveCount(0);
  await expect(aim).toHaveCount(0);

  // what is behind the window can be aimed at: it fades and lets the shot through
  await skill('Unarmed Strike').click();
  const box = await pop.boundingBox();
  await player.mouse.move(box.x + 30, box.y + 30);
  await expect(pop).toHaveClass(/faded/);
  await button('Edit').hover();
  await expect(pop).not.toHaveClass(/faded/);
  await player.mouse.click(box.x + 30, box.y + 30);
  await expect(aim).toHaveCount(0);
  await expect(pop).toHaveCount(0);

  // on a phone it lies over the cards: a tap on it doesn't reach them
  await player.setViewportSize({ width: 390, height: 780 });
  await skill('Unarmed Strike').click();
  await pop.locator('h4').click();
  await expect(pop.locator('h4')).toHaveText('Unarmed Strike');
  await player.setViewportSize({ width: 1280, height: 720 });
  await player.keyboard.press('Escape');

  // Esc ends the aim and closes it; so does the same card again; another card takes over
  await skill('Unarmed Strike').click();
  await player.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(player.locator('.board')).toBeVisible();
  await skill('Unarmed Strike').click();
  await skill('Shove').click();
  await expect(pop.locator('h4')).toHaveText('Shove');
  await expect(aim).toHaveCount(1);
  await skill('Shove').click();
  await expect(aim).toHaveCount(0);
  await expect(player.locator('.skill.on')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('editing a skill: effect, distance and roll; deleting asks first', async ({ browser }) => {
  const { player, errors, cid, charId, on } = await table(browser, 'Skill edits');
  const { skill, pop, aim, button, answer } = on(player);
  const strike = skill('Unarmed Strike');
  await player.keyboard.press('c');
  const before = await strike.locator('img').getAttribute('src');
  await dbPut(`characters/${charId}/attackEdits/u-1`, { sound: 'thunder' }); // from when a skill had its own sound
  await strike.click();
  await button('Edit').click();
  await expect(aim).toHaveCount(0); // a click on the map no longer fires
  await clickMap(player, ...centre(3, 3));
  await expect(pop).toBeVisible();
  await pop.getByRole('button', { name: 'Magic', exact: true }).click();
  await pop.getByRole('radio', { name: 'Fire Orb' }).check({ force: true });
  await expect(pop.locator('[name=sound]')).toHaveCount(0);
  await pop.locator('[name=range]').fill('2');
  await pop.locator('[name=dice]').fill('2d6 + <b>3');
  await button('Save').click();
  await expect(pop.locator('form')).toBeVisible(); // 2 ft is no distance
  await button('All groups').click();
  await expect(pop.locator('[name=range]')).toBeHidden();
  await button('Save').click(); // it shows what is wrong
  await expect(pop.locator('[name=range]')).toBeFocused();
  await pop.locator('[name=range]').fill('30');
  await pop.locator('[name=long]').fill('60');
  await button('Save').click();
  await expect(pop).toHaveCount(0);
  await expect(strike).toHaveAttribute('aria-label', 'Unarmed Strike · 2d6 + <b>3 · 30/60 ft');
  expect(await strike.locator('img').getAttribute('src')).not.toBe(before);
  expect(await dbRead(`characters/${charId}/attackEdits/u-1`)).toEqual({ range: 30, long: 60, dice: '2d6 + <b>3', sound: 'thunder' });

  // the sound is kept, but not used; everyone gets the new effect, and it reaches 30 ft now
  await strike.click();
  await clickMap(player, ...centre(9, 6));
  await expect.poll(async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {})[0])
    .toMatchObject({ effect: 'fire-1', targetId: 'g1' });
  expect(Object.values(await dbRead(`campaigns/${cid}/fx`))[0]).not.toHaveProperty('sound');

  // delete: cancelled, then agreed to, then brought back
  await strike.click();
  await button('Delete').click();
  await expect(player.locator('.modal')).toContainText('Are you sure you want to delete Unarmed Strike?');
  await answer('Cancel').click();
  await expect(strike).toBeVisible();
  await button('Delete').click();
  await answer('Delete').click();
  await expect(strike).toHaveCount(0);
  await expect(pop).toHaveCount(0);
  await player.getByRole('button', { name: 'Edit my character' }).click();
  await player.getByRole('button', { name: 'Bring back Unarmed Strike' }).click();
  await expect(player.getByRole('button', { name: 'Bring back Unarmed Strike' })).toHaveCount(0);
  await player.keyboard.press('c');
  await expect(strike).toHaveAttribute('aria-label', /30\/60 ft/);
  expect(errors).toEqual([]);
});

test('NPC skills: the DM edits and deletes them; others only look', async ({ browser }) => {
  const { dm, player, errors, cid, on } = await table(browser, 'NPC skills');
  const { skill, pop, aim, button, answer } = on(dm);
  await clickMap(dm, ...centre(9, 6));
  await skill('Bite').click();
  await button('Edit').click();
  await expect(pop).toContainText('Changes every Goblin.');
  await button('Melee').click();
  await pop.locator('[name=dice]').fill('1d6 + 2');
  await pop.locator('[name=range]').fill('10');
  await button('Save').click();
  await expect(skill('Bite')).toHaveAttribute('aria-label', 'Bite · 1d6 + 2 · 10 ft');
  expect(await dbRead(`campaigns/${cid}/monsterLibrary/gob/attacks/k1`)).toEqual({ name: 'Bite', range: 10, effect: 'claws-1', dice: '1d6 + 2' }); // saved with an effect that is gone: now with the one in its place
  await skill('Bite').click();
  await button('Delete').click();
  await answer('Delete').click();
  await expect(skill('Bite')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/monsterLibrary/gob/attacks`)).toBeNull();
  await skill('Shove').click(); // every NPC's: nothing to change but its key
  await expect(pop).toBeVisible();
  await expect(pop.getByRole('button')).toHaveText(['Change key']);
  await dm.keyboard.press('Escape');

  // someone else's character: what it does, but no aim, edit or delete
  await clickMap(dm, ...centre(8, 6));
  await skill('Unarmed Strike').click();
  await expect(pop.locator('dd').first()).toHaveText('5 ft');
  await expect(pop.getByRole('button')).toHaveCount(0);
  await expect(aim).toHaveCount(0);
  await clickMap(dm, ...centre(3, 3));
  await expect(pop).toHaveCount(0);
  // a player sees no skills of a monster
  await clickMap(player, ...centre(9, 6));
  await expect(player.locator('.board h3')).toHaveText('Goblin');
  await expect(player.locator('.skill')).toHaveCount(0);
  expect(errors).toEqual([]);
});
