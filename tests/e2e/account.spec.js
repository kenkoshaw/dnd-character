import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, dbRead, charactersOf, signedUpNames, PASSWORD, agree } from './helpers.js';

test('the Account window opened before the saved name has loaded', async ({ page }) => {
  await signUp(page, 'Dana DM');
  const shown = typed => page.evaluate(async typed => {
    const { showAccountDialog } = await import('/js/ui/accountDialog.js');
    const box = document.createElement('div'), dialog = showAccountDialog(box, { name: 'dana@example.test', onDeleted() {} });
    if (typed) box.querySelector('#acName').value = typed;
    dialog.setName('Dana DM');
    return box.querySelector('#acName').value;
  }, typed);
  expect(await shown()).toBe('Dana DM');
  expect(await shown('Dana the')).toBe('Dana the'); // what is being typed stays
});

test('account: rename, then delete with everything in it', async ({ browser }) => {
  const { dm, player, errors } = await openTwo(browser);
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
  await dm.locator('#lbAccount').click();
  await dm.locator('#acDelete').click();
  await expect(dm.locator('#acErr')).toHaveText('Enter your password to confirm.');
  await dm.locator('#acPw').fill('not-the-password');
  expect(await dm.locator('#acDelete').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(168, 58, 58)');
  await dm.locator('#acDelete').click();
  await agree(dm);
  await expect(dm.locator('#acErr')).toHaveText('Wrong email or password.');
  expect((await dbRead(`campaigns/${cid}/meta`)).name).toBe('Doomed Campaign');
  expect(await dbRead(`users/${dmUid}/name`)).toBe('Dana the Great');

  // ---- delete: the right password removes everything and signs out ----
  await dm.locator('#acPw').fill(PASSWORD);
  await dm.locator('#acDelete').click();
  await agree(dm);
  await expect(dm.locator('#auEmail')).toBeVisible(); // back on the sign-in screen
  await expect(dm.locator('.toast')).toContainText('deleted');
  expect(await dbRead(`users/${dmUid}`)).toBeNull();
  expect(await dbRead(`campaigns/${cid}`)).toBeNull();
  const chars = Object.values(await dbRead('characters') || {});
  expect(chars.filter(c => c.owner === dmUid)).toEqual([]);
  expect((await charactersOf(player)).map(c => c.name)).toEqual(['Thorn']); // the player's character is left
  const names = await signedUpNames();
  expect(names).toContain('Pat Player');
  expect(names).not.toContain('Dana the Great');

  // the player's character is free again in their lobby
  await player.goto('/?emu#/');
  await expect(player.locator('#lbChars .lobby-item', { hasText: 'Thorn' })).toContainText('Free');
  expect(errors).toEqual([]);
});

test('account opened before the lobby has loaded: never a wrong count', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await signUp(page, 'Early Bird');
  await createCharacter(page, 'Wren');
  await createCampaign(page, 'Nest');
  // Opens the window the moment its button exists, and notes each text it shows.
  await page.addInitScript(() => {
    window.__said = [];
    new MutationObserver(() => {
      if (!document.querySelector('.danger-zone')) document.querySelector('#lbAccount')?.click();
      const text = document.querySelector('.danger-zone .help')?.textContent.replace(/\s+/g, ' ');
      if (text && text !== window.__said.at(-1)) window.__said.push(text);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/?emu&early#/');
  await expect(page.locator('.modal')).toContainText('your 1 character');
  await expect(page.locator('.modal')).toContainText('the 1 campaign you run');
  const said = await page.evaluate(() => window.__said);
  expect(said[0]).toContain('your characters and the campaigns you run');
  expect(said.join()).not.toMatch(/\b0 (characters|campaigns)/);
});
