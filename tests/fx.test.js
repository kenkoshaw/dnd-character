import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { playEffect, hitReaction, resumeHit } from '../js/fx/effects.js';
import { EFFECTS, EFFECT_GROUPS, effectById, defaultEffect, currentEffect, effectColor, effectScale, MIN_SCALE, MAX_SCALE, impactTime, isBuff } from '../js/fx/catalogue.js';
import { paintFrame } from '../js/fx/stage.js';
import { MELEE } from '../js/fx/melee.js';
import { RANGED } from '../js/fx/ranged.js';
import { isColor, shades } from '../js/fx/kit.js';
import { heard, stretch, cut } from '../js/fx/stretch.js';
import { RECORDED, RECORDING_FILES, AMBIENCE, versionsOf } from '../js/fx/recordings.js';
import { SOUND_IDS, playSound, playHitSound, setMuted, isMuted } from '../js/fx/sounds.js';

// The first effects, which attacks may still be saved with.
const GONE = ['arrow', 'bolt', 'dagger', 'firebolt', 'fireball', 'missile', 'lightning', 'ice', 'acid', 'eldritch', 'radiant', 'slash', 'punch', 'claws'];

const ALL = `slash-1 slash-2 cleave-2 cleave-3 pierce-1 pierce-2 pierce-3 smash-1 smash-2 smash-3 punch-1 punch-3 claws-1 claws-2 bite-2
  arrow-1 arrow-2 arrow-3 bolt-2 bolt-3 dagger-2 dagger-3 javelin-2 javelin-3 stone-1 stone-2 stone-3 whip-1 gust-1 gust-2 gust-3
  fire-1 fire-2 fire-3 ice-1 ice-2 ice-3 lightning-2 lightning-3 water-1 water-3 earth-1 earth-2 earth-3 poison-1 poison-3
  arcane-1 arcane-2 arcane-3 shadow-1 shadow-3
  healing-1 healing-2 healing-3 holy-1 holy-2 holy-3 shield-2 shield-3 attack-1 attack-2 speed-1 speed-3
  curse-1 curse-2 curse-3 stun-1 stun-2 stun-3 drain-1 drain-2 drain-3`.split(/\s+/);

test('EFFECTS: all of them and no others, unique ids and labels, valid kind, existing sound', () => {
  assert.deepEqual(EFFECTS.map(e => e.id).sort(), [...ALL].sort());
  assert.equal(EFFECT_GROUPS.flatMap(g => g.effects).length, EFFECTS.length);
  assert.equal(new Set(EFFECTS.map(e => e.label)).size, EFFECTS.length);
  for (const e of EFFECTS) {
    assert.ok(['ranged', 'melee', 'support'].includes(e.kind), e.id);
    for (const sound of [e.sound, ...(e.strike ? [e.strike] : [])]) assert.ok(SOUND_IDS.includes(sound), `${e.id} uses unknown sound ${sound}`);
    assert.ok(isColor(e.color), e.id);
  }
  assert.equal(new Set(EFFECTS.map(e => e.label.toLowerCase())).size, EFFECTS.length); // told apart when read out
});

test('five groups; only the buffs are buffs', () => {
  assert.deepEqual(EFFECT_GROUPS.map(g => g.id), ['melee', 'ranged', 'magic', 'buff', 'debuff']);
  for (const g of EFFECT_GROUPS) assert.ok(g.effects.some(e => e.id === g.cover), `${g.id} has one of its own as its picture`);
  for (const g of EFFECT_GROUPS) for (const e of g.effects) {
    assert.equal(isBuff(e.id), g.id === 'buff', e.id);
    if (g.id === 'melee' || g.id === 'ranged') assert.equal(e.kind, g.id, e.id);
  }
  assert.equal(isBuff('no-such-effect'), false);
  assert.equal(impactTime(effectById('healing-2'), 7) + effectById('healing-2').tail, 2400); // as long as it was made
});

