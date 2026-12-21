// Where a character's own data lives (name, picture, D&D Beyond data, effect
// choices). Its place on the board (room, positions, hidden) always lives in
// campaigns/<cid>/characters/<charId>. Every write of character data goes
// through this function.
//
// Characters belong to accounts: their data is at characters/<charId>.
// Legacy characters (made before accounts, no owner yet) still keep all their
// data in the board record; campaign.js tells this module which those are.
let isLegacy = () => false;
export const setLegacyCheck = fn => { isLegacy = fn; };

export const charDataPath = (cid, charId) => (cid && isLegacy(cid, charId)
  ? `campaigns/${cid}/characters/${charId}`
  : `characters/${charId}`);
