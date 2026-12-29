import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeCharacters, createMemberWatcher, isDangling, newCharacterDoc, joinUpdate, leaveUpdate,
  deleteCharacterUpdate, claimCharacterUpdate, claimCampaignUpdate, createCampaignUpdate,
  deleteCampaignUpdate, roleChoices, joinOptions, unownedIds, parseInvite, authMessage, placeholderImage,
  renameUpdate, cleanDisplayName, directRole,
} from '../js/accounts.js';

test('mergeCharacters: board record plus character doc, one object per character', () => {
  const board = {
    a: { owner: 'u1', room: 'm1', positions: { m1: { x: 1, y: 2 } }, joinedAt: 5 },
    legacy: { name: 'Seth', speed: 30, room: 'm1' },
    waiting: { owner: 'u2', joinedAt: 6 },
  };
  const docs = { a: { owner: 'u1', campaign: 'c1', name: 'Ayla', speed: 25 } };
  assert.deepEqual(mergeCharacters(board, docs), {
    a: { owner: 'u1', room: 'm1', positions: { m1: { x: 1, y: 2 } }, joinedAt: 5, campaign: 'c1', name: 'Ayla', speed: 25 },
    legacy: { name: 'Seth', speed: 30, room: 'm1' },
  });
  assert.deepEqual(mergeCharacters(null, {}), {});
  assert.deepEqual(mergeCharacters({ gone: { owner: 'u1' } }, { gone: null }), {}, 'deleted doc');
  assert.deepEqual(mergeCharacters({ h: { owner: 'u1', hidden: true, room: 'm1' } }, { h: { owner: 'u1', name: 'H', hidden: false, room: 'm9' } }),
    { h: { owner: 'u1', name: 'H', hidden: true, room: 'm1' } }, 'the board wins over the doc');
});

// Fake store.sub: remembers live subscriptions, lets the test push values.
function fakeStore() {
  const live = new Map();
  return {
    live,
    sub(path, cb) { live.set(path, cb); return () => live.delete(path); },
    push(path, value) { live.get(path)?.(value); },
  };
}

test('createMemberWatcher follows members: subscribes on join, unsubscribes on leave and teardown', () => {
  const s = fakeStore();
  const seen = [];
  let lastBoard = null;
  const stop = createMemberWatcher(s.sub, 'c1', (chars, board) => { seen.push(chars); lastBoard = board; });
  assert.deepEqual([...s.live.keys()], ['campaigns/c1/characters']);

  s.push('campaigns/c1/characters', { a: { owner: 'u1', room: 'm1' }, old: { name: 'Seth' } });
  assert.deepEqual([...s.live.keys()].sort(), ['campaigns/c1/characters', 'characters/a'], 'no sub for legacy');
  assert.deepEqual(Object.keys(seen.at(-1)), ['old'], 'a member shows once its doc arrives');
  assert.deepEqual(Object.keys(lastBoard), ['a', 'old'], 'raw board records come along');

  s.push('characters/a', { owner: 'u1', name: 'Ayla' });
  assert.equal(seen.at(-1).a.name, 'Ayla');
  assert.equal(seen.at(-1).a.room, 'm1');

  // Token moves re-render but never resubscribe.
  const subCalls = s.live.size;
  s.push('campaigns/c1/characters', { a: { owner: 'u1', room: 'm2' }, old: { name: 'Seth' } });
  assert.equal(s.live.size, subCalls);
  assert.equal(seen.at(-1).a.room, 'm2');

  s.push('campaigns/c1/characters', { old: { name: 'Seth' } }); // a left
  assert.deepEqual([...s.live.keys()], ['campaigns/c1/characters']);
  assert.deepEqual(Object.keys(seen.at(-1)), ['old']);

  s.push('campaigns/c1/characters', { a: { owner: 'u1' } }); // a rejoins: fresh doc needed
  assert.ok(s.live.has('characters/a'));
  assert.deepEqual(seen.at(-1), {}, 'old doc was forgotten on leave');

  stop();
  assert.equal(s.live.size, 0);
});

test('isDangling: campaign gone or board record gone', () => {
  assert.equal(isDangling(null, { owner: 'u' }), true);
  assert.equal(isDangling({ name: 'C' }, null), true);
  assert.equal(isDangling({ name: 'C' }, { owner: 'u' }), false);
});

test('newCharacterDoc belongs to its creator and starts free', () => {
  assert.deepEqual(newCharacterDoc({ uid: 'u1', name: 'Ayla', speed: 30, imageB64: 'data:x', now: 7 }),
    { owner: 'u1', name: 'Ayla', speed: 30, imageB64: 'data:x', createdAt: 7 });
});

