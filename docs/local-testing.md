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
