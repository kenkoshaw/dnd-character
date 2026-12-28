// "New version, click to reload", against a server that lets the browser keep
// files for ten minutes, as GitHub Pages does.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signUp, createCampaign } from './helpers.js';

const site = process.env.SITE_DIR || fileURLToPath(new URL('../..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

// Release n is the site with n written into a stylesheet, a module of the first
// screen and one that only a campaign loads.
async function host() {
  const state = { release: 1, down: false };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
    try {
      if (state.down) throw new Error('down');
      let body = await readFile(join(site, path));
      if (path === '/css/app.css') body = `${body}\n:root { --release: ${state.release}; }`;
      if (path === '/js/ui/authScreen.js') body = `${body}\nwindow.firstScreen = ${state.release};`;
      if (path === '/js/campaign.js') body = `${body}\nwindow.board = ${state.release};`;
      res.writeHead(200, {
        'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'max-age=600',
        'Last-Modified': new Date(Date.UTC(2026, 0, state.release)).toUTCString(),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(state.down ? 503 : 404).end(); }
  });
  await new Promise(done => server.listen(0, 'localhost', done));
  return { state, url: `http://localhost:${server.address().port}`, close: () => server.close() };
}

const releases = page => page.evaluate(() => ({
  css: getComputedStyle(document.documentElement).getPropertyValue('--release').trim(), js: window.firstScreen, board: window.board,
}));
// Coming back to the window makes it look at once, not in two minutes.
const comeBack = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const go = page => page.locator('.update-go');

let web;
test.beforeEach(async () => { web = await host(); });
test.afterEach(() => web.close());

test('a new release shows the message, and a click brings every new file', async ({ page }) => {
  await page.goto(`${web.url}/?emu`);
  await expect(page.locator('#auEmail')).toBeVisible();
  await page.waitForTimeout(3500); // its first look: nothing new
  await expect(go(page)).toHaveCount(0);

  web.state.release = 2;
  await comeBack(page);
  await expect(go(page)).toHaveText('New version, click to reload');

  // ✕ puts it away for this release, not for the next.
  await page.getByRole('button', { name: 'Not now' }).click();
  await comeBack(page);
  await page.waitForTimeout(500);
  await expect(go(page)).toHaveCount(0);
  web.state.release = 3;
  await comeBack(page);
  await expect(go(page)).toBeVisible();

  // The site is out of reach: say so and stay.
  web.state.down = true;
  await go(page).click();
  await expect(go(page)).toHaveText('Could not reach the site, click to try again');
  web.state.down = false;

  await go(page).click();
  await expect.poll(() => releases(page).catch(() => null)).toMatchObject({ css: '3', js: 3 });
  await page.waitForTimeout(3500);
  await expect(go(page)).toHaveCount(0);
});

test('a window opened on old copies says so by itself', async ({ page }) => {
  await page.goto(`${web.url}/?emu`);
  await expect(page.locator('#auEmail')).toBeVisible();
  web.state.release = 2;
  await page.reload();
  expect(await releases(page)).toMatchObject({ css: '1', js: 1 }); // a plain reload is not enough
  await go(page).click();
  await expect.poll(() => releases(page).catch(() => null)).toMatchObject({ css: '2', js: 2 });
});

test('on the board: new campaign files too, and it asks before unsaved fog is lost', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: web.url });
  const page = await context.newPage();
  await signUp(page, 'Dana DM');
  await createCampaign(page, 'Update Test');
  web.state.release = 2;
  await comeBack(page);
  await expect(go(page)).toBeVisible();

  await page.locator('#rail').getByRole('button', { name: /fog/i }).click();
  await expect(page.locator('#rail[inert]')).toHaveCount(1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-fog.png` });
  await go(page).click();
  await expect(page.locator('.ask')).toContainText('not saved yet');
  await page.locator('.ask [data-ask=cancel]').click();
  expect((await releases(page)).board).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#rail[inert]')).toHaveCount(0);

  await go(page).click();
  await expect.poll(() => releases(page).catch(() => null)).toEqual({ css: '2', js: 2, board: 2 });
  await context.close();
});
