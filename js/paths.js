// Where a character's own data lives (name, picture, D&D Beyond data, effect
// choices). Its place on the board (room, positions, hidden) always lives in
// campaigns/<cid>/characters/<charId>. Every write of character data goes
// through this function, so moving that data (accounts) is a one-line change.
export const charDataPath = (cid, charId) => `campaigns/${cid}/characters/${charId}`;
