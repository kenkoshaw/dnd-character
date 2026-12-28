// Steps a person takes in the app, for the browser tests. Every account and
// campaign is made up and lives in the Firebase emulators only.
import { expect } from '@playwright/test';
import { deflateSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';

export const MAP = { w: 1200, h: 800, cell: 50 };
export const PASSWORD = 'emulator-only-1'; // made up; only the Auth emulator ever sees it

// A 1200×800 picture with a line every 50 px: a battle map with a known grid.
export function testMapPng() {
  const { w, h, cell } = MAP;
  const row = Buffer.alloc(1 + w * 3);
  const rows = [];
  for (let y = 0; y < h; y++) {
    row[0] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const line = x % cell === 0 || y % cell === 0;
      row.set(line ? [60, 50, 40] : [70, 90, 70], 1 + x * 3);
    }
    rows.push(Buffer.from(row));
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

// Where a point of the map picture (in picture pixels) is on the screen.
export async function mapPoint(page, x, y) {
  await page.waitForFunction(() => document.querySelector('#mapImg')?.naturalWidth > 0); // picture loaded
  return page.locator('#mapImg').evaluate((img, p) => {
    const r = img.getBoundingClientRect();
    const scale = r.width / img.naturalWidth;
    return { x: r.left + p.x * scale, y: r.top + p.y * scale };
  }, { x, y });
}

// Wait until no token is still drifting to its new place, as a person does
// before going for it.
export const settled = page => page.waitForFunction(() =>
  !document.getAnimations().some(a => a.id === 'drift' && a.playState === 'running'));

// Wait until no light is still spreading into newly revealed squares (spreadPlay.js).
// (Not waitForFunction: it takes an async function's promise for a yes.)
export const lightSettled = page => expect.poll(() =>
  page.evaluate(async () => Boolean((await import('/js/campaign.js')).ctx.spread?.now())), { timeout: 8000 }).toBe(false);

export async function clickMap(page, x, y) {
  await settled(page);
  const p = await mapPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
}

// Press at one map point, move to another in steps, release. hold = how long
// the mouse stays still after the press, in milliseconds.
export async function dragMap(page, from, to, steps = 8, hold = 0) {
  await settled(page);
  const a = await mapPoint(page, from.x, from.y);
  const b = await mapPoint(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

// Two separate browsers, one for the Dungeon Master and one for a player, and
// the page errors either of them raises.
export async function openTwo(browser) {
  const dmCtx = await browser.newContext(), plCtx = await browser.newContext();
  const dm = await dmCtx.newPage(), player = await plCtx.newPage();
  const errors = [];
  for (const page of [dm, player]) page.on('pageerror', e => errors.push(e.message));
  return { dm, player, errors };
}

// New account, ending in the lobby. tour: let the tutorial start by itself, as it does for a newcomer.
export async function signUp(page, name, { tour = false } = {}) {
  // (A blank page or a sandboxed frame has no storage, and says so with an error.)
  if (!tour) await page.addInitScript(() => { if (self.origin !== 'null') for (const kind of ['dm', 'char']) localStorage.setItem(`vtt_tour_${kind}`, 'done'); });
  const email = `${name.toLowerCase().replace(/\W+/g, '-')}-${randomUUID().slice(0, 13)}@example.test`;
  await page.goto('/?emu');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.locator('#auName').fill(name);
  await page.locator('#auEmail').fill(email);
  await page.locator('#auPw').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('.lobby')).toBeVisible();
}

// From the lobby: a character with a name only.
export async function createCharacter(page, name) {
  await page.locator('#lbNew').click();
  await page.locator('#ncSkip').click();
  await page.locator('#ncName').fill(name);
  await page.locator('#ncCreate').click();
  await expect(page.locator('#lbChars .lobby-item', { hasText: name })).toBeVisible();
}

// From the lobby: a campaign taken through the whole setup wizard (upload,
// crop, grid, start tile, fog step). Ends on the board as Dungeon Master and
// returns the invite link.
export async function createCampaign(page, name) {
  const startTile = { col: 8, row: 6 };
  await page.locator('#lbCampName').fill(name);
  await page.locator('#lbCampName').press('Enter');
  await page.locator('#suFile').setInputFiles({ name: 'test-map.png', mimeType: 'image/png', buffer: testMapPng() });
  await page.locator('#rcCreate').click();
  await expect(page.locator('.popover h3')).toHaveText('Calibrate grid');

  // Two grid corners ten squares apart each way.
  await clickMap(page, 600, 100);
  await clickMap(page, 1100, 600);
  await page.locator('#calOk').click();
  await page.locator('#calNx').fill('10');
  await page.locator('#calNy').fill('10');
  await page.locator('#calGo').click();
  expect(Number(await page.locator('#tCell').inputValue())).toBeCloseTo(MAP.cell, 0);
  await page.locator('#tNext').click();
  await clickMap(page, (startTile.col + 0.5) * MAP.cell, (startTile.row + 0.5) * MAP.cell);
  await page.locator('#calSave').click();

  await page.locator('#suDone').click();
  const link = await page.locator('.popover input[readonly]').inputValue();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.locator('.popover')).toHaveCount(0);
  return link;
}

// Agree to the app's own question dialog.
export async function agree(page) {
  await page.locator('.ask [data-ask=ok]').click();
  await expect(page.locator('.ask')).toHaveCount(0);
}

// Open an invite link and bring one of this account's free characters. With
// only one there is nothing to pick: the app goes straight to the board.
export async function joinCampaign(page, link, characterName, tokens = 1) {
  await page.goto(link);
  const row = page.locator('.role-row.free', { hasText: characterName });
  await expect(row.or(page.locator('#rail'))).toBeVisible();
  // It may go on to the board by itself while the row is being clicked.
  if (await row.isVisible()) await row.click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('#rail')).toBeVisible();
  await expect(page.locator('#characters .token')).toHaveCount(tokens);
}

// The emulated database, read and written as its admin (no rules apply): for
// checking what a test left behind and for seeding data no screen sets up fast.
const DB = 'http://127.0.0.1:9000';
const dbCall = (method, path, body) => fetch(`${DB}/${path}.json?ns=demo-dnd-default-rtdb`, {
  method, headers: { Authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body),
});
export const dbRead = async path => (await dbCall('GET', path)).json();
// One account's own characters (the tests share one database).
export const charactersOf = async page => {
  const uid = await page.evaluate(async () => (await import('/js/store.js')).uid());
  return Object.values(await dbRead('characters') || {}).filter(c => c.owner === uid);
};
export const dbPut = (path, value) => dbCall('PUT', path, value);
export const dbDelete = path => dbCall('DELETE', path);

// Display names of the accounts the Auth emulator holds right now.
export async function signedUpNames() {
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-dnd/accounts:query', {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: '{}',
  });
  return ((await res.json()).userInfo || []).map(u => u.displayName);
}
