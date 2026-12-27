// Turns D&D Beyond character JSON into the few numbers the board uses.
// Every rule, and the evidence for it, is in docs/ddb-calculations.md.
// Pure: no DOM, no Firebase, so node --test covers it.
import { cleanPush, pushFeet } from './knockback.js';
import { areaText, actionArea, cleanArea, fromSelf, spellArea } from './area.js';

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']; // DDB stat ids 1–6
const ACTIVATION = { 1: 'A', 3: 'BA', 4: 'R' }; // anything else is 'S' (special)
const PLAIN = ['', null];
const HEAVY_ARMOR_RESTRICTION = 'while you aren’t wearing heavy armor'; // DDB uses a curly apostrophe
const SHIELD = 4; // armorTypeId

export function parseCharacterId(input) {
  const text = String(input ?? '').trim();
  if (/^\d+$/.test(text)) return text;
  const match = text.match(/dndbeyond\.com\/(?:profile\/[^/]+\/)?characters\/(\d+)/i);
  return match ? match[1] : null;
}

export const abilityMod = score => Math.floor((score - 10) / 2);

const sum = values => values.reduce((a, b) => a + b, 0);
const num = value => Number(value) || 0;

// restrictions = null accepts any restriction text.
function pick(list, type, subTypes, restrictions = PLAIN) {
  return list.filter(m => m.type === type && subTypes.includes(m.subType)
    && (!restrictions || restrictions.includes(m.restriction ?? null)));
}

function itemIsActive(item) {
  const d = item.definition;
  return (!d.canEquip && !d.canAttune && !d.isConsumable)
    || (item.isAttuned && (item.equipped || !d.canEquip))
    || (!d.canAttune && item.equipped);
}

// The modifiers that count (docs/ddb-calculations.md §1).
export function countedModifiers(c) {
  const featureIds = new Set(c.classes.flatMap(k => (k.classFeatures || []).map(f => f.definition.id)));
  const optionIds = new Set((c.options?.class || []).map(o => o.componentId));
  const cls = (c.modifiers.class || []).filter(m => featureIds.has(m.componentId) || optionIds.has(m.componentId));
  const items = c.inventory.filter(itemIsActive).flatMap(i => i.definition.grantedModifiers || []);
  const race = c.modifiers.race || [];
  const background = c.modifiers.background || [];
  const feat = c.modifiers.feat || [];
  const backgroundGivesScores = (c.background?.definition?.grantedFeats || [])
    .some(g => (g.name || '').includes('Ability Score'));
  return {
    cls,
    race,
    all: [...cls, ...race, ...background, ...feat, ...items],
    forScores: [...cls, ...background, ...feat, ...items, ...(backgroundGivesScores ? [] : race)],
  };
}

// §2. Returns { strength: 8, dexterity: 18, … }.
export function abilityScores(c, mods = countedModifiers(c)) {
  const scores = {};
  ABILITIES.forEach((name, index) => {
    const id = index + 1;
    const stat = list => num(list?.find(s => s.id === id)?.value);
    const bonus = sum(pick(mods.forScores, 'bonus', [`${name}-score`])
      .filter(m => Number.isInteger(m.value)).map(m => m.value));
    const cap = 20 + sum(pick(mods.all, 'bonus', ['ability-score-maximum'])
      .filter(m => m.statId === id).map(m => num(m.value)));
    const setTo = Math.max(0, ...pick(mods.forScores, 'set', [`${name}-score`], [...PLAIN, 'if not already higher'])
      .filter(m => Number.isInteger(m.value)).map(m => m.value));
    const score = Math.max(Math.min(cap, stat(c.stats) + bonus) + stat(c.bonusStats), setTo);
    scores[name] = stat(c.overrideStats) || score;
  });
  return scores;
}

