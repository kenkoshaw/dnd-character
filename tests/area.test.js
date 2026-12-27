import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanArea, areaText, fromSelf, placeArea, caughtInArea, spellArea, actionArea } from '../js/area.js';
import { computeAreaAim, cleanMonsterAttack, monsterAttackList, skillEdit, fxEvent, eventHits, eventPushes } from '../js/attack.js';
import { attacks, boardActions, rangeText } from '../js/ddb.js';

const grid = { cellPx: 50, offX: 10, offY: 10 };
const centre = (col, row) => ({ x: 10 + (col + 0.5) * 50, y: 10 + (row + 0.5) * 50 });
const token = (id, col, row, r = 22.5) => ({ kind: 'monster', id, ...centre(col, row), r });
const ids = list => list.map(t => t.id);
const aim = (area, to, targets, more = {}) => computeAreaAim({ from: centre(5, 5), pointer: centre(...to), attack: { range: 150, area }, grid, targets, ...more });

test('cleanArea: a known shape of at least 5 ft; width only for a wide line', () => {
  assert.deepEqual(cleanArea({ shape: 'cone', size: '15', width: 9 }), { shape: 'cone', size: 15 });
  assert.deepEqual(cleanArea({ shape: 'line', size: 60, width: 10 }), { shape: 'line', size: 60, width: 10 });
  assert.deepEqual(cleanArea({ shape: 'line', size: 60, width: 5 }), { shape: 'line', size: 60 });
  for (const bad of [null, undefined, {}, { shape: 'none', size: 20 }, { shape: 'toString', size: 20 }, { shape: 'cone' }, { shape: 'cone', size: 2 }, { shape: 'cone', size: 'x' }])
    assert.equal(cleanArea(bad), null);
});

test('a circle where you aim: tokens on the way do not stop it, and it can catch the attacker', () => {
  const targets = [token('way', 7, 5), token('mid', 11, 5), token('edge', 15, 5), token('out', 16, 5), token('corner', 14, 8), token('me', 5, 5)];
  const r = aim({ shape: 'circle', size: 20 }, [11, 5], targets);
  assert.equal(r.landing.x, centre(11, 5).x);
  assert.deepEqual(ids(r.caught), ['way', 'mid', 'edge']); // 4 squares each way, 3 + 3 diagonally is further
  assert.deepEqual(ids(aim({ shape: 'circle', size: 20 }, [8, 5], targets).caught), ['way', 'mid', 'me']);
  assert.equal(r.target, null);
});

test('walls shelter who is behind them, and stop it on the way', () => {
  const targets = [token('open', 11, 4), token('behind', 13, 5)];
  assert.deepEqual(ids(aim({ shape: 'circle', size: 20 }, [11, 5], targets, { walls: new Set(['v_13_5']) }).caught), ['open']);
  const stopped = aim({ shape: 'circle', size: 10 }, [11, 5], [token('near', 8, 5), token('far', 10, 5)], { walls: new Set(['v_9_4', 'v_9_5', 'v_9_6']) });
  assert.equal(stopped.stoppedBy, 'wall');
  assert.deepEqual(ids(stopped.caught), ['near']);
});

test('cone, line, square in front and all round start at the attacker', () => {
  const ahead = [token('1', 6, 5), token('2', 7, 5), token('3', 8, 5), token('4', 9, 5)];
  const beside = [token('n', 8, 4), token('nn', 8, 3), token('b', 4, 5), token('c', 6, 4)];
  const all = [...ahead, ...beside];
  assert.deepEqual(ids(aim({ shape: 'cone', size: 15 }, [20, 5], all).caught), ['1', '2', '3', 'n']);
  assert.deepEqual(ids(aim({ shape: 'line', size: 15 }, [20, 5], all).caught), ['1', '2', '3']);
  assert.deepEqual(ids(aim({ shape: 'front', size: 15 }, [20, 5], all).caught), ['1', '2', '3', 'n', 'c']);
  assert.deepEqual(ids(aim({ shape: 'around', size: 5 }, [20, 5], all).caught), ['1', 'b', 'c']);
  assert.deepEqual(ids(aim({ shape: 'cone', size: 15 }, [20, 5], all, { walls: new Set(['v_8_5']) }).caught), ['1', '2', 'n']);
  // a 2x2 attacker reaches from its own edge
  assert.deepEqual(ids(aim({ shape: 'line', size: 15 }, [20, 5], [token('x', 10, 5), token('y', 8, 5)], { extraCells: 0.5 }).caught), ['y']);
});

