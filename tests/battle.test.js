import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  charKey, monsterKey, parseKey, cleanInitiative, combatants, initiativeOf, battleOrder,
  turnFor, nextTurn, walkSpeed, moveBudget, playerMove, monsterMove, isFighting,
} from '../js/battle.js';

test('keys: characters and monster kinds, parsed back; junk is null', () => {
  assert.equal(charKey('abc'), 'c:abc');
  assert.equal(monsterKey('gob'), 'm:gob');
  assert.deepEqual(parseKey('c:abc'), { kind: 'char', id: 'abc' });
  assert.deepEqual(parseKey('m:gob:lin'), { kind: 'monster', id: 'gob:lin' });
  for (const bad of [undefined, null, '', 'c:', 'x:abc', 'cabc', 7]) assert.equal(parseKey(bad), null);
});

test('cleanInitiative: whole numbers from -10 to 99, else null', () => {
  assert.equal(cleanInitiative('18'), 18);
  assert.equal(cleanInitiative(' 7 '), 7);
  assert.equal(cleanInitiative('-2'), -2);
  assert.equal(cleanInitiative(12.6), 13);
  assert.equal(cleanInitiative(0), 0);
  for (const bad of ['', null, undefined, 'abc', '100', '-11', NaN, Infinity]) assert.equal(cleanInitiative(bad), null);
});

const characters = {
  thorn: { name: 'Thorn', room: 'm1', speed: 30 },
  mira: { name: 'Mira', room: 'm1', speed: 25 },
  away: { name: 'Away', room: 'm2' },
  ghost: { name: 'Ghost', room: 'm1', hidden: true },
};
const monsters = { a: { libRef: 'gob' }, b: { libRef: 'gob' }, c: { libRef: 'ogre' }, d: {} };
const library = { gob: { label: 'Goblin' }, ogre: { label: 'Ogre' } };
const fighters = () => combatants({ characters, monsters, library, mapId: 'm1', roomOfChar: ch => ch.room });

test('combatants: characters in the room that are not hidden, then one entry per kind of monster', () => {
  assert.deepEqual(fighters(), [
    { key: 'c:mira', kind: 'char', id: 'mira', name: 'Mira' },
    { key: 'c:thorn', kind: 'char', id: 'thorn', name: 'Thorn' },
    { key: 'm:gob', kind: 'monster', id: 'gob', name: 'Goblin' },
    { key: 'm:ogre', kind: 'monster', id: 'ogre', name: 'Ogre' },
  ]);
  assert.deepEqual(combatants({ characters: null, monsters: null, library: null, mapId: 'm1', roomOfChar: () => 'm1' }), []);
});

const rolled = { mapId: 'm1', phase: 'initiative', init: { chars: { thorn: 14, mira: 9 }, monsters: { gob: 14 } } };

test('initiativeOf and battleOrder: highest first, characters win a tie, a missing roll is 0', () => {
  assert.equal(initiativeOf(rolled, { kind: 'char', id: 'thorn' }), 14);
  assert.equal(initiativeOf(rolled, { kind: 'monster', id: 'gob' }), 14);
  assert.equal(initiativeOf(rolled, { kind: 'monster', id: 'ogre' }), null);
  assert.equal(initiativeOf(null, { kind: 'char', id: 'thorn' }), null);
  assert.deepEqual(battleOrder(fighters(), rolled), [
    { key: 'c:thorn', name: 'Thorn', init: 14 },
    { key: 'm:gob', name: 'Goblin', init: 14 },
    { key: 'c:mira', name: 'Mira', init: 9 },
    { key: 'm:ogre', name: 'Ogre', init: 0 },
  ]);
});

const order = battleOrder(fighters(), rolled);
const inTurns = turn => ({ mapId: 'm1', phase: 'turns', order, turn });

test('turnFor: a fresh turn; only a character turn names its character', () => {
  assert.deepEqual(turnFor(order, 0, 1, 1),
    { n: 1, i: 0, round: 1, key: 'c:thorn', charId: 'thorn', used: 0, dashed: false, confirmed: false });
  assert.deepEqual(turnFor(order, 1, 1, 2),
    { n: 2, i: 1, round: 1, key: 'm:gob', used: 0, dashed: false, confirmed: false });
});

test('nextTurn: down the order, a new round on the wrap, the count never repeats', () => {
  const second = nextTurn(inTurns(turnFor(order, 0, 1, 1)));
  assert.deepEqual([second.key, second.round, second.n], ['m:gob', 1, 2]);
  const wrap = nextTurn(inTurns({ ...turnFor(order, 3, 1, 4), used: 20, dashed: true, confirmed: true }));
  assert.deepEqual(wrap, { n: 5, i: 0, round: 2, key: 'c:thorn', charId: 'thorn', used: 0, dashed: false, confirmed: false });
  assert.equal(nextTurn({ order: [], turn: null }), null);
  assert.equal(nextTurn(null), null);
});

