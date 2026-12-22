import { test, expect } from '@playwright/test';
import { signUp, createCharacter, createCampaign, joinCampaign, mapPoint, MAP, dbRead, dbPut, dbDelete } from './helpers.js';

const centre = (col, row) => ({ x: (col + 0.5) * MAP.cell, y: (row + 0.5) * MAP.cell });
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function drag(page, from, to, steps = 24) {
  const a = await mapPoint(page, from.x, from.y), b = await mapPoint(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

test('battle: initiative, turn order, movement budget, undo, dash, confirm, end turn', async ({ browser }) => {
  const dmCtx = await browser.newContext(), plCtx = await browser.newContext();
  const dm = await dmCtx.newPage(), player = await plCtx.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));
  dm.on('dialog', d => d.accept());
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Battle');
  const cid = link.split('#/c/')[1];
  await dm.locator('#rail button[data-tool=fog].active').click(); // the wizard leaves the fog tool on
  await expect(dm.locator('#rail button[data-tool].active')).toHaveCount(0);
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const charId = Object.keys(await dbRead(`campaigns/${cid}/characters`))[0];
  const cellOfChar = async () => {
    const p = await dbRead(`campaigns/${cid}/characters/${charId}/positions/${mapId}`);
    return [Math.floor(p.x / MAP.cell), Math.floor(p.y / MAP.cell)];
  };
  expect(await cellOfChar()).toEqual([8, 6]);
  // two goblins the player can see, one ogre under fog
  await dbPut(`campaigns/${cid}/monsterLibrary`, {
    gob: { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7 }, ogre: { label: 'Ogre', imageB64: DOT, defaultMaxHp: 59 },
  });
  const mon = (libRef, col, row) => ({ libRef, size: 1, ...centre(col, row), hp: { cur: 7, max: 7 }, hpVisible: false });
  await dbPut(`campaigns/${cid}/maps/${mapId}/monsters`, { g1: mon('gob', 12, 3), g2: mon('gob', 13, 3), o1: mon('ogre', 20, 12) });
  await dbDelete(`campaigns/${cid}/maps/${mapId}/fog/20_12`);
  await expect(dm.locator('.token.monster')).toHaveCount(3);
  await expect(player.locator('.token.monster')).toHaveCount(2);
  for (const page of [dm, player]) await expect(page.locator('#battle')).toBeHidden();

  // ---- the DM starts a battle: everyone rolls initiative ----
  await dm.locator('#rail button[title^="Battle"]').click();
  for (const page of [dm, player]) await expect(page.locator('#battle h3')).toHaveText(/roll initiative/);
  await expect(dm.locator('#battle li span')).toHaveText(['Thorn', 'Goblin', 'Ogre']);
  await expect(dm.locator('#battle li input')).toHaveCount(3);
  await expect(dm.locator('#battle [data-a=begin]')).toBeDisabled();
  await expect(player.locator('#battle li span')).toHaveText(['Thorn']);   // players are not shown the monsters here
  await expect(player.locator('#battle li input')).toHaveCount(1);
  await expect(player.locator('#battle button')).toHaveCount(0);
  // locked while initiative is rolled
  await drag(player, centre(8, 6), centre(9, 6));
  await expect(player.locator('.toast').last()).toHaveText(/A battle is starting/);
  expect(await cellOfChar()).toEqual([8, 6]);

  await player.locator('#battle li input').fill('15');
  await expect(dm.locator('#battle li[data-key^="c:"] input')).toHaveValue('15');
  await dm.locator('#battle li[data-key="m:gob"] input').fill('12');
  await expect(dm.locator('#battle [data-a=begin]')).toBeDisabled();       // the ogre has no roll yet
  await dm.locator('#battle li[data-key="m:ogre"] input').fill('3');
  await expect(dm.locator('#battle [data-a=begin]')).toBeEnabled();
  expect((await dbRead(`campaigns/${cid}/battle`)).init).toEqual({ chars: { [charId]: 15 }, monsters: { gob: 12, ogre: 3 } });
  await dm.locator('#battle [data-a=begin]').click();

  // ---- turns: Thorn first ----
  await expect(dm.locator('#battle h3')).toHaveText('⚔ Battle · Round 1');
  await expect(dm.locator('#battle ol li')).toHaveText(['Thorn15', 'Goblin12', 'Ogre3']);
  await expect(player.locator('#battle ol li')).toHaveText(['Thorn15', 'Goblin12', 'Hidden enemy3']);
  for (const page of [dm, player]) {
    await expect(page.locator('#battle li.current')).toHaveText('Thorn15');
    await expect(page.locator(`.token[data-char-id="${charId}"]`)).toHaveClass(/turn/);
    await expect(page.locator('#battle .battle-move')).toHaveText('Moved 0 of 30 ft');
  }
  await expect(player.locator('.toast', { hasText: 'Your turn!' })).toBeVisible();
  await expect(player.locator('#battle button')).toHaveText(['Dash', 'Confirm move', 'End turn']);
  await expect(dm.locator('#battle button')).toHaveText(['Next turn', 'End battle']);

  // 10 ft, then a 30 ft pull that stops when the 30 ft are used up
  await drag(player, centre(8, 6), centre(10, 6));
  for (const page of [dm, player]) await expect(page.locator('#battle .battle-move')).toHaveText('Moved 10 of 30 ft');
  expect(await cellOfChar()).toEqual([10, 6]);
  await drag(player, centre(10, 6), centre(16, 6));
  await expect(player.locator('#battle .battle-move')).toHaveText('Moved 30 of 30 ft');
  expect(await cellOfChar()).toEqual([14, 6]);
  // nothing left
  await drag(player, centre(14, 6), centre(15, 6));
  await expect(player.locator('.toast').last()).toHaveText('You have no movement left this turn.');
  expect(await cellOfChar()).toEqual([14, 6]);

  // Ctrl+Z takes the last move back and returns its 20 ft
  await player.keyboard.press('Control+z');
  await expect(player.locator('#battle .battle-move')).toHaveText('Moved 10 of 30 ft');
  expect(await cellOfChar()).toEqual([10, 6]);

  // Move here further than the movement left is refused
  const far = await mapPoint(player, centre(15, 6).x, centre(15, 6).y);
  await player.mouse.click(far.x, far.y, { button: 'right' });
  await expect(player.locator('.ctx-menu .disabled small')).toHaveText('That is 25 ft away and you have 20 ft of movement left.');
  await player.waitForTimeout(150); // the menu starts listening for an outside press a tick after it opens
  await player.mouse.click(far.x, far.y - 120);
  await expect(player.locator('.ctx-menu')).toHaveCount(0);

  // Dash doubles the total, once
  await player.locator('#battle [data-a=dash]').click();
  for (const page of [dm, player]) await expect(page.locator('#battle .battle-move')).toHaveText('Moved 10 of 60 ft');
  await expect(player.locator('#battle [data-a=dash]')).toBeDisabled();

  // Move here within reach costs its distance
  const near = await mapPoint(player, centre(13, 6).x, centre(13, 6).y);
  await player.mouse.click(near.x, near.y, { button: 'right' });
  await player.locator('.ctx-menu [data-id]').click();
  await expect(player.locator('#battle .battle-move')).toHaveText('Moved 25 of 60 ft');
  expect(await cellOfChar()).toEqual([13, 6]);

  // Confirm move: no more moving, no more undo
  await player.locator('#battle [data-a=confirm]').click();
  await expect(player.locator('#battle .battle-move')).toHaveText('Moved 25 of 60 ft · confirmed');
  await drag(player, centre(13, 6), centre(14, 6));
  await expect(player.locator('.toast').last()).toHaveText(/You confirmed your move/);
  await player.keyboard.press('Control+z');
  await player.waitForTimeout(300);
  expect(await cellOfChar()).toEqual([13, 6]);
  expect((await dbRead(`campaigns/${cid}/battle/turn`)).used).toBe(25);

  // End turn: the goblins (one turn for the kind)
  await player.locator('#battle [data-a=endturn]').click();
  for (const page of [dm, player]) {
    await expect(page.locator('#battle li.current')).toHaveText('Goblin12');
    await expect(page.locator('.token.monster.turn')).toHaveCount(2);
    await expect(page.locator(`.token[data-char-id="${charId}"]`)).not.toHaveClass(/turn/);
  }
  await expect(player.locator('#battle .help')).toHaveText('Waiting for Goblin.');
  await expect(player.locator('#battle button')).toHaveCount(0);
  await drag(player, centre(13, 6), centre(14, 6));
  await expect(player.locator('.toast').last()).toHaveText("It isn't your turn.");
  expect(await cellOfChar()).toEqual([13, 6]);
  // the DM is never limited: a goblin goes 9 squares, and Thorn can be moved off-turn
  await drag(dm, centre(12, 3), centre(3, 3));
  await expect.poll(async () => Math.floor((await dbRead(`campaigns/${cid}/maps/${mapId}/monsters/g1`)).x / MAP.cell)).toBe(3);
  await drag(dm, centre(13, 6), centre(13, 8));
  await expect.poll(cellOfChar).toEqual([13, 8]);

  // Next turn twice: the hidden ogre, then round 2 and Thorn again with a fresh 30 ft
  await dm.locator('#battle [data-a=endturn]').click();
  await expect(player.locator('#battle li.current')).toHaveText('Hidden enemy3');
  await expect(player.locator('#battle .help')).toHaveText('Waiting for Hidden enemy.');
  await dm.locator('#battle [data-a=endturn]').click();
  for (const page of [dm, player]) {
    await expect(page.locator('#battle h3')).toHaveText('⚔ Battle · Round 2');
    await expect(page.locator('#battle .battle-move')).toHaveText('Moved 0 of 30 ft');
  }
  // last turn's moves can no longer be undone
  await player.keyboard.press('Control+z');
  await expect(player.locator('.toast').last()).toHaveText('Nothing to undo.');
  expect(await cellOfChar()).toEqual([13, 8]);

  // a monster kind with no tokens left is skipped
  await dbDelete(`campaigns/${cid}/maps/${mapId}/monsters/g1`);
  await dbDelete(`campaigns/${cid}/maps/${mapId}/monsters/g2`);
  await expect(dm.locator('.token.monster')).toHaveCount(1);
  await player.locator('#battle [data-a=endturn]').click();
  await expect(dm.locator('#battle li.current')).toHaveText('Ogre3');

  // End battle: the panel goes and everyone moves freely
  await dm.locator('#battle [data-a=end]').click();
  for (const page of [dm, player]) await expect(page.locator('#battle')).toBeHidden();
  expect(await dbRead(`campaigns/${cid}/battle`)).toBeNull();
  await drag(player, centre(13, 8), centre(21, 8));
  await expect.poll(cellOfChar).toEqual([21, 8]);
  expect(errors).toEqual([]);
});
