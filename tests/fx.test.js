import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, effectById, defaultEffect, isEffectId, playEffect, hitReaction, resumeHit } from '../js/fx/effects.js';
import { effectIcon, ICON_IDS } from '../js/fx/icons.js';
import { ATTACK_SOUNDS, SOUND_IDS, HIT_SOUND_IDS, playSound, playHitSound, setMuted, isMuted } from '../js/fx/sounds.js';

const WANTED = ['arrow', 'bolt', 'dagger', 'firebolt', 'fireball', 'missile', 'lightning', 'ice', 'acid', 'eldritch', 'radiant', 'slash', 'punch', 'claws'];

test('EFFECTS: the 14 effects, unique ids and labels, valid kind, existing sound', () => {
  assert.deepEqual(EFFECTS.map(e => e.id).sort(), [...WANTED].sort());
  assert.equal(new Set(EFFECTS.map(e => e.label)).size, EFFECTS.length);
  for (const e of EFFECTS) {
    assert.ok(['ranged', 'melee'].includes(e.kind), e.id);
    assert.ok(SOUND_IDS.includes(e.sound), `${e.id} uses unknown sound ${e.sound}`);
  }
  assert.deepEqual(EFFECTS.filter(e => e.kind === 'melee').map(e => e.id).sort(), ['claws', 'punch', 'slash']);
});

test('every effect has a picture of its own, and unknown ids get the default one', () => {
  assert.deepEqual([...ICON_IDS].sort(), [...WANTED].sort());
  assert.equal(new Set(WANTED.map(effectIcon)).size, WANTED.length);
  for (const id of WANTED) assert.match(effectIcon(id), /^data:image\/svg\+xml,[^"<>\s]*$/); // safe inside src="…"
  assert.equal(effectIcon('nope'), effectIcon('missile'));
});

test('SOUND_IDS: attack sounds and three hit sounds exist', () => {
  assert.ok(ATTACK_SOUNDS.every(([id]) => SOUND_IDS.includes(id)));
  for (const id of ['twang', 'thunk', 'whoosh', 'fire', 'zap', 'thunder', 'ice', 'splash', 'magic', 'swish', 'punch', 'claw']) {
    assert.ok(SOUND_IDS.includes(id), id);
  }
  assert.equal(HIT_SOUND_IDS.length, 3);
  for (const id of HIT_SOUND_IDS) assert.ok(SOUND_IDS.includes(id), id);
});

test('defaultEffect: melee -> slash, long-range weapon -> arrow, else magic missile', () => {
  assert.equal(defaultEffect({ range: 5, long: null }), 'slash');
  assert.equal(defaultEffect({ range: 10, long: null }), 'slash');   // reach weapon
  assert.equal(defaultEffect({ range: 5, long: 20 }), 'slash');      // melee check wins
  assert.equal(defaultEffect({ range: 80, long: 320 }), 'arrow');
  assert.equal(defaultEffect({ range: 20, long: 60 }), 'arrow');     // thrown weapon
  assert.equal(defaultEffect({ range: 120, long: null }), 'missile'); // spell
  assert.equal(defaultEffect({}), 'missile');
  assert.equal(defaultEffect(null), 'missile');
});

test('defaultEffect: the attack name picks a closer match first', () => {
  assert.equal(defaultEffect({ name: 'Unarmed Strike', range: 5 }), 'punch');
  assert.equal(defaultEffect({ name: 'Mantis Kick', range: 5 }), 'punch');
  assert.equal(defaultEffect({ name: 'Claws of Fury', range: 5 }), 'claws');
  assert.equal(defaultEffect({ name: 'Light Crossbow', range: 80, long: 320 }), 'bolt');
  assert.equal(defaultEffect({ name: 'Dagger', range: 20, long: 60 }), 'dagger');
  assert.equal(defaultEffect({ name: 'Fire Bolt', range: 120 }), 'firebolt');
  assert.equal(defaultEffect({ name: 'Ray of Frost', range: 60 }), 'ice');
  assert.equal(defaultEffect({ name: 'Longsword', range: 5 }), 'slash');
  assert.equal(defaultEffect({ name: 'Longbow', range: 150, long: 600 }), 'arrow');
});

test('effectById: known id, unknown id falls back to the default', () => {
  assert.equal(effectById('ice').id, 'ice');
  assert.equal(effectById('no-such-effect').id, 'missile');
  assert.equal(effectById(undefined).id, 'missile');
  assert.ok(isEffectId('claws'));
  assert.ok(!isEffectId('no-such-effect'));
});

test('sounds never throw without audio, mute setting round-trips', () => {
  assert.doesNotThrow(() => { playSound('twang'); playSound('nope'); playHitSound(); });
  setMuted(true);
  assert.equal(isMuted(), true);
  setMuted(false);
  assert.equal(isMuted(), false);
});

test('Node: effects without a DOM resolve at once, hitReaction ignores bad input', async () => {
  await playEffect(null, 'arrow', { x: 0, y: 0 }, { x: 100, y: 0 }, { cellPx: 50 });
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
    for (const e of EFFECTS) {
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
  for (const e of EFFECTS) {
    const layer = doc.layer();
    const p = playEffect(layer, e.id, { x: 50, y: 50 }, { x: 50, y: 50 }, { cellPx: 0 });
    doc.pending.splice(0).forEach(f => f());
    await p;
    await flush();
    assert.equal(layer.children.length, 0, e.id);
  }
});

test('at most 8 effects at once: the oldest is dropped and its promise resolves', async () => {
  const doc = fakeDoc();
  const layer = doc.layer();
  const ps = [];
  for (let i = 0; i < 10; i++) ps.push(playEffect(layer, 'fireball', { x: 0, y: 0 }, { x: 300, y: 0 }, { cellPx: 50 }));
  assert.equal(layer.children.length, 8);
  await Promise.all(ps.slice(0, 2)); // dropped ones resolve straight away
  doc.pending.splice(0).forEach(f => f());
  await flush();
  assert.equal(layer.children.length, 0);
});