test('nextTurn skips combatants that are gone', () => {
  const gone = new Set(['m:gob', 'c:mira']);
  const t = nextTurn(inTurns(turnFor(order, 0, 1, 1)), key => !gone.has(key));
  assert.deepEqual([t.key, t.round, t.n], ['m:ogre', 1, 2]);
  const lastOne = nextTurn(inTurns(turnFor(order, 0, 1, 1)), key => key === 'c:thorn');
  assert.deepEqual([lastOne.key, lastOne.round, lastOne.n], ['c:thorn', 2, 2]); // alone: their turn again, next round
  const nobody = nextTurn(inTurns(turnFor(order, 2, 3, 9)), () => false);
  assert.deepEqual([nobody.key, nobody.round, nobody.n], ['c:mira', 4, 10]);
});

test('walkSpeed and moveBudget: Dash doubles the total, the rest never goes below 0', () => {
  assert.equal(walkSpeed({ speed: 25 }), 25);
  assert.equal(walkSpeed({ speed: 0 }), 0);
  assert.equal(walkSpeed({}), 30);
  assert.equal(walkSpeed(null), 30);
  assert.deepEqual(moveBudget({ used: 10 }, 30), { total: 30, used: 10, left: 20 });
  assert.deepEqual(moveBudget({ used: 10, dashed: true }, 30), { total: 60, used: 10, left: 50 });
  assert.deepEqual(moveBudget({ used: 35 }, 30), { total: 30, used: 35, left: 0 });
  assert.deepEqual(moveBudget(undefined, 30), { total: 30, used: 0, left: 30 });
});

test('playerMove: free outside the battle, locked off-turn, a budget on your turn', () => {
  const ask = (battle, charId = 'thorn', charRoom = 'm1') => playerMove({ battle, charId, charRoom, speed: 30 });
  assert.deepEqual(ask(null), { free: true });
  assert.deepEqual(ask(inTurns(turnFor(order, 0, 1, 1)), 'thorn', 'm2'), { free: true }); // the fight is in another room
  assert.equal(ask(rolled).locked, true);                                                // initiative is being rolled
  assert.deepEqual(ask(inTurns(turnFor(order, 0, 1, 1)), 'late'), { free: true });        // arrived after it began
  assert.deepEqual(ask(inTurns(turnFor(order, 1, 1, 2))), { locked: true, reason: "It isn't your turn." });
  assert.deepEqual(ask(inTurns(turnFor(order, 0, 1, 1))), { left: 30, n: 1 });
  assert.deepEqual(ask(inTurns({ ...turnFor(order, 0, 2, 5), used: 10 })), { left: 20, n: 5 });
  assert.deepEqual(ask(inTurns({ ...turnFor(order, 0, 2, 5), used: 10, dashed: true })), { left: 50, n: 5 });
  assert.equal(ask(inTurns({ ...turnFor(order, 0, 1, 1), used: 10, confirmed: true })).locked, true);
});

test('monsterMove: free outside turns, locked off-turn, each token its own budget', () => {
  const lib = { label: 'Goblin', speed: 30 };
  const monster = { id: 'g1', libRef: 'gob' };
  const battle = { mapId: 'm1', phase: 'turns', order: [{ key: 'c:a' }, { key: 'm:gob' }], turn: { n: 2, i: 1, round: 1, key: 'm:gob', used: 0, dashed: false } };
  const ask = (b, extra = {}) => monsterMove({ battle: b, mapId: 'm1', monster, lib, ...extra });
  assert.deepEqual(ask(null), { free: true });
  assert.deepEqual(ask({ ...battle, phase: 'initiative' }), { free: true });
  assert.deepEqual(ask(battle, { mapId: 'm2' }), { free: true });
  assert.deepEqual(ask(battle, { monster: { id: 'o1', libRef: 'ogre' } }), { free: true }); // joined later
  assert.deepEqual(ask(battle), { left: 30, n: 2 });
  const used = { ...battle, turn: { ...battle.turn, moved: { g1: 25, g2: 30 } } };
  assert.equal(ask(used).left, 5);
  assert.equal(ask(used, { monster: { id: 'g2', libRef: 'gob' } }).left, 0);
  assert.equal(ask({ ...used, turn: { ...used.turn, dashed: true } }).left, 35);
  assert.equal(ask(battle, { lib: { label: 'Goblin' } }).left, 30); // no speed set
  assert.match(ask({ ...battle, turn: { ...battle.turn, key: 'c:a' } }).reason, /isn't Goblin's turn/);
});

test("isFighting: only in the battle's room, once the turns have begun", () => {
  const battle = { mapId: 'm', phase: 'turns' };
  assert.equal(isFighting(battle, 'm'), true);
  assert.equal(isFighting(battle, 'other'), false);
  assert.equal(isFighting({ ...battle, phase: 'initiative' }, 'm'), false);
  assert.equal(isFighting(null, null), false);
});
