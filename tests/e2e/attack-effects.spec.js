import { test, expect } from '@playwright/test';
import { openTwo, signUp, createCharacter, createCampaign, joinCampaign, clickMap, mapPoint, MAP, dbRead, dbPut } from './helpers.js';

const centre = (col, row) => [(col + 0.5) * MAP.cell, (row + 0.5) * MAP.cell];
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Thorn at 8,6, whose Unarmed Strike reaches 60 ft; an ally, Bryn, at 10,6;
// goblins at 12,6 and 13,6; a wall on the left edge of 5,6.
async function table(browser, name) {
  const { dm, player, errors } = await openTwo(browser);
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, name);
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');
  const mapId = Object.keys(await dbRead(`campaigns/${cid}/rooms`))[0];
  const [charId, thorn] = Object.entries(await dbRead(`campaigns/${cid}/characters`))[0];
  const at = (col, row) => { const [x, y] = centre(col, row); return { x, y }; };
  const ally = `ally-${charId}`;
  await dbPut(`characters/${ally}`, { ...await dbRead(`characters/${charId}`), name: 'Bryn', owner: 'someone-else' });
  await dbPut(`campaigns/${cid}/characters/${ally}`, { ...thorn, owner: 'someone-else', positions: { [mapId]: at(10, 6) } });
  await dbPut(`campaigns/${cid}/monsterLibrary/gob`, { label: 'Goblin', imageB64: DOT, defaultMaxHp: 7, attacks: { k1: { name: 'Shout', range: 60, effect: 'gust-1' } } });
  for (const [id, col] of [['g1', 12], ['g2', 13]])
    await dbPut(`campaigns/${cid}/maps/${mapId}/monsters/${id}`, { libRef: 'gob', size: 1, ...at(col, 6), hp: { cur: 7, max: 7 }, hpVisible: false });
  await dbPut(`campaigns/${cid}/maps/${mapId}/walls`, { v_5_6: true });
  await dbPut(`characters/${charId}/attackEdits/u-1`, { range: 60, long: null });
  for (const page of [dm, player]) {
    await expect(page.locator('.token.monster')).toHaveCount(2);
    await expect(page.locator('#characters .token')).toHaveCount(2);
  }
  const events = async () => Object.values(await dbRead(`campaigns/${cid}/fx`) || {});
  const point = async (page, col, row) => { const p = await mapPoint(page, ...centre(col, row)); await page.mouse.move(p.x, p.y); };
  const token = (page, id) => page.locator(`[data-monster-id="${id}"], [data-char-id="${id}"]`);
  return { dm, player, errors, cid, mapId, charId, ally, events, point, token };
}

const strike = page => page.locator('.board .skill', { hasText: 'Unarmed Strike' });

