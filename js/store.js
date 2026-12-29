// All Firebase access lives here. Everything else imports store, never firebase.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getDatabase, ref, onValue, set, update, remove, get, onDisconnect, query, orderByChild, orderByKey, equalTo, endBefore, startAfter, runTransaction,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { onChildAdded, push } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut as fbSignOut, updateProfile,
  deleteUser, reauthenticateWithCredential, EmailAuthProvider,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

let db;
let auth;
let serverOffset = 0; // server clock minus this browser's clock, ms

// emulator: local test mode (see docs/local-testing.md) — a demo project on
// the Firebase emulators, never the live database.
export function init(config, { emulator = false } = {}) {
  if (db) return;
  const app = initializeApp(emulator
    ? { ...config, projectId: 'demo-dnd', databaseURL: 'http://127.0.0.1:9000?ns=demo-dnd-default-rtdb' }
    : config);
  db = getDatabase(app);
  auth = getAuth(app);
  if (emulator) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  onValue(ref(db, '.info/serverTimeOffset'), snap => { serverOffset = Number(snap.val()) || 0; });
}

// The server's clock, estimated. Use it (not Date.now) for timestamps that
// other browsers compare, so a wrong local clock cannot hide a shot.
export const serverNow = () => Date.now() + serverOffset;

// Subscribe; returns unsubscribe. cb receives plain value (null if absent).
export function sub(path, cb) {
  return onValue(ref(db, path), snap => cb(snap.val()));
}

// Subscribe to children added AFTER now: cb(key, value). Firebase sends the
// existing children first and then the initial value event; both are skipped.
export function subAdded(path, cb) {
  const r = ref(db, path);
  let live = false;
  const offAdded = onChildAdded(r, snap => { if (live) cb(snap.key, snap.val()); });
  const offReady = onValue(r, () => { live = true; });
  return () => { offAdded(); offReady(); };
}

export const write = (path, val) => set(ref(db, path), val);
export const patch = (path, obj) => update(ref(db, path), obj);
export const del = (path) => remove(ref(db, path));
export const readOnce = async (path) => (await get(ref(db, path))).val();
// One atomic update of several paths, relative to the database root.
export const multi = (updates) => update(ref(db), updates);

// Subscribe to the children of `path` whose `child` equals `value`
// (needs ".indexOn" in the rules). Returns unsubscribe.
export function subWhere(path, child, value, cb) {
  return onValue(query(ref(db, path), orderByChild(child), equalTo(value)), snap => cb(snap.val()));
}

// One read of the children of `path` whose `child` equals `value`.
export const readWhere = async (path, child, value) =>
  (await get(query(ref(db, path), orderByChild(child), equalTo(value)))).val();

// The children of `path` whose keys come before, or after, `key`: side is 'before' or 'after'.
const keysOf = (path, side, key) => query(ref(db, path), orderByKey(), side === 'before' ? endBefore(key) : startAfter(key));
export const subKeys = (path, side, key, cb) => onValue(keysOf(path, side, key), snap => cb(snap.val()));
export const readKeys = async (path, side, key) => (await get(keysOf(path, side, key))).val();

// Arm presence cleanup for an arbitrary path (e.g. in-flight drag streams):
// if this tab dies, the server deletes the node.
export function dropOnDisconnect(path) {
  onDisconnect(ref(db, path)).remove();
}

// Firebase built-in connectivity flag.
export function onConnectionChange(cb) {
  return onValue(ref(db, '.info/connected'), snap => cb(!!snap.val()));
}

// Marks the record at `path` as taken → true for the one window that did it
// first, false for any other, or when the record is gone.
export async function claim(path) {
  const { committed } = await runTransaction(ref(db, path), v => (v && !v.done ? { ...v, done: true } : undefined), { applyLocally: false });
  return committed;
}

// Write val under a new child of path (resolves with its key when written), then
// remove it after ttlMs, or at once if this tab disconnects first. For
// one-shot events other browsers react to.
export function pushExpiring(path, val, ttlMs) {
  const r = push(ref(db, path));
  const gone = onDisconnect(r);
  gone.remove().catch(() => {});
  setTimeout(() => { remove(r).catch(() => {}); gone.cancel().catch(() => {}); }, ttlMs);
  return set(r, val).then(() => r.key);
}

// ---- accounts (Firebase Auth, email and password) ----

// cb(user | null) now and on every sign-in or sign-out. user: {uid, name, email}.
export function onAuth(cb) {
  return onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, name: u.displayName || '', email: u.email || '' } : null));
}

export const uid = () => auth.currentUser?.uid ?? null;

export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password);

// New account with a display name, plus its profile at users/<uid>.
export async function signUp(name, email, password) {
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(user, { displayName: name }).catch(() => {}); // the profile below also has it
  await write(`users/${user.uid}`, { name, createdAt: Date.now() });
}

export const resetPassword = email => sendPasswordResetEmail(auth, email);

// The name on the sign-in itself (the profile at users/<uid> also has it).
export const setDisplayName = name => updateProfile(auth.currentUser, { displayName: name });

// Checks the signed-in user's password; throws an auth error when it is wrong.
// A fresh check is also what lets deleteSignIn go through.
export const confirmPassword = password =>
  reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, password));

// Removes the sign-in for good and signs out. Delete the user's data first:
// afterwards nobody is allowed to.
export const deleteSignIn = () => deleteUser(auth.currentUser);
export const signOut = () => fbSignOut(auth);
