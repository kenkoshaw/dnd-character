// A whole table for the performance measurements: the site, the Firebase
// emulators behind a simulated connection for each window, a campaign with a
// Dungeon Master and five characters, and the windows themselves. Everything is
// made up and lives in the emulators only.
import http2 from 'node:http2';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { summarize, newCharacterSheetUpdates } from '../../js/ddb.js';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const SITE = process.env.SITE_DIR || repo; // another checkout, to compare with
const { chromium } = createRequire(path.join(repo, 'tests/e2e/x.js'))('@playwright/test');
const SDK = path.join(repo, 'tests/rules/node_modules/firebase');
export const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- database, as its admin

const NS = 'demo-dnd-default-rtdb';
const call = async (method, where, body) => {
  const res = await fetch(`http://127.0.0.1:9000/${where}.json?ns=${NS}`, {
    method, headers: { Authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${where}: ${res.status} ${await res.text()}`);
  return res.json();
};
export const db = { get: w => call('GET', w), put: (w, v) => call('PUT', w, v), patch: (w, v) => call('PATCH', w, v), del: w => call('DELETE', w) };

// ---------------------------------------------------------------- the site

// Served as GitHub Pages does: HTTP/2, compressed, kept by the browser for ten
// minutes. Two things differ: the Firebase SDK comes from here instead of
// gstatic, and the emulators' addresses are those of the window's own connection.
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
const stamp = new Date(Date.now() - 3600e3).toUTCString();
function serveSite(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-perf-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  // Trusted by its fingerprint: a browser told to ignore the certificate would keep no files.
  const print = execFileSync('sh', ['-c', `openssl x509 -in ${dir}/c.pem -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64`]).toString().trim();
  const files = new Map();
  const read = (url, host) => {
    const [, sdk] = url.match(/^\/fb\/(firebase-\w+\.js)$/) || [];
    const file = sdk ? path.join(SDK, sdk) : path.join(SITE, url === '/' ? 'index.html' : url);
    if (!sdk && !file.startsWith(path.resolve(SITE))) return null;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return null;
    let body = fs.readFileSync(file);
    if (/\.(js|html)$/.test(file)) {
      body = body.toString().replaceAll('https://www.gstatic.com/firebasejs/10.12.2/', '/fb/');
      if (url === '/js/store.js') body = body.replace('127.0.0.1:9000', `127.0.0.1:${host + 1}`).replace('127.0.0.1:9099', `127.0.0.1:${host + 2}`);
      body = Buffer.from(body);
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream', small = /text|javascript|svg/.test(type);
    return { body: small ? gzipSync(body) : body, headers: { 'content-type': type, 'cache-control': 'max-age=600', 'last-modified': stamp, ...(small && { 'content-encoding': 'gzip' }) } };
  };
  const server = http2.createSecureServer({ key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) });
  server.on('stream', (stream, h) => {
    const url = h[':path'].split('?')[0], key = `${h[':authority']}${url}`;
    if (!files.has(key)) files.set(key, read(url, Number(h[':authority'].split(':')[1])));
    const file = files.get(key);
    stream.on('error', () => {});
    if (!file) { stream.respond({ ':status': 404 }); stream.end(); return; }
    stream.respond({ ':status': 200, ...file.headers });
    stream.end(h[':method'] === 'HEAD' ? undefined : file.body);
  });
  server.on('sessionError', () => {});
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ print, close: () => server.close() })));
}

// ---------------------------------------------------------------- connections

// One home connection: every byte of a window goes through it, late and at its
// speed. rtt: there and back in ms; jitter: up to so much more each way;
// down, up: megabits a second.
export const LINES = {
  good: { rtt: 25, jitter: 5, down: 60, up: 15 },
  usual: { rtt: 45, jitter: 12, down: 30, up: 8 },
  poor: { rtt: 120, jitter: 40, down: 8, up: 2 },
};
function connection(line, ports) {
  const free = { down: 0, up: 0 }, stats = { down: 0, up: 0 };
  const pump = (from, to, way) => {
    let last = 0; // bytes never overtake each other
    const queue = [];
    const next = () => {
      while (queue.length && queue[0].due <= performance.now() + 0.5) { const { chunk } = queue.shift(); if (!to.destroyed) to.write(chunk); }
      if (queue.length) setTimeout(next, queue[0].due - performance.now());
    };
    from.on('data', chunk => {
      const now = performance.now();
      stats[way] += chunk.length;
      free[way] = Math.max(now, free[way]) + chunk.length * 8 / (line[way] * 1000);
      last = Math.max(last, free[way] + line.rtt / 2 + Math.random() * line.jitter);
      queue.push({ chunk, due: last });
      if (queue.length === 1) setTimeout(next, last - now);
    });
    from.on('close', () => setTimeout(() => to.destroy(), Math.max(0, last - performance.now()) + 5));
    from.on('error', () => {});
  };
  const servers = ports.map(([own, target]) => net.createServer(a => {
    const b = net.connect(target, '127.0.0.1');
    a.setNoDelay(); b.setNoDelay();
    pump(a, b, 'up'); pump(b, a, 'down');
  }).listen(own, '127.0.0.1'));
  return { stats, close: () => servers.forEach(s => s.close()) };
}

// ---------------------------------------------------------------- the campaign

const CELL = 100, COLS = 30, ROWS = 21;
export const at = (c, r) => ({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL });
export const block = (c0, r0, c1, r1) => {
  const out = {};
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) out[`${c}_${r}`] = true;
  return out;
};
// Five rooms by three, each 6 × 7 squares, with a doorway in every wall and some windows.
function walls() {
  const out = {};
  for (let c = 0; c <= COLS; c += 6) for (let r = 0; r < ROWS; r++) if (r % 7 !== 3) out[`v_${c}_${r}`] = r % 7 === 5 ? 'window' : true;
  for (let r = 0; r <= ROWS; r += 7) for (let c = 0; c < COLS; c++) if (c % 6 !== 2) out[`h_${c}_${r}`] = true;
  return out;
}
// Drawn in a browser: a map about as heavy as the app lets one be, and token pictures.
async function pictures(browser) {
  const page = await browser.newPage();
  const out = await page.evaluate(async ({ w, h, cell }) => {
    let s = 11;
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const map = seed => {
      s = seed;
      const c = canvas(w, h), g = c.getContext('2d');
      g.fillStyle = '#7a6f5a'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26000; i++) {
        g.fillStyle = `hsla(${20 + random() * 60},${10 + random() * 30}%,${20 + random() * 60}%,.5)`;
        g.fillRect(random() * w, random() * h, 4 + random() * 40, 4 + random() * 40);
      }
      for (let q = 0.85; ; q -= 0.05) { const url = c.toDataURL('image/jpeg', q); if (url.length < 2_800_000) return url; }
    };
    const token = hue => {
      const c = canvas(128, 128), g = c.getContext('2d');
      g.beginPath(); g.arc(64, 64, 64, 0, 7); g.clip();
      for (let i = 0; i < 260; i++) { g.fillStyle = `hsl(${hue + random() * 40},50%,${20 + random() * 60}%)`; g.beginPath(); g.arc(random() * 128, random() * 128, 4 + random() * 14, 0, 7); g.fill(); }
      return c.toDataURL('image/png');
    };
    return { maps: [map(7), map(8)], tokens: Array.from({ length: 11 }, (_, i) => token(i * 33)) };
  }, { w: COLS * CELL, h: ROWS * CELL, cell: CELL });
  await page.close();
  return out;
}

const HEROES = ['Ash', 'Birch', 'Cedar', 'Dogwood', 'Elm'];
const KINDS = ['Goblin', 'Orc', 'Wolf', 'Ogre', 'Bat', 'Rat'];
export const TORCHLIT = { light: 'dark', lightAt: 55, torches: true, torchFt: 35, spots: { a: at(8, 3), b: at(15, 10), c: at(3, 17), d: at(20, 4) } };

async function account(name) {
  const email = `${name.toLowerCase()}-${Date.now()}@example.test`, password = 'emulator-only-1';
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, displayName: name, returnSecureToken: true }),
  });
  return { name, email, password, uid: (await res.json()).localId };
}

async function seed(browser) {
  const { maps, tokens } = await pictures(browser);
  const cid = `perf${Date.now().toString(36)}`, base = `campaigns/${cid}`;
  const dm = await account('Dungeon'), players = [];
  await db.put(`users/${dm.uid}`, { name: dm.name, campaigns: { [cid]: { name: 'Measured' } } });
  await db.put(base, { meta: { name: 'Measured', owner: dm.uid, ownerName: 'Dungeon', createdAt: 1, setupDone: true, autoDeath: false } });
  const sheet = summarize(JSON.parse(fs.readFileSync(path.join(repo, 'tests/fixtures/ddb/seth.json'))).data);
  for (const [i, name] of HEROES.entries()) {
    const who = await account(name), charId = `hero${i}${cid}`;
    await db.put(`users/${who.uid}`, { name });
    await db.put(`characters/${charId}`, { owner: who.uid, name, speed: 30, imageB64: tokens[i], imageChoice: 'own', createdAt: 1, campaign: cid });
    await db.patch(`characters/${charId}`, newCharacterSheetUpdates(sheet, '1', { walk: 30, hpMax: 40 }));
    await db.put(`${base}/characters/${charId}`, { owner: who.uid, joinedAt: 1, room: 'one', positions: { one: at(1 + i, 1), two: at(1 + i, 1) } });
    players.push({ ...who, charId });
  }
  await db.put(`${base}/monsterLibrary`, Object.fromEntries(KINDS.map((label, i) => [`k${i}`, { label, imageB64: tokens[5 + i], defaultMaxHp: 200, speed: 30, attacks: { a1: { name: 'Bite', range: 5, effect: 'bite-2' } } }])));
  const map = (name, b64, monsters) => ({
    name, fogInit: true, image: { b64, w: COLS * CELL, h: ROWS * CELL }, grid: { cellPx: CELL, offX: 0, offY: 0, color: '#000000', opacity: 0.4, visible: true },
    startTile: { col: 1, row: 5 }, fog: block(0, 0, 17, 13), walls: walls(), monsters,
  });
  const monsters = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${i}`, { libRef: `k${i % 6}`, size: 1, ...at(7 + i % 4, 1 + 2 * Math.floor(i / 4)), hp: { cur: 200, max: 200 }, hpVisible: true }]));
  await db.put(`${base}/maps/one`, map('One', maps[0], monsters));
  await db.put(`${base}/maps/two`, map('Two', maps[1], null));
  await db.put(`${base}/rooms`, { one: { name: 'One', unlocked: true, order: 0, atmosphere: TORCHLIT }, two: { name: 'Two', unlocked: true, order: 1 } });
  return { cid, base, dm, players, fog: block(0, 0, 17, 13) };
}

