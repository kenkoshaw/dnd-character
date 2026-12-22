import { test, expect } from '@playwright/test';
import { signUp, createCharacter, createCampaign, joinCampaign, dbRead, PASSWORD } from './helpers.js';

test('account: rename, then delete with everything in it', async ({ browser }) => {
  const dmCtx = await browser.newContext(), plCtx = await browser.newContext();
  const dm = await dmCtx.newPage(), player = await plCtx.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));
  await signUp(dm, 'Dana DM');
  await createCharacter(dm, 'Dana Own Hero');
  const link = await createCampaign(dm, 'Doomed Campaign');
  const cid = link.split('#/c/')[1];
  const dmUid = (await dbRead(`campaigns/${cid}/meta`)).owner;
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  // ---- rename ----
  await dm.goto('/?emu#/');
  await dm.locator('#lbAccount').click();
  await expect(dm.locator('.modal')).toContainText('your 1 character');
  await expect(dm.locator('.modal')).toContainText('the 1 campaign you run');
  await expect(dm.locator('#acName')).toHaveValue('Dana DM');
  await dm.locator('#acName').fill('   ');
  await dm.locator('#acSave').click();
  await expect(dm.locator('#acNameErr')).toHaveText('Enter a display name.');
  await dm.locator('#acName').fill('  Dana the Great ');
  await dm.locator('#acSave').click();
  await expect(dm.locator('.modal')).toHaveCount(0);
  await expect(dm.locator('#lbName')).toHaveText('Dana the Great');
  expect(await dbRead(`users/${dmUid}/name`)).toBe('Dana the Great');
  expect(await dbRead(`campaigns/${cid}/meta/ownerName`)).toBe('Dana the Great');
  await dm.reload();
  await expect(dm.locator('#lbName')).toHaveText('Dana the Great');

  // ---- delete: a wrong password deletes nothing ----
  dm.on('dialog', d => d.accept());
  await dm.locator('#lbAccount').click();
  await dm.locator('#acDelete').click();
  await expect(dm.locator('#acErr')).toHaveText('Enter your password to confirm.');
  await dm.locator('#acPw').fill('not-the-password');
  expect(await dm.locator('#acDelete').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(168, 58, 58)');
  await dm.locator('#acDelete').click();
  await expect(dm.locator('#acErr')).toHaveText('Wrong email or password.');
  expect((await dbRead(`campaigns/${cid}/meta`)).name).toBe('Doomed Campaign');
  expect(await dbRead(`users/${dmUid}/name`)).toBe('Dana the Great');

  // ---- delete: the right password removes everything and signs out ----
  await dm.locator('#acPw').fill(PASSWORD);
  await dm.locator('#acDelete').click();
  await expect(dm.locator('#auEmail')).toBeVisible(); // back on the sign-in screen
  await expect(dm.locator('.toast')).toContainText('deleted');
  expect(await dbRead(`users/${dmUid}`)).toBeNull();
  expect(await dbRead(`campaigns/${cid}`)).toBeNull();
  const chars = Object.values(await dbRead('characters') || {});
  expect(chars.map(c => c.name)).toEqual(['Thorn']); // only the player's character is left
  const accounts = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-dnd/accounts:query', { method: 'POST', headers: { ...admin, 'Content-Type': 'application/json' }, body: '{}' })).json();
  const names = (accounts.userInfo || []).map(u => u.displayName);
  expect(names).toContain('Pat Player');
  expect(names).not.toContain('Dana the Great');

  // the player's character is free again in their lobby
  await player.goto('/?emu#/');
  await expect(player.locator('#lbChars .lobby-item', { hasText: 'Thorn' })).toContainText('Free');
  expect(errors).toEqual([]);
});
