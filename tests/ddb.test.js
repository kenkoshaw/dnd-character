import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseCharacterId, abilityScores, hitPoints, walkSpeed, jump, attacks, actionList, boardAttacks, summarize, effective, ago,
  syncUpdates, overrideUpdates, newCharacterSheetUpdates, avatarUrl, tokenImage, attackText, hpText, boardActions, SHOVE,
} from '../js/ddb.js';

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/ddb/${name}.json`, import.meta.url))).data;
const seth = fixture('seth');        // real sheet: Lightfoot Halfling Monk 5, 2014 rules
const cleric = fixture('cleric2024'); // hand-built: exercises rules no real test character covers
const pick = (list, ...keys) => list.map(a => Object.fromEntries(keys.map(k => [k, a[k]])));

test('parseCharacterId accepts sheet URLs and bare ids, rejects junk', () => {
  assert.equal(parseCharacterId('https://www.dndbeyond.com/characters/103738151'), '103738151');
  assert.equal(parseCharacterId('dndbeyond.com/characters/103738151/abc123'), '103738151');
  assert.equal(parseCharacterId('https://www.dndbeyond.com/characters/103738151/builder'), '103738151');
  assert.equal(parseCharacterId('https://www.dndbeyond.com/profile/someone/characters/103738151'), '103738151');
  assert.equal(parseCharacterId(' 103738151 '), '103738151');
  assert.equal(parseCharacterId('https://example.com/characters/1'), null);
  assert.equal(parseCharacterId('seth'), null);
  assert.equal(parseCharacterId(''), null);
});

test('Seth matches his D&D Beyond sheet', () => {
  const s = summarize(seth);
  assert.deepEqual(s.failed, []);
  assert.equal(s.name, '"Seth"');
  assert.deepEqual(abilityScores(seth), { strength: 8, dexterity: 18, constitution: 15, intelligence: 8, wisdom: 15, charisma: 9 });
  assert.equal(s.walk, 35);                       // Halfling 25 + Unarmored Movement 10
  assert.deepEqual(s.jump, { long: 8, high: 2 });
  assert.deepEqual(s.hp, { max: 38, cur: 38, temp: 0 });
});

test('Seth keeps his custom attack names and ranges', () => {
  const byName = Object.fromEntries(attacks(seth).map(a => [a.name, a]));
  assert.deepEqual(pick([byName['Acupuncture Needle']], 'range', 'long', 'act'), [{ range: 20, long: 60, act: 'A' }]);
  assert.deepEqual(pick([byName['Claws of Fury']], 'range', 'long', 'act'), [{ range: 5, long: null, act: 'A' }]);
  assert.deepEqual(pick([byName['Mantis Kick']], 'range', 'act'), [{ range: 5, act: 'A' }]);
  assert.deepEqual(pick([byName['Kung Fu jab']], 'range', 'act'), [{ range: 5, act: 'BA' }]);
  assert.equal(byName['Mantis Kick'].key, 'u-1');
});

test('hand-built 2024 cleric: background scores, heavy armour, Tough', () => {
  // STR 14: the class bonus is not from a feature the cleric has, so it is dropped.
  // DEX 10: 2024 background grants the scores, so the race +2 is ignored.
  assert.deepEqual(abilityScores(cleric), { strength: 14, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 17, charisma: 12 });
  // 17 base + CON +2 × 3 + Tough 2 × 3 = 29; 5 damage taken; 3 temp.
  assert.deepEqual(summarize(cleric).hp, { max: 29, cur: 24, temp: 3 });
  // 30 + 5; the +10 "while you aren't wearing heavy armor" and unarmored movement don't apply in chain mail.
  assert.equal(walkSpeed(cleric), 35);
  assert.deepEqual(jump(14), { long: 14, high: 5 });
});

test('hand-built cleric attack list: reach, thrown, spells', () => {
  assert.deepEqual(pick(attacks(cleric), 'key', 'name', 'range', 'long', 'act', 'save'), [
    { key: 'w-7000', name: 'Glaive', range: 10, long: null, act: 'A', save: false },        // reach
    { key: 'w-7001', name: 'Sunhammer', range: 5, long: null, act: 'A', save: false },      // renamed Mace
    { key: 'w-7003', name: 'Javelin', range: 30, long: 120, act: 'A', save: false },        // thrown; crossbow not equipped
    { key: 'u-1', name: 'Unarmed Strike', range: 5, long: null, act: 'A', save: false },
    { key: 'a-8001', name: 'Breath Weapon', range: 15, long: null, act: 'A', save: false }, // Channel Divinity is no attack
    { key: 's-9001', name: 'Sacred Flame', range: 60, long: null, act: 'A', save: true },   // save + damage
    { key: 's-9002', name: 'Guiding Bolt', range: 120, long: null, act: 'A', save: false },
    { key: 's-9003', name: 'Command', range: 60, long: null, act: 'A', save: true },        // a save without damage;
    { key: 's-9010', name: 'Shocking Grasp', range: 5, long: null, act: 'A', save: false }, // unprepared Inflict Wounds left out
    { key: 's-9011', name: 'Toll the Dead', range: 60, long: null, act: 'A', save: true },
  ]);
});

test('summarize keeps the other fields when one rule throws', () => {
  const broken = { ...seth, classSpells: [{ spells: [{ definition: null }] }] };
  const s = summarize(broken);
  assert.deepEqual(s.failed, ['attacks', 'actions']);
  assert.equal(s.attacks, undefined);
  assert.equal(s.walk, 35);
});

test('effective: overrides win, current HP is clamped to the overridden max', () => {
  const ddb = { walk: 35, jump: { long: 8, high: 2 }, hp: { max: 38, cur: 30, temp: 4 } };
  assert.deepEqual(effective(ddb), { walk: 35, jumpLong: 8, jumpHigh: 2, hpMax: 38, hpCur: 30, hpTemp: 4 });
  assert.deepEqual(effective({ ...ddb, overrides: { walk: 40, hpMax: 20, jumpLong: 0 } }),
    { walk: 40, jumpLong: 0, jumpHigh: 2, hpMax: 20, hpCur: 20, hpTemp: 4 });
  assert.equal(effective(undefined).walk, null);
});

test('ago', () => {
  const now = 1_000_000_000;
  assert.equal(ago(now - 20_000, now), 'just now');
  assert.equal(ago(now - 3 * 60_000, now), '3 min ago');
  assert.equal(ago(now - 2 * 3_600_000, now), '2 h ago');
  assert.equal(ago(now - 5 * 86_400_000, now), '5 days ago');
});

test('syncUpdates: writes the summary, keeps player choices, re-derives speed', () => {
  const prev = { walk: 30, overrides: { jumpLong: 10 }, hiddenAttacks: { 'u-1': true, 'w-gone': true } };
  const summary = summarize(seth);
  const u = syncUpdates(prev, summary, '103738151', 1000);
  assert.equal(u['ddb/id'], '103738151');
  assert.equal(u['ddb/syncedAt'], 1000);
  assert.equal(u['ddb/walk'], 35);
  assert.equal(u.speed, 35);
  assert.equal(u['ddb/attacks']['u-1'].name, 'Mantis Kick');
  assert.equal(u['ddb/attacks']['u-1'].order, 2);
  assert.equal(u['ddb/attacks']['u-1'].key, undefined);
  assert.equal(u['ddb/hiddenAttacks/w-gone'], null);      // attack no longer on the sheet
  assert.equal('ddb/hiddenAttacks/u-1' in u, false);      // still there: choice kept
  assert.equal('ddb/overrides' in u, false);
});

test('syncUpdates: a walk override still drives speed; failed fields are not written', () => {
  const prev = { walk: 30, overrides: { walk: 40 } };
  const u = syncUpdates(prev, { ...summarize(seth), walk: undefined, failed: ['walk'] }, '1', 1);
  assert.equal('ddb/walk' in u, false);
  assert.equal(u.speed, 40);
});

test('overrideUpdates: set, clear back to synced, ignore junk', () => {
  const ddb = { walk: 35 };
  assert.deepEqual(overrideUpdates(ddb, 'walk', '40'), { 'ddb/overrides/walk': 40, speed: 40 });
  assert.deepEqual(overrideUpdates(ddb, 'walk', ''), { 'ddb/overrides/walk': null, speed: 35 });
  assert.deepEqual(overrideUpdates(ddb, 'hpMax', '27.6'), { 'ddb/overrides/hpMax': 28 });
  assert.equal(overrideUpdates(ddb, 'walk', 'fast'), null);
});

test('avatarUrl: D&D Beyond portraits only, asked for at 300 px', () => {
  const url = 'https://www.dndbeyond.com/avatars/60546/345/1581111423-103738151.jpeg?width=150&height=150&fit=crop&quality=95&auto=webp';
  assert.equal(avatarUrl({ decorations: { avatarUrl: url } }),
    'https://www.dndbeyond.com/avatars/60546/345/1581111423-103738151.jpeg?width=300&height=300&fit=crop&quality=95&auto=webp');
  assert.equal(avatarUrl({ decorations: { avatarUrl: null } }), null);
  assert.equal(avatarUrl({}), null);
  assert.equal(avatarUrl({ decorations: { avatarUrl: 'https://evil.example/avatars/1.png' } }), null);
  assert.equal(avatarUrl({ decorations: { avatarUrl: 'https://www.dndbeyond.com/avatars/1.png" onerror="x' } }), null);
});

test('summarize and syncUpdates carry the portrait (null clears it)', () => {
  const url = 'https://www.dndbeyond.com/avatars/1/2/3.jpeg';
  assert.equal(summarize({ ...seth, decorations: { avatarUrl: url } }).avatar, url);
  assert.equal(syncUpdates({}, summarize(seth), '1', 1)['ddb/avatar'], null);
});

test('tokenImage: the D&D Beyond portrait unless the player chose their own', () => {
  const ch = { imageB64: 'data:image/png;base64,AAA', ddb: { avatar: 'https://www.dndbeyond.com/avatars/1.jpeg' } };
  assert.equal(tokenImage(ch), ch.ddb.avatar);
  assert.equal(tokenImage({ ...ch, imageChoice: 'own' }), ch.imageB64);
  assert.equal(tokenImage({ imageB64: ch.imageB64 }), ch.imageB64);
  assert.equal(tokenImage({ ...ch, ddb: { avatar: null } }), ch.imageB64);
});

test('attackText and hpText', () => {
  assert.equal(attackText({ name: 'Acupuncture Needle', range: 20, long: 60, act: 'A' }), 'Acupuncture Needle · 20/60 ft · action');
  assert.equal(attackText({ name: 'Sacred Flame', range: 60, long: null, act: 'A', save: true }), 'Sacred Flame · 60 ft · action · save');
  assert.equal(hpText({ hpCur: 30, hpMax: 38, hpTemp: 0 }), '30/38 HP');
  assert.equal(hpText({ hpCur: 30, hpMax: 38, hpTemp: 5 }), '30/38 HP (+5 temp)');
});

test('actionList: every action grouped by activation, attacks linked once', () => {
  const list = actionList(seth);
  const byName = Object.fromEntries(list.map(a => [a.name, a]));
  assert.deepEqual(byName['Flurry of Blows'], { key: 'a-74185', name: 'Flurry of Blows', act: 'BA', attack: 'a-74185' });
  assert.deepEqual(byName['Patient Defense'], { key: 'a-74188', name: 'Patient Defense', act: 'BA', attack: null });
  assert.equal(byName['Deflect Missiles'].act, 'R');
  assert.equal(byName['Ki Points'].act, 'S');
  assert.equal(byName['Kung Fu jab'].attack, 'a-55399');  // renamed action that is an attack
  assert.equal(byName['Mantis Kick'].attack, 'u-1');
  assert.equal(new Set(list.map(a => a.key)).size, list.length);
  assert.ok(attacks(seth).every(a => list.some(x => x.attack === a.key)));
});

test('actionList: skips unnamed actions; no actions → attacks only', () => {
  const noName = { ...seth, actions: { class: [{ id: '5', name: '', activation: { activationType: 1 } }, { id: '6', name: 'Dash', activation: { activationType: 1 } }] } };
  assert.deepEqual(actionList(noName).filter(a => !a.attack), [{ key: 'a-6', name: 'Dash', act: 'A', attack: null }]);
  const none = actionList({ ...seth, actions: undefined });
  assert.deepEqual(none.map(a => a.attack), attacks({ ...seth, actions: undefined }).map(a => a.key));
});

test('boardAttacks: visible attacks in order, or one Unarmed Strike when unlinked', () => {
  const stored = syncUpdates({}, summarize(seth), '1', 1)['ddb/attacks'];
  const ch = { ddb: { attacks: stored, hiddenAttacks: { 'u-1': true } } };
  const list = boardAttacks(ch);
  assert.deepEqual(list.map(a => a.key), attacks(seth).map(a => a.key).filter(k => k !== 'u-1'));
  assert.deepEqual(Object.keys(list[0]).sort(), ['act', 'dice', 'key', 'long', 'name', 'range', 'save']);
  assert.deepEqual(boardAttacks({}), [{ key: 'u-1', name: 'Unarmed Strike', range: 5, long: null, act: 'A', save: false }]);
});

test('syncUpdates stores ddb/actions as a map with order; failed or missing actions are not written', () => {
  const u = syncUpdates({}, summarize(seth), '1', 1);
  const list = actionList(seth);
  assert.deepEqual(Object.keys(u['ddb/actions']), list.map(a => a.key));
  assert.deepEqual(u['ddb/actions']['a-74185'], { name: 'Flurry of Blows', act: 'BA', attack: 'a-74185', order: list.findIndex(a => a.key === 'a-74185') });
  assert.equal('ddb/actions' in syncUpdates({}, { ...summarize(seth), actions: undefined }, '1', 1), false);
});

test('newCharacterSheetUpdates: values changed before creating become overrides', () => {
  const s = summarize(seth);
  const same = newCharacterSheetUpdates(s, '1', { walk: 35, hpMax: 38 }, 5);
  assert.equal(same.speed, 35);
  assert.equal(Object.keys(same).some(k => k.startsWith('ddb/overrides')), false);
  const changed = newCharacterSheetUpdates(s, '1', { walk: 40, hpMax: 45 }, 5);
  assert.equal(changed.speed, 40);
  assert.equal(changed['ddb/walk'], 35);
  assert.equal(changed['ddb/overrides/walk'], 40);
  assert.equal(changed['ddb/overrides/hpMax'], 45);
  assert.equal('ddb/overrides/hpMax' in newCharacterSheetUpdates(s, '1', { walk: 35, hpMax: NaN }, 5), false); // box left empty
});

test('attacks: pushes come from the weapon mastery, the rules text and Repelling Blast', () => {
  const sheet = {
    inventory: [{ id: 1, equipped: true, definition: { name: 'Warhammer', filterType: 'Weapon', range: 5, longRange: 5, properties: [{ name: 'Push' }] } }],
    actions: { class: [
      { id: 2, name: 'Telekinetic Shove', description: '<p>The target is moved. You push it 5 feet toward or away from you.</p>', activation: { activationType: 3 }, range: { range: 30 } },
      { id: 3, name: 'Second Wind', description: 'You regain hit points.', activation: { activationType: 3 } },
    ] },
    options: { class: [{ definition: { name: 'Repelling Blast' } }] },
    classSpells: [{ spells: [
      { prepared: true, definition: { id: 4, name: 'Thunderwave', level: 1, requiresSavingThrow: true, modifiers: [{ type: 'damage' }], description: 'On a failed save, a creature takes 2d8 thunder damage and is pushed 10 feet away from you.', range: { origin: 'Self', rangeValue: 15 } } },
      { definition: { id: 5, name: 'Eldritch Blast', level: 0, requiresAttackRoll: true, description: 'A beam of crackling energy.', range: { origin: 'Ranged', rangeValue: 120 } } },
    ] }],
  };
  assert.deepEqual(attacks(sheet).map(a => [a.name, a.range, a.push]), [
    ['Warhammer', 5, 10], ['Unarmed Strike', 5, undefined], ['Telekinetic Shove', 30, 5], ['Thunderwave', 15, 10], ['Eldritch Blast', 120, 10],
  ]);
});

test('attacks: spells that heal, strengthen or weaken', () => {
  const die = { diceCount: 1, diceValue: 8 };
  const spell = (id, name, range, more) => ({ prepared: true, definition: { id, name, level: 1, range, modifiers: [], tags: [], ...more } });
  const touch = { origin: 'Touch' }, self = { origin: 'Self' }, far = { origin: 'Ranged', rangeValue: 60 };
  const list = attacks({ inventory: [], classSpells: [{ spells: [
    spell(1, 'Cure Wounds', touch, { modifiers: [{ type: 'bonus', subType: 'hit-points', die }], tags: ['Healing'] }),
    spell(2, 'Shield', self, { tags: ['Buff'] }),
    spell(3, 'Mass Healing Word', far, { tags: ['Healing'] }),
    spell(4, 'Hold Person', far, { requiresSavingThrow: true, tags: ['Control'] }),
    spell(5, 'Hex', far, { tags: ['Debuff'], modifiers: [{ type: 'damage', die }] }),
    spell(6, 'Knock', far, { tags: ['Utility'] }),
    { ...spell(7, 'Bless', far, { tags: ['Buff'] }), prepared: false },
  ] }] });
  assert.deepEqual(list.slice(1).map(a => [a.name, a.range, a.save, a.help, a.dice]), [
    ['Cure Wounds', 5, false, true, '1d8'], ['Shield', 5, false, true, undefined], ['Mass Healing Word', 60, false, true, undefined],
    ['Hold Person', 60, true, undefined, undefined], ['Hex', 60, false, undefined, '1d8'],
  ]);
});

test('attacks: the sheet\'s damage dice', () => {
  const dice = c => Object.fromEntries(attacks(c).map(a => [a.name, a.dice]));
  // Monk 5: the d6 Martial Arts die beats the Sickle's d4; a Dart is no monk weapon.
  const monk = dice(seth);
  assert.equal(monk['Claws of Fury'], '1d6 + 4');
  assert.equal(monk['Acupuncture Needle'], '1d4 + 4');
  assert.equal(monk['Mantis Kick'], '1d6 + 4');
  assert.equal(monk['Kung Fu jab'], '1d6 + 4');
  // No Martial Arts die with armour on.
  const armoured = structuredClone(seth);
  armoured.inventory.push({ id: 1, equipped: true, definition: { name: 'Shield', filterType: 'Armor', armorTypeId: 4 } });
  assert.equal(dice(armoured)['Claws of Fury'], '1d4');
  assert.equal(dice(armoured)['Mantis Kick'], '0');

  assert.deepEqual(dice(cleric), {
    Glaive: '1d10', Sunhammer: '1d6', Javelin: '1d6', 'Unarmed Strike': '3', 'Breath Weapon': undefined,
    'Sacred Flame': '1d8', 'Guiding Bolt': '4d6', Command: undefined, 'Shocking Grasp': '1d8', 'Toll the Dead': '1d8',
  });
});

test('attacks: dice of versatile weapons, growing cantrips and mixed damage', () => {
  const die = (diceCount, diceValue) => ({ diceCount, diceValue });
  const staff = { name: 'Staff', filterType: 'Weapon', range: 5, damage: die(1, 6), properties: [{ name: 'Versatile', notes: '1d8' }] };
  const oneHanded = { ...staff, name: 'Odd staff', grantedModifiers: [{ type: 'ignore-weapon-property', subType: 'versatile' }] };
  const steps = { higherLevelDefinitions: [{ level: 17, dice: die(4, 8) }, { level: 5, dice: die(2, 8) }, { level: 11, dice: die(3, 8) }] };
  const hit = (subType, d, atHigherLevels) => ({ type: 'damage', subType, die: d, atHigherLevels });
  const spell = (id, name, level, modifiers) => ({ prepared: true, definition: { id, name, level, requiresAttackRoll: true, range: { origin: 'Ranged', rangeValue: 60 }, modifiers } });
  const sheet = level => ({
    classes: [{ level: level - 1 }, { level: 1 }], // the character's level, not one class's
    inventory: [staff, oneHanded].map((definition, id) => ({ id, equipped: true, definition })),
    classSpells: [{ spells: [
      spell(1, 'Burst', 0, [hit('acid', die(1, 8), steps), hit('cold', die(1, 8), steps)]),
      spell(2, 'Bolt', 1, [hit('radiant', die(4, 6), { higherLevelDefinitions: [{ level: 1, dice: die(9, 9) }] })]),
      spell(3, 'Knife', 1, [hit('piercing', die(1, 10)), hit('cold', die(2, 6))]),
    ] }],
  });
  const dice = level => attacks(sheet(level)).map(a => a.dice);
  assert.deepEqual(dice(4), ['1d6 (1d8 two-handed)', '1d6', undefined, '1d8', '4d6', '1d10 + 2d6']);
  assert.equal(dice(5)[3], '2d8');
  assert.equal(dice(16)[3], '3d8');
  assert.equal(attackText({ name: 'Fire Bolt', dice: '2d10', range: 120, long: null, act: 'A' }), 'Fire Bolt · 2d10 · 120 ft · action');
});

// Strength 16, Dexterity 14, Charisma 18; a warlock's spell list unless told otherwise.
const hero = more => ({
  stats: [16, 14, 10, 10, 10, 18].map((value, i) => ({ id: i + 1, value })), modifiers: {}, inventory: [],
  classes: [{ id: 70, level: 5, definition: { spellCastingAbilityId: 6 }, classFeatures: [] }], ...more,
});
const die = (diceCount, diceValue, fixedValue = null) => ({ diceCount, diceValue, fixedValue });
const diceOf = c => attacks(c).map(a => a.dice);

test('attacks: a weapon shows its ability and magic bonus, or none it is unsure of', () => {
  const weapon = (more, item, sheet) => diceOf(hero({ inventory: [{ id: 1, equipped: true, ...item, definition: { name: 'W', filterType: 'Weapon', range: 5, attackType: 1, damage: die(1, 8), ...more } }], ...sheet }))[0];
  const magic = [{ type: 'bonus', subType: 'magic', value: 1 }];
  const fire = [{ type: 'damage', subType: 'fire', die: die(2, 6) }];
  assert.equal(weapon({}), '1d8 + 3');
  assert.equal(weapon({ attackType: 2 }), '1d8 + 2');
  assert.equal(weapon({ attackType: 2, properties: [{ name: 'Finesse' }] }), '1d8 + 3');
  assert.equal(weapon({ properties: [{ name: 'Versatile', notes: '1d10' }] }), '1d8 + 3 (1d10 + 3 two-handed)');
  assert.equal(weapon({ grantedModifiers: magic }), '1d8 + 4');
  assert.equal(weapon({ grantedModifiers: magic, canAttune: true }), '1d8 + 3'); // not attuned
  assert.equal(weapon({ grantedModifiers: fire }), '1d8 + 3 + 2d6');
  assert.equal(weapon({ grantedModifiers: [{ ...fire[0], restriction: 'while ablaze' }] }), '1d8 + 3');
  assert.equal(weapon({ damage: { fixedValue: 1 }, attackType: 2 }), '3');
  assert.equal(weapon({}, {}, { stats: hero().stats.map(s => ({ ...s, value: 8 })) }), '1d8 - 1');
  // Unsure: no kind of attack, customised on the sheet, or perhaps used with Charisma.
  assert.equal(weapon({ attackType: undefined, grantedModifiers: magic }), '1d8');
  assert.equal(weapon({}, {}, { characterValues: [{ typeId: 10, valueId: '1', value: 2 }] }), '1d8');
  assert.equal(weapon({}, {}, { characterValues: [{ typeId: 8, valueId: '1', value: 'Name' }] }), '1d8 + 3');
  assert.equal(weapon({}, {}, { classes: [{ level: 1, classFeatures: [{ definition: { id: 1, name: 'Hex Warrior' } }] }] }), '1d8');
});

test('attacks: unarmed strikes and actions with their bonus', () => {
  assert.deepEqual(diceOf(hero()), ['4']);
  assert.deepEqual(diceOf(hero({ feats: [{ definition: { name: 'Tavern Brawler' } }] })), [undefined]);
  const action = more => diceOf(hero({ actions: { race: [{ id: 1, name: 'Act', attackTypeRange: 1, dice: die(1, 6), abilityModifierStatId: 1, ...more }] } }))[1];
  assert.equal(action({}), '1d6 + 3');
  assert.equal(action({ dice: die(1, 6, 2) }), '1d6 + 5');
  assert.equal(action({ saveStatId: 2 }), '1d6');
});

test('attacks: spells that always hit, hit several times or add a fixed number', () => {
  const spell = (name, level, modifiers, more) => ({ prepared: true, definition: { id: name, name, level, modifiers, range: { origin: 'Ranged', rangeValue: 60 }, ...more } });
  const hit = (d, more) => ({ type: 'damage', die: d, ...more });
  const show = (s, sheet) => attacks(hero({ classSpells: [{ characterClassId: 70, spells: [s] }], ...sheet })).slice(1).map(a => [a.dice, a.range])[0];
  const roll = (...args) => show(...args)[0];
  assert.deepEqual(show(spell('Magic Missile', 1, [hit(die(1, 4, 1))])), ['3 × (1d4 + 1)', 60]);
  assert.deepEqual(show(spell('Cloud of Daggers', 2, [hit(die(4, 4))])), ['4d4', 60]);
  assert.deepEqual(show(spell('Divine Smite', 1, [hit(die(2, 8))], { range: { origin: 'Self' } })), ['2d8', 5]);
  assert.equal(show(spell('Knock', 2, [])), undefined);
  assert.equal(roll(spell('Scorching Ray', 2, [hit(die(2, 6))], { requiresAttackRoll: true })), '3 × 2d6');
  assert.equal(roll(spell('Disintegrate', 6, [hit(die(10, 6, 40))], { requiresSavingThrow: true })), '10d6 + 40');
  const both = 'takes 5d6 <b>Fire</b> damage and 5d6 Radiant damage', choice = 'takes 5d6 damage of a type you choose';
  const pair = [hit(die(5, 6)), hit(die(5, 6))];
  assert.equal(roll(spell('Flame Strike', 5, pair, { description: both })), '5d6 + 5d6');
  assert.equal(roll(spell('Burst', 5, pair, { description: choice })), '5d6');
  const toll = 'or take 1d8 Necrotic damage. If it is hurt, it instead takes 1d12 Necrotic damage.';
  assert.equal(roll(spell('Toll the Dead', 0, [hit(die(1, 8)), hit(die(1, 12))], { description: toll })), '1d8');
  // The beams grow with the character's level, whatever the sheet's steps say.
  const blast = spell('Eldritch Blast', 0, [hit(die(1, 10), { atHigherLevels: { higherLevelDefinitions: [{ level: 5, dice: die(2, 10) }] } })], { requiresAttackRoll: true });
  const agonizing = description => ({ options: { class: [{ definition: { name: 'Agonizing Blast', description } }] } });
  const at = level => ({ classes: [{ id: 70, level }] });
  assert.deepEqual([1, 5, 11, 17].map(l => roll(blast, at(l))), ['1d10', '2 × 1d10', '3 × 1d10', '4 × 1d10']);
  assert.equal(roll(blast, agonizing('When you cast eldritch blast, add your Charisma modifier')), '2 × (1d10 + 4)');
  assert.equal(roll(blast, agonizing('Choose one of your known Warlock cantrips')), '2 × 1d10');
  const cure = spell('Cure Wounds', 1, [{ type: 'bonus', subType: 'hit-points', usePrimaryStat: true, die: die(2, 8) }]);
  assert.equal(roll(cure), '2d8 + 4');
  assert.equal(roll(cure, { classes: [{ id: 71, level: 5 }] }), '2d8'); // whose spell it is isn't clear
});

test('boardActions: the attacks plus a shove; the player\'s own push wins', () => {
  assert.deepEqual(boardActions({}).map(a => [a.name, a.push]), [['Unarmed Strike', undefined], ['Shove', 5]]);
  const ch = { attackPush: { 'u-1': 15, shove: 0 } };
  assert.deepEqual(boardActions(ch).map(a => [a.name, a.push]), [['Unarmed Strike', 15], ['Shove', undefined]]);
  assert.equal(attackText(SHOVE), 'Shove · 5 ft · action · save · push 5 ft');
});

test('boardActions: the player\'s own range, roll and sound win; deleted skills are left out', () => {
  const longbow = { name: 'Longbow', range: 150, long: 600, dice: '1d8', act: 'A', save: false, order: 0 };
  const own = edits => boardActions({ ddb: { attacks: { w: longbow } }, attackEdits: { w: edits } })[0];
  assert.deepEqual(own({ dice: '1d8 + 4', sound: 'zap' }), { key: 'w', name: 'Longbow', range: 150, long: 600, act: 'A', save: false, dice: '1d8 + 4', sound: 'zap' });
  assert.deepEqual([own({ range: 60 }).range, own({ range: 60 }).long], [60, null]); // an own range without a long one
  assert.equal('dice' in own({ dice: '' }), false);
  assert.deepEqual(boardActions({ attackHidden: { shove: true } }).map(a => a.key), ['u-1']);
});
