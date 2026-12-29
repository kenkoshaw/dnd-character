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
  // Roomy, for a busy machine with several browsers at once: a test of 15 s can take a minute there, and opening the app 5 s.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true, // one emulator database, but every test makes its own accounts and campaigns
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `python3 "${fileURLToPath(new URL('serve.py', import.meta.url))}" ${port} "${site}"`,
    url: `http://localhost:${port}/index.html`,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'ignore', // python logs every request there
  },
});