test('defaultEffect: spells that help, and saving throws against no damage', () => {
  const of = (name, more) => defaultEffect({ name, range: 60, ...more });
  assert.equal(of('Healing Word', { help: true, dice: '1d4' }), 'healing-1');
  assert.equal(of('Shield of Faith', { help: true }), 'shield-3');
  assert.equal(of('Haste', { help: true }), 'speed-1');
  assert.equal(of('Bless', { help: true }), 'holy-3');
  assert.equal(of('Command', { save: true }), 'curse-1');
  assert.equal(of('Hold Person', { save: true }), 'curse-3');
  assert.equal(of('Vampiric Touch', { dice: '3d6' }), 'drain-1');
  assert.equal(of('Mind Spike', { save: true, dice: '3d8' }), 'arcane-1');
  for (const name of ['Shield Bash', 'Unarmed Strike', 'Shove']) assert.equal(isBuff(defaultEffect({ name, range: 5, save: true })), false, name);
});

test('the effects that are gone: an attack saved with one plays the closest there is', () => {
  const now = Object.fromEntries(GONE.map(id => [id, currentEffect(id)]));
  assert.deepEqual(now, {
    arrow: 'arrow-1', bolt: 'bolt-2', dagger: 'dagger-2', firebolt: 'fire-1', fireball: 'fire-2', missile: 'arcane-3', lightning: 'lightning-2',
    ice: 'ice-1', acid: 'poison-1', eldritch: 'arcane-2', radiant: 'lightning-3', slash: 'slash-1', punch: 'punch-1', claws: 'claws-1',
  });
  for (const id of GONE) {
    assert.equal(effectById(id).id, now[id]);
    assert.ok(EFFECTS.includes(effectById(id)) && !isBuff(id), id);
  }
});

test('the files in sounds/ are the recordings, each in the folder of its group, and none is unused', () => {
  const files = readdirSync(new URL('../sounds/', import.meta.url), { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => f.includes('.')).sort();
  assert.deepEqual(files, [...RECORDING_FILES, ...Object.keys(AMBIENCE).map(id => `ambience/${id}`)].map(file => `${file}.mp3`).sort());
  for (const [id, { standIn, volumes, fits }] of Object.entries(RECORDED)) {
    assert.match(id, /^(melee|ranged|magic|buff|debuff|board)\/[a-z]+(-[a-z]+)*$/);
    assert.ok(volumes.length && volumes.every(v => v > 0), id);
    assert.ok([null, 'flight', 'effect', 'move'].includes(fits), id);
    assert.ok(SOUND_IDS.includes(standIn) && !(standIn in RECORDED), id);
  }
  const used = new Set(EFFECTS.flatMap(e => [e.sound, e.strike]));
  for (const id of Object.keys(RECORDED)) assert.ok(id.startsWith('board/') || used.has(id), `${id} is not used`);
});

test('versionsOf: numbered files when there are several', () => {
  assert.deepEqual(versionsOf('melee/sword').map(v => v.file), ['melee/sword']);
  assert.deepEqual(versionsOf('melee/punch').map(v => v.file), ['melee/punch-1', 'melee/punch-2']);
  assert.equal(versionsOf('board/hit').length, 3);
});

test('what hits a wall sounds like metal or not; magic makes no sound of its own there', () => {
  const wall = id => effectById(id).wall;
  for (const id of ['slash-1', 'pierce-2', 'arrow-1', 'dagger-2']) assert.equal(wall(id), 'metal', id);
  for (const id of ['smash-1', 'punch-1', 'bite-2', 'stone-1']) assert.equal(wall(id), 'blunt', id);
  for (const id of ['fire-1', 'gust-1', 'healing-1', 'curse-1']) assert.equal(wall(id), undefined, id);
});

// A 1 kHz note that swells and fades, with silence round it.
const RATE = 44100;
const swell = Float32Array.from({ length: RATE }, (_, i) => {
  const t = (i / RATE - 0.25) / 0.5;
  return t < 0 || t > 1 ? 0 : Math.sin(2 * Math.PI * 1000 * i / RATE) * Math.sin(Math.PI * t);
});
const rises = a => a.reduce((n, v, i) => n + (i > 0 && a[i - 1] < 0 && v >= 0), 0);
const loudness = a => Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length);

