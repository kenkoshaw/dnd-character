# D&D Beyond character data: how to calculate the board's numbers

The D&D Beyond character endpoint returns raw ingredients, not the totals the
sheet shows. The sheet does the maths in the browser. This file lists the
rules the board needs: ability scores, max/current HP, walk speed, jump, and
attack ranges and damage. Nothing else (AC, to-hit) is
calculated; players roll on D&D Beyond.

- **Endpoint:** `GET https://character-service.dndbeyond.com/character/v5/character/<id>`
  → `{ success, message, data }`. Works without login only when the
  character's privacy is **Public**; otherwise 403. No CORS header, so a
  browser on another site cannot call it directly (checked 2026-12-20 from
  kenkoshaw.github.io: "Failed to fetch"). Unofficial and unsupported.
- **Reference implementation:** the rules below follow
  [ddb-importer](https://github.com/MrPrimate/ddb-importer) (Foundry VTT
  importer, active Dec 2026): `src/parser/character/{abilities,hp,speed}.ts`,
  `src/parser/lib/DDBModifiers.ts`, `src/parser/item/DDBItem.ts`,
  `src/parser/spells/DDBSpell.ts`. They are simplified to what the board needs.
- **Status:** ✅ = checked against real sheets (15 characters, §7).
  ⚠️ = taken from ddb-importer, not yet seen in real data.

All paths below are under `data`.

## 1. Which modifiers count

Bonuses live in `modifiers.{race,class,background,feat,item}[]`, each with
`type` (`bonus`, `set`, …), `subType` (`dexterity-score`, `speed`, …),
`value`, `restriction` and `componentId`. Use only these:

| Source | Counts when |
|---|---|
| `modifiers.class` | `componentId` is a feature the character has: in `classes[].classFeatures[].definition.id`, or a chosen option in `options.class[].componentId` ✅ |
| `modifiers.race` | always, **except** for ability scores when the background grants an "Ability Score" feat (2024 rules move ability bonuses from species to background; see §2) ✅ |
| `modifiers.background`, `modifiers.feat` | always ✅ |
| item modifiers (`inventory[].definition.grantedModifiers`) | the item is equipped and attuned; or equipped and cannot be attuned; or attuned and cannot be equipped; or it can be neither equipped, attuned nor consumed ⚠️ |

`restriction` must be `""` or `null` unless a rule below lists more allowed
values. Modifiers with `subType` `choose-an-ability-score` are unresolved
choices; ignore them (Seth has two; totals match without them) ✅.

## 2. Ability scores ✅

Ability ids: 1 STR, 2 DEX, 3 CON, 4 INT, 5 WIS, 6 CHA. For each ability:

```
base     = stats[id].value
bonus    = Σ value of counted modifiers with type "bonus",
           subType "<ability>-score" (e.g. "dexterity-score")
cap      = 20 (+ any "ability-score-maximum" bonus for this ability)
score    = min(cap, base + bonus) + (bonusStats[id].value ?? 0)
set      = max value of counted "set" "<ability>-score" modifiers
           (restriction "", null or "if not already higher"), e.g. Belt of Giant Strength ⚠️
score    = max(score, set)
score    = overrideStats[id].value || score        # manual override on the sheet
modifier = floor((score − 10) / 2)
```

2024 backgrounds: if `background.definition.grantedFeats[].name` contains
"Ability Score", the ability bonuses come from `modifiers.feat`; skip
`modifiers.race` for ability scores only ✅ (8 of the 15 test characters).

Seth: DEX 15 + race 2 + feat 1 = 18; CHA 8 + race 1 = 9. Sheet: 8/18/15/8/15/9.

## 3. Hit points ✅

```
level    = Σ classes[].level                         # multiclass-safe
perLevel = Σ counted "bonus" "hit-points-per-level" modifiers × level
           (if the modifier comes from a class feature, × that class's level) ✅ Tough (Niko)
maxHP    = overrideHitPoints || baseHitPoints + CON modifier × level + perLevel
maxHP   += bonusHitPoints ?? 0                       # "max HP modifier" box on the sheet
current  = maxHP − removedHitPoints
temp     = temporaryHitPoints
```

