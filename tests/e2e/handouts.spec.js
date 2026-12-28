import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, agree, testMapPng, dbRead } from './helpers.js';

const picture = { name: 'villain.png', mimeType: 'image/png', buffer: testMapPng() };

async function table(browser) {
  const two = await openTwo(browser);
  await signUp(two.dm, 'Dana DM');
  const link = await createCampaign(two.dm, 'Handouts');
  await signUp(two.player, 'Pat Player');
  await createCharacter(two.player, 'Thorn');
  await joinCampaign(two.player, link, 'Thorn');
  return { ...two, link, cid: link.split('#/c/')[1] };
}

async function write(dm, { kind, title, text = '', file = null }) {
  await dm.locator('#hoNew').click();
  await dm.locator('#hoKind').selectOption(kind);
  await dm.locator('#hoTitle').fill(title);
  await dm.locator('#hoText').fill(text);
  if (file) {
    await dm.locator('#hoFile').setInputFiles(file);
    await expect(dm.locator('#hoPic')).toBeVisible();
  }
}

test('a letter goes up on the player\'s screen and the DM puts it away', async ({ browser }) => {
  const { dm, player, errors, link, cid } = await table(browser);
  await expect(player.getByRole('button', { name: 'Handouts' })).toHaveCount(0); // the DM's only
  await dm.keyboard.press('h');
  const nasty = '<img src=x onerror="window.__ran=1">';
  await write(dm, { kind: 'letter', title: `From ${nasty}`, text: `Dear friends,\n\nCome at once. ${nasty}` });

  // the DM looks at it first; nobody else sees that
  await dm.locator('#hoLook').click();
  await expect(dm.locator('.handout.letter')).toContainText('Come at once.');
  await dm.keyboard.press('Escape');
  await expect(dm.locator('.handout')).toHaveCount(0);
  await expect(player.locator('.handout')).toHaveCount(0);

  await dm.locator('#hoSave').click();
  await expect(dm.locator('.mon-row')).toHaveCount(1);
  await expect(player.locator('.handout')).toHaveCount(0); // saved, not shown

  await dm.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(player.locator('.handout.letter')).toContainText('Come at once.');
  await expect(player.locator('.handout.letter h2')).toContainText('onerror'); // as text
  await expect(dm.locator('.handout')).toHaveCount(0); // the DM's map stays in view
  await expect(dm.locator('#handoutBar')).toContainText('On every player');

  // a player may close it, also through a reload, and open it again
  await player.keyboard.press('Escape');
  await expect(player.locator('.handout')).toHaveCount(0);
  await player.reload();
  await expect(player.locator('#handoutBar')).toBeVisible();
  await expect(player.locator('.handout')).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Put away' })).toHaveCount(0);
  await player.locator('#handoutBar button').click();
  await expect(player.locator('.handout.letter')).toBeVisible();

  await dm.locator('#handoutBar').getByRole('button', { name: 'Put away' }).click();
  await expect(player.locator('.handout')).toHaveCount(0);
  await expect(player.locator('#handoutBar')).toBeHidden();
  await expect(dm.locator('#handoutBar')).toBeHidden();

  // shown again, it opens again; a player who joins late sees it too
  await dm.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(player.locator('.handout.letter')).toBeVisible();
  await player.goto('about:blank');
  await player.goto(link);
  await expect(player.locator('.handout.letter')).toBeVisible();

  // deleting it takes it off the screens and leaves nothing behind
  await dm.locator('.mon-open').click();
  await dm.locator('#hoDelete').click();
  await agree(dm);
  await expect(player.locator('.handout')).toHaveCount(0);
  const left = await dbRead(`campaigns/${cid}`);
  expect([left.handouts, left.handoutImages, left.shownHandout]).toEqual([undefined, undefined, undefined]);
  for (const page of [dm, player]) expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('a portrait shows its picture, and a title card plays for everyone and goes', async ({ browser }) => {
  const { dm, player, errors, cid } = await table(browser);
  await dm.getByRole('button', { name: 'Handouts' }).click();
  await write(dm, { kind: 'picture', title: 'The Baron' });
  await dm.locator('#hoShow').click();
  await expect(dm.locator('.toast', { hasText: 'It needs a picture.' })).toBeVisible();
  await dm.locator('#hoFile').setInputFiles(picture);
  await expect(dm.locator('#hoPic')).toBeVisible();
  await dm.locator('#hoShow').click();
  await expect.poll(() => player.locator('.handout.picture img').evaluate(i => i.naturalWidth)).toBe(1200);

  // a new name keeps the picture
  await dm.locator('.mon-open').click();
  await dm.locator('#hoTitle').fill('Baron Vane');
  await dm.locator('#hoSave').click();
  await expect(dm.locator('.mon-open')).toContainText('Baron Vane');
  const id = Object.keys(await dbRead(`campaigns/${cid}/handouts`))[0];
  expect(await dbRead(`campaigns/${cid}/handoutImages/${id}`)).toMatch(/^data:image\/jpeg/);

  // the next one takes its place
  await write(dm, { kind: 'title', title: 'The Sunless Keep', text: 'Chapter two' });
  await dm.locator('#hoShow').click();
  for (const page of [dm, player]) await expect(page.locator('.handout.title')).toContainText('The Sunless Keep');
  await expect(player.locator('.handout.picture')).toHaveCount(0);
  for (const page of [dm, player]) await expect(page.locator('.handout')).toHaveCount(0, { timeout: 12_000 });
  await expect(player.locator('#handoutBar')).toBeHidden();
  await expect(dm.getByRole('button', { name: 'Put away' })).toHaveCount(0);
  await player.reload(); // too late for the title card
  await expect(player.locator('#rail')).toBeVisible();
  await player.waitForTimeout(1000);
  await expect(player.locator('.handout')).toHaveCount(0);
  expect(errors).toEqual([]);
});