// §3. Returns { max, cur, temp }.
export function hitPoints(c, scores, mods = countedModifiers(c)) {
  const level = sum(c.classes.map(k => k.level));
  const perLevel = sum(pick(mods.all, 'bonus', ['hit-points-per-level']).map(m => {
    const owner = c.classes.find(k => (k.classFeatures || []).some(f => f.definition.id === m.componentId));
    return num(m.value) * (owner ? owner.level : level);
  }));
  const max = (c.overrideHitPoints || c.baseHitPoints + abilityMod(scores.constitution) * level + perLevel)
    + num(c.bonusHitPoints);
  return { max, cur: Math.max(0, max - num(c.removedHitPoints)), temp: num(c.temporaryHitPoints) };
}

// §4. Walk speed in feet.
export function walkSpeed(c, mods = countedModifiers(c)) {
  const wearingHeavy = c.inventory.some(i => i.equipped && i.definition.type === 'Heavy Armor');
  const allowed = [...PLAIN, 'unless your speed is already higher', ...(wearingHeavy ? [] : [HEAVY_ARMOR_RESTRICTION])];
  let walk = num(c.race.weightSpeeds.normal.walk);
  for (const m of pick(mods.race, 'set', ['innate-speed-walking'], null)) walk = Math.max(walk, num(m.value));
  walk += sum(pick(mods.all, 'bonus', ['speed', 'speed-walking'], allowed).map(m => num(m.value)));
  const armored = c.inventory.some(i => i.equipped && i.definition.armorClass && i.definition.armorTypeId !== SHIELD);
  if (!armored) walk += sum(pick(mods.cls, 'bonus', ['unarmored-movement'], null).map(m => num(m.value)));
  for (const m of pick(mods.all, 'set', ['innate-speed-walking'], allowed)) walk = Math.max(walk, num(m.value));
  const custom = (c.customSpeeds || []).find(s => s.movementId === 1 && s.distance);
  return custom ? custom.distance : walk;
}

// §5. Running-start jump distances in feet.
export function jump(strength) {
  return { long: strength, high: Math.max(0, 3 + abilityMod(strength)) };
}

const hasDamage = definition => (definition.modifiers || []).some(m => m.type === 'damage');
const isHealing = m => m.type === 'bonus' && ['hit-points', 'temporary-hit-points'].includes(m.subType);
const tagged = (definition, ...tags) => (definition.tags || []).some(t => tags.includes(t));
// A spell for your own side: it heals or strengthens, and nobody has to resist it.
const isHelp = d => !d.requiresAttackRoll && !d.requiresSavingThrow && !hasDamage(d)
  && ((d.modifiers || []).some(isHealing) || tagged(d, 'Healing', 'Buff'));

// "1d8" from one of the sheet's dice, without any bonus; '' when it has none.
const diceText = d => (d?.diceCount && d?.diceValue ? `${d.diceCount}d${d.diceValue}` : '');
// "1d8 + 3": dice (or none) and a fixed number.
const plus = (dice, n) => (!dice ? String(Math.max(0, n)) : n ? `${dice} ${n < 0 ? '-' : '+'} ${Math.abs(n)}` : dice);
// "10d6 + 40": the sheet's dice with the fixed number that belongs to them.
const rollText = (d, bonus = 0) => (diceText(d) ? plus(diceText(d), num(d.fixedValue) + bonus) : '');
const averageRoll = d => num(d?.diceCount) * (num(d?.diceValue) + 1) / 2 + num(d?.fixedValue);
const biggerDie = (a, b) => (averageRoll(b) > averageRoll(a) ? b : a);
const parseDie = text => { const m = /^(\d+)d(\d+)$/.exec(text || ''); return m && { diceCount: Number(m[1]), diceValue: Number(m[2]) }; };

// The ability modifiers by D&D Beyond id (1 STR … 6 CHA), or null when the
// sheet can't tell them: then no bonus is shown rather than a wrong one.
function abilityMods(c) {
  if (!c.stats?.length) return null;
  try {
    const scores = abilityScores(c);
    return Object.fromEntries(ABILITIES.map((name, index) => [index + 1, abilityMod(scores[name])]));
  } catch { return null; }
}

const featuresOf = c => (c.classes || []).flatMap(k => (k.classFeatures || [])
  .filter(f => !(f.definition?.requiredLevel > k.level)));