test('aiming lights up who is hit: past an ally, on an ally, and everyone in an area', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, ally, events, point, token } = await table(browser, 'Who is hit');
  const lit = player.locator('#aim g circle');
  await player.keyboard.press('c');

  await dbPut(`characters/${charId}/attackFx/u-1`, 'arrow-1');
  await strike(player).click();
  await point(player, 12, 6); // over Bryn's head
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveAttribute('cx', String(centre(12, 6)[0]));
  await point(player, 10, 6); // at Bryn
  await expect(lit).toHaveAttribute('cx', String(centre(10, 6)[0]));
  await point(player, 8, 3);
  await expect(lit).toHaveCount(0);
  await clickMap(player, ...centre(10, 6));
  await expect(token(dm, ally)).toHaveClass(/\bhit\b/);
  expect((await events())[0]).toMatchObject({ targetKind: 'char', targetId: ally });
  await expect.poll(events, { timeout: 15_000 }).toEqual([]);

  // The area is the attack's: the same effect, now with a 10 ft radius.
  await strike(player).click();
  await player.getByRole('button', { name: 'Edit', exact: true }).click();
  const pop = player.locator('.skill-pop');
  await expect(pop.locator('[name=size]')).toBeHidden();
  await pop.getByRole('button', { name: 'Ranged', exact: true }).click(); // where its effect is
  await expect(pop.locator('[name=size]')).toBeDisabled();
  await pop.locator('[name=area]').selectOption('circle');
  await pop.locator('[name=size]').fill('10');
  await pop.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await dbRead(`characters/${charId}/attackEdits/u-1`)).area).toEqual({ shape: 'circle', size: 10 });
  await strike(player).click();
  await expect(pop).toContainText('10 ft radius');
  await point(player, 12, 6); // both goblins and Bryn, who doesn't stop it
  await expect(lit).toHaveCount(3);
  await expect(player.locator('#aim text')).toContainText('hits 3');
  await point(player, 13, 6); // Bryn is out of it
  await expect(lit).toHaveCount(2);
  await clickMap(player, ...centre(13, 6));
  await Promise.all(['g1', 'g2'].flatMap(id => [dm, player].map(page => expect(token(page, id)).toHaveClass(/\bhit\b/))));
  await expect(token(dm, ally)).not.toHaveClass(/\bhit\b/);
  expect((await events())[0].caught.map(t => t.id).sort()).toEqual(['g1', 'g2']);

  // an NPC may hit its own side as well
  await clickMap(dm, ...centre(12, 6));
  await dm.locator('.board .skill', { hasText: 'Shout' }).click();
  await point(dm, 13, 6);
  await expect(dm.locator('#aim g circle')).toHaveAttribute('cx', String(centre(13, 6)[0]));
  await dm.keyboard.press('Escape');

  // a cone that pushes: everyone in it, the furthest first
  await dbPut(`campaigns/${cid}/monsterLibrary/gob/attacks/k1`, { name: 'Shout', range: 20, effect: 'gust-1', push: 5, area: { shape: 'cone', size: 20 } });
  const xOf = async id => (await dbRead(`campaigns/${cid}/characters/${id}/positions/${mapId}`)).x;
  await expect(dm.locator('.board')).toContainText('Shout');
  await dm.locator('.board .skill', { hasText: 'Shout' }).click();
  await point(dm, 7, 6);
  await expect(dm.locator('#aim g circle')).toHaveCount(2);
  await clickMap(dm, ...centre(7, 6));
  await expect.poll(() => xOf(charId)).toBeCloseTo(centre(7, 6)[0], 0);
  await expect.poll(() => xOf(ally)).toBeCloseTo(centre(9, 6)[0], 0);
  expect(errors).toEqual([]);
});

