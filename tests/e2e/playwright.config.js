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
  workers: 1, // one emulator database: tests must not overlap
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