// The Martial Arts die a monk may use instead of a smaller one; null for anyone
// else, and in armour or with a shield.
function martialArtsDie(c) {
  if (c.inventory.some(i => i.equipped && i.definition.armorTypeId)) return null;
  const die = featuresOf(c).find(f => f.definition?.name === 'Martial Arts')?.levelScale?.dice;
  return diceText(die) ? die : null;
}

// The best ability a class lets a character use for weapons instead of Strength
// or Dexterity. The sheet doesn't say for which weapon, so weaponBonus gives up
// when this one would be higher.
function otherWeaponMod(c, mods) {
  const names = featuresOf(c).map(f => f.definition?.name);
  const blade = (c.options?.class || []).some(o => o.definition?.name === 'Pact of the Blade' && /charisma/i.test(o.definition.description || ''));
  return Math.max(-Infinity, ...(names.includes('Hex Warrior') || blade ? [mods[6]] : []), ...(names.includes('Battle Ready') ? [mods[4]] : []));
}

const isWorking = item => !item.definition.canAttune || item.isAttuned; // its magic, that is

// The fixed number added to a weapon's damage: ability and magic. null when the
// sheet doesn't settle it.
function weaponBonus(c, item, mods, martial) {
  const d = item.definition;
  if (!mods) return null;
  // Customised on the sheet in a way the board doesn't read (8 is the name, 9 the notes).
  if ((c.characterValues || []).some(v => String(v.valueId) === String(item.id) && v.typeId !== 8 && v.typeId !== 9 && v.value)) return null;
  const either = (d.properties || []).some(p => p.name === 'Finesse') || (d.isMonkWeapon && martial);
  const mod = either ? Math.max(mods[1], mods[2]) : { 1: mods[1], 2: mods[2] }[d.attackType]; // 1 melee, 2 ranged
  if (mod === undefined || otherWeaponMod(c, mods) > mod) return null;
  return mod + (isWorking(item) ? sum(pick(d.grantedModifiers || [], 'bonus', ['magic']).map(m => num(m.value))) : 0);
}

// "1d6 + 3", or "1d8 + 3 (1d10 + 3 two-handed)" for a versatile weapon, and a
// magic weapon's own extra dice: "1d8 + 3 + 2d6".
function weaponDice(item, bonus, martial) {
  const d = item.definition, granted = d.grantedModifiers || [];
  const best = die => (d.isMonkWeapon && martial && die ? biggerDie(die, martial) : die);
  const text = die => rollText(best(die), bonus ?? 0);
  // A blowgun deals 1, without dice.
  const one = text(d.damage) || (d.damage?.fixedValue ? plus('', d.damage.fixedValue + (bonus ?? 0)) : '');
  const ignored = granted.some(m => m.type === 'ignore-weapon-property' && m.subType === 'versatile');
  const two = ignored ? '' : text(parseDie((d.properties || []).find(p => p.name === 'Versatile')?.notes));
  const extra = isWorking(item) ? granted.filter(m => m.type === 'damage' && PLAIN.includes(m.restriction ?? null)).map(m => rollText(m.die || m.dice)) : [];
  return [one && two && two !== one ? `${one} (${two} two-handed)` : one, ...extra].filter(Boolean).join(' + ');
}

// Anyone's plain Unarmed Strike deals 1 + Strength. A feat or fighting style
// that gives it a die isn't read, so those show nothing.
function unarmedDice(c, mods, martial) {
  if (martial) return rollText(martial, mods ? Math.max(mods[1], mods[2]) : 0);
  const better = [...(c.feats || []), ...(c.options?.class || []), ...(c.options?.feat || [])]
    .some(o => /tavern brawler|unarmed fighting/i.test(o.definition?.name || ''));
  return mods && !better ? plus('', 1 + mods[1]) : '';
}

// Spells that hit several times, each with its own roll, at their own level.
const HITS = {
  'Eldritch Blast': level => 1 + [5, 11, 17].filter(l => level >= l).length,
  'Magic Missile': () => 3,
  'Scorching Ray': () => 3,
};