test('joinUpdate sets the campaign and creates the board record in one update', () => {
  assert.deepEqual(joinUpdate('u1', 'a', 'c1', 9), {
    'characters/a/campaign': 'c1',
    'campaigns/c1/characters/a': { owner: 'u1', joinedAt: 9 },
  });
});

test('leave and delete only touch a board record that still exists', () => {
  assert.deepEqual(leaveUpdate('a', 'c1', { boardExists: true }),
    { 'characters/a/campaign': null, 'campaigns/c1/characters/a': null });
  assert.deepEqual(leaveUpdate('a', 'c1', { boardExists: false }), { 'characters/a/campaign': null });
  assert.deepEqual(deleteCharacterUpdate('a', 'c1', { boardExists: true }),
    { 'characters/a': null, 'campaigns/c1/characters/a': null });
  assert.deepEqual(deleteCharacterUpdate('a', null, { boardExists: true }), { 'characters/a': null });
});

test('claimCharacterUpdate splits a legacy record into character data and its place on the board', () => {
  const record = {
    name: 'Seth', speed: 30, imageB64: 'data:x', ddb: { id: '1', hp: { max: 9 } }, ringColor: '#f00',
    room: 'm1', positions: { m1: { x: 1, y: 2 } }, hidden: true,
  };
  assert.deepEqual(claimCharacterUpdate('u1', 'c1', 'old', record, 4), {
    'characters/old': {
      createdAt: 4, name: 'Seth', speed: 30, imageB64: 'data:x', ddb: { id: '1', hp: { max: 9 } },
      ringColor: '#f00', owner: 'u1', campaign: 'c1',
    },
    'campaigns/c1/characters/old': { owner: 'u1', joinedAt: 4, room: 'm1', positions: { m1: { x: 1, y: 2 } }, hidden: true },
  });
});

test('campaign updates: create, claim, delete', () => {
  assert.deepEqual(createCampaignUpdate('u1', 'Dee', 'c1', 'Crypt', 3), {
    'campaigns/c1/meta': { name: 'Crypt', owner: 'u1', ownerName: 'Dee', createdAt: 3 },
    'users/u1/campaigns/c1': { name: 'Crypt' },
  });
  assert.deepEqual(claimCampaignUpdate('u1', 'Dee', 'L', 'Old'), {
    'campaigns/L/meta/owner': 'u1', 'campaigns/L/meta/ownerName': 'Dee', 'users/u1/campaigns/L': { name: 'Old' },
  });
  assert.deepEqual(deleteCampaignUpdate('u1', 'c1', { exists: true }),
    { 'users/u1/campaigns/c1': null, 'campaigns/c1': null });
  assert.deepEqual(deleteCampaignUpdate('u1', 'c1', { exists: false }), { 'users/u1/campaigns/c1': null });
  assert.deepEqual(deleteCampaignUpdate('u1', 'c1', { exists: true, myCharIds: ['z'] }),
    { 'users/u1/campaigns/c1': null, 'campaigns/c1': null, 'characters/z/campaign': null });
});

test('roleChoices: DM for the owner, then my own characters; hidden ones apart', () => {
  const characters = {
    a: { owner: 'me', name: 'Ayla' },
    h: { owner: 'me', name: 'Hid', hidden: true },
    b: { owner: 'other', name: 'Bram' },
    old: { name: 'Seth' },
  };
  const owner = roleChoices({ uid: 'me', isOwner: true, characters });
  assert.deepEqual(owner.roles.map(r => r.kind === 'dm' ? 'dm' : r.charId), ['dm', 'a']);
  assert.deepEqual(owner.hidden.map(r => r.charId), ['h']);
  const player = roleChoices({ uid: 'other', isOwner: false, characters });
  assert.deepEqual(player.roles.map(r => r.charId), ['b']);
});

test('joinOptions: free characters can join, ones held elsewhere cannot', () => {
  const mine = {
    here: { name: 'Zed', campaign: 'c1' },
    free: { name: 'Ayla' },
    away: { name: 'Bram', campaign: 'c2' },
    dangling: { name: 'Cora', campaign: 'gone' },
    removed: { name: 'Dax', campaign: 'c1' }, // DM removed it from this board
  };
  const opts = joinOptions(mine, 'c1', ['here'], { c2: 'Second' });
  assert.deepEqual(opts.map(o => [o.id, o.free, o.campaignName]), [
    ['free', true, undefined],
    ['away', false, 'Second'],
    ['dangling', true, undefined],
    ['removed', true, undefined],
  ]);
});