`baseHitPoints` already holds the rolled or fixed hit dice total, without
CON. Seth: 28 + 2 × 5 = 38 / 38.

## 4. Walk speed ✅

```
walk  = race.weightSpeeds.normal.walk
walk  = max(walk, counted "set" "innate-speed-walking" values)  # race only at this step
walk += Σ counted "bonus" modifiers with subType "speed" or "speed-walking"
        (restriction may also be "unless your speed is already higher", and
         "while you aren’t wearing heavy armor" when no equipped item has
         definition.type "Heavy Armor")
if no equipped item has definition.armorClass and armorTypeId ≠ 4 (4 = shield):
  walk += Σ class "bonus" "unarmored-movement"                  # Monk
walk  = customSpeeds[movementId = 1].distance || walk           # sheet override
```

Movement ids: 1 walk, 2 burrow, 3 climb, 4 fly, 5 swim. Seth: 25 + 10 = 35.

Not handled (would need item-specific rules): Boots of Speed and similar
doubling, encumbrance speed loss, conditions. Players can override the number.

## 5. Jump (rules, not in the data)

The data has no jump field; D&D Beyond does not show jump. The 2014 and 2024
rules agree:

```
long jump (running start)  = STR score feet;     standing = half
high jump (running start)  = 3 + STR modifier ft (min 0); standing = half
```

Seth: 8 ft long, 2 ft high. Not handled: Step of the Wind (doubles), Jump
spell (×3), Boots of Striding and Springing, Remarkable Athlete.

## 6. Attacks and ranges

The board needs name, range and action type only.

**Custom names** ✅: `characterValues[]` with `typeId` 8 is a rename. Match
`valueId` (a string) to the thing's id. ddb-importer also matches
`valueTypeId` to the thing's `entityTypeId`.

**Weapons** ✅: `inventory[]` with `equipped` and
`definition.filterType == "Weapon"`.

```
range = definition.range              (5 for melee)
long  = definition.longRange if it differs from range, else none
if "Reach" in definition.properties[].name and range == 5: range = long = +5 ⚠️
```

Seth: Dart → "Acupuncture Needle" 20/60; Sickle → "Claws of Fury" 5.
Thrown melee weapons (Dagger, Handaxe, Javelin, Spear) carry their throw
range (20/60, 30/120) and the sheet shows only that ✅. They can also hit at
5 ft; the board should allow a target anywhere from 5 ft to long range.

**Basic unarmed strike** ✅: every character has one; it is not in `actions`.
Its rename has `valueId` "1" (Seth: "Mantis Kick"). Range 5 ft.

**Actions** ✅: `actions.{race,class,feat,item}[]` where `attackTypeRange` is
1 (melee) or 2 (ranged). Range `range.range` / `range.longRange`; when null,
5 ft. Seth: Unarmed Strike (id 55399) → "Kung Fu jab".

Activation (`activation.activationType`, ids from ddb-importer): 1 action,
3 bonus action, 4 reaction, 8 special. Seth's Unarmed Strike and Flurry of
Blows are 3, Deflect Missiles is 4.

**Action list** ✅: the card lists everything, not only attacks. Order:
equipped weapons, unarmed strike, each entry of `actions.*` in sheet order,
then attack spells. Each item is `{key, name, act, attack}`; `act` is the
activation above (A, BA, R, or S for anything else). An `actions` entry that
is an attack (above) is listed once, as that attack (`attack` = its key);
other entries get key `a-<id>` and `attack: null`. A rename applies. Entries
with no name are skipped. A sheet without `actions` lists attacks only.

**Attack spells** ✅: `classSpells[].spells[]` and
`spells.{race,class,feat,item}[]`. Keep a class spell only if it is a cantrip
(`definition.level == 0`), `prepared` or `alwaysPrepared`. Include it when:

- `definition.requiresAttackRoll` (Fire Bolt, Guiding Bolt, Shocking Grasp).
  These are the only spells the sheet's attack list shows; or