// A cantrip's dice at the character's level; any other spell's at its own
// level. Equal dice are a choice of damage type and count once, unless the
// spell's text says it deals both. A healing spell's are what it heals.
// bonus: a fixed number for every hit (Agonizing Blast). ability: the
// spellcasting modifier, added where the sheet says so.
function spellDice(d, level, bonus = 0, ability = 0) {
  const text = String(d.description || '').replace(/<[^>]*>/g, '');
  const instead = /instead takes? (\d+d\d+)/i.exec(text)?.[1]; // Toll the Dead's d12, against a hurt target
  const hits = Object.hasOwn(HITS, d.name) ? HITS[d.name](level) : 1;
  const all = (d.modifiers || []).filter(isHelp(d) ? isHealing : m => m.type === 'damage').filter(m => diceText(m.die));
  const used = all.length > 1 ? all.filter(m => diceText(m.die) !== instead) : all;
  const rolls = used.map(m => {
    const steps = d.level === 0 && hits === 1 && d.name !== 'Eldritch Blast' ? m.atHigherLevels?.higherLevelDefinitions || [] : []; // its beams grow, not its dice
    const die = steps.filter(s => s.level <= level).map(s => s.dice).reduce(biggerDie, m.die);
    return rollText(die, bonus + (m.usePrimaryStat ? ability : 0));
  });
  const different = [...new Set(rolls)];
  const die = diceText(used[0]?.die);
  const both = different.length === 1 && rolls.length > 1 && new RegExp(`${die} \\w+ damage,? (?:and|plus) ${die} \\w+ damage`, 'i').test(text);
  const total = (both ? [different[0], different[0]] : different).join(' + ');
  return hits > 1 && total ? `${hits} × ${/ /.test(total) ? `(${total})` : total}` : total;
}

// §6. Returns [{ key, name, range, long, act, save, push?, dice?, area?, help? }] in sheet order.
// push: feet it pushes the target away; left out when it doesn't.
// dice: the damage as text, with its fixed bonuses; left out when the sheet has none.
// area: what it covers (area.js); left out when it has one target.
// help: true for a spell that heals or strengthens; else left out.
export function attacks(c) {
  const renames = new Map((c.characterValues || []).filter(v => v.typeId === 8).map(v => [String(v.valueId), v.value]));
  const nameOf = (id, fallback) => renames.get(String(id)) || fallback;
  const list = [];
  const add = (key, name, range, long, act, { dice, save = false, push = 0, area = null, help = false } = {}) =>
    list.push({ key, name, range, long: long || null, act, save, ...(push ? { push } : {}), ...(dice ? { dice } : {}), ...(area ? { area } : {}), ...(help ? { help } : {}) });
  const martial = martialArtsDie(c), mods = abilityMods(c);
  const level = sum((c.classes || []).map(k => num(k.level)));
  const agonizing = (c.options?.class || []).some(o => o.definition?.name === 'Agonizing Blast' && /eldritch blast/i.test(o.definition.description || ''));
  const repelling = (c.options?.class || []).some(o => o.definition?.name === 'Repelling Blast');

  for (const item of c.inventory) {
    const d = item.definition;
    if (!item.equipped || d.filterType !== 'Weapon') continue;
    const range = d.range || 5;
    const reach = (d.properties || []).some(p => p.name === 'Reach') && range === 5 ? 5 : 0;
    const long = d.longRange && d.longRange !== d.range ? d.longRange + reach : null;
    const push = (d.properties || []).some(p => p.name === 'Push') ? 10 : 0; // the weapon mastery
    add(`w-${item.id}`, nameOf(item.id, d.name), range + reach, long, 'A', { dice: weaponDice(item, weaponBonus(c, item, mods, martial), martial), push });
  }
  add('u-1', nameOf(1, 'Unarmed Strike'), 5, null, 'A', { dice: unarmedDice(c, mods, martial) });
  for (const actions of Object.values(c.actions || {})) {
    for (const a of actions || []) {
      const push = pushFeet(a.description) || pushFeet(a.snippet);
      const area = actionArea(a.range);
      if (a.attackTypeRange !== 1 && a.attackTypeRange !== 2 && !push && !(area && diceText(a.dice))) continue;
      // An attack adds its ability; something a target saves against doesn't.
      const attackRoll = mods && a.attackTypeRange && !area && !a.saveStatId;
      const bonus = !attackRoll ? 0 : a.isMartialArts ? Math.max(mods[1], mods[2]) : mods[a.abilityModifierStatId] || 0;
      const long = a.range?.longRange && a.range.longRange !== a.range.range ? a.range.longRange : null;
      add(`a-${a.id}`, nameOf(a.id, a.name), a.range?.range || (fromSelf(area) ? area.size : 5), long, ACTIVATION[a.activation?.activationType] || 'S', { dice: rollText(diceText(a.dice) ? a.dice : a.isMartialArts ? martial : null, bonus), push, area, save: Boolean(area && a.saveStatId) });
    }
  }
  const spells = [
    ...(c.classSpells || []).flatMap(cs => {
      const owner = (c.classes || []).find(k => k.id === cs.characterClassId && k.id !== undefined);
      const ability = owner?.definition?.spellCastingAbilityId || owner?.subclassDefinition?.spellCastingAbilityId;
      return (cs.spells || []).map(s => ({ s, ability, fromClass: true }));
    }),
    ...Object.values(c.spells || {}).flatMap(group => (group || []).map(s => ({ s, ability: s.spellCastingAbilityId, fromClass: false }))),
  ];
  for (const { s, ability, fromClass } of spells) {
    const d = s.definition;
    const save = Boolean(!d.requiresAttackRoll && d.requiresSavingThrow), help = isHelp(d);
    const push = pushFeet(d.description) || (repelling && d.name === 'Eldritch Blast' ? 10 : 0);
    if (!d.requiresAttackRoll && !save && !push && !help && !hasDamage(d) && !tagged(d, 'Debuff')) continue;
    if (fromClass && !(d.level === 0 || s.prepared || s.alwaysPrepared)) continue;
    const r = d.range || {}, area = spellArea(d);
    const range = r.origin === 'Ranged' ? r.rangeValue : r.origin === 'Touch' ? 5 : r.origin === 'Self' ? r.rangeValue || area?.size || (help || hasDamage(d) ? 5 : null) : null;
    if (!range) continue;
    const activation = s.activation?.activationType ?? d.activation?.activationType;
    add(`s-${d.id}`, nameOf(d.id, d.name), range, null, ACTIVATION[activation] || 'S', { dice: spellDice(d, level, agonizing && d.name === 'Eldritch Blast' ? mods?.[6] : 0, mods?.[ability]), save, push, area, help });
  }
  return list;
}