test('heard: a recording without the silence round it', () => {
  const [first, end] = heard(swell);
  assert.ok(first > 0.25 * RATE && first < 0.26 * RATE, String(first));
  assert.ok(end > 0.74 * RATE && end < 0.75 * RATE, String(end));
  assert.deepEqual(heard(new Float32Array(10)), [0, 0]);
});

test('stretch: lasts as long as asked, at the same pitch and loudness, loudest in the middle', () => {
  const sound = swell.slice(...heard(swell));
  for (const seconds of [0.12, 0.25, 0.8, 1.9]) {
    const out = stretch(sound, seconds * RATE, RATE);
    assert.equal(out.length, Math.round(seconds * RATE));
    assert.ok(Math.abs(rises(out) / seconds - 1000) < 40, `${seconds} s: ${rises(out) / seconds} Hz`);
    assert.ok(Math.abs(loudness(out) / loudness(sound) - 1) < 0.1, `${seconds} s: ${loudness(out)}`);
    const third = Math.floor(out.length / 3), parts = [0, 1, 2].map(i => loudness(out.slice(i * third, (i + 1) * third)));
    assert.ok(parts[1] > parts[0] && parts[1] > parts[2], `${seconds} s: ${parts}`);
  }
  assert.equal(stretch(sound, sound.length, RATE), sound);
});

test('cut: the loudest piece, as long as asked, without a click at either end', () => {
  const piece = cut(swell, 0.2 * RATE, RATE);
  assert.equal(piece.length, 0.2 * RATE);
  assert.ok(loudness(piece) > loudness(swell.slice(0.3 * RATE, 0.5 * RATE)));
  assert.ok(Math.abs(piece[0]) < 0.01);
  assert.ok(Math.abs(piece.at(-1)) < 0.01);
  assert.equal(cut(swell, 2 * RATE, RATE), swell);
});

test('defaultEffect: melee -> slash, long-range weapon -> arrow, else arcane orb', () => {
  assert.equal(defaultEffect({ range: 5, long: null }), 'slash-1');
  assert.equal(defaultEffect({ range: 10, long: null }), 'slash-1');   // reach weapon
  assert.equal(defaultEffect({ range: 5, long: 20 }), 'slash-1');      // melee check wins
  assert.equal(defaultEffect({ range: 80, long: 320 }), 'arrow-1');
  assert.equal(defaultEffect({ range: 20, long: 60 }), 'arrow-1');     // thrown weapon
  assert.equal(defaultEffect({ range: 120, long: null }), 'arcane-1'); // spell
  assert.equal(defaultEffect({}), 'arcane-1');
  assert.equal(defaultEffect(null), 'arcane-1');
});

test('defaultEffect: the attack name picks a closer match first', () => {
  assert.equal(defaultEffect({ name: 'Unarmed Strike', range: 5 }), 'punch-1');
  assert.equal(defaultEffect({ name: 'Mantis Kick', range: 5 }), 'punch-1');
  assert.equal(defaultEffect({ name: 'Claws of Fury', range: 5 }), 'claws-1');
  assert.equal(defaultEffect({ name: 'Light Crossbow', range: 80, long: 320 }), 'bolt-2');
  assert.equal(defaultEffect({ name: 'Dagger', range: 20, long: 60 }), 'dagger-2');
  assert.equal(defaultEffect({ name: 'Fire Bolt', range: 120 }), 'fire-1');
  assert.equal(defaultEffect({ name: 'Ray of Frost', range: 60 }), 'ice-1');
  assert.equal(defaultEffect({ name: 'Longsword', range: 5 }), 'slash-1');
  assert.equal(defaultEffect({ name: 'Longbow', range: 150, long: 600 }), 'arrow-1');
  assert.equal(defaultEffect({ name: 'Greatsword', range: 5 }), 'cleave-2');
  assert.equal(defaultEffect({ name: 'Greataxe', range: 5 }), 'cleave-3');
  assert.equal(defaultEffect({ name: 'Spear', range: 5 }), 'pierce-2');
  assert.equal(defaultEffect({ name: 'Mace', range: 5 }), 'smash-3');
  assert.equal(defaultEffect({ name: 'Handaxe', range: 20, long: 60 }), 'javelin-3');
  assert.equal(defaultEffect({ name: 'Rock', range: 60, long: 240 }), 'stone-2');
  assert.equal(defaultEffect({ name: 'Sling', range: 30, long: 120 }), 'stone-1');
  assert.equal(defaultEffect({ name: 'Warhammer', range: 5 }), 'smash-1');
  assert.equal(defaultEffect({ name: 'Bite', range: 5 }), 'bite-2');
  assert.equal(defaultEffect({ name: 'Fireball', range: 150 }), 'fire-2');
  assert.equal(defaultEffect({ name: 'Firearm', range: 30, long: 90 }), 'arrow-1');
});

