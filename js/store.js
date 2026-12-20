// All Firebase access lives here. Everything else imports store, never firebase.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getDatabase, ref, onValue, set, update, remove, get, onDisconnect,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { onChildAdded, push } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

let db;
let serverOffset = 0; // server clock minus this browser's clock, ms

// emulator: local test mode (see docs/local-testing.md) — a demo project on
// the Firebase emulators, never the live database.
export function init(config, { emulator = false } = {}) {
  if (db) return;
  db = getDatabase(initializeApp(emulator
    ? { ...config, projectId: 'demo-dnd', databaseURL: 'http://127.0.0.1:9000?ns=demo-dnd-default-rtdb' }
    : config));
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

// Arm presence cleanup for an arbitrary path (e.g. in-flight drag streams):
// if this tab dies, the server deletes the node.
export function dropOnDisconnect(path) {
  onDisconnect(ref(db, path)).remove();
}

// Firebase built-in connectivity flag.
export function onConnectionChange(cb) {
  return onValue(ref(db, '.info/connected'), snap => cb(!!snap.val()));
}

// Write val under a new child of path (the promise settles when written), then
// remove it after ttlMs, or at once if this tab disconnects first. For
// one-shot events other browsers react to.
export function pushExpiring(path, val, ttlMs) {
  const r = push(ref(db, path));
  const gone = onDisconnect(r);
  gone.remove().catch(() => {});
  setTimeout(() => { remove(r).catch(() => {}); gone.cancel().catch(() => {}); }, ttlMs);
  return set(r, val);
}
