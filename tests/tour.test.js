import test from 'node:test';
import assert from 'node:assert/strict';
import { DM_STEPS, PLAYER_STEPS, applicable, viewOf, progress, placeBox, cornerSpot } from '../js/tour.js';

const state = (seen = [], more = {}) => ({
  has: sel => seen.includes(sel), setup: false, painting: false, clear: null, kinds: 0, attacks: 0, npcs: 0, at: null,
  battle: false, did: { attack: 0, ping: 0 }, ...more,
});
const step = (steps, id) => steps.find(s => s.id === id);
const next = (steps, id, s) => steps[applicable(steps, steps.findIndex(x => x.id === id) + 1, s)]?.id;

test('every step has something to say, its own id, and a real step to go back to', () => {
  for (const steps of [DM_STEPS, PLAYER_STEPS]) {
    assert.equal(new Set(steps.map(s => s.id)).size, steps.length);
    for (const s of steps) {
      assert.ok(s.title && s.text && s.chapter, s.id);
      if (s.lost) assert.ok(steps.findIndex(x => x.id === s.lost) < steps.indexOf(s), `${s.id} goes back`);
      if (!s.target && !s.corner) assert.ok(s.choice, `${s.id} points at nothing`);
    }
    assert.ok(!steps.at(-1).when, 'the last step always shows');
  }
});

test('the DM starts at the picture during setup, and at the NPCs in a campaign that is set up', () => {
  assert.equal(DM_STEPS[applicable(DM_STEPS, 0, state([], { setup: true }))].id, 'upload');
  assert.equal(DM_STEPS[applicable(DM_STEPS, 0, state())].id, 'npcs');
});

test('grid lines that don’t fit lead round the grid steps again; lines that do, past them', () => {
  assert.equal(next(DM_STEPS, 'check', state(['#calSave'], { setup: true })), 'start');
  assert.equal(next(DM_STEPS, 'check', state(['#calOk'], { setup: true })), 'again');
  assert.equal(next(DM_STEPS, 'again', state(['#tNext'], { setup: true })), 'check2');
});

test('a grid that was found goes on to the start tile, one that was not to the points', () => {
  assert.equal(next(DM_STEPS, 'room', state(['#calFinding'], { setup: true })), 'found');
  assert.equal(next(DM_STEPS, 'found', state(['#calSave'], { setup: true })), 'start');
  assert.equal(next(DM_STEPS, 'found', state(['#calOk'], { setup: true })), 'points');
  assert.equal(next(DM_STEPS, 'found', state(['#tNext'], { setup: true })), 'check');
});

test('skipping the NPC leaves out what needs one', () => {
  assert.equal(next(DM_STEPS, 'form', state()), 'reveal');
  assert.equal(next(DM_STEPS, 'form', state([], { kinds: 1 })), 'open');
});

test('done: what changed since the step began, not what was there already', () => {
  const placed = step(DM_STEPS, 'place').until, moved = step(PLAYER_STEPS, 'move').until, fired = step(PLAYER_STEPS, 'fire').until;
  assert.equal(placed({ ...state([], { npcs: 2 }), since: { npcs: 2 } }), false);
  assert.equal(placed({ ...state([], { npcs: 3 }), since: { npcs: 2 } }), true);
  assert.equal(moved({ ...state([], { at: '5,5' }), since: { at: null } }), false);
  assert.equal(moved({ ...state([], { at: '9,5' }), since: { at: '5,5' } }), true);
  assert.equal(fired({ ...state([], { did: { attack: 1 } }), since: { did: { attack: 0 } } }), true);
});

test('a step follows what is on screen', () => {
  const form = step(DM_STEPS, 'form');
  assert.equal(viewOf(form, state(['#monPic[hidden]'])).target, '#monFile');
  assert.ok(viewOf(form, state(['#monPic[hidden]'])).example);
  assert.equal(viewOf(form, state(['#cropOk', '#monPic[hidden]'])).target, '#cropOk');
  assert.equal(viewOf(form, state()).target, '#monAdd');
  assert.equal(viewOf(step(DM_STEPS, 'upload'), state()).example.into, '#suFile');
  assert.equal(viewOf(step(DM_STEPS, 'upload'), state(['#suContinue'])).example, undefined);
});

test('progress counts within a chapter', () => {
  const i = DM_STEPS.findIndex(s => s.id === 'clear');
  assert.equal(progress(DM_STEPS, i), 'Fog · 2 of 4');
});

test('the pop-up goes beside the panel, on the screen, and to the corner when there is no room', () => {
  const view = { w: 1280, h: 720 }, box = { w: 300, h: 160 };
  const r = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h });
  const tool = r(20, 400, 40, 40), panel = r(980, 60, 290, 640), field = r(1000, 300, 200, 30), button = r(1100, 10, 40, 36);
  assert.equal(placeBox(tool, tool, box, view).x, 104);
  assert.equal(placeBox(field, panel, box, view).x, 980 - 44 - 300);
  assert.equal(placeBox(field, panel, box, view, { gap: 200 }).x, 980 - 44 - 200 - 300);
  const below = placeBox(button, button, box, view);
  assert.ok(below.y === 90 && below.x + box.w <= view.w);
  assert.deepEqual(placeBox(r(10, 10, 1260, 700), r(10, 10, 1260, 700), box, view), cornerSpot(box, view));
});
