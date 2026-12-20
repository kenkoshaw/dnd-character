# Pre-release manual checklist (two browser windows: DM + player)

- [ ] Create campaign (wrong pw rejected, right pw works, no `pw` field left in DB)
- [ ] New campaign runs guided setup: upload → calibrate → fog → share link (copy works)
- [ ] Pick DM / pick character / create character — same role selectable from two tabs
- [ ] Role popup background = fogged player view, never the bare map
- [ ] Map upload → calibrate (two clicks) → grid matches the map's printed grid
- [ ] Transparent-PNG map: transparent regions render white, not black
- [ ] Start tile: newly picked character spawns there; map switch → players follow,
      positions restored per map
- [ ] Grid visible toggle + color/opacity sync to the player window
- [ ] Player drag: live in DM window, blocked by fog, snaps back on fog drop
- [ ] Ruler: shows both directions, red past walk speed, per-user toggle,
      clears on release and on toggle-off; killed tab mid-drag leaves no ghost
- [ ] Fog: press/drag hides; Ctrl/⌘+press reveals (green preview); 15×15 brush;
      Mac Ctrl+click no context menu; player updates only on release; reveal all / hide all
- [ ] View can't pan off the map at any zoom; zoom-out stops at fit; window resize re-clamps
- [ ] Character tokens nearly fill a square; ruler counts diagonals as 5 ft
- [ ] Doors: snap preview h/v flips near intersections, add, delete (preview
      never blocks deleting), hidden under fog for players
- [ ] Monsters: add PNG with HP, spawn at view center, copy (stays in bounds),
      delete, resize ¼/1×1/2×2, fog culling for players, HP edit, "HP visible
      to players" toggle, library default max updates for future copies
- [ ] DM hide/delete character → player bounced to role popup; roster labels
- [ ] Delete campaign (typed name) → data gone; players sent to landing on
      their next kick; refresh shows "Campaign not found"
- [ ] Reconnect banner on network loss; queued moves replay after
- [ ] D&D Beyond: link by URL; panel shows walk/jump/HP/attacks; ring on the token in both windows
- [ ] Take damage on D&D Beyond → Resync (player) or ↻ (DM roster) → ring shrinks anticlockwise
- [ ] Walk override drives the ruler and survives Resync; clearing it restores the synced value
- [ ] Hidden attack survives Resync; ring colour syncs to other windows
- [ ] Private character → Public message; junk link → link message; Worker down → "Couldn't reach"
- [ ] Unlink → ring gone, walk box back with the last speed
- [ ] `node --test` green (Node ≥ 20)
