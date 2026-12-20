// Firebase web app config (public-by-design identifiers, safe to commit).
export const firebaseConfig = {
  apiKey: 'AIzaSyC5h5SsKlNk_yQieNwQv4ho3kjdI7I7llk',
  authDomain: 'dnd-traverse.firebaseapp.com',
  databaseURL: 'https://dnd-traverse-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'dnd-traverse',
  storageBucket: 'dnd-traverse.firebasestorage.app',
  messagingSenderId: '193816243991',
  appId: '1:193816243991:web:545d20a20e6a76c2075152',
};

// Cloudflare Worker that reads D&D Beyond for the board (docs/ddb-proxy-setup.md).
// Empty string = D&D Beyond linking is hidden everywhere.
export const ddbProxyUrl = 'https://ddb-proxy.kenkoshaw.workers.dev';
