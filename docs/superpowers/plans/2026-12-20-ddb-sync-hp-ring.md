# D&D Beyond Sync and Health Ring (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Model note:** dispatch implementation subagents on a cheap model (sonnet); the orchestrator reviews between tasks.

**Goal:** Players link their D&D Beyond character; the board stores its walk speed, jump, HP and attack list, and draws a round health bar on the token.

**Architecture:** A tiny Cloudflare Worker passes D&D Beyond's character JSON through with a CORS header. All maths lives in one pure module (`js/ddb.js`, tested with `node:test`) that follows `docs/ddb-calculations.md`; it also builds the Firebase multi-path updates. A thin browser module (`js/ddbSync.js`) fetches, calls the pure code, and writes through `store.js`. The token layer draws an SVG ring from `js/hpRing.js`; the character panel and DM roster get link/resync controls.

**Tech Stack:** Vanilla ES modules (no build step), Firebase Realtime Database (CDN SDK v10), Cloudflare Workers (free plan, deployed with `npx wrangler`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-ddb-sync-hp-ring-design.md`. Rules: `docs/ddb-calculations.md`. Read both before starting.

**Conventions for every task:**
- Run tests with `node --test` from the repo root (Node ≥ 20). Do **not** pass a folder: Node 25 rejects `node --test tests/`.
- Commit after every green step with the message given in the task. Don't push until Task 9.
- Never add dependencies, bundlers or frameworks. `npx wrangler` is a deploy tool run on demand, not a dependency; don't add it to `package.json`.
- Every user-facing string that comes from Firebase or D&D Beyond goes through `esc()` before it lands in `innerHTML`.
- "Manual verify" steps: start the board with the `vtt` preview server (`.claude/launch.json`, serves the repo on `http://localhost:8080`) and, for anything that syncs, run the Worker locally (Task 4, Step 3).

**Already in the repo (committed with this plan):**
- `tests/fixtures/ddb/seth.json`: Seth's real sheet (Lightfoot Halfling Monk 5, 2014 rules), trimmed to the fields the parser reads; no account identifiers.
- `tests/fixtures/ddb/cleric2024.json`: a hand-built 2024 Cleric 3 that exercises rules no real test character covers (background ability scores, Tough, heavy armour, reach weapon, renamed weapon, damage and non-damage save spells, an unprepared spell).

## File map

| File | Status | Responsibility |
|---|---|---|
| `js/ddb.js` | create | Pure: D&D Beyond JSON → board numbers; Firebase update builders |
| `js/hpRing.js` | create | Pure: ring arc maths and SVG markup |
| `workers/ddb-proxy/worker.js` | create | Cloudflare Worker: pass one character lookup through with CORS |
| `workers/ddb-proxy/wrangler.toml` | create | Worker name and entry point |
| `js/ddbSync.js` | create | Browser: fetch through the Worker, write via `store.js` |
| `js/config.js` | modify | Add `ddbProxyUrl` |
| `js/render/tokenLayer.js` | modify | Ring and rich tooltip on linked character tokens |
| `css/app.css` | modify | Ring overlay, inset image, panel styles |
| `js/ui/characterPanel.js` | modify | Link / resync / unlink, overrides, attack list, ring colour |
| `js/ui/dmPanel.js` | modify | ↻ resync button per linked character |
| `tests/ddb.test.js`, `tests/hpRing.test.js`, `tests/ddbProxy.test.js` | create | Unit tests |
| `docs/ddb-proxy-setup.md` | create | One-off Worker deploy steps |
| `docs/manual-test-checklist.md`, `README.md`, `docs/ddb-calculations.md` | modify | Docs |

---

### Task 1: Parser and update builders (`js/ddb.js`)

**Files:**
- Create: `tests/ddb.test.js`, `js/ddb.js`
- Uses: `tests/fixtures/ddb/seth.json`, `tests/fixtures/ddb/cleric2024.json` (already committed)

- [ ] **Step 1: Write the failing tests** — create `tests/ddb.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseCharacterId, abilityScores, hitPoints, walkSpeed, jump, attacks, summarize, effective, ago,
  syncUpdates, overrideUpdates,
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
    { key: 's-9002', name: 'Guiding Bolt', range: 120, long: null, act: 'A', save: false }, // Command (no damage) and
    { key: 's-9010', name: 'Shocking Grasp', range: 5, long: null, act: 'A', save: false }, // unprepared Inflict Wounds left out
    { key: 's-9011', name: 'Toll the Dead', range: 60, long: null, act: 'A', save: true },
  ]);
});

test('summarize keeps the other fields when one rule throws', () => {
  const broken = { ...seth, classSpells: [{ spells: [{ definition: null }] }] };
  const s = summarize(broken);
  assert.deepEqual(s.failed, ['attacks']);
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
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test`
Expected: `tests/ddb.test.js` fails with `ERR_MODULE_NOT_FOUND` for `js/ddb.js`; the existing 21 tests still pass.

- [ ] **Step 3: Write `js/ddb.js`**

```js
// Turns D&D Beyond character JSON into the few numbers the board uses.
// Every rule, and the evidence for it, is in docs/ddb-calculations.md.
// Pure: no DOM, no Firebase, so node --test covers it.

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

// §6. Returns [{ key, name, range, long, act, save }] in sheet order.
export function attacks(c) {
  const renames = new Map((c.characterValues || []).filter(v => v.typeId === 8).map(v => [String(v.valueId), v.value]));
  const nameOf = (id, fallback) => renames.get(String(id)) || fallback;
  const list = [];
  const add = (key, name, range, long, act, save = false) => list.push({ key, name, range, long: long || null, act, save });

  for (const item of c.inventory) {
    const d = item.definition;
    if (!item.equipped || d.filterType !== 'Weapon') continue;
    const range = d.range || 5;
    const reach = (d.properties || []).some(p => p.name === 'Reach') && range === 5 ? 5 : 0;
    const long = d.longRange && d.longRange !== d.range ? d.longRange + reach : null;
    add(`w-${item.id}`, nameOf(item.id, d.name), range + reach, long, 'A');
  }
  add('u-1', nameOf(1, 'Unarmed Strike'), 5, null, 'A');
  for (const actions of Object.values(c.actions || {})) {
    for (const a of actions || []) {
      if (a.attackTypeRange !== 1 && a.attackTypeRange !== 2) continue;
      const long = a.range?.longRange && a.range.longRange !== a.range.range ? a.range.longRange : null;
      add(`a-${a.id}`, nameOf(a.id, a.name), a.range?.range || 5, long, ACTIVATION[a.activation?.activationType] || 'S');
    }
  }
  const spells = [
    ...(c.classSpells || []).flatMap(cs => (cs.spells || []).map(s => ({ s, fromClass: true }))),
    ...Object.values(c.spells || {}).flatMap(group => (group || []).map(s => ({ s, fromClass: false }))),
  ];
  for (const { s, fromClass } of spells) {
    const d = s.definition;
    const save = !d.requiresAttackRoll && d.requiresSavingThrow && hasDamage(d);
    if (!d.requiresAttackRoll && !save) continue;
    if (fromClass && !(d.level === 0 || s.prepared || s.alwaysPrepared)) continue;
    const r = d.range || {};
    const range = r.origin === 'Ranged' ? r.rangeValue : r.origin === 'Touch' ? 5 : r.origin === 'Self' ? r.rangeValue : null;
    if (!range) continue;
    const activation = s.activation?.activationType ?? d.activation?.activationType;
    add(`s-${d.id}`, nameOf(d.id, d.name), range, null, ACTIVATION[activation] || 'S', save);
  }
  return list;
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
    walk: mods ? attempt('walk', () => walkSpeed(c, mods)) : undefined,
    jump: scores ? attempt('jump', () => jump(scores.strength)) : undefined,
    hp: scores ? attempt('hp', () => hitPoints(c, scores, mods)) : undefined,
    attacks: attempt('attacks', () => attacks(c)),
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
  for (const field of ['name', 'walk', 'jump', 'hp']) {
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
  const walk = effective({ ...prev, walk: updates['ddb/walk'] ?? prev?.walk }).walk;
  if (walk !== null) updates.speed = walk;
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
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test`
Expected: all pass (21 existing + 11 new), 0 fail.

- [ ] **Step 5: Commit**

```bash
git add js/ddb.js tests/ddb.test.js
git commit -m "feat: D&D Beyond parser (scores, HP, walk, jump, attacks) and update builders"
```

---

### Task 2: Health ring maths (`js/hpRing.js`)

**Files:**
- Create: `tests/hpRing.test.js`, `js/hpRing.js`

- [ ] **Step 1: Write the failing tests** — create `tests/hpRing.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringDash, ringSvg, RING_RADIUS } from '../js/hpRing.js';

const C = 2 * Math.PI * RING_RADIUS;

test('ringDash: full, partial, empty, and out-of-range HP', () => {
  assert.deepEqual(ringDash(38, 38), [C, C]);
  assert.deepEqual(ringDash(19, 38), [C / 2, C]);
  assert.deepEqual(ringDash(0, 38), [0, C]);
  assert.deepEqual(ringDash(50, 38), [C, C]);   // overheal never overdraws
  assert.deepEqual(ringDash(-3, 38), [0, C]);
  assert.deepEqual(ringDash(5, 0), [0, C]);     // no max: empty ring
});

test('ringSvg: starts at 12 o\'clock, rejects non-hex colours, red track at 0 HP', () => {
  const svg = ringSvg(19, 38, '#3366ff');
  assert.match(svg, /rotate\(-90 50 50\)/);
  assert.match(svg, /stroke="#3366ff" stroke-width/);
  assert.match(ringSvg(10, 38, 'red" onload="x'), /stroke="#52c46a"/);
  assert.match(ringSvg(0, 38, '#3366ff'), /stroke="#e05050" stroke-opacity/);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test`
Expected: `tests/hpRing.test.js` fails with `ERR_MODULE_NOT_FOUND` for `js/hpRing.js`.

- [ ] **Step 3: Write `js/hpRing.js`**

```js
// Round health bar drawn on a character token (spec §6).
// The arc starts at 12 o'clock and runs clockwise for cur/max of the circle;
// losing HP shrinks it back anticlockwise towards 12.

export const RING_RADIUS = 44;  // in a 100×100 viewBox
export const RING_WIDTH = 12;   // 12% of the token size
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// stroke-dasharray for the arc: [visible length, gap].
export function ringDash(cur, max) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, cur / max)) : 0;
  return [fraction * CIRCUMFERENCE, CIRCUMFERENCE];
}

// color must be a #rrggbb value (it comes from an <input type="color">).
export function ringSvg(cur, max, color) {
  const safe = /^#[0-9a-f]{6}$/i.test(color) ? color : '#52c46a';
  const [arc, gap] = ringDash(cur, max);
  const track = cur <= 0 ? '#e05050' : safe;
  return `<svg class="hp-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${track}" stroke-opacity=".25" stroke-width="${RING_WIDTH}"/>
    <circle cx="50" cy="50" r="${RING_RADIUS}" fill="none" stroke="${safe}" stroke-width="${RING_WIDTH}"
      stroke-dasharray="${arc.toFixed(2)} ${gap.toFixed(2)}" transform="rotate(-90 50 50)"/>
  </svg>`;
}
```

- [ ] **Step 4: Run to see them pass**

Run: `node --test`
Expected: all pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add js/hpRing.js tests/hpRing.test.js
git commit -m "feat: health ring arc maths and SVG"
```

---

### Task 3: Cloudflare Worker (`workers/ddb-proxy/`)

**Files:**
- Create: `tests/ddbProxy.test.js`, `workers/ddb-proxy/worker.js`, `workers/ddb-proxy/wrangler.toml`, `docs/ddb-proxy-setup.md`

- [ ] **Step 1: Write the failing tests** — create `tests/ddbProxy.test.js`. Node 20+ has `Request`, `Response` and `fetch` built in, so the Worker runs in tests unchanged with `fetch` stubbed:

```js
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/ddb-proxy/worker.js';

const realFetch = globalThis.fetch;
let upstreamCalls;
beforeEach(() => {
  upstreamCalls = [];
  globalThis.fetch = async url => {
    upstreamCalls.push(url);
    return new Response('{"success":true}', { status: url.endsWith('/403') ? 403 : 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const call = (path, origin, method = 'GET') =>
  worker.fetch(new Request(`https://ddb-proxy.example.workers.dev${path}`, { method, headers: origin ? { Origin: origin } : {} }));

test('passes a character lookup through with CORS for our site', async () => {
  const res = await call('/character/103738151', 'https://kenkoshaw.github.io');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://kenkoshaw.github.io');
  assert.equal(await res.text(), '{"success":true}');
  assert.deepEqual(upstreamCalls, ['https://character-service.dndbeyond.com/character/v5/character/103738151']);
});

test('other origins get the data but no CORS header, so their browsers block it', async () => {
  const res = await call('/character/103738151', 'https://evil.example');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('upstream status passes through (private character)', async () => {
  const res = await call('/character/403', 'http://localhost:8080');
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8080');
});

test('anything but GET /character/<digits> is 404 and never hits D&D Beyond', async () => {
  for (const [path, method] of [['/character/abc', 'GET'], ['/other/1', 'GET'], ['/character/1', 'POST'], ['/', 'GET']]) {
    const res = await call(path, 'https://kenkoshaw.github.io', method);
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  assert.deepEqual(upstreamCalls, []);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test`
Expected: `tests/ddbProxy.test.js` fails with `ERR_MODULE_NOT_FOUND` for `workers/ddb-proxy/worker.js`.

- [ ] **Step 3: Write `workers/ddb-proxy/worker.js`**

```js
// Cloudflare Worker: lets the board read public D&D Beyond characters.
// D&D Beyond sends no CORS header, so browsers on our site can't call it
// directly. This passes one character lookup through, unchanged, and adds
// the header for our own origins only. Spec §3.

const UPSTREAM = 'https://character-service.dndbeyond.com/character/v5/character/';
const ALLOWED_ORIGINS = ['https://kenkoshaw.github.io', 'http://localhost:8080'];

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin');
    const headers = { Vary: 'Origin' };
    if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;

    const match = new URL(request.url).pathname.match(/^\/character\/(\d{1,12})$/);
    if (request.method !== 'GET' || !match) return new Response('Not found', { status: 404, headers });

    const upstream = await fetch(UPSTREAM + match[1], {
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 60, '400-599': 0 } },
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
```

- [ ] **Step 4: Write `workers/ddb-proxy/wrangler.toml`**

```toml
name = "ddb-proxy"
main = "worker.js"
compatibility_date = "2026-12-01"
```

- [ ] **Step 5: Run to see the tests pass**

Run: `node --test`
Expected: all pass, 0 fail.

- [ ] **Step 6: Write `docs/ddb-proxy-setup.md`**

````markdown
# D&D Beyond proxy setup (once)

The board reads D&D Beyond characters through a small Cloudflare Worker,
because D&D Beyond doesn't let other websites read its data from a browser.
The free Cloudflare plan is enough (100,000 requests a day).

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. From the repo root, log in and deploy:

   ```bash
   npx wrangler login
   ```

   ```bash
   npx wrangler deploy --config workers/ddb-proxy/wrangler.toml
   ```

3. Wrangler prints a URL like `https://ddb-proxy.<your-account>.workers.dev`.
   Put it in `js/config.js` as `ddbProxyUrl`, commit and push.
4. Check it from a terminal (use a real public character id):

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://kenkoshaw.github.io" https://ddb-proxy.<your-account>.workers.dev/character/103738151
   ```

   Expected: `200`.

If the site moves to a new address, add it to `ALLOWED_ORIGINS` in
`workers/ddb-proxy/worker.js` and deploy again.
````

- [ ] **Step 7: Commit**

```bash
git add workers/ddb-proxy tests/ddbProxy.test.js docs/ddb-proxy-setup.md
git commit -m "feat: Cloudflare Worker passing D&D Beyond character lookups through with CORS"
```

---

### Task 4: Config and sync module (`js/ddbSync.js`)

**Files:**
- Modify: `js/config.js` (append)
- Create: `js/ddbSync.js`

This module talks to the network and Firebase, so it has no unit tests; the
logic it calls is already tested in Task 1. It is checked by hand in Task 6.

- [ ] **Step 1: Append to `js/config.js`**

```js

// Cloudflare Worker that reads D&D Beyond for the board (docs/ddb-proxy-setup.md).
// Empty string = D&D Beyond linking is hidden everywhere.
export const ddbProxyUrl = '';
```

- [ ] **Step 2: Create `js/ddbSync.js`**

```js
// Fetches a D&D Beyond character through the Worker and stores it (spec §7).
// All maths is in ddb.js; this file only does network and Firebase calls.
import * as store from './store.js';
import { ddbProxyUrl } from './config.js';
import { parseCharacterId, summarize, syncUpdates, overrideUpdates } from './ddb.js';

export const ddbEnabled = () => Boolean(ddbProxyUrl);

const PRIVATE = "Can't read this character. On D&D Beyond, set the character's privacy to Public in its Character Settings.";
const UNREACHABLE = "Couldn't reach D&D Beyond. Try again in a minute.";
const charPath = (cid, charId) => `campaigns/${cid}/characters/${charId}`;

// Returns { ok: true, warning? } or { ok: false, error }.
export async function syncCharacter(cid, charId, linkOrId) {
  const id = parseCharacterId(linkOrId);
  if (!id) return { ok: false, error: "That doesn't look like a D&D Beyond character link." };
  let body;
  try {
    const res = await fetch(`${ddbProxyUrl}/character/${id}`);
    if (res.status === 403 || res.status === 404) return { ok: false, error: PRIVATE };
    if (!res.ok) return { ok: false, error: UNREACHABLE };
    body = await res.json();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
  if (!body?.success || !body.data) return { ok: false, error: PRIVATE };
  const summary = summarize(body.data);
  const prev = await store.readOnce(`${charPath(cid, charId)}/ddb`);
  await store.patch(charPath(cid, charId), syncUpdates(prev, summary, id));
  return summary.failed.length
    ? { ok: true, warning: `Synced, but couldn't read ${summary.failed.join(', ')} from D&D Beyond.` }
    : { ok: true };
}

// Returns false when the text isn't a number (nothing is written).
export async function setOverride(cid, charId, ddb, field, raw) {
  const updates = overrideUpdates(ddb, field, raw);
  if (updates) await store.patch(charPath(cid, charId), updates);
  return Boolean(updates);
}

export const setAttackHidden = (cid, charId, key, hidden) =>
  store.patch(charPath(cid, charId), { [`ddb/hiddenAttacks/${key}`]: hidden ? true : null });

export const setRingColor = (cid, charId, color) =>
  store.patch(charPath(cid, charId), { ringColor: color });

// Removes the ring and synced data; `speed` keeps its last value (spec §4).
export const unlink = (cid, charId) => store.del(`${charPath(cid, charId)}/ddb`);
```

- [ ] **Step 3: Check it against a locally running Worker** (no Cloudflare account needed for local mode)

Run the Worker locally in the background:

```bash
npx wrangler dev --config workers/ddb-proxy/wrangler.toml --port 8787
```

Temporarily set `ddbProxyUrl = 'http://localhost:8787'` in `js/config.js` (do **not** commit this). Start the `vtt` preview, open `http://localhost:8080`, open the browser console and run:

```js
await fetch('http://localhost:8787/character/103738151').then(r => r.status);
```

Expected: `200`. (The full sync is exercised through the UI in Task 6.)

- [ ] **Step 4: Run all tests, then commit** (with `ddbProxyUrl` back to `''`)

Run: `node --test` → all pass.

```bash
git add js/config.js js/ddbSync.js
git commit -m "feat: D&D Beyond sync module and proxy URL config"
```

---

### Task 5: Ring and tooltip on character tokens

**Files:**
- Modify: `js/render/tokenLayer.js` (imports at the top; the token loop inside `renderCharacters`)
- Modify: `css/app.css` (after the `.token.dragging` rule)

- [ ] **Step 1: Add imports** at the top of `js/render/tokenLayer.js`, after the existing `import { esc } from '../ui/esc.js';` line:

```js
import { ringSvg } from '../hpRing.js';
import { effective } from '../ddb.js';
```

- [ ] **Step 2: Draw the ring and the rich tooltip.** In `renderCharacters`, replace these five lines:

```js
      el.className = 'token';
      el.dataset.charId = id;
      el.style.cssText = `width:${size}px;height:${size}px;left:${pos.x - size / 2}px;top:${pos.y - size / 2}px`;
      el.innerHTML = `<img src="${ch.imageB64}" draggable="false">`;
      el.addEventListener('mouseenter', e => showTip(e, esc(ch.name)));
```

with:

```js
      // Linked to D&D Beyond: round health bar + walk/jump in the tooltip (spec §5–6).
      const linked = Boolean(ch.ddb?.hp);
      const eff = linked ? effective(ch.ddb) : null;
      el.className = linked ? 'token linked' : 'token';
      el.dataset.charId = id;
      el.style.cssText = `width:${size}px;height:${size}px;left:${pos.x - size / 2}px;top:${pos.y - size / 2}px`;
      el.innerHTML = `<img src="${ch.imageB64}" draggable="false">${linked ? ringSvg(eff.hpCur, eff.hpMax, ch.ringColor) : ''}`;
      el.addEventListener('mouseenter', e => showTip(e, linked ? esc(characterTip(ch.name, eff)) : esc(ch.name)));
```


- [ ] **Step 3: Add the tooltip text helper** at the bottom of `js/render/tokenLayer.js`, after the closing `}` of `createTokenLayer`:

```js

// "Seth · 38/38 HP (+5 temp) · walk 35 ft · jump 8 ft / 2 ft" (caller escapes it).
function characterTip(name, eff) {
  const temp = eff.hpTemp ? ` (+${eff.hpTemp} temp)` : '';
  return `${name} · ${eff.hpCur}/${eff.hpMax} HP${temp} · walk ${eff.walk} ft · jump ${eff.jumpLong} ft / ${eff.jumpHigh} ft`;
}
```

- [ ] **Step 4: Add CSS** in `css/app.css`, right after the `.token.dragging { … }` line:

```css
.token .hp-ring { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.token.linked img { position: absolute; inset: 12%; width: 76%; height: 76%; border-radius: 50%; }
```

- [ ] **Step 5: Manual verify** — no sync UI yet, so fake a link from the console. Start the `vtt` preview, open a campaign as a character, then in the console:

```js
const { patch } = await import('/js/store.js');
const { ctx } = await import('/js/campaign.js');
await patch(`campaigns/${ctx.cid}/characters/${ctx.role.charId}`, { 'ddb/hp': { max: 38, cur: 10, temp: 5 }, 'ddb/walk': 35, 'ddb/jump': { long: 8, high: 2 }, ringColor: '#3366ff' });
```

Expected: a blue ring around the token covering about a quarter of the circle (10/38), starting at 12 o'clock and running clockwise; the face is inset inside it. Hovering shows "… · 10/38 HP (+5 temp) · walk 35 ft · jump 8 ft / 2 ft". A second browser window as DM sees the same ring. Dragging the token still works. Then run the same `patch` with `{ 'ddb/hp/cur': 0 }`: the arc disappears and a faint red track remains. Remove the fake data:

```js
await patch(`campaigns/${ctx.cid}/characters/${ctx.role.charId}`, { ddb: null, ringColor: null });
```

Expected: the ring disappears.

- [ ] **Step 6: Run all tests, then commit**

Run: `node --test` → all pass.

```bash
git add js/render/tokenLayer.js css/app.css
git commit -m "feat: health ring and walk/jump tooltip on linked character tokens"
```

---

### Task 6: Character panel — link, resync, overrides, attacks, ring colour

**Files:**
- Modify: `js/ui/characterPanel.js` (replace the whole file)
- Modify: `css/app.css` (append)

- [ ] **Step 1: Replace `js/ui/characterPanel.js`** with:

```js
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { cropCircle } from './cropper.js';
import { esc } from './esc.js';
import { ddbEnabled, syncCharacter, setOverride, setAttackHidden, setRingColor, unlink } from '../ddbSync.js';
import { effective, ago } from '../ddb.js';

const ACT_LABEL = { A: 'action', BA: 'bonus action', R: 'reaction', S: 'special' };
const OVERRIDES = [['walk', 'Walk (ft)'], ['jumpLong', 'Long jump (ft)'], ['jumpHigh', 'High jump (ft)'], ['hpMax', 'Max HP']];

export function showCharacterPanel(rail, charId) {
  const ch = ctx.characters?.[charId];
  if (!ch) return;
  const linked = ddbEnabled() && Boolean(ch.ddb?.id); // proxy off → plain walk box again
  rail.showPopover(p => {
    p.innerHTML = `<h3>Your character</h3>
      <label>Name</label><input id="cpName" value="${esc(ch.name)}">
      ${linked ? '' : `<label>Walk speed (ft)</label><input id="cpSpeed" type="number" step="5" min="0" value="${ch.speed}">`}
      <label>Replace image</label><input id="cpImg" type="file" accept="image/*">
      <button class="primary" id="cpSave">Save</button>
      ${ddbEnabled() ? ddbSection(ch) : ''}`;
    p.querySelector('#cpSave').onclick = async () => {
      const updates = { name: p.querySelector('#cpName').value.trim() || ch.name };
      // Once linked, walk speed comes from D&D Beyond (or the override box below).
      if (!linked) updates.speed = Math.max(0, Number(p.querySelector('#cpSpeed').value) || ch.speed);
      try {
        const file = p.querySelector('#cpImg').files[0];
        if (file) {
          const b64 = await cropCircle(file);
          if (!b64) return; // crop cancelled — keep editing
          updates.imageB64 = b64;
        }
        await store.patch(`campaigns/${ctx.cid}/characters/${charId}`, updates);
        rail.closePopover();
      } catch (e) { toast(e.message); }
    };
    if (ddbEnabled()) bindDdb(rail, p, charId, ch);
  });
}

function ddbSection(ch) {
  if (!ch.ddb?.id) {
    return `<h3 class="ddb-head">D&D Beyond</h3>
      <label>Character link</label><input id="ddbLink" placeholder="dndbeyond.com/characters/…">
      <button id="ddbLinkBtn">Link</button>
      <div class="help">The character must be <b>Public</b> on D&D Beyond.</div>`;
  }
  const d = ch.ddb;
  const eff = effective(d);
  const o = d.overrides || {};
  const synced = { walk: d.walk, jumpLong: d.jump?.long, jumpHigh: d.jump?.high, hpMax: d.hp?.max };
  const overrideRows = OVERRIDES.map(([field, label]) => `
      <label>${label}${o[field] != null ? ' (manual)' : ''}</label>
      <input data-override="${field}" type="number" min="0" placeholder="${esc(String(synced[field] ?? ''))}" value="${esc(String(o[field] ?? ''))}">`).join('');
  const attackRows = Object.entries(d.attacks || {})
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key, a]) => `
      <label class="ddb-attack"><input type="checkbox" data-attack="${esc(key)}" ${d.hiddenAttacks?.[key] ? '' : 'checked'}>
        ${esc(`${a.name} · ${a.long ? `${a.range}/${a.long}` : a.range} ft · ${ACT_LABEL[a.act] || ''}${a.save ? ' · save' : ''}`)}</label>`)
    .join('');
  return `<h3 class="ddb-head">D&D Beyond</h3>
    <div class="help">Linked to <b>${esc(d.name || '')}</b> · synced ${esc(ago(d.syncedAt))}</div>
    <button id="ddbResync">Resync</button><button id="ddbUnlink">Unlink</button>
    <div class="help">HP ${esc(`${eff.hpCur}/${eff.hpMax}${eff.hpTemp ? ` (+${eff.hpTemp} temp)` : ''}`)}</div>
    <div class="help">Leave a box empty to use the D&D Beyond value.</div>
    ${overrideRows}
    <label>Ring colour</label><input id="ddbRing" type="color" value="${esc(ch.ringColor || '#52c46a')}">
    <label>Attacks shown on the board</label>
    ${attackRows || '<div class="help">No attacks found.</div>'}`;
}

function bindDdb(rail, p, charId, ch) {
  const reopen = () => showCharacterPanel(rail, charId); // ctx is already updated by the local write
  const q = sel => p.querySelector(sel);
  const runSync = async (button, linkOrId) => {
    button.disabled = true;
    const result = await syncCharacter(ctx.cid, charId, linkOrId);
    if (!result.ok) { toast(result.error); button.disabled = false; return; }
    toast(result.warning || 'Synced ✓');
    reopen();
  };
  q('#ddbLinkBtn')?.addEventListener('click', e => runSync(e.target, q('#ddbLink').value));
  q('#ddbResync')?.addEventListener('click', e => runSync(e.target, ch.ddb.id));
  q('#ddbUnlink')?.addEventListener('click', async () => {
    if (!confirm('Unlink from D&D Beyond? The health ring and synced numbers go away.')) return;
    await unlink(ctx.cid, charId);
    reopen();
  });
  p.querySelectorAll('[data-override]').forEach(input => input.addEventListener('change', async () => {
    if (await setOverride(ctx.cid, charId, ch.ddb, input.dataset.override, input.value)) reopen();
    else toast('Please enter a number, or leave the box empty.');
  }));
  p.querySelectorAll('[data-attack]').forEach(box => box.addEventListener('change',
    () => setAttackHidden(ctx.cid, charId, box.dataset.attack, !box.checked)));
  q('#ddbRing')?.addEventListener('change', e => setRingColor(ctx.cid, charId, e.target.value));
}
```

- [ ] **Step 2: Append to `css/app.css`**

```css
.popover .ddb-head { margin-top: 14px; }
.popover .ddb-attack { display: flex; align-items: center; gap: 6px; color: #ddd; font-size: 12px; margin: 4px 0; }
.popover .ddb-attack input { width: auto; }
.popover input[type=color] { height: 32px; padding: 2px; }
```

- [ ] **Step 3: Manual verify** with the local Worker from Task 4 Step 3 running and `ddbProxyUrl = 'http://localhost:8787'` set locally (not committed). Two windows: player (character) and DM.

1. Player → 🧝 panel shows a "D&D Beyond" section with a link box. Paste `https://www.dndbeyond.com/characters/103738151` → **Link**. Expected: "Synced ✓" toast; the panel shows "Linked to "Seth" · synced just now", HP 38/38, four override boxes with placeholders 35 / 8 / 2 / 38, ring colour, and Seth's attacks with ranges (Acupuncture Needle · 20/60 ft · action, Kung Fu jab · 5 ft · bonus action, …). The walk speed box at the top is gone.
2. Both windows: ring on Seth's token; tooltip "… · 38/38 HP · walk 35 ft · jump 8 ft / 2 ft".
3. Drag the token: the ruler turns red past 35 ft.
4. Type `40` in Walk → the label shows "(manual)"; the ruler now turns red past 40 ft. Press **Resync**: the 40 stays. Clear the box: back to 35.
5. Untick one attack, **Resync**: it stays unticked.
6. Change ring colour: both windows update.
7. Paste `abc` and press Link on an unlinked character: "That doesn't look like a D&D Beyond character link." A private character id gives the Public message.
8. **Unlink** → confirm: the ring disappears and the walk box returns, still showing the last speed.

- [ ] **Step 4: Run all tests, then commit** (with `ddbProxyUrl` back to `''`)

Run: `node --test` → all pass.

```bash
git add js/ui/characterPanel.js css/app.css
git commit -m "feat: link, resync, overrides, attack list and ring colour in the character panel"
```

---

### Task 7: DM roster resync button

**Files:**
- Modify: `js/ui/dmPanel.js` (imports; the roster row in `showDmPanel`)

- [ ] **Step 1: Add the import** after `import { esc } from './esc.js';`:

```js
import { ddbEnabled, syncCharacter } from '../ddbSync.js';
```

- [ ] **Step 2: Add the button.** In the roster loop, replace:

```js
      row.innerHTML = `<span>${esc(ch.name)}${ch.hidden ? ' (hidden)' : ''}</span>
        <button data-a="hide">${ch.hidden ? 'unhide' : 'hide'}</button>
        <button data-a="del">delete</button>`;
```

with:

```js
      row.innerHTML = `<span>${esc(ch.name)}${ch.hidden ? ' (hidden)' : ''}</span>
        ${ch.ddb?.id && ddbEnabled() ? '<button data-a="sync" title="Resync from D&D Beyond">↻</button>' : ''}
        <button data-a="hide">${ch.hidden ? 'unhide' : 'hide'}</button>
        <button data-a="del">delete</button>`;
      row.querySelector('[data-a=sync]')?.addEventListener('click', async e => {
        e.target.disabled = true;
        const result = await syncCharacter(ctx.cid, id, ch.ddb.id);
        e.target.disabled = false;
        toast(result.ok ? (result.warning || `${ch.name} synced ✓`) : result.error);
      });
```

- [ ] **Step 3: Manual verify** (local Worker running, `ddbProxyUrl` set locally): as DM open ⚙ Settings. Expected: Seth's row has ↻; unlinked characters don't. On D&D Beyond, take 5 damage on Seth's sheet, then press ↻: toast "Seth synced ✓", and the ring in both windows drops to 33/38. Heal on D&D Beyond and resync to restore.

- [ ] **Step 4: Run all tests, then commit** (with `ddbProxyUrl` back to `''`)

Run: `node --test` → all pass.

```bash
git add js/ui/dmPanel.js
git commit -m "feat: DM roster button to resync a character from D&D Beyond"
```

---

### Task 8: Docs

**Files:**
- Modify: `docs/manual-test-checklist.md`, `README.md`, `docs/ddb-calculations.md`

- [ ] **Step 1: Append to `docs/manual-test-checklist.md`** (before the final `node --test` line):

```markdown
- [ ] D&D Beyond: link by URL; panel shows walk/jump/HP/attacks; ring on the token in both windows
- [ ] Take damage on D&D Beyond → Resync (player) or ↻ (DM roster) → ring shrinks anticlockwise
- [ ] Walk override drives the ruler and survives Resync; clearing it restores the synced value
- [ ] Hidden attack survives Resync; ring colour syncs to other windows
- [ ] Private character → Public message; junk link → link message; Worker down → "Couldn't reach"
- [ ] Unlink → ring gone, walk box back with the last speed
```

- [ ] **Step 2: Add to `README.md`** — in "How it works", after the "Players:" bullet:

```markdown
- D&D Beyond (optional): in the 🧝 panel, paste your D&D Beyond character
  link (the character must be **Public**). The board reads your walk speed,
  jump, HP and attacks, and draws a health ring round your token. Take damage
  on D&D Beyond, then press **Resync**. The DM can resync anyone with ↻ in
  ⚙ Settings. Needs the one-off proxy setup in `docs/ddb-proxy-setup.md`.
```

- [ ] **Step 3: Mark Tough as verified in `docs/ddb-calculations.md`.** In §3 replace:

```
perLevel = Σ counted "bonus" "hit-points-per-level" modifiers × level
           (if the modifier comes from a class feature, × that class's level) ⚠️
```

with:

```
perLevel = Σ counted "bonus" "hit-points-per-level" modifiers × level
           (if the modifier comes from a class feature, × that class's level) ✅ Tough (Niko)
```

and in §7 change the "Not covered" sentence's ``hit-points-per-level` bonuses (Tough, Hill Dwarf), `` to ``Hill Dwarf HP, `` (Niko, 133057712, has Tough and matches his sheet).

- [ ] **Step 4: Commit**

```bash
git add docs/manual-test-checklist.md README.md docs/ddb-calculations.md
git commit -m "docs: D&D Beyond sync in README and checklist; Tough verified"
```

---

### Task 9: Deploy (repo owner) and end-to-end check

Steps 1–3 need the owner's Cloudflare account; an agent stops here and hands over.

- [ ] **Step 1: Deploy the Worker** following `docs/ddb-proxy-setup.md` (sign up, `npx wrangler login`, `npx wrangler deploy --config workers/ddb-proxy/wrangler.toml`).
- [ ] **Step 2: Check it** with the `curl` in `docs/ddb-proxy-setup.md` → `200`.
- [ ] **Step 3: Set the real URL** in `js/config.js`:

```js
export const ddbProxyUrl = 'https://ddb-proxy.<your-account>.workers.dev';
```

- [ ] **Step 4: Run the tests, commit and push** (pushing `main` redeploys GitHub Pages):

Run: `node --test` → all pass.

```bash
git add js/config.js
git commit -m "chore: point the board at the deployed D&D Beyond proxy"
git push
```

- [ ] **Step 5: Run the D&D Beyond lines of `docs/manual-test-checklist.md`** on `https://kenkoshaw.github.io/dnd-character/` with two browsers.