// §6. Everything the character can do in play, for the card: [{ key, name,
// act, attack }] in sheet order (weapons, unarmed strike, `actions.*`, then
// attack spells). `attack` is the attack's key, or null for a plain action.
// An action that is also an attack (attackTypeRange 1/2) is listed once, as
// that attack. Entries without a name are skipped.
export function actionList(c) {
  const byKey = new Map(attacks(c).map(a => [a.key, a]));
  const renames = new Map((c.characterValues || []).filter(v => v.typeId === 8).map(v => [String(v.valueId), v.value]));
  const list = [];
  const add = (key, name, act, attack) => { if (name) list.push({ key, name, act, attack }); };
  const addAttack = key => { const a = byKey.get(key); add(key, a.name, a.act, key); };
  for (const key of byKey.keys()) if (key[0] === 'w' || key[0] === 'u') addAttack(key);
  for (const actions of Object.values(c.actions || {})) {
    for (const a of actions || []) {
      const key = `a-${a.id}`;
      if (byKey.has(key)) { addAttack(key); continue; }
      add(key, renames.get(String(a.id)) || a.name, ACTIVATION[a.activation?.activationType] || 'S', null);
    }
  }
  for (const key of byKey.keys()) if (key[0] === 's') addAttack(key);
  return list;
}

// What the card and aiming use: the character's visible attacks, or one
// Unarmed Strike when the character has no synced attacks.
export function boardAttacks(ch) {
  const synced = ch?.ddb?.attacks;
  if (!synced) return [{ key: 'u-1', name: 'Unarmed Strike', range: 5, long: null, act: 'A', save: false }];
  return Object.entries(synced)
    .filter(([key]) => !ch.ddb.hiddenAttacks?.[key])
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key, { order, ...attack }]) => ({ key, ...attack }));
}