- `definition.requiresSavingThrow` (Sacred Flame, Hold Person). The sheet leaves
  these out, but they are aimed at someone in play. Mark them "save" on the
  board; or
- it helps ⚠️: no attack roll, saving throw or damage, and either a modifier with
  `type` "bonus" and `subType` "hit-points" or "temporary-hit-points", or
  "Healing" or "Buff" in `definition.tags[]` (Cure Wounds, Bless). Stored as
  `help: true`; from "Self" without a distance, its range is 5 ft; or
- it deals damage without either (Magic Missile, Cloud of Daggers) ⚠️. From
  "Self" without a distance or area, its range is 5 ft; or
- `definition.tags[]` has "Debuff" ⚠️ (Hex).

```
definition.range.origin "Ranged" → rangeValue ft
                        "Touch"  → 5 ft
                        "Self"   → rangeValue if set, else the area's size, else skip
```

**Areas** ⚠️ (feet; `js/area.js`; field names from ddb-importer's `DDBSpell.ts`,
`DDBFeatureActivity.ts` and `actions.ts`): stored as `area: {shape, size}` on an
attack, left out when it has one target.

- Spell: `definition.range.aoeType` (text) and `aoeValue`. Sphere and Cylinder:
  a circle where you aim, or all round the attacker when `origin` is "Self".
  Emanation: always all round. Cube and Square: where you aim, or in front of
  the attacker for "Self". Cone and Line: from the attacker. A line is 5 ft wide
  unless the description says "N feet wide".
- Action: `range.aoeType` is a number (1 cone, 2 cube, 3 cylinder, 4 line,
  5 sphere, 9 and 13 square, 14 emanation) and `range.aoeSize` the size; for a
  line `range.range` is its length and `aoeSize` its width. No `range.range`
  means from the attacker. An action with an area and damage dice (Breath
  Weapon) is an attack even without `attackTypeRange`.
- On the board an area is its true shape, also diagonally. A token is in it when
  the centre of one of its squares is.

**Pushes** ⚠️ (feet, whole squares, at most 60; `js/knockback.js`): stored as
`push` on an attack, left out when there is none.