test('a big token is caught by any of its squares; a square area is drawn round the aim', () => {
  const big = { kind: 'monster', id: 'big', x: 10 + 13 * 50, y: 10 + 5 * 50, r: 50 }; // squares 12-13, 4-5
  assert.deepEqual(ids(aim({ shape: 'circle', size: 10 }, [10, 5], [big]).caught), ['big']);
  assert.deepEqual(ids(aim({ shape: 'square', size: 15 }, [10, 5], [token('in', 11, 6), token('out', 12, 5)]).caught), ['in']);
  const place = placeArea({ shape: 'line', size: 30, width: 10 }, { from: centre(5, 5), towards: centre(9, 5), grid });
  assert.deepEqual(place.points.map(p => Math.round(p.y - centre(5, 5).y)), [-50, -50, 50, 50]);
  assert.ok(caughtInArea(placeArea({ shape: 'cone', size: 15 }, { from: centre(5, 5), towards: centre(5, 5), grid }), { origin: centre(5, 5), targets: [], grid }));
});

test('areas from a sheet: spells', () => {
  const spell = (origin, aoeType, aoeValue, rangeValue = null, description = '') => spellArea({ description, range: { origin, rangeValue, aoeType, aoeValue } });
  assert.deepEqual(spell('Ranged', 'Sphere', 20, 150), { shape: 'circle', size: 20 });
  assert.deepEqual(spell('Ranged', 'Cylinder', 10, 60), { shape: 'circle', size: 10 });
  assert.deepEqual(spell('Ranged', 'Cube', 10, 60), { shape: 'square', size: 10 });
  assert.deepEqual(spell('Self', 'Cone', 15), { shape: 'cone', size: 15 });
  assert.deepEqual(spell('Self', 'Cube', 15), { shape: 'front', size: 15 });
  assert.deepEqual(spell('Self', 'Emanation', 5), { shape: 'around', size: 5 });
  assert.deepEqual(spell('Self', 'Sphere', 10), { shape: 'around', size: 10 });
  assert.deepEqual(spell('Self', 'Line', 60, null, 'A line 60 feet long and 10 feet wide'), { shape: 'line', size: 60, width: 10 });
  assert.equal(spell('Ranged', null, null, 60), null);
});

test('areas from a sheet: actions, and spells whose only distance is their area', () => {
  assert.deepEqual(actionArea({ range: null, aoeType: 1, aoeSize: 15 }), { shape: 'cone', size: 15 });
  assert.deepEqual(actionArea({ range: 30, aoeType: 4, aoeSize: 5 }), { shape: 'line', size: 30 });
  assert.deepEqual(actionArea({ range: 60, aoeType: 5, aoeSize: 10 }), { shape: 'circle', size: 10 });
  assert.equal(actionArea(null), null);
  const list = attacks({
    inventory: [], actions: { race: [
      { id: 1, name: 'Breath Weapon', dice: { diceCount: 1, diceValue: 10 }, saveStatId: 2, range: { range: null, aoeType: 1, aoeSize: 15 } },
      { id: 2, name: 'Turn Undead', dice: null, saveStatId: 5, range: { range: null, aoeType: 5, aoeSize: 30 } },
    ] },
    classSpells: [{ spells: [{ prepared: true, definition: { id: 3, name: 'Burning Hands', level: 1, requiresSavingThrow: true, modifiers: [{ type: 'damage' }], range: { origin: 'Self', rangeValue: null, aoeType: 'Cone', aoeValue: 15 } } }] }],
  });
  assert.deepEqual(list.map(a => [a.name, a.range, a.save, a.area]), [
    ['Unarmed Strike', 5, false, undefined], ['Breath Weapon', 15, true, { shape: 'cone', size: 15 }], ['Burning Hands', 15, true, { shape: 'cone', size: 15 }],
  ]);
});

