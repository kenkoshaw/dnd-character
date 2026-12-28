// "New version, click to reload": shown in a corner of every screen once the
// site has been published again since this window loaded its files. The host
// lets browsers keep files for ten minutes and a plain reload trusts those
// copies, so the button fetches every file anew first.
import { fetchAll, oldest, stampOf } from '../version.js';
import { askConfirm } from './ask.js';

const EVERY = 2 * 60_000; // between two looks at the live site
const GIVE_UP = 15_000; // fetching the new files

const running = new Map(); // url → when the copy this window runs was published
const looked = new Set();
let dismissed = 0; // the release whose message was closed
let box = null;

export function watchForUpdates() {
  // Every script and stylesheet as it loads, those of a campaign too.
  new PerformanceObserver(list => list.getEntries().forEach(e => note(e.name)))
    .observe({ type: 'resource', buffered: true });
  setTimeout(check, 3000); // the copies kept from last time may be old already
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
}

async function note(url) {
  const { origin, pathname } = new URL(url);
  if (origin !== location.origin || !/\.(js|css)$/.test(pathname) || looked.has(url)) return;
  looked.add(url);
  try {
    const res = await fetch(url, { cache: 'force-cache' }); // the browser's own copy, however old
    await res.arrayBuffer();
    const stamp = stampOf(res.headers.get('last-modified'));
    if (res.ok && stamp) running.set(url, stamp);
  } catch { /* offline: the other files tell */ }
}

async function check() {
  const file = oldest(running);
  if (document.hidden || !file) return;
  try {
    const res = await fetch(file.url, { method: 'HEAD', cache: 'no-store' });
    const live = stampOf(res.headers.get('last-modified'));
    if (res.status === 404) running.delete(file.url); // no longer part of the site: the next look asks about another
    if (res.ok && live > file.stamp && live > dismissed) show(live);
  } catch { /* offline: look again next time */ }
}

function show(live) {
  if (box) return;
  box = document.createElement('div');
  box.className = 'update-notice';
  box.setAttribute('role', 'status');
  box.innerHTML = `<button class="update-go">New version, click to reload</button>
    <button class="update-later" aria-label="Not now" title="Not now">✕</button>`;
  const [go, later] = box.children;
  go.onclick = () => reload(go);
  later.onclick = () => { dismissed = live; box.remove(); box = null; };
  document.body.appendChild(box);
}

async function reload(button) {
  // The tabs and panels are locked while fog, tints or a prepared reveal is being painted.
  if (document.querySelector('#side[inert]')
    && !await askConfirm('What you are painting is not saved yet. Reload and lose it?', { ok: 'Reload', danger: true })) return;
  button.disabled = true;
  button.textContent = 'Fetching the new version…';
  if (await refreshFiles()) { location.reload(); return; }
  button.disabled = false;
  button.textContent = 'Could not reach the site, click to try again';
}

// Replace the browser's copies of the page and of all it loads.
// → false when any of it could not be fetched
async function refreshFiles() {
  const signal = AbortSignal.timeout(GIVE_UP);
  const load = async url => {
    try {
      const res = await fetch(url, { cache: 'reload', signal });
      // A path that is gone is no reason to stay: only a comment may name it.
      return res.ok ? await res.text() : res.status === 404 ? '' : null;
    } catch { return null; }
  };
  const html = await load(location.href.split('#')[0]);
  if (!html) return false;
  const page = new DOMParser().parseFromString(html, 'text/html');
  const at = path => new URL(path, location.href).href;
  const styles = [...page.querySelectorAll('link[rel=stylesheet]')].map(l => at(l.getAttribute('href')));
  const scripts = [...page.querySelectorAll('script[src]')].map(s => at(s.getAttribute('src')));
  const js = await fetchAll(scripts, load);
  // And whatever else this window runs, or the message could come straight back.
  const rest = [...new Set([...styles, ...running.keys()])].filter(url => !js.has(url));
  return ![...js.values(), ...await Promise.all(rest.map(load))].includes(null);
}