test('unownedIds lists legacy board records only', () => {
  assert.deepEqual(unownedIds({ a: { owner: 'u' }, old: { name: 'Seth' } }), ['old']);
  assert.deepEqual(unownedIds(null), []);
});

test('parseInvite accepts a link or a bare code', () => {
  assert.equal(parseInvite('https://x.github.io/dnd/#/c/abc123def456'), 'abc123def456');
  assert.equal(parseInvite('  abc123def456 '), 'abc123def456');
  assert.equal(parseInvite('http://localhost:8080/?emu#/c/Zx9abcdefgh'), 'Zx9abcdefgh');
  assert.equal(parseInvite('not a link'), null);
  assert.equal(parseInvite(''), null);
});

test('authMessage turns Firebase codes into friendly text', () => {
  assert.equal(authMessage('auth/invalid-credential'), 'Wrong email or password.');
  assert.equal(authMessage('auth/wrong-password'), 'Wrong email or password.');
  assert.match(authMessage('auth/email-already-in-use'), /already exists/);
  assert.match(authMessage('auth/weak-password'), /longer password/);
  assert.equal(authMessage('auth/operation-not-allowed'),
    "Accounts aren't switched on yet: the site owner must enable Email/Password sign-in in Firebase.");
  assert.match(authMessage('auth/something-new'), /Something went wrong/);
});

test('placeholderImage is an SVG data URL with the first letter, stable per name', () => {
  const img = placeholderImage('ayla');
  assert.match(img, /^data:image\/svg\+xml,/);
  assert.match(decodeURIComponent(img), />A<\/text>/);
  assert.equal(placeholderImage('ayla'), img);
  assert.notEqual(placeholderImage('bram'), img);
  assert.match(decodeURIComponent(placeholderImage('<b>')), />\?<\/text>/, 'markup characters never reach the SVG');
  assert.match(decodeURIComponent(placeholderImage('')), />\?<\/text>/);
});

test('cleanDisplayName trims and caps at 40 characters', () => {
  assert.equal(cleanDisplayName('  Dana  '), 'Dana');
  assert.equal(cleanDisplayName('   '), '');
  assert.equal(cleanDisplayName(undefined), '');
  assert.equal(cleanDisplayName('x'.repeat(60)).length, 40);
});

test('renameUpdate: my profile, and the owner name on each campaign I run', () => {
  assert.deepEqual(renameUpdate('u1', 'Dana'), { 'users/u1/name': 'Dana' });
  assert.deepEqual(renameUpdate('u1', 'Dana', ['c1', 'c2']), {
    'users/u1/name': 'Dana',
    'campaigns/c1/meta/ownerName': 'Dana',
    'campaigns/c2/meta/ownerName': 'Dana',
  });
});

test('directRole: players are their own character, only the owner is asked', () => {
  const none = { isOwner: false, roles: [], hidden: [], options: [], unowned: [], remembered: null, mayJoin: true };
  const dm = { kind: 'dm' }, a = { kind: 'char', charId: 'a' }, b = { kind: 'char', charId: 'b' };
  const free = id => ({ id, free: true });
  assert.deepEqual(directRole({ ...none, roles: [a] }), { enter: a });
  assert.deepEqual(directRole({ ...none, roles: [a], options: [free('z')], unowned: ['old'] }), { enter: a });
  assert.equal(directRole({ ...none, roles: [a, b] }), null);
  assert.deepEqual(directRole({ ...none, roles: [a, b], remembered: 'b' }), { enter: b });
  assert.deepEqual(directRole({ ...none, options: [free('z'), { id: 'y', free: false }] }), { join: 'z' });
  assert.equal(directRole({ ...none, options: [free('z')], mayJoin: false }), null); // just removed by the DM
  assert.equal(directRole({ ...none, options: [free('z')], remembered: 'z' }), null); // removed, then the page reloaded
  assert.deepEqual(directRole({ ...none, options: [free('z')], remembered: 'y' }), { join: 'z' });
  assert.equal(directRole({ ...none, options: [free('z'), free('y')] }), null);
  assert.equal(directRole({ ...none, options: [free('z')], hidden: [a] }), null);
  assert.equal(directRole({ ...none, options: [free('z')], unowned: ['old'] }), null); // may want to claim it
  assert.equal(directRole(none), null);
  assert.deepEqual(directRole({ ...none, isOwner: true, roles: [dm] }), { enter: dm });
  assert.equal(directRole({ ...none, isOwner: true, roles: [dm, a], remembered: 'a' }), null);
  assert.equal(directRole({ ...none, isOwner: true, roles: [dm], options: [free('z')] }), null);
});
