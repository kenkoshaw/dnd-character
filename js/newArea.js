// When the new-area sound plays: a room is unlocked, more squares of the open
// room are revealed, or a character's player can see again after a portal led
// into the dark. Every browser works it out from what it is sent, so nothing is
// written for it. Pure: campaign.js says what it hears and gives `play`.

const AGAIN_MS = 1000; // one reveal can open a room and a square: still one sound

export function createNewAreaWatch({ play, now = () => performance.now() }) {
  let open = null;      // ids of the unlocked rooms, or null before they are known
  let squares = null;   // { room, grid, revealed } as last seen, or null for a room just opened
  let last = -Infinity;
  const tell = () => {
    if (now() - last < AGAIN_MS) return;
    last = now();
    play();
  };
  return {
    // The rooms were read. index: campaigns/<cid>/rooms, null when there is none.
    // quiet: this player can't see yet, so an unlocked room shows them nothing.
    rooms(index, { quiet = false } = {}) {
      const next = index && Object.keys(index).filter(id => index[id]?.unlocked);
      const more = open && next?.some(id => !open.includes(id));
      open = next;
      if (more && !quiet) tell();
    },
    // The open room was read. locked: only the DM sees it, so nothing is shown to anyone.
    // Lining up the grid renames the squares, which reveals nothing.
    squares({ room, grid, revealed, locked = false }) {
      const at = [grid?.cellPx, grid?.offX, grid?.offY].join(), before = squares;
      squares = { room, grid: at, revealed };
      if (!before || before.room !== room || before.grid !== at || locked) return;
      if ([...revealed].some(k => !before.revealed.has(k))) tell();
    },
    outOfTheDark: tell,
    // Another room is opening: what is revealed there already is not new.
    leave() { squares = null; },
  };
}