test('a wall takes the hit, and a chosen colour is what everyone sees', async ({ browser }) => {
  const { dm, player, errors, charId, events } = await table(browser, 'Walls and colours');
  await player.keyboard.press('c');
  await strike(player).click();
  await player.getByRole('button', { name: 'Edit', exact: true }).click();
  const pop = player.locator('.skill-pop');
  const colour = pop.locator('[data-s=colour]'), code = pop.locator('.picker-hex');
  // a picture for each group; only the opened one shows its effects
  await expect(pop.getByRole('radio')).toHaveCount(0);
  await expect(pop.locator('.skill-groups [aria-current=true]')).toHaveText('Melee'); // where its effect is
  await pop.getByRole('button', { name: 'Melee', exact: true }).click();
  await expect(pop.getByRole('radio', { name: 'Straight Jab' })).toBeChecked();
  await expect(pop.getByRole('radio', { name: 'Fireball' })).toHaveCount(0);
  await expect(pop.getByRole('button', { name: 'Magic', exact: true })).toBeHidden();
  await pop.getByRole('button', { name: 'All groups' }).click();
  await pop.getByRole('button', { name: 'Magic', exact: true }).click();
  await expect(pop.getByRole('radio', { name: 'Straight Jab' })).toBeHidden();
  for (const sel of ['[data-s=colour]', '[name=range]']) await expect(pop.locator(sel)).toBeHidden(); // none chosen here yet
  await pop.getByRole('radio', { name: 'Fireball' }).check({ force: true });
  await expect(pop.locator('[name=range]')).toBeVisible();
  await expect(pop.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  await expect(colour).toBeDisabled(); // an original keeps its colours
  await pop.getByRole('radio', { name: 'Flaming Comet' }).check({ force: true });
  await colour.click();
  await expect(code).toHaveValue('#ff702e');
  await expect(pop.getByRole('button', { name: 'Save', exact: true })).toBeHidden(); // Done first
  await expect(pop.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
  await code.fill('#20ff60');
  await code.press('Enter'); // as Done
  await expect(code).toHaveCount(0);
  const picture = await pop.locator('.skill-head img').getAttribute('src');
  await pop.getByRole('button', { name: 'Save' }).click();
  await expect(strike(player).locator('img')).toHaveAttribute('src', picture);
  expect(await dbRead(`characters/${charId}/attackColor`)).toEqual({ 'u-1': '#20ff60' });

  // what the DM's window paints: count strongly green pixels while it plays
  await dm.evaluate(() => {
    window.greenest = 0;
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(canvas => {
      const look = () => {
        if (!canvas.isConnected || !canvas.width) return;
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i + 1] > 200 && data[i] < 90) n++;
        window.greenest = Math.max(window.greenest, n);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }))).observe(document.querySelector('#fx'), { childList: true });
  });
  await strike(player).click();
  await clickMap(player, ...centre(3, 6)); // the wall is in between
  await expect.poll(async () => (await events())[0]).toMatchObject({ effect: 'fire-2', color: '#20ff60', lands: true });
  const [shot] = await events();
  expect(shot.targetId).toBeUndefined();
  expect(shot.to.x).toBeCloseTo(5 * MAP.cell + 2, 0); // on the near side of it
  await expect.poll(() => dm.evaluate(() => window.greenest)).toBeGreaterThan(50);
  for (const page of [dm, player]) await expect(page.locator('#fx canvas')).toHaveCount(0); // it cleans up
  await expect(dm.locator('.token.hit')).toHaveCount(0);

  // back to its own colour
  await strike(player).click();
  await player.getByRole('button', { name: 'Edit', exact: true }).click();
  await pop.getByRole('button', { name: 'Magic', exact: true }).click(); // its settings are with it
  await pop.getByRole('button', { name: "Use the effect's own" }).click();
  await pop.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => dbRead(`characters/${charId}/attackColor`)).toBeNull();
  expect(errors).toEqual([]);
});

