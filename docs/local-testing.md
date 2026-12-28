# Testing locally (no live data)

The app can run against the Firebase emulators on this machine, so tests
never touch the live database.

1. Start the emulators from the repo root (needs Java and `firebase-tools`):

   ```bash
   firebase emulators:start --project demo-dnd
   ```

2. Serve the site on port 8080 (the D&D Beyond proxy also allows this port):

   ```bash
   python3 -m http.server 8080
   ```

3. Open `http://localhost:8080/?emu`. The `?emu` switch only works on
   localhost and points the app at the emulators (database on 9000, Auth on
   9099). Create made-up accounts there (any email, any 6+ character
   password); password reset links are printed in the emulator's terminal.
   Emulator data and accounts are wiped when the emulators stop.

Unit tests need no emulator: `node --test`.

## Security rules suite

`tests/rules/` checks `database.rules.json` against its own emulators on
ports 9400 (database) and 9499 (Auth), so it can run while the ones above
are up. Once: `npm --prefix tests/rules install`. Then:

```bash
npm --prefix tests/rules test
```

It signs in made-up users through the Auth emulator and tries every case in
the design (join, leave, claim, DM powers, drags, signed-out reads). The root
`node --test` skips it unless the emulator variables are set.

## Browser tests

`tests/e2e/` drives the real site in Chromium with Playwright. The smoke test
(`smoke.spec.js`): a Dungeon Master signs up and runs the setup wizard, a
player signs up, makes a character and joins by the invite link, and each
window sees the other's changes. One more file per feature plays that feature
through with a DM window and a player window: `start-tile`, `walls`, `ping`,
`measure`, `fog`, `tints`, `reveals`, `pins`, `atmosphere`, `spells`, `account`, `battle`, `damage`, `skills`, `ring-colour` and `live-previews`. `escaping.spec.js` plants script-carrying
values in the database and checks that none of them runs. The suite starts its own emulators (ports 9000 and 9099, so stop the ones
above first) and serves the site on port 8090. Once:

```bash
npm --prefix tests/e2e install
```

```bash
npx --prefix tests/e2e playwright install chromium
```

Then:

```bash
npm --prefix tests/e2e test
```

`tests/e2e/helpers.js` holds the steps (sign up, create a campaign, join,
click or drag on the map, read or seed the emulated database) for new tests
to reuse. `SITE_DIR=<folder>` tests
another checkout of the site and `SITE_PORT=<port>` moves it off 8090. The root `node --test` does not run this suite.