test('effectById: known id, unknown id falls back to the default', () => {
  assert.equal(effectById('ice-1').id, 'ice-1');
  assert.equal(effectById('no-such-effect').id, 'arcane-1');
  assert.equal(effectById(undefined).id, 'arcane-1');
  assert.equal(currentEffect('claws-1'), 'claws-1');
  for (const bad of ['no-such-effect', 'constructor', undefined, null]) assert.equal(currentEffect(bad), null);
});

test('sounds never throw without audio, mute setting round-trips', () => {
  assert.doesNotThrow(() => { playSound('twang'); playSound('nope'); playSound('melee/punch'); playHitSound(); });
  setMuted(true);
  assert.equal(isMuted(), true);
  setMuted(false);
  assert.equal(isMuted(), false);
});

test('Node: effects without a DOM resolve at once, hitReaction ignores bad input', async () => {
  await playEffect(null, 'arrow-1', { x: 0, y: 0 }, { x: 100, y: 0 }, { cellPx: 50 });
  assert.doesNotThrow(() => hitReaction(null));
});

test('resumeHit: a rebuilt token carries on a running shake, and ignores a finished one', () => {
  const fakeEl = () => { const cl = new Set(); return { classList: { add: c => cl.add(c), remove: c => cl.delete(c), has: c => cl.has(c) }, style: {}, offsetWidth: 0 }; };
  const first = fakeEl();
  hitReaction(first, 'char:a');
  const rebuilt = fakeEl();
  resumeHit(rebuilt, 'char:a', Date.now() + 200); // 200 ms into a 600 ms shake: 400 ms left
  assert.equal(rebuilt.classList.has('hit'), true);
  assert.ok(parseInt(rebuilt.style.animationDelay, 10) <= -150 && parseInt(rebuilt.style.animationDelay, 10) >= -250);
  const late = fakeEl();
  resumeHit(late, 'char:a', Date.now() + 5000); // long over
  assert.equal(late.classList.has('hit'), false);
  const other = fakeEl();
  resumeHit(other, 'monster:zzz');
  assert.equal(other.classList.has('hit'), false);
});

// ---- every effect builds against a tiny fake DOM, and cleans up after itself

function fakeDoc() {
  const doc = { pending: [], created: 0 };
  const node = tag => {
    const n = {
      tag, attrs: {}, children: [], parent: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(ch) { ch.parent = this; this.children.push(ch); return ch; },
      remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; },
      animate(frames, o) {
        assert.ok(Array.isArray(frames) && frames.length >= 2, `${tag} needs 2+ keyframes`);
        assert.ok(o.duration > 0);
        let finish; const finished = new Promise(r => { finish = r; });
        const a = { finished, cancel() { finish(); } };
        doc.pending.push(finish);
        return a;
      },
      get ownerDocument() { return doc; },
    };
    doc.created++;
    return n;
  };
  doc.createElementNS = (_ns, tag) => node(tag);
  doc.layer = () => node('div');
  return doc;
}

const flush = () => new Promise(r => setTimeout(r, 5));

test('each effect: resolves, then removes every element it added', async () => {
  const doc = fakeDoc();
  for (const hit of [true, false]) {
    for (const e of EFFECTS.filter(x => !x.paint)) {
      const layer = doc.layer();
      const p = playEffect(layer, e.id, { x: 100, y: 100 }, { x: 460, y: 220 }, { cellPx: 60, hit });
      assert.equal(layer.children.length, 1, e.id);
      doc.pending.splice(0).forEach(f => f()); // animations end
      await p;
      await flush();
      assert.equal(layer.children.length, 0, `${e.id} (hit=${hit}) left elements behind`);
    }
  }
});

