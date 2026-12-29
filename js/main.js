import { firebaseConfig } from './config.js';
import * as store from './store.js';
import { showAuthScreen } from './ui/authScreen.js';
import { showLobby } from './ui/lobby.js';
import { watchForUpdates } from './ui/updateNotice.js';

// ?emu on localhost = local test mode against the Firebase emulators.
const emulator = ['localhost', '127.0.0.1'].includes(location.hostname)
  && new URLSearchParams(location.search).has('emu');
store.init(firebaseConfig, { emulator });
watchForUpdates();
// On the way to a campaign: fetch the board now, while Firebase checks who this is.
if (location.hash.startsWith('#/c/')) import('./campaign.js').catch(() => {}); // route() asks again, and says so

let user; // undefined until Firebase Auth reports; then {uid, name, email} or null
let closeScreen = null; // tears down the lobby's or the campaign's subscriptions
let routeSeq = 0;

async function route() {
  const seq = ++routeSeq;
  closeScreen?.();
  closeScreen = null;
  const root = document.getElementById('app');
  root.innerHTML = '';
  // Signed out: sign in first; the same hash (lobby or campaign) follows.
  if (!user) { showAuthScreen(root); return; }
  const m = location.hash.match(/^#\/c\/([A-Za-z0-9]+)/);
  if (!m) { closeScreen = showLobby(root, user); return; }
  const cid = m[1];
  const meta = await store.readOnce(`campaigns/${cid}/meta`).catch(() => null);
  if (seq !== routeSeq) return; // a newer route took over meanwhile
  if (!meta) {
    root.innerHTML = `<div class="landing"><h1>Campaign not found</h1>
      <button onclick="location.hash='#/'">Back to the lobby</button></div>`;
    return;
  }
  const { enterCampaign, closeCampaign } = await import('./campaign.js');
  if (seq !== routeSeq) return;
  enterCampaign(root, cid, meta);
  closeScreen = closeCampaign;
}

store.onAuth(u => {
  const changed = user === undefined || u?.uid !== user?.uid;
  user = u;
  if (changed) route();
});
window.addEventListener('hashchange', () => { if (user !== undefined) route(); });
