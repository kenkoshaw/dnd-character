// Conditions on tokens (poisoned, prone, concentrating…) and their countdown in
// rounds. Pure logic; conditionOps.js does the reading and writing. The board
// only shows them: what they do to a roll is up to the table and D&D Beyond.
//
// Kept on the token's place on the board:
//   campaigns/<cid>/characters/<charId>/conditions/<key>
//   campaigns/<cid>/maps/<mapId>/monsters/<id>/conditions/<key>
//     = true                          until somebody removes it
//     = { rounds }                    counts from when the next battle begins
//     = { rounds, clock: {battle, round, i} }   counting since that turn
//
// Nobody writes when a turn passes: what is left is worked out from the
// battle's round. So it is right in every window, also while the DM is away.

const def = (key, label, color, note) => ({ key, label, color, note });
export const CONDITIONS = [
  def('blinded', 'Blinded', '#5b6170', "Can't see. Its attacks have disadvantage; attacks against it have advantage."),
  def('charmed', 'Charmed', '#d1488f', "Can't attack whoever charmed it."),
  def('concentrating', 'Concentrating', '#2b86c9', 'Keeping a spell going. Taking damage calls for a Constitution save.'),
  def('deafened', 'Deafened', '#8a6d4f', "Can't hear."),
  def('exhausted', 'Exhausted', '#75706a', 'The level and what it does are on the character sheet.'),
  def('frightened', 'Frightened', '#7a4fc4', "Disadvantage on attacks and ability checks while it sees what it fears, and it can't move closer."),
  def('grappled', 'Grappled', '#b0682a', 'Speed 0 until it gets free.'),
  def('incapacitated', 'Incapacitated', '#a83a3a', "Can't take actions or reactions."),
  def('invisible', 'Invisible', '#4c9aa8', "Can't be seen. Its attacks have advantage; attacks against it have disadvantage."),
  def('paralysed', 'Paralysed', '#b89412', "Can't move or act. Attacks against it have advantage; hits from within 5 ft are critical."),
  def('petrified', 'Petrified', '#6c757d', "Turned to stone: can't move or act, and resists all damage."),
  def('poisoned', 'Poisoned', '#3f9b3a', 'Disadvantage on attacks and ability checks.'),
  def('prone', 'Prone', '#8c5a3c', 'Attacks from within 5 ft have advantage, from further away disadvantage. Its own have disadvantage.'),
  def('restrained', 'Restrained', '#9a8a5c', 'Speed 0. Its attacks have disadvantage; attacks against it have advantage.'),
  def('stunned', 'Stunned', '#d08a12', "Can't move or act. Attacks against it have advantage."),
  def('unconscious', 'Unconscious', '#3d4a8f', "Prone and can't act. Attacks against it have advantage; hits from within 5 ft are critical."),
];

export const MAX_ROUNDS = 10; // a minute

const whole = v => (Number.isInteger(v) ? v : 0);
// Battles begun before they had an id share one.
const battleId = battle => battle?.id || 'old';

// The turn a countdown starts at, or null while nobody is taking turns.
export const clockNow = battle => (battle?.phase === 'turns' && battle.turn
  ? { battle: battleId(battle), round: whole(battle.turn.round), i: whole(battle.turn.i) } : null);

// What to store. rounds: 1 or more, or null for "until removed".
export function newCondition(rounds, clock = null) {
  if (!(Number.isInteger(rounds) && rounds > 0)) return true;
  return clock ? { rounds, clock } : { rounds };
}

// Rounds left: null when it has no end, 0 when it is over. A round is over when
// the turn order is back at the turn the countdown started in. A countdown
// that was running ends with its battle.
export function roundsLeft(condition, battle) {
  const rounds = whole(condition?.rounds);
  if (rounds < 1) return null;
  if (!condition.clock) return rounds;
  const now = clockNow(battle), then = condition.clock;
  if (!now || now.battle !== then.battle) return 0;
  const passed = now.round - whole(then.round) - (now.i < whole(then.i) ? 1 : 0);
  return Math.max(0, rounds - Math.max(0, passed));
}

// The conditions a token has now, in the order of the list: [{key, label, color, note, left}].
export const activeConditions = (stored, battle) => CONDITIONS
  .filter(c => stored?.[c.key])
  .map(c => ({ ...c, left: roundsLeft(stored[c.key], battle) }))
  .filter(c => c.left !== 0);

// Those that ran out between two states of the battle.
export function endedConditions(stored, before, after) {
  const still = new Set(activeConditions(stored, after).map(c => c.key));
  return activeConditions(stored, before).filter(c => !still.has(c.key));
}

// {key: null} for each stored one that is over, to clear away with the next write.
export const overUpdates = (stored, battle) => Object.fromEntries(Object.keys(stored || {})
  .filter(key => roundsLeft(stored[key], battle) === 0).map(key => [key, null]));

// {key/clock: clock} for each one that was waiting for a battle to begin.
export const startUpdates = (stored, clock) => Object.fromEntries(Object.keys(stored || {})
  .filter(key => whole(stored[key]?.rounds) > 0 && !stored[key].clock).map(key => [`${key}/clock`, clock]));

export const leftText = left => (left === null ? '' : `${left} round${left === 1 ? '' : 's'} left`);