test('effects survive a zero-length shot and odd options', async () => {
  const doc = fakeDoc();
  for (const e of EFFECTS.filter(x => !x.paint)) {
    const layer = doc.layer();
    const p = playEffect(layer, e.id, { x: 50, y: 50 }, { x: 50, y: 50 }, { cellPx: 0 });
    doc.pending.splice(0).forEach(f => f());
    await p;
    await flush();
    assert.equal(layer.children.length, 0, e.id);
  }
});

test('at most 40 effects at once: the oldest is dropped and its promise resolves', async () => {
  const doc = fakeDoc();
  const layer = doc.layer();
  const ps = [];
  for (let i = 0; i < 42; i++) ps.push(playEffect(layer, 'arrow-1', { x: 0, y: 0 }, { x: 300, y: 0 }, { cellPx: 50 }));
  assert.equal(layer.children.length, 40);
  await Promise.all(ps.slice(0, 2)); // dropped ones resolve straight away
  doc.pending.splice(0).forEach(f => f());
  await flush();
  assert.equal(layer.children.length, 0);
});

test('melee and ranged effects: one builder each, landing in time, in the chosen colour', () => {
  const builders = { ...MELEE, ...RANGED }, defs = EFFECTS.filter(e => !e.paint);
  assert.deepEqual(defs.map(e => e.id).sort(), Object.keys(builders).sort());
  const land = (def, cells, hit, size = 1) => {
    const text = [], els = [], from = { x: 90, y: 40 }, ang = 30, dist = cells * 50;
    const note = v => { text.push(JSON.stringify(v ?? {}, (k, x) => (typeof x === 'number' && !Number.isFinite(x) ? 'NaN' : x))); };
    const c = {
      u: size * 50, cell: 50, ang, dist, from, hit, color: '#12ab34',
      to: { x: from.x + dist * Math.cos(ang * Math.PI / 180), y: from.y + dist * Math.sin(ang * Math.PI / 180) },
      at: (p, s = 1, rot = 0) => { assert.ok([p.x, p.y, s, rot].every(Number.isFinite), def.id); return `${p.x} ${p.y} ${s} ${rot}`; },
      el(tag, attrs) { note(attrs); els.push(tag); return tag; },
      grad(stops) { note(stops); return 'url(#g)'; },
      anim(node, keys, o) {
        note(keys);
        assert.ok(o.duration > 0 && !(o.delay < 0), def.id);
        keys.forEach((f, i) => assert.ok(f.offset >= (keys[i - 1]?.offset ?? 0) && f.offset <= 1, def.id));
        assert.equal(keys.at(-1).opacity, 0, `${def.id} fades out`);
      },
      beam: () => 'g', flash() {}, ring() {},
    };
    const ms = builders[def.id](c);
    assert.ok(ms > 0 && ms <= 900, def.id);
    assert.ok(els.length <= 60, `${def.id} has ${els.length} shapes`);
    assert.equal(text.join().match(/.{0,60}(NaN|undefined|Infinity)/)?.[0], undefined, def.id);
    assert.ok(text.join().includes('#12ab34') && !text.join().includes(def.color), def.id);
    return { ms, shapes: els.length };
  };
  for (const def of defs) {
    for (const cells of [0, 1, 4, 24]) assert.ok(land(def, cells, true).shapes > land(def, cells, false).shapes, `${def.id} lands only on a hit`);
    const near = land(def, 1, true).ms, far = land(def, 6, true).ms;
    assert.ok(def.kind === 'melee' ? near === far : near < far, def.id);
    for (const size of [MIN_SCALE, MAX_SCALE]) assert.equal(land(def, 6, true, size).ms, far, `${def.id} lands at the same moment when it is bigger or smaller`);
  }
});

// ---- the painted effects, drawn on a canvas that only takes notes