// ---------------------------------------------------------------- windows

// In every page: __when(test) resolves with the time (Date.now) of the first
// frame in which test() holds; test is source text and may use ctx.
const PROBE = () => {
  if (self.origin === 'null') return;
  for (const kind of ['dm', 'char']) localStorage.setItem(`vtt_tour_${kind}`, 'done');
  performance.setResourceTimingBufferSize?.(2000);
  self.__campaign = async () => { self.ctx ??= (await import('/js/campaign.js')).ctx; self.store ??= await import('/js/store.js'); };
  self.__when = (source, ms = 20000) => new Promise(resolve => {
    const test = new Function(`return (${source})`), end = performance.now() + ms;
    const look = () => {
      let ok = false;
      try { ok = test(); } catch { /* not there yet */ }
      if (ok) resolve(Date.now()); else if (performance.now() > end) resolve(null); else requestAnimationFrame(look);
    };
    look();
  });
};

let nextPort = 8500;
// Starts everything. close() ends it.
export async function openTable() {
  const server = await serveSite(8443);
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
    args: [`--ignore-certificate-errors-spki-list=${server.print}`, '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const table = await seed(browser), open = [];
  // who: table.dm or one of table.players. → { page, cdp, line, stats, who, close }
  async function join(who, line = 'usual') {
    const port = nextPort;
    nextPort += 10;
    const net = connection(LINES[line], [[port, 8443], [port + 1, 9000], [port + 2, 9099]]);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(PROBE);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const url = `https://localhost:${port}/?emu#/c/${table.cid}`;
    const t0 = Date.now(), opened = {};
    await page.goto(url, { waitUntil: 'commit' });
    await page.locator('#auEmail').waitFor({ timeout: 60000 });
    opened.form = Date.now() - t0;
    await page.locator('#auEmail').fill(who.email);
    await page.locator('#auPw').fill(who.password);
    const t1 = Date.now();
    await page.locator('#auForm button').click();
    await page.locator('#rail').waitFor({ timeout: 60000 });
    const w = {
      page, who, line, opened, url, stats: net.stats, errors, cdp: await context.newCDPSession(page),
      ready: async () => { await page.evaluate(() => __campaign()); await page.evaluate(() => __when('document.querySelector("#mapImg").naturalWidth > 0 && document.querySelectorAll("#characters .token").length === 5', 60000)); },
      close: async () => { await context.close(); net.close(); },
    };
    await w.ready();
    opened.board = Date.now() - t1;
    open.push(w);
    return w;
  }
  return { ...table, join, close: async () => { for (const w of open) if (w.errors.length) console.log('PAGE ERRORS', w.who.name, w.errors); await browser.close(); server.close(); } };
}

export const sorted = list => [...list].sort((a, b) => a - b);
export const median = list => { const s = sorted(list); return s.length ? s[Math.floor(s.length / 2)] : null; };