// Anyone can shove: 5 ft, to a creature next to them.
export const SHOVE = Object.freeze({ key: 'shove', name: 'Shove', range: 5, long: null, act: 'A', save: true, push: 5 });

// What the player changed on a skill's card (attackEdits/<key>, see skillEdit
// in attack.js) over what the sheet says. An own range brings its own long
// range, or none.
function withEdits(attack, edits) {
  if (!edits) return attack;
  const { dice, area: sheetArea, ...rest } = attack;
  const area = edits.area ? cleanArea(edits.area) : sheetArea; // { shape: 'none' }: the player took it off
  const text = typeof edits.dice === 'string' ? edits.dice : dice;
  return {
    ...rest, ...(text ? { dice: text } : {}), ...(edits.sound ? { sound: edits.sound } : {}), ...(area ? { area } : {}),
    ...(Number(edits.range) >= 5 ? { range: Number(edits.range), long: Number(edits.long) || null } : {}),
  };
}

// Everything a character can aim at a target: its attacks and a shove, with
// the player's own changes and pushes (attackPush/<key>, feet; 0 = none) and
// without the skills they deleted (attackHidden/<key>).
export function boardActions(ch) {
  return [...boardAttacks(ch), SHOVE].filter(a => !ch?.attackHidden?.[a.key]).map(sheet => {
    const a = withEdits(sheet, ch?.attackEdits?.[sheet.key]);
    const own = ch?.attackPush?.[a.key];
    if (!Number.isFinite(own)) return a;
    const { push, ...rest } = a;
    return cleanPush(own) ? { ...rest, push: cleanPush(own) } : rest;
  });
}

// The character's D&D Beyond portrait, or null. Only DDB's own avatar host is
// accepted, because the URL goes straight into an <img src>. DDB sends a
// 150 px crop; 300 px stays sharp on a zoomed-in token.
const AVATAR = /^https:\/\/www\.dndbeyond\.com\/avatars\/[\w\-./]+(\?[\w\-.=&%]*)?$/;
export function avatarUrl(c) {
  const url = c?.decorations?.avatarUrl;
  if (typeof url !== 'string' || !AVATAR.test(url)) return null;
  return url.replace('width=150&height=150', 'width=300&height=300');
}

// Everything the board stores, one field at a time: a rule that throws on an
// unexpected build loses only its own field (listed in `failed`).
export function summarize(c) {
  const failed = [];
  const attempt = (field, fn) => { try { return fn(); } catch { failed.push(field); return undefined; } };
  const mods = attempt('modifiers', () => countedModifiers(c));
  const scores = mods && attempt('scores', () => abilityScores(c, mods));
  return {
    name: attempt('name', () => String(c.name).trim()),
    avatar: avatarUrl(c),
    walk: mods ? attempt('walk', () => walkSpeed(c, mods)) : undefined,
    jump: scores ? attempt('jump', () => jump(scores.strength)) : undefined,
    hp: scores ? attempt('hp', () => hitPoints(c, scores, mods)) : undefined,
    attacks: attempt('attacks', () => attacks(c)),
    actions: attempt('actions', () => actionList(c)),
    failed,
  };
}

// What the board shows: a player's override wins over the synced value.
export function effective(ddb) {
  const o = ddb?.overrides || {};
  const pickNum = (override, synced) => (override ?? null) !== null ? override : synced ?? null;
  const hpMax = pickNum(o.hpMax, ddb?.hp?.max);
  return {
    walk: pickNum(o.walk, ddb?.walk),
    jumpLong: pickNum(o.jumpLong, ddb?.jump?.long),
    jumpHigh: pickNum(o.jumpHigh, ddb?.jump?.high),
    hpMax,
    hpCur: hpMax === null ? null : Math.min(ddb?.hp?.cur ?? hpMax, hpMax),
    hpTemp: ddb?.hp?.temp ?? 0,
  };
}

