// Security rules suite (design §4): database.rules.json against the Firebase
// emulators, with real users signed in through the Auth emulator and the
// same update builders the app sends (js/accounts.js).
//
// Run: npm --prefix tests/rules test   (see docs/local-testing.md)
// The root `node --test` skips this file unless the emulators are running.
import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  joinUpdate, leaveUpdate, deleteCharacterUpdate, claimCharacterUpdate,
  claimCampaignUpdate, createCampaignUpdate, deleteCampaignUpdate, renameUpdate,
} from '../../js/accounts.js';
import { battleOrder, turnFor, nextTurn } from '../../js/battle.js';

const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-rules';
const NS = `${PROJECT}-default-rtdb`;
const skip = DB_HOST && AUTH_HOST ? false : 'needs the Firebase emulators (npm --prefix tests/rules test)';

describe('database.rules.json', { skip }, () => {
  let fb; // firebase modules, loaded only when the suite runs
  const apps = [];
  let anon, dm, alice, bob; // dm owns c1, bob owns c2
  let D, A, B; // their uids

  // Writes as the emulator's admin, ignoring the rules.
  async function admin(method, path, body) {
    const res = await fetch(`http://${DB_HOST}/${path}.json?ns=${NS}`, {
      method, headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(body),
    });
    assert.ok(res.ok, `admin ${method} ${path}: ${res.status}`);
    return res.json();
  }

  async function client(name, email) {
    const { initializeApp } = fb.app;
    const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT }, name);
    apps.push(app);
    const auth = fb.auth.getAuth(app);
    fb.auth.connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });
    let uid = null;
    if (email) uid = (await fb.auth.createUserWithEmailAndPassword(auth, email, 'secret-pass')).user.uid;
    const db = fb.db.getDatabase(app, `https://${NS}.firebaseio.com`);
    const [host, port] = DB_HOST.split(':');
    fb.db.connectDatabaseEmulator(db, host, Number(port));
    const r = path => fb.db.ref(db, path);
    return {
      uid,
      set: (path, val) => fb.db.set(r(path), val),
      patch: (path, obj) => fb.db.update(r(path), obj),
      multi: obj => fb.db.update(fb.db.ref(db), obj),
      del: path => fb.db.remove(r(path)),
      get: async path => (await fb.db.get(r(path))).val(),
      mine: async () => (await fb.db.get(fb.db.query(r('characters'),
        fb.db.orderByChild('owner'), fb.db.equalTo(uid)))).val(),
    };
  }

  // A failure names the calling line (async rejections lose it otherwise).
  const caller = () => new Error().stack.split('\n')[3]?.trim().replace(/^at .*\//, '');
  const allowed = (p, why = '') => assert.doesNotReject(p, `should be allowed: ${why} ${caller()}`);
  const denied = (p, why = '') => assert.rejects(p, /permission.denied/i, `should be denied: ${why} ${caller()}`);

  before(async () => {
    fb = {
      app: await import('firebase/app'),
      auth: await import('firebase/auth'),
      db: await import('firebase/database'),
    };
    const authRes = await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
    assert.ok(authRes.ok, 'clear Auth emulator accounts');
    anon = await client('anon', null);
    dm = await client('dm', 'dm@example.test');
    alice = await client('alice', 'alice@example.test');
    bob = await client('bob', 'bob@example.test');
    [D, A, B] = [dm.uid, alice.uid, bob.uid];
  });

  after(async () => {
    await Promise.all(apps.map(a => fb.app.deleteApp(a)));
  });

  // Every test starts from: c1 (DM: dm) with bob's b1 on its board, c2 (DM:
  // bob), alice's free character a1, and legacy campaign L (no owner) whose
  // board record old1 holds a whole character.
  const NOW = 1766000000000;
  beforeEach(async () => {
    await admin('PUT', '', {
      users: {
        [D]: { name: 'Dee', campaigns: { c1: { name: 'Crypt' } } },
        [B]: { name: 'Bob', campaigns: { c2: { name: 'Second' } } },
      },
      characters: {
        a1: { owner: A, name: 'Ayla', speed: 30, createdAt: NOW },
        b1: { owner: B, name: 'Bram', speed: 25, campaign: 'c1', createdAt: NOW },
      },
      campaigns: {
        c1: {
          meta: { name: 'Crypt', owner: D, ownerName: 'Dee', createdAt: NOW, setupDone: true },
          rooms: { m1: { name: 'Hall', unlocked: true, order: 0 } },
          maps: { m1: { name: 'Hall', grid: { cellPx: 50 } } },
          characters: { b1: { owner: B, joinedAt: NOW, room: 'm1', positions: { m1: { x: 1, y: 1 } } } },
        },
        c2: { meta: { name: 'Second', owner: B, ownerName: 'Bob', createdAt: NOW } },
        L: {
          meta: { name: 'Old', createdAt: NOW, setupDone: true },
          maps: { m1: { name: 'Cellar' } },
          characters: { old1: { name: 'Seth', speed: 30, imageB64: 'data:x', room: 'm1', positions: { m1: { x: 5, y: 5 } } } },
        },
      },
    });
  });

  test('signed-out users read and write nothing', async () => {
    for (const path of ['users', `users/${A}`, 'characters', 'characters/a1', 'campaigns', 'campaigns/c1', 'campaigns/c1/meta']) {
      await denied(anon.get(path));
    }
    await denied(anon.set('characters/x', { owner: 'nobody', name: 'X' }));
    await denied(anon.set('campaigns/c1/drags/s1', { by: null, x: 1 }));
  });

  test('profiles: only you read and write yours', async () => {
    await allowed(alice.set(`users/${A}`, { name: 'Alice', createdAt: NOW }));
    assert.equal((await alice.get(`users/${A}`)).name, 'Alice');
    await denied(bob.get(`users/${A}`), "another user's campaign list stays private");
    await denied(alice.set(`users/${B}/name`, 'Mallory'));
    await denied(alice.set(`users/${D}/campaigns/c9`, { name: 'Fake' }));
  });

  test('the character list: only your own, by the owner query', async () => {
    await denied(alice.get('characters'), 'no listing everyone\'s characters (and their campaigns)');
    assert.deepEqual(Object.keys(await alice.mine()), ['a1']);
    assert.equal((await alice.get('characters/b1')).name, 'Bram', 'one character by id is fine');
  });

  test("can't delete your character while it is on a board, so it can't be on two boards", async () => {
    await denied(bob.del('characters/b1'));
    await allowed(bob.multi(deleteCharacterUpdate('b1', 'c1', { boardExists: true })));
  });

  test('create, read and delete your own character', async () => {
    await allowed(alice.set('characters/a2', { owner: A, name: 'Bee', speed: 30, createdAt: NOW }));
    assert.equal((await alice.get('characters/a2')).name, 'Bee');
    assert.equal((await bob.get('characters/a2')).name, 'Bee', 'any signed-in user reads characters');
    assert.deepEqual(Object.keys(await alice.mine()).sort(), ['a1', 'a2'], 'owner query (indexOn owner)');
    await allowed(alice.patch('characters/a2', { name: 'Bea' }));
    await allowed(alice.multi(deleteCharacterUpdate('a2', null, { boardExists: false })));
    assert.equal(await alice.get('characters/a2'), null);
  });

  test("can't create a character for someone else, or one without an owner", async () => {
    await denied(alice.set('characters/a3', { owner: B, name: 'Not mine' }));
    await denied(alice.set('characters/a3', { name: 'Nobody' }));
  });

  test("can't write someone else's character", async () => {
    await denied(alice.patch('characters/b1', { name: 'Hacked' }));
    await denied(alice.set('characters/b1/owner', A));
    await denied(alice.del('characters/b1'));
    await denied(alice.patch('characters/b1', { campaign: null }));
  });

  test("the DM edits a member's character, never its owner, never deletes it", async () => {
    await allowed(dm.patch('characters/b1', { name: 'Bram the Bold', 'ddb/hp': { max: 20, cur: 9, temp: 0 } }));
    assert.equal((await bob.get('characters/b1')).name, 'Bram the Bold');
    await denied(dm.set('characters/b1/owner', D));
    await denied(dm.del('characters/b1'));
    await denied(dm.patch('characters/b1', { campaign: 'c9' }), 'the DM never moves a character to another campaign');
    await denied(dm.patch('characters/a1', { name: 'Not a member' }));
    await denied(bob.patch('characters/a1', { name: 'Other DM' }));
    await allowed(dm.del('campaigns/c1/characters/b1'));
    await denied(dm.patch('characters/b1', { name: 'Gone' }), 'no longer a member');
  });

  test("the DM can't pull a member into another of their campaigns", async () => {
    await allowed(dm.multi(createCampaignUpdate(D, 'Dee', 'c3', 'Third', NOW)));
    await denied(dm.multi({
      'campaigns/c1/characters/b1': null,
      'characters/b1/campaign': 'c3',
      'campaigns/c3/characters/b1': { owner: B, joinedAt: NOW },
    }));
  });

  test('join a campaign', async () => {
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    assert.equal((await alice.get('characters/a1')).campaign, 'c1');
    assert.deepEqual(await alice.get('campaigns/c1/characters/a1'), { owner: A, joinedAt: NOW });
  });

  test("can't join with someone else's character, or put a token on a board without joining", async () => {
    await denied(alice.multi(joinUpdate(A, 'b1', 'c2', NOW)));
    await denied(alice.multi(joinUpdate(B, 'a1', 'c1', NOW)));
    await denied(alice.set('campaigns/c1/characters/a1', { owner: A, joinedAt: NOW }), 'board record without campaign');
    await denied(alice.multi(joinUpdate(A, 'a1', 'nowhere', NOW)), 'campaign that does not exist');
  });

  test("can't join a second campaign", async () => {
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    await denied(alice.multi(joinUpdate(A, 'a1', 'c2', NOW)));
    await denied(alice.set('characters/a1/campaign', 'c2'));
    await denied(alice.set('campaigns/c2/characters/a1', { owner: A, joinedAt: NOW }));
    // Clearing `campaign` while still on the board would sidestep the check.
    await denied(alice.set('characters/a1/campaign', null));
    await denied(alice.patch('characters/a1', { campaign: null }));
    await denied(alice.set('characters/a1', { owner: A, name: 'Ayla', speed: 30 }));
  });

  test('leave, then join another campaign', async () => {
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    await allowed(alice.multi(leaveUpdate('a1', 'c1', { boardExists: true })));
    assert.equal(await alice.get('campaigns/c1/characters/a1'), null);
    assert.equal((await alice.get('characters/a1')).campaign, undefined);
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c2', NOW)));
  });

  test('the DM removes a member, then the character can join elsewhere', async () => {
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    await allowed(dm.del('campaigns/c1/characters/a1'));
    assert.equal((await alice.get('characters/a1')).campaign, 'c1', 'left dangling until the owner acts');
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c2', NOW)));
  });

  test('a dangling campaign can be cleared without deleting the missing board record', async () => {
    await allowed(dm.del('campaigns/c1/characters/b1'));
    await allowed(bob.multi(leaveUpdate('b1', 'c1', { boardExists: false })));
    assert.equal((await bob.get('characters/b1')).campaign, undefined);
  });

  test("deleting a board record that is already gone is refused (so the updates leave it out)", async () => {
    await allowed(dm.del('campaigns/c1/characters/b1'));
    await denied(bob.multi(leaveUpdate('b1', 'c1', { boardExists: true })));
    await denied(bob.multi(deleteCharacterUpdate('b1', 'c1', { boardExists: true })));
    await allowed(bob.multi(deleteCharacterUpdate('b1', 'c1', { boardExists: false })));
  });

  test('the campaign is deleted, then the character can join elsewhere', async () => {
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    await allowed(dm.multi(deleteCampaignUpdate(D, 'c1', { exists: true })));
    assert.equal(await dm.get('campaigns/c1'), null);
    assert.equal(await dm.get(`users/${D}/campaigns/c1`), null);
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c2', NOW)));
  });

  test('deleting a campaign frees the DM\'s own character in it, in the same update', async () => {
    await allowed(dm.multi({ 'characters/d1': { owner: D, name: 'Zed', speed: 30, createdAt: NOW } }));
    await allowed(dm.multi(joinUpdate(D, 'd1', 'c1', NOW)));
    await allowed(dm.multi(deleteCampaignUpdate(D, 'c1', { exists: true, myCharIds: ['d1'] })));
    assert.equal(await dm.get('characters/d1/campaign'), null);
    assert.equal(await dm.get('campaigns/c1'), null);
  });

  test('delete a character that is on a board', async () => {
    await allowed(bob.multi(deleteCharacterUpdate('b1', 'c1', { boardExists: true })));
    assert.equal(await bob.get('characters/b1'), null);
    assert.equal(await bob.get('campaigns/c1/characters/b1'), null);
  });

  test('create a campaign as its owner only', async () => {
    await allowed(alice.multi(createCampaignUpdate(A, 'Alice', 'c3', 'Third', NOW)));
    assert.equal((await alice.get('campaigns/c3/meta')).owner, A);
    await allowed(alice.set('campaigns/c3/maps/m1/name', 'Hall'));
    await denied(alice.multi(createCampaignUpdate(B, 'Bob', 'c4', 'Forged', NOW)));
    await denied(alice.set('campaigns/c1/meta', { name: 'Mine now', owner: A }));
  });

  test("a non-owner can't delete a campaign or write its maps, rooms or settings", async () => {
    await denied(alice.del('campaigns/c1'));
    await denied(alice.multi(deleteCampaignUpdate(A, 'c1', { exists: true })));
    await denied(alice.set('campaigns/c1/maps/m1/fog/1_1', true));
    await denied(alice.set('campaigns/c1/maps/m2', { name: 'Extra' }));
    await denied(alice.set('campaigns/c1/rooms/m1/unlocked', false));
    await denied(alice.set('campaigns/c1/meta/name', 'Renamed'));
    await denied(alice.set('campaigns/c1/monsterLibrary/x', { label: 'Rat' }));
    await denied(bob.set('campaigns/c1/maps/m1/fog/1_1', true), 'members are not DMs');
    await denied(bob.patch('campaigns/c1/maps/m1/tints', { '1_1': 'blue' }), 'only the DM tints squares');
    await denied(alice.set('campaigns/c1/handouts/h1', { kind: 'letter', title: 'Fake' }));
    await denied(alice.set('campaigns/c1/handoutImages/h1', 'data:image/jpeg;base64,x'));
    await denied(alice.set('campaigns/c1/reveals/m1/r1', { name: 'Fake', cells: { '0_0': true } }));
    await denied(alice.set('campaigns/c1/shownHandout', { id: 'h1', at: 1 }));
    await denied(alice.set('campaigns/c1/pins/m1/p1', { kind: 'trap', title: 'Fake', x: 1, y: 1 }));
    await allowed(dm.set('campaigns/c1/pins/m1/p1', { kind: 'trap', title: 'Pit', text: '', x: 1, y: 1, at: 1 }));
    await denied(bob.patch('campaigns/c1/pins/m1/p1', { x: 2 }), 'only the DM moves a pin');
    await allowed(dm.set('campaigns/c1/reveals/m1/r1', { name: 'Crypt', cells: { '0_0': true } }));
    await allowed(dm.patch('campaigns/c1', { 'reveals/m1/r1': null, 'maps/m1/fog/0_0': true, 'maps/m1/monsters/n1': { libRef: 'gob', size: 1, x: 1, y: 1 } }));
    await allowed(dm.multi({ 'campaigns/c1/handouts/h1': { kind: 'letter', title: 'Note' }, 'campaigns/c1/handoutImages/h1': 'data:image/jpeg;base64,x' }));
    await allowed(dm.set('campaigns/c1/shownHandout', { id: 'h1', at: 1 }));
    await allowed(dm.set('campaigns/c1/maps/m1/fog/1_1', true));
    await allowed(dm.patch('campaigns/c1/maps/m1/tints', { '1_1': 'blue', '2_1': null }));
    await allowed(dm.del('campaigns/c1'));
  });

  test('a player moves only their own token', async () => {
    await allowed(bob.set('campaigns/c1/characters/b1/positions/m1', { x: 10, y: 20 }));
    await allowed(bob.patch('campaigns/c1/characters/b1', { room: 'm1', 'positions/m1': { x: 30, y: 40 } }));
    await allowed(alice.multi(joinUpdate(A, 'a1', 'c1', NOW)));
    // through a portal into the dark, and seen again
    await allowed(bob.patch('campaigns/c1/characters/b1', { room: 'm2', dark: 'm2', 'positions/m2': { x: 5, y: 5, hop: 'h1' } }));
    await allowed(bob.del('campaigns/c1/characters/b1/dark'));
    await denied(alice.patch('campaigns/c1/characters/b1', { room: 'm1', dark: 'm1' }), "someone else's character");
    await denied(bob.set('campaigns/c1/maps/m1/portals/h_1_1', { pair: 'p', side: 1, to: 'm2', way: 'both' }), 'only the DM links portals');
    await denied(alice.set('campaigns/c1/characters/b1/positions/m1', { x: 0, y: 0 }));
    // conditions: your own character's; the DM anyone's
    await allowed(bob.patch('campaigns/c1/characters/b1/conditions', { prone: true, stunned: { rounds: 2 } }));
    await denied(alice.patch('campaigns/c1/characters/b1/conditions', { prone: true }));
    await denied(bob.patch('campaigns/c1/maps/m1/monsters/g1/conditions', { prone: true }));
    await allowed(dm.multi({
      'campaigns/c1/characters/b1/conditions/stunned/clock': { battle: 'x', round: 1, i: 0 },
      'campaigns/c1/maps/m1/monsters/g1/conditions/prone': true,
    }));
    // lingering spells: a player's are kept with their own character, the DM's with the room
    const web = { name: 'Web', look: 'web', shape: 'square', size: 20, x: 100, y: 100, at: 1 };
    await allowed(bob.patch('campaigns/c1/characters/b1/spells', { s1: { ...web, room: 'm1', rounds: 2, clock: null } }));
    await allowed(bob.patch('campaigns/c1/characters/b1/spells/s1', { x: 150, y: 150 }));
    await denied(alice.del('campaigns/c1/characters/b1/spells/s1'));
    await denied(bob.patch('campaigns/c1/maps/m1/spells', { s2: web }));
    await allowed(dm.multi({
      'campaigns/c1/characters/b1/spells/s1/clock': { battle: 'x', round: 1, i: 0 },
      'campaigns/c1/maps/m1/spells/s2': web,
    }));
    await denied(bob.del('campaigns/c1/maps/m1/spells/s2'));
    await allowed(bob.del('campaigns/c1/characters/b1/spells/s1'));
    await denied(alice.del('campaigns/c1/characters/b1'));
    await allowed(dm.set('campaigns/c1/characters/b1/positions/m1', { x: 50, y: 50 }), 'the DM moves anyone');
    await denied(bob.set('campaigns/c1/characters/b1/owner', A));
  });

  test("only the DM hides or unhides a character", async () => {
    await denied(bob.set('campaigns/c1/characters/b1/hidden', true));
    await allowed(dm.set('campaigns/c1/characters/b1/hidden', true));
    await denied(bob.set('campaigns/c1/characters/b1/hidden', null));
    await denied(bob.patch('campaigns/c1/characters/b1', { hidden: null }));
    await allowed(bob.set('campaigns/c1/characters/b1/positions/m1', { x: 2, y: 2 }), 'still moves while hidden');
    await allowed(dm.set('campaigns/c1/characters/b1/hidden', null));
  });

  test('drags and fx only with by = your own uid', async () => {
    for (const node of ['drags', 'fx']) {
      await allowed(bob.set(`campaigns/c1/${node}/s1`, { by: B, x: 1, y: 1 }));
      await denied(bob.set(`campaigns/c1/${node}/s2`, { by: A, x: 1, y: 1 }));
      await denied(bob.set(`campaigns/c1/${node}/s3`, { x: 1, y: 1 }));
      await denied(alice.set(`campaigns/c1/${node}/s1`, { by: A, x: 2, y: 2 }), "can't take over another's stream");
      await denied(alice.del(`campaigns/c1/${node}/s1`));
      await allowed(bob.del(`campaigns/c1/${node}/s1`));
      await allowed(alice.del(`campaigns/c1/${node}/never-written`), 'onDisconnect cleanup of a missing node');
      await denied(bob.set(`campaigns/nope/${node}/s1`, { by: B, x: 1, y: 1 }), 'no campaign, no stream');
    }
  });

  test('change my display name: my profile and the campaigns I run, nobody else\'s', async () => {
    await allowed(dm.multi(renameUpdate(D, 'Dee the Second', ['c1'])));
    assert.equal(await dm.get(`users/${D}/name`), 'Dee the Second');
    assert.equal(await dm.get('campaigns/c1/meta/ownerName'), 'Dee the Second');
    await allowed(alice.multi(renameUpdate(A, 'Ally')), 'no campaigns: the profile alone');
    await denied(alice.multi(renameUpdate(A, 'Ally', ['c1'])), "another DM's campaign");
    await denied(alice.multi(renameUpdate(D, 'Ally')), "another user's profile");
    await denied(bob.multi(renameUpdate(B, 'Bobby', ['gone'])), 'a campaign that no longer exists');
  });

  test('delete my account\'s data: my characters, the campaigns I run, my profile', async () => {
    // bob: b1 sits on c1's board (dm's campaign), and he runs c2.
    await allowed(bob.multi(deleteCharacterUpdate('b1', 'c1', { boardExists: true })));
    await allowed(bob.del('campaigns/c2'));
    await allowed(bob.del(`users/${B}`));
    assert.equal(await bob.mine(), null);
    assert.equal(await bob.get('campaigns/c2/meta'), null);
    assert.equal(await dm.get('campaigns/c1/characters/b1'), null);
    assert.equal((await dm.get('campaigns/c1/meta')).owner, D, "the other DM's campaign is untouched");
    await denied(bob.del('campaigns/c1'), "not another DM's campaign");
    await denied(bob.del(`users/${D}`), "not another user's profile");
    await denied(bob.del('characters/a1'), "not another player's character");
  });

  test('claim a legacy campaign as its Dungeon Master', async () => {
    await denied(alice.set('campaigns/L/maps/m1/fog/1_1', true), 'nobody runs a legacy campaign before the claim');
    await allowed(alice.multi(claimCampaignUpdate(A, 'Alice', 'L', 'Old')));
    const meta = await alice.get('campaigns/L/meta');
    assert.equal(meta.owner, A);
    assert.equal(meta.ownerName, 'Alice');
    assert.deepEqual(await alice.get(`users/${A}/campaigns/L`), { name: 'Old' });
    await allowed(alice.set('campaigns/L/maps/m1/fog/1_1', true));
  });

  test("can't claim a campaign that has an owner", async () => {
    await denied(alice.multi(claimCampaignUpdate(A, 'Alice', 'c1', 'Crypt')));
    await denied(alice.set('campaigns/c1/meta/owner', A));
    await denied(alice.set('campaigns/c1/meta/ownerName', 'Alice'));
    await allowed(alice.multi(claimCampaignUpdate(A, 'Alice', 'L', 'Old')));
    await denied(bob.multi(claimCampaignUpdate(B, 'Bob', 'L', 'Old')), 'second claimer');
  });

  test('claim a legacy character ("This is mine")', async () => {
    const record = await bob.get('campaigns/L/characters/old1');
    await allowed(bob.multi(claimCharacterUpdate(B, 'L', 'old1', record, NOW)));
    const doc = await bob.get('characters/old1');
    assert.equal(doc.owner, B);
    assert.equal(doc.campaign, 'L');
    assert.equal(doc.name, 'Seth');
    assert.deepEqual(await bob.get('campaigns/L/characters/old1'),
      { owner: B, joinedAt: NOW, room: 'm1', positions: { m1: { x: 5, y: 5 } } });
    await allowed(bob.set('campaigns/L/characters/old1/positions/m1', { x: 6, y: 6 }));
  });

  test("can't claim a character that already has an owner", async () => {
    const record = await alice.get('campaigns/L/characters/old1');
    await allowed(bob.multi(claimCharacterUpdate(B, 'L', 'old1', record, NOW)));
    await denied(alice.multi(claimCharacterUpdate(A, 'L', 'old1', record, NOW)));
    const b1 = await alice.get('campaigns/c1/characters/b1');
    await denied(alice.multi(claimCharacterUpdate(A, 'c1', 'b1', b1, NOW)));
  });

  test('legacy characters: only the DM edits them, nobody adds new unowned ones', async () => {
    await denied(alice.set('campaigns/L/characters/old1/name', 'Renamed'));
    await allowed(alice.multi(claimCampaignUpdate(A, 'Alice', 'L', 'Old')));
    await allowed(alice.set('campaigns/L/characters/old1/name', 'Renamed'), 'the new DM');
    await denied(alice.set('campaigns/L/characters/new1', { name: 'Unowned' }));
    await denied(bob.set('campaigns/c1/characters/new2', { name: 'Unowned' }));
  });

  // ---- battle mode (js/battle.js) ----
  // c1: Bob's character b1 fights a kind of monster, "gob".
  const fighters = [{ key: 'c:b1', kind: 'char', id: 'b1', name: 'Bram' }, { key: 'm:gob', kind: 'monster', id: 'gob', name: 'Goblin' }];
  const rolled = { mapId: 'm1', phase: 'initiative', init: { chars: { b1: 15 }, monsters: { gob: 9 } } };
  const order = battleOrder(fighters, rolled); // Bram, then the goblins
  const inTurns = turn => ({ mapId: 'm1', phase: 'turns', order, turn });
  const BATTLE = 'campaigns/c1/battle';

  test('battle: only the DM starts, begins and ends one', async () => {
    await denied(bob.set(BATTLE, { mapId: 'm1', phase: 'initiative' }), 'a player');
    await denied(alice.set(BATTLE, { mapId: 'm1', phase: 'initiative' }), 'a stranger');
    await allowed(dm.set(BATTLE, { mapId: 'm1', phase: 'initiative' }));
    await denied(bob.patch(BATTLE, { phase: 'turns', order, turn: turnFor(order, 0, 1, 1) }), 'a player begins the turns');
    await denied(bob.set(`${BATTLE}/order`, order));
    await allowed(dm.patch(BATTLE, { phase: 'turns', order, turn: turnFor(order, 0, 1, 1) }));
    await denied(bob.del(BATTLE), 'a player ends it');
    await allowed(dm.del(BATTLE));
  });

  test('battle initiative: a player types their own, in range, while it is being rolled', async () => {
    await denied(bob.set(`${BATTLE}/init/chars/b1`, 12), 'no battle yet');
    await admin('PUT', BATTLE, { mapId: 'm1', phase: 'initiative' });
    await allowed(bob.set(`${BATTLE}/init/chars/b1`, 12));
    await allowed(bob.set(`${BATTLE}/init/chars/b1`, -3));
    await allowed(bob.del(`${BATTLE}/init/chars/b1`), 'clearing the box');
    await denied(bob.set(`${BATTLE}/init/chars/b1`, 100), 'out of range');
    await denied(bob.set(`${BATTLE}/init/chars/b1`, 'high'), 'not a number');
    await denied(alice.set(`${BATTLE}/init/chars/b1`, 20), "someone else's character");
    await denied(bob.set(`${BATTLE}/init/chars/a1`, 20), 'a character that is not on this board');
    await denied(bob.set(`${BATTLE}/init/monsters/gob`, 1), "the monsters' roll");
    await allowed(dm.set(`${BATTLE}/init/monsters/gob`, 9));
    await allowed(dm.set(`${BATTLE}/init/chars/b1`, 15), 'the DM fills in for a player');
    await admin('PUT', BATTLE, inTurns(turnFor(order, 0, 1, 1)));
    await denied(bob.set(`${BATTLE}/init/chars/b1`, 30), 'the turns have begun');
  });

  test('battle turn: the player whose turn it is spends movement, dashes, confirms and ends it', async () => {
    await admin('PUT', BATTLE, inTurns(turnFor(order, 0, 1, 1)));
    await allowed(bob.set(`${BATTLE}/turn/used`, 10));
    await allowed(bob.set(`${BATTLE}/turn/used`, 5), 'an undone move gives movement back');
    await allowed(bob.patch(`${BATTLE}/turn`, { dashed: true }));
    await allowed(bob.patch(`${BATTLE}/turn`, { confirmed: true }));
    await allowed(bob.set(`${BATTLE}/turn`, nextTurn(await bob.get(BATTLE))));
    assert.deepEqual(await bob.get(`${BATTLE}/turn`),
      { n: 2, i: 1, round: 1, key: 'm:gob', used: 0, dashed: false, confirmed: false });
    await denied(bob.set(`${BATTLE}/turn/used`, 5), "the monsters' turn");
    await denied(bob.set(`${BATTLE}/turn`, nextTurn(await bob.get(BATTLE))), "ending the monsters' turn");
    await allowed(dm.set(`${BATTLE}/turn`, nextTurn(await dm.get(BATTLE))), 'the DM moves it on');
    assert.deepEqual((await dm.get(`${BATTLE}/turn`)).round, 2);
  });

  test("battle turn: no cheating on your own turn, and nothing on someone else's", async () => {
    const mine = turnFor(order, 0, 1, 1);
    await admin('PUT', BATTLE, inTurns(mine));
    await denied(alice.set(`${BATTLE}/turn/used`, 5), 'not their character');
    await denied(alice.set(`${BATTLE}/turn`, nextTurn(inTurns(mine))), 'not their character');
    await denied(bob.set(`${BATTLE}/turn/used`, -5), 'negative movement');
    await denied(bob.set(`${BATTLE}/turn/used`, 'none'));
    await denied(bob.del(`${BATTLE}/turn`));
    await denied(bob.patch(`${BATTLE}/turn`, { round: 7 }), 'changing the round');
    await denied(bob.patch(`${BATTLE}/turn`, { key: 'm:gob' }), 'changing whose turn it is in place');
    await denied(bob.set(`${BATTLE}/turn`, { ...mine, n: 3 }), 'jumping two turns ahead');
    await denied(bob.set(`${BATTLE}/turn`, { ...nextTurn(inTurns(mine)), used: 20 }), 'a next turn that is not fresh');
    await denied(bob.set(`${BATTLE}/turn`, { ...nextTurn(inTurns(mine)), key: 'm:dragon' }), 'a next turn for someone not in the order');
    await denied(bob.set(`${BATTLE}/turn`, { ...nextTurn(inTurns(mine)), charId: 'b1' }), "taking the monsters' turn as their own");
    await allowed(bob.patch(`${BATTLE}/turn`, { dashed: true, used: 20 }));
    await denied(bob.patch(`${BATTLE}/turn`, { dashed: false }), 'taking a Dash back');
    await allowed(bob.patch(`${BATTLE}/turn`, { confirmed: true }));
    await denied(bob.set(`${BATTLE}/turn/used`, 0), 'moving after confirming');
    await denied(bob.patch(`${BATTLE}/turn`, { confirmed: false }), 'un-confirming');
    await allowed(dm.set(`${BATTLE}/turn/used`, 0), 'the DM can correct anything');
  });
});
