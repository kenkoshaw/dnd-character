// Serves the site from the repo root (or SITE_DIR, to test another checkout)
// and opens it with ?emu, so the app talks to the Firebase emulators that
// `npm test` starts. Never the live database.
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const site = process.env.SITE_DIR || fileURLToPath(new URL('../..', import.meta.url));
const port = Number(process.env.SITE_PORT) || 8090;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.js',
  timeout: 60_000,
  expect: { timeout: 10_000 }, // opening the app takes over 5 s when several browsers share a busy machine
  fullyParallel: true, // one emulator database, but every test makes its own accounts and campaigns
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `python3 -m http.server ${port} --directory "${site}"`,
    url: `http://localhost:${port}/index.html`,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'ignore', // python logs every request there
  },
});
