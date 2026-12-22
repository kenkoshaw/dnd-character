# Firebase setup (one-time, ~10 minutes)

1. Go to https://console.firebase.google.com → **Add project** (any name, Analytics off).
2. Build → **Realtime Database** → Create database → choose region → **locked mode**.
3. Build → **Authentication** → Get started → **Sign-in method** → **Email/Password**
   → Enable (leave "Email link" off) → Save. Until this is on, creating an
   account says "Accounts aren't switched on yet".
4. Authentication → **Settings** → **Authorized domains**: check your GitHub
   Pages domain (for example `yourname.github.io`) is listed; add it if not.
5. Realtime Database → **Rules** tab → paste the whole of `database.rules.json`
   → **Publish**. There is nothing to fill in: the rules check accounts, not a
   password.
6. Project settings (gear) → **Your apps** → Web app (`</>`) → register (no hosting).
7. Copy the `firebaseConfig` object it shows into `js/config.js`.

Password reset emails use Firebase's default template (Authentication →
Templates to change the wording).

## When the rules file changes

A change that edits `database.rules.json` only takes effect once you publish
it. Data is kept. Either repeat step 5 (paste the whole file → **Publish**),
or run this from the repo root after `firebase login` (`.firebaserc` names the
project, so a fork must put its own project id there):

```bash
firebase deploy --only database
```

Battle
mode is one such change: until its rules are published, players cannot type
their initiative or end their turn.

## Upgrading a database made before accounts

Publishing the new rules keeps all data. Afterwards everyone needs an account
to see anything. Old campaigns have no Dungeon Master: the first person to
press **Claim as Dungeon Master** in the banner becomes it. Old characters
belong to nobody: each player opens the campaign and presses **This is mine**
on their character to move it into their account.