// "just now", "3 min ago", "2 h ago", "5 days ago".
// The picture a character's token shows: the D&D Beyond portrait, unless the
// player picked their own picture after linking.
export function tokenImage(ch) {
  return ch?.imageChoice !== 'own' && ch?.ddb?.avatar ? ch.ddb.avatar : ch?.imageB64;
}

// "38/38 HP" or "30/38 HP (+5 temp)", from effective().
export function hpText(eff) {
  return `${eff.hpCur}/${eff.hpMax} HP${eff.hpTemp ? ` (+${eff.hpTemp} temp)` : ''}`;
}

const ACT_LABEL = { A: 'action', BA: 'bonus action', R: 'reaction', S: 'special' };
// "5 ft", or "20/60 ft": normal range / long range. The first is not a minimum.
// With an area: "150 ft · 20 ft radius", or "15 ft cone" from the attacker.
export function rangeText(a) {
  const area = areaText(a.area);
  return [area && fromSelf(a.area) ? '' : `${a.long ? `${a.range}/${a.long}` : a.range} ft`, area].filter(Boolean).join(' · ');
}

// "Fire Bolt · 1d10 · 120 ft · action" (caller escapes it). withAct false
// leaves out "· action" where a heading already says it.
export function attackText(a, withAct = true) {
  return `${a.name}${a.dice ? ` · ${a.dice}` : ''} · ${rangeText(a)}${withAct ? ` · ${ACT_LABEL[a.act] || ''}` : ''}${a.save ? ' · save' : ''}${a.push ? ` · push ${a.push} ft` : ''}`;
}

export function ago(then, now = Date.now()) {
  const minutes = Math.floor((now - then) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

// ---- Firebase updates (relative to campaigns/<cid>/characters/<charId>) ----

// One multi-path update for a sync. Keeps the player's hidden-attack choices
// and overrides; drops hidden flags for attacks that no longer exist; keeps
// the previous value of any field summarize couldn't read; re-derives `speed`
// (the ruler's single source) from the effective walk speed.
export function syncUpdates(prev, summary, id, now = Date.now()) {
  const updates = { 'ddb/id': id, 'ddb/syncedAt': now };
  for (const field of ['name', 'avatar', 'walk', 'jump', 'hp']) {
    if (summary[field] !== undefined) updates[`ddb/${field}`] = summary[field];
  }
  if (summary.attacks !== undefined) {
    const map = {};
    summary.attacks.forEach(({ key, ...attack }, order) => { map[key] = { ...attack, order }; });
    updates['ddb/attacks'] = map;
    for (const key of Object.keys(prev?.hiddenAttacks || {})) {
      if (!map[key]) updates[`ddb/hiddenAttacks/${key}`] = null;
    }
  }
  if (summary.actions !== undefined) {
    const map = {};
    summary.actions.forEach(({ key, ...action }, order) => { map[key] = { ...action, order }; });
    updates['ddb/actions'] = map;
  }
  const walk = effective({ ...prev, walk: updates['ddb/walk'] ?? prev?.walk }).walk;
  if (walk !== null) updates.speed = walk;
  return updates;
}

// A character created from a sheet. What the player changed on the way
// (typed: {walk, hpMax}) is kept as an override, so a resync can't undo it.
export function newCharacterSheetUpdates(summary, id, typed, now = Date.now()) {
  const overrides = {};
  if (typed.walk !== summary.walk) overrides.walk = typed.walk;
  if (summary.hp && typed.hpMax > 0 && typed.hpMax !== summary.hp.max) overrides.hpMax = Math.round(typed.hpMax);
  const updates = syncUpdates({ overrides }, summary, id, now);
  for (const [field, value] of Object.entries(overrides)) updates[`ddb/overrides/${field}`] = value;
  return updates;
}

// A player typed into (or cleared) an override box. Empty → back to synced.
export function overrideUpdates(ddb, field, raw) {
  const text = String(raw ?? '').trim();
  const value = text === '' ? null : Math.max(0, Math.round(Number(text)));
  if (Number.isNaN(value)) return null; // not a number: ignore the edit
  const updates = { [`ddb/overrides/${field}`]: value };
  if (field === 'walk') updates.speed = value ?? ddb?.walk ?? null;
  return updates;
}