test('effectColor: a chosen colour, if it is a real one', () => {
  const fire = effectById('fire-1');
  assert.equal(effectColor(fire, '#00ff00'), '#00ff00');
  for (const bad of [null, undefined, 'red', '#fff', '#00ff00"><b>', 7]) assert.equal(effectColor(fire, bad), fire.color);
  assert.deepEqual(shades('#808080'), { deep: '#2d2d2d', dark: '#575757', base: '#808080', light: '#c0c0c0', core: '#f2f2f2' });
});

test('effectScale: within limits, and 1 for anything that is no number', () => {
  assert.deepEqual([0.5, 1.3, 2, 0.1, 99, 1.23456].map(effectScale), [0.5, 1.3, 2, 0.5, 2, 1.23]);
  for (const bad of [undefined, null, '2', NaN, Infinity]) assert.equal(effectScale(bad), 1);
});

test('playEffect: a faster effect lands sooner, a bigger one is drawn bigger', async () => {
  const doc = fakeDoc(), landing = async look => {
    const layer = doc.layer(), began = performance.now();
    await playEffect(layer, 'arrow-1', { x: 0, y: 0 }, { x: 400, y: 0 }, { cellPx: 50, look });
    const took = performance.now() - began, drawn = JSON.stringify(layer.children[0].children.map(function shape(n) { return [n.attrs, n.children.map(shape)]; }));
    doc.pending.splice(0).forEach(f => f());
    await flush();
    return { took, drawn };
  };
  const plain = await landing(null), fast = await landing({ fxSpeed: 2 }), big = await landing({ fxSize: 2 }), odd = await landing({ fxSize: 'x', fxSpeed: -Infinity });
  assert.ok(fast.took < plain.took * 0.75, `${fast.took} < ${plain.took}`);
  const plainShapes = plain.drawn.replace(/fxg\d+/g, '');
  assert.equal(fast.drawn.replace(/fxg\d+/g, ''), plainShapes);
  assert.equal(odd.drawn.replace(/fxg\d+/g, ''), plainShapes);
  assert.notEqual(big.drawn.replace(/fxg\d+/g, ''), plainShapes);
});

test('impactTime: longer over a longer way, within bounds', () => {
  const fire = effectById('fire-1');
  assert.ok(impactTime(fire, 4) < impactTime(fire, 10));
  assert.equal(impactTime(fire, 1000), 1200);
});

test('painted effects: every frame draws real numbers in the chosen colour, and a miss has no impact', () => {
  globalThis.Path2D ??= class { constructor(d) { assert.doesNotMatch(d, /NaN|undefined|Infinity/); } };
  let calls, colors;
  const g = new Proxy({ globalAlpha: 1 }, {
    get: (o, name) => (name in o ? o[name] : (...args) => {
      calls++;
      for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a), String(name));
      if (name === 'arc') assert.ok(args[2] >= 0, 'radius');
      return { addColorStop() {} };
    }),
    set: (o, name, v) => { if (/Style$/.test(name)) colors.add(v); if (typeof v === 'number') assert.ok(Number.isFinite(v), name); o[name] = v; return true; },
  });
  for (const def of EFFECTS.filter(e => e.paint)) {
    for (const to of [{ x: 5, y: 5 }, { x: 400, y: -120 }]) {
      const cells = Math.hypot(to.x - 5, to.y - 5) / 50, impact = impactTime(def, cells);
      const draw = (ms, hit) => {
        calls = 0; colors = new Set();
        paintFrame(g, def, { u: 50, from: { x: 5, y: 5 }, to, impact, hit, color: '#12ab34', ms });
        return calls;
      };
      let drawn = 0;
      for (let ms = 0; ms <= impact + def.tail; ms += 20) drawn += draw(ms, true);
      assert.ok(drawn > 0, def.id);
      draw(impact * 0.6, true);
      assert.ok(colors.has('#12ab34') && !colors.has(def.color), `${def.id} takes the colour`);
      if (def.id !== 'earth-2' && def.kind !== 'support') assert.ok(draw(impact + 40, true) > draw(impact + 40, false), `${def.id} lands only on a hit`);
    }
  }
});