test('the chosen effect plays on and follows the colour as it moves; a saved colour is there for another skill', async ({ browser }) => {
  const { player, errors, charId } = await table(browser, 'Colour picker');
  await dbPut(`characters/${charId}/attackFx/u-1`, 'slash-2');
  await player.keyboard.press('c');
  const pop = player.locator('.skill-pop'), code = pop.locator('.picker-hex');
  const edit = async name => {
    await player.locator('.board .skill', { hasText: name }).click();
    await player.getByRole('button', { name: 'Edit', exact: true }).click();
  };
  await edit('Unarmed Strike');
  await pop.getByRole('button', { name: 'Melee', exact: true }).click();
  await player.mouse.move(5, 5);
  const tile = pop.locator('.skill-effects label:has(:checked)');
  await expect(tile.locator('.fx-stage')).toHaveCount(1); // no pointer on it
  await pop.locator('[data-s=colour]').click();
  const view = pop.locator('.picker-view');
  await expect(view.locator('svg')).toHaveCount(1);

  // drag through the square: the drawing changes colour and goes on, it doesn't start again
  const moved = await view.evaluate(async el => {
    const square = document.querySelector('.picker-square'), r = square.getBoundingClientRect();
    square.setPointerCapture = () => {};
    square.hasPointerCapture = () => true;
    const at = () => Math.max(0, ...el.getAnimations({ subtree: true }).map(a => Number(a.currentTime)));
    const frame = () => new Promise(requestAnimationFrame);
    while (!(at() > 60 && at() < 200)) await frame();
    const out = [];
    for (const x of [0.3, 0.6, 0.9]) {
      const before = at();
      square.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * x, clientY: r.top + 20 }));
      await frame(); await frame();
      out.push({ on: at() >= before, shown: el.innerHTML.includes(document.querySelector('.picker-hex').value) });
    }
    return out;
  });
  expect(moved).toEqual(Array(3).fill({ on: true, shown: true }));

  await code.fill('3060ff');
  await pop.getByRole('button', { name: 'Save this colour' }).click();
  await expect(pop.getByRole('button', { name: '#3060ff' })).toHaveAttribute('aria-pressed', 'true');
  await pop.getByRole('button', { name: 'Done' }).click();
  await pop.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => dbRead(`characters/${charId}/attackColor`)).toEqual({ 'u-1': '#3060ff' });

  await edit('Shove'); // another skill
  await pop.getByRole('button', { name: 'Melee', exact: true }).click();
  await pop.locator('[data-s=colour]').click();
  await pop.getByRole('button', { name: '#3060ff' }).click();
  await expect(code).toHaveValue('#3060ff');
  await pop.getByRole('button', { name: 'Remove from saved' }).click();
  await expect(pop.getByRole('button', { name: '#3060ff' })).toHaveCount(0);
  await player.keyboard.press('Escape'); // the picker first, then the window
  await expect(code).toHaveCount(0);
  await expect(pop).toBeVisible();
  await player.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(player.locator('.fx-stage')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a buff goes to an ally or yourself, past the enemy, and nobody shakes; a debuff hits like any attack', async ({ browser }) => {
  const { dm, player, errors, cid, mapId, charId, ally, events, point, token } = await table(browser, 'Buffs');
  const lit = player.locator('#aim g circle');
  await dbPut(`campaigns/${cid}/characters/${ally}/positions/${mapId}/x`, centre(15, 6)[0]); // behind both goblins
  await player.keyboard.press('c');
  await strike(player).click();
  await player.getByRole('button', { name: 'Edit', exact: true }).click();
  const pop = player.locator('.skill-pop');
  await pop.getByRole('button', { name: 'Buff', exact: true }).click();
  await pop.getByRole('radio', { name: 'Rising Crosses' }).check({ force: true });
  await pop.getByRole('button', { name: 'Save' }).click();
  // every shake there is, in either window
  for (const page of [dm, player]) await page.evaluate(() => {
    window.shakes = 0;
    new MutationObserver(list => { window.shakes += list.filter(m => m.target.classList.contains('hit')).length; })
      .observe(document.querySelector('#viewport'), { subtree: true, attributes: true, attributeFilter: ['class'] });
  });

  for (const [col, id] of [[15, ally], [8, charId]]) {
    await strike(player).click();
    await expect(pop).toContainText('an ally or yourself');
    await point(player, col, 6);
    await expect(lit).toHaveCount(1);
    await expect.poll(async () => Number(await lit.getAttribute('cx'))).toBeCloseTo(centre(col, 6)[0], 1);
    await clickMap(player, ...centre(col, 6));
    await expect.poll(async () => (await events()).at(-1)).toMatchObject({ effect: 'healing-2', targetId: id, help: true });
    await expect(dm.locator('#fx canvas')).toHaveCount(1);
    await expect.poll(events, { timeout: 15_000 }).toEqual([]);
  }
  for (const page of [dm, player]) expect(await page.evaluate(() => window.shakes)).toBe(0);

  await dbPut(`characters/${charId}/attackFx/u-1`, 'curse-3');
  await strike(player).click();
  await point(player, 15, 6);
  await expect(lit).toHaveAttribute('cx', String(centre(12, 6)[0])); // the first goblin is in the way
  await clickMap(player, ...centre(15, 6));
  await expect(token(dm, 'g1')).toHaveClass(/\bhit\b/);
  expect(errors).toEqual([]);
});
