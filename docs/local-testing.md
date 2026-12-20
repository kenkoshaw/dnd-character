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
   localhost and points the app at the emulators. Emulator data is wiped
   when the emulators stop.

Unit tests need no emulator: `node --test`.