test('how it reads', () => {
  assert.equal(rangeText({ range: 150, area: { shape: 'circle', size: 20 } }), '150 ft · 20 ft radius');
  assert.equal(rangeText({ range: 15, area: { shape: 'cone', size: 15 } }), '15 ft cone');
  assert.equal(rangeText({ range: 20, long: 60 }), '20/60 ft');
  assert.equal(areaText({ shape: '<b>', size: 5 }), '');
  assert.ok(fromSelf({ shape: 'around' }) && !fromSelf({ shape: 'circle' }) && !fromSelf(undefined));
});

test('a player\'s own area goes over the sheet\'s; the same one is not stored', () => {
  const sheet = { key: 's-1', name: 'Fireball', range: 150, long: null, area: { shape: 'circle', size: 20 } };
  const typed = area => skillEdit(sheet, { range: 150, long: '', dice: '', area });
  assert.deepEqual(typed({ shape: 'circle', size: '20' }), {});
  assert.deepEqual(typed({ shape: 'cone', size: '30' }), { area: { shape: 'cone', size: 30 } });
  assert.deepEqual(typed({ shape: 'none', size: '20' }), { area: { shape: 'none' } });
  const { key, ...stored } = sheet;
  const board = edits => boardActions({ ddb: { attacks: { 's-1': { ...stored, order: 0 } } }, attackEdits: { 's-1': edits } })[0].area;
  assert.deepEqual(board({ dice: '8d6' }), sheet.area);
  assert.deepEqual(board({ area: { shape: 'cone', size: 30 } }), { shape: 'cone', size: 30 });
  assert.equal(board({ area: { shape: 'none' } }), undefined);
});

test('NPC attacks: an area is kept, and one from the NPC itself needs no range', () => {
  const breath = cleanMonsterAttack({ name: 'Fire Breath', range: '', long: '', area: { shape: 'cone', size: '60' } });
  assert.deepEqual([breath.range, breath.area], [60, { shape: 'cone', size: 60 }]);
  assert.equal(cleanMonsterAttack({ name: 'Bomb', range: '', area: { shape: 'circle', size: 10 } }), null);
  assert.equal('area' in cleanMonsterAttack({ name: 'Bite', range: 5, area: { shape: 'none', size: '' } }), false);
  assert.deepEqual(monsterAttackList({ attacks: { a: breath } })[0].area, breath.area);
});

test('an area\'s event: everyone in it, and pushes from the furthest in', () => {
  const base = { sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 9, y: 0 }, effect: 'gust-1', target: null, lands: true, attackName: 'Thunderwave', at: 1 };
  const caught = [{ kind: 'monster', id: 'near', x: 50, y: 0, r: 25 }, { kind: 'monster', id: 'far', x: 100, y: 0, r: 25 }, { kind: 'char', id: 'ally' }];
  const ev = fxEvent({ ...base, caught, push: 10 });
  assert.deepEqual(eventHits(ev).map(t => t.id), ['near', 'far', 'ally']);
  assert.equal(ev.push, 10);
  assert.deepEqual(eventPushes(ev).map(t => t.id), ['far', 'near']);
  const calm = fxEvent({ ...base, caught });
  assert.equal('push' in calm || 'x' in calm.caught[0], false);
  assert.deepEqual(eventPushes(calm), []);
  assert.deepEqual(eventPushes({ from: base.from, push: 5, targetKind: 'char', targetId: 'x', targetAt: { x: 3, y: 4 } }), [{ kind: 'char', id: 'x', x: 3, y: 4 }]);
});