- Weapon: 10 when `definition.properties[].name` has "Push" (the 2024 weapon
  mastery; masteries are listed there, as "Nick" is on Seth's Sickle).
- Action (`description`, else `snippet`) and spell (`definition.description`):
  the first distance after "push", "shove" or "knock back" in the same
  sentence, unless "within" comes first (that is a reach). Such an action or
  spell is listed as an attack even without an attack roll.
- Eldritch Blast: 10 when `options.class[].definition.name` has "Repelling
  Blast".

**Damage** (`dice` on an attack, text such as "1d6 + 3"; left out when there is
none). Shown only: the board never rolls it. A bonus the sheet doesn't settle is
left out, never guessed. Field names marked ⚠️ are not yet seen in real data.

- Weapon ✅ dice: `definition.damage`. A versatile weapon's two-handed die is the
  `notes` of its "Versatile" property, unless the item has an
  `ignore-weapon-property` / `versatile` modifier (Spurt's Scorpion Staff).
- Weapon bonus ⚠️: the ability modifier plus `grantedModifiers` "bonus" / "magic"
  (only when attuned, if it can be). Ability: the better of STR and DEX with
  "Finesse" or for a monk's weapon; else STR for `definition.attackType` 1 and DEX
  for 2. A magic weapon's own unrestricted "damage" modifiers add their dice.
  No bonus at all when: `attackType` is missing; the sheet customises the weapon
  (`characterValues` for its id other than 8 name and 9 notes); or Hex Warrior,
  Battle Ready or a Charisma Pact of the Blade might use a higher ability.
- Monk ✅: the die is `classes[].classFeatures[].levelScale.dice` of "Martial
  Arts". Unarmed Strike and actions with `isMartialArts` use it; a weapon with
  `definition.isMonkWeapon` uses it when it is bigger (Seth's Sickle: 1d4 →
  1d6). Not in armour or with a shield ⚠️. Bonus: the better of STR and DEX.
- Anyone else's Unarmed Strike: 1 + STR modifier, at least 0. Nothing with Tavern
  Brawler or Unarmed Fighting, whose die isn't read.
- Other action ⚠️: `dice` with its `fixedValue`, plus `abilityModifierStatId` when
  it is an attack (not when there is an area or a save).
- Spell ✅: `definition.modifiers[]` with `type` "damage" → `die` (for one that
  helps, the healing modifiers above ⚠️), plus the die's `fixedValue`
  (Disintegrate's 40 ⚠️). With `usePrimaryStat` ⚠️ the spellcasting modifier is
  added (Cure Wounds): `spellCastingAbilityId` of the class whose `id` is the
  list's `characterClassId`, or of the spell itself outside a class. A cantrip
  uses the last `atHigherLevels.higherLevelDefinitions[]` entry whose `level`
  is at most the character's. Other spells show their own level's dice, not a
  higher slot's. Equal dice are listed once, because they are usually a choice
  of damage type (Sorcerous Burst), unless the description says "5d6 … damage and
  5d6 … damage" (Flame Strike). Different dice are joined with " + " ⚠️, without
  the one after "instead takes" (Toll the Dead's 1d12).
- Several hits, by name and from the rules: Eldritch Blast 1, 2, 3 or 4 beams from
  level 1, 5, 11 and 17; Magic Missile and Scorching Ray 3. Agonizing Blast adds
  CHA to each beam when its description names Eldritch Blast (2014); the 2024
  one doesn't say which cantrip was chosen, so it is left out.
- Never included: fighting styles, Sneak Attack, Rage, Potent Spellcasting,
  ammunition, and a second weapon's missing ability bonus.

## 7. Verified characters (2026-12-20)

Rules run on the JSON, then compared with the live public sheet (ability
modifiers, max/current HP, walk speed, attack list). All 15 match on HP and
walk speed and on every ability modifier. Only Seth and Gale showed raw
scores; the others show modifiers first, so their scores are verified to the
modifier (±1 on the score, which affects jump distance by up to 1 ft).

| ID | Character | Rules | Notes |
|---|---|---|---|
| 103738151 | Seth, Lightfoot Halfling Monk 5 | 2014 | Unarmored Movement, custom attack names |
| 107164636 | Astarion, High Elf Rogue 1 | 2014 | current HP 9 / 10 |
| 107165979 | Gale, Human Wizard 1 | 2014 | attack + save spells |
| 107606626 | Karlach, Tiefling Barbarian 1 | 2014 | thrown Javelin 30/120 |
| 107607297 | Lae'zel, Githyanki Fighter 1 | 2014 | |
| 107609898 | Shadowheart, High Half-Elf Cleric 1 | 2014 | Touch spell (Inflict Wounds) |
| 133053421 | Bobby, Human Barbarian 1 | 2024 | background ASI |
| 133054584 | Diana, Human Monk 1 | 2024 | sheet lists Unarmed Strike twice |
| 133055442 | Eric, Human Fighter 1 | 2024 | |
| 133056493 | Hank, Human Ranger 1 | 2024 | |
| 133057712 | Niko, Human Cleric 1 | 2024 | 2 class modifiers dropped as unchosen; still matches |
| 133058471 | Presto, Human Wizard 1 | 2024 | |
| 133059215 | Sheila, Human Rogue 1 | 2024 | |
| 145414075 | Spurt, Kobold Sorcerer 3 | 2024 | Touch cantrip (Shocking Grasp) |
| 152579009 | Goliath Barbarian 1 | 2024 | Goliath walk 35 |

Not covered by any test character (still ⚠️): magic items that set or add
to scores, Hill Dwarf HP, reach weapons,
heavy armour speed rules, multiclass characters, `customSpeeds` overrides.

## 8. How to check a new build

1. Set the character to Public and fetch the endpoint.
2. Run the parser and compare scores, max HP and walk speed with the sheet.
3. When it differs, find the modifier that explains the gap and add the rule
   here with ✅.
