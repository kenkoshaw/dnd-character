import { test, expect } from '@playwright/test';
import { signUp, createCharacter, createCampaign, joinCampaign, mapPoint, MAP, dbRead } from './helpers.js';

test('measure: a ruler in feet, shared live, gone on release', async ({ browser }) => {
  const dmCtx = await browser.newContext(), plCtx = await browser.newContext();
  const dm = await dmCtx.newPage(), player = await plCtx.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));
  await signUp(dm, 'Dana DM');
  const link = await createCampaign(dm, 'Measure');
  const cid = link.split('#/c/')[1];
  await signUp(player, 'Pat Player');
  await createCharacter(player, 'Thorn');
  await joinCampaign(player, link, 'Thorn');

  await player.locator('#rail [data-tool="measure"]').click();
  await expect(player.locator('#viewport')).toHaveClass(/measuring/);
  // from square (2,2) to square (8,5): 6 across, 3 down → 30 ft
  const a = await mapPoint(player, 110, 130), b = await mapPoint(player, 430, 260);
  await player.mouse.move(a.x, a.y);
  await player.mouse.down();
  await player.mouse.move(b.x, b.y, { steps: 8 });
  await player.waitForTimeout(250);
  for (const page of [player, dm]) {
    await expect(page.locator('#overlay text')).toHaveText('30 ft');
    await expect(page.locator('#overlay line')).toHaveAttribute('stroke', '#6ab0ff');
    // both ends on cell centres
    const line = page.locator('#overlay line');
    const ends = await line.evaluate(l => ['x1', 'y1', 'x2', 'y2'].map(k => Number(l.getAttribute(k))));
    ends.forEach((v, i) => expect(Math.abs(v - [125, 125, 425, 275][i])).toBeLessThan(2));
  }
  await player.mouse.up();
  for (const page of [player, dm]) await expect(page.locator('#overlay line')).toHaveCount(0);
  expect(await dbRead(`campaigns/${cid}/drags`)).toBeNull();

  // measuring over my own token does not move it
  const before = await dbRead(`campaigns/${cid}/characters`);
  const t = await mapPoint(player, 8.5 * MAP.cell, 6.5 * MAP.cell), u = await mapPoint(player, 11.5 * MAP.cell, 6.5 * MAP.cell);
  await player.mouse.move(t.x, t.y); await player.mouse.down();
  await player.mouse.move(u.x, u.y, { steps: 5 });
  await expect(player.locator('#overlay text')).toHaveText('15 ft');
  await player.mouse.up();
  await player.waitForTimeout(200);
  expect(await dbRead(`campaigns/${cid}/characters`)).toEqual(before);

  // off again: a drag pans and draws nothing; the token drag ruler is still green
  await player.locator('#rail [data-tool="measure"]').click();
  await expect(player.locator('#viewport')).not.toHaveClass(/measuring/);
  await player.mouse.move(t.x, t.y); await player.mouse.down();
  await player.mouse.move(u.x, u.y, { steps: 5 });
  await expect(player.locator('#overlay line')).toHaveAttribute('stroke', '#52c46a');
  await player.mouse.up();
  expect(errors).toEqual([]);
});
