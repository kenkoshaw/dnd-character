# D&D Campaign Map

Free shared battle map for remote D&D: one link per campaign, freely chosen DM
and character roles, 5 ft grid with calibration, fog of war, doors, monsters with
HP tracking, live token movement with distance rulers.

## Setup (once)

1. Follow `docs/firebase-setup.md` (Firebase project + rules + `js/config.js`).
2. Push this repo to GitHub → repo Settings → Pages → deploy from `main`, root.
3. Open the published URL, enter the site password (the one you put in the
   Firebase rules), create a campaign, share the link with your table.

## How it works

- Creating a campaign walks the DM through setup: upload a map, calibrate its
  grid, paint fog of war, then share the invite link it shows at the end.
- Everyone uses that same link. Pick DM or a character freely — roles only
  decide what your browser can do, nothing is locked. (Two people picking the
  same character just means two hands on one token.)
- DM: upload map → place two points on grid intersections (pan/zoom freely,
  a third click adjusts) → OK → fine-tune → set start tile. New maps start
  fully revealed with the grid hidden — press to paint fog on, Ctrl+press
  (⌘ on Mac) to reveal, and toggle the grid as you like. Doors, monsters, and HP tracking live in the left rail.
- Rooms: each map is a room, shown as a tab along the top. The DM adds rooms
  with **＋** (one picture can be cropped into several), and unlocks a tab when
  the party gets there; players only see unlocked tabs. Right-click or
  Ctrl+click (⌘ on Mac) a revealed square → **Move here** moves your character,
  even into another room. Ctrl/⌘+Z undoes your own last move.
- Players: drag your token (only within revealed squares — the label shows
  distance in feet, 5 ft per square including diagonals, and turns red past your walk speed). The 📏 button toggles
  rulers for yourself.
- D&D Beyond (optional): in the 🧝 panel, paste your D&D Beyond character
  link (the character must be **Public**). The board reads your walk speed,
  jump, HP, attacks and portrait, and draws a health ring round your token
  (upload a picture in the panel to use your own instead). Take damage
  on D&D Beyond, then press **Resync**. The DM can resync anyone with ↻ in
  ⚙ Settings. Needs the one-off proxy setup in `docs/ddb-proxy-setup.md`.
- Attacks: players press ⚔ (or an attack on their character card), aim with
  the mouse and click to fire; the DM right-clicks a monster and picks
  "Attack: <name>" (attacks are added per monster type in 👾 Monsters). The
  line is solid to normal range and dashed to long range, counting 5 ft per
  square including diagonals; walls, fog (for players) and the first target
  stop it. Esc or right-click cancels. Everyone looking at that room sees the
  effect and hears it, and the target shakes red. Nothing changes HP. Pick
  each attack's effect in the 🧝 panel; 🔊/🔇 mutes sound for yourself.
- Hover any token to see its HP; click a character's name there to see
  their stats and attacks.
- Everything syncs live and persists — come back to the same URL next session.

## Notes and known behaviors

- **Honest security note:** role enforcement is client-side. Anyone with the
  link and dev-tools knowledge could peek under the fog or into locked rooms. Play with people you
  trust; don't reuse the site password anywhere else. The password is only
  enforced server-side for campaign creation.
- **Shared roles:** roles aren't locked — coordinate over voice so two people
  don't drive the same token. Worst case, both move it.
- **Token under fog:** if the DM re-fogs the square a character stands on,
  that player can't move until the DM reveals it or drags them out — intended.
- **Cancelled drags** (alt-tab mid-drag) snap the token to its last streamed
  position, not the drag origin.
- Safari stores token images as PNG instead of WebP (slightly larger, fine).

## Development

No build step. `python3 -m http.server 8080` from the repo root and open
`http://localhost:8080`. Tests: `node --test` (Node ≥ 20).
