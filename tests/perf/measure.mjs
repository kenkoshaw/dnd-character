// Measures the app with a Dungeon Master and five players in one campaign
// (docs/local-testing.md, "Speed"). Prints a table and writes the numbers to OUT.
//   node measure.mjs [latency] [draw] [load]      all three when none is named
import fs from 'node:fs';
import { openTable, db, at, block, wait, median, sorted, TORCHLIT, LINES } from './table.mjs';

const parts = process.argv.slice(2);
const wants = part => !parts.length || parts.includes(part);
const results = {};
const note = (part, name, values) => {
  (results[part] ??= {})[name] = values;
  console.log(`${part.padEnd(8)}${name.padEnd(44)}${Object.entries(values).map(([k, v]) => `${k} ${v === null ? '?' : v}`).join('   ')}`);
};
const table = await openTable();
const { base, players, dm } = table;
const ROUNDS = Number(process.env.ROUNDS) || 8;
const hero = i => players[i].charId;
const fxEvent = `(o) => store.pushExpiring('${base}/fx', { sid: 'x', mapId: 'one', targetKind: null, targetId: null, attackName: 'x', by: ctx.uid, at: store.serverNow(), ...o }, 4000)`;

// ---------------------------------------------------------------- how long until the others see it

// Everyone's window at once, in daylight, so that this machine drawing six
// windows is as small a part of the numbers as can be.
async function latency() {
  await db.put(`${base}/rooms/one/atmosphere`, null);
  const lines = ['usual', 'good', 'good', 'usual', 'usual', 'poor'];
  const all = [];
  for (const [i, who] of [dm, ...players].entries()) {
    const w = await table.join(who, lines[i]);
    await w.page.setViewportSize({ width: 900, height: 600 });
    all.push(w);
  }
  const [D, ...P] = all;
  await wait(3000);
  // act(round) → the time it was done; test: what the watching windows wait for
  async function watch(name, watchers, act, test, rest = 1500) {
    const took = watchers.map(() => []);
    for (let r = 0; r < ROUNDS; r++) {
      const seen = watchers.map(w => w.page.evaluate(([t]) => __when(t, 8000), [test(r)]));
      await wait(60);
      const t0 = await act(r), times = await Promise.all(seen);
      times.forEach((t, i) => { if (t) took[i].push(t - t0); });
      await wait(rest);
    }
    const flat = took.flat();
    note('latency', name, { median: median(flat), slowest: Math.max(...flat), missed: ROUNDS * watchers.length - flat.length });
  }
  const left = (kind, id) => `Math.round(parseFloat(document.querySelector('[data-${kind}-id="${id}"]').style.left))`;
  const others = all.filter(w => w !== P[0]);

  // A player drags their character; the clock starts when they let go.
  const spots = r => at(1, 2 + r % 2 * 2);
  await watch('a player moves: the others see it', others, async r => {
    const { page } = P[0];
    const px = await page.evaluate(({ id, to }) => {
      const b = document.querySelector(`[data-char-id="${id}"]`).getBoundingClientRect(), { panX, panY, zoom } = ctx.world.view;
      return { a: [b.x + b.width / 2, b.y + b.height / 2], b: [to.x * zoom + panX, to.y * zoom + panY] };
    }, { id: hero(0), to: spots(r) });
    await page.mouse.move(...px.a);
    await page.mouse.down();
    await page.mouse.move(...px.b, { steps: 6 });
    await page.evaluate(() => { addEventListener('pointerup', () => { self.__up = Date.now(); }, { capture: true, once: true }); });
    await page.mouse.up();
    return page.evaluate(() => __up);
  }, r => `Math.abs(ctx.characters['${hero(0)}'].positions.one.y - ${spots(r).y}) < 20 && document.querySelector('[data-char-id="${hero(0)}"]')`);

  // The same drag as the DM watches it happen: how far behind the hand it is.
  {
    const { page } = P[0], lag = [];
    for (let r = 0; r < 4; r++) {
      const from = await page.evaluate(id => { const b = document.querySelector(`[data-char-id="${id}"]`).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, hero(0));
      await page.evaluate(id => { const el = document.querySelector(`[data-char-id="${id}"]`); self.__hand = []; el.addEventListener('pointermove', () => __hand.push([Date.now(), parseFloat(el.style.left)])); }, hero(0));
      await D.page.evaluate(id => {
        self.__saw = []; let last = null; const end = performance.now() + 2600;
        const look = () => { const x = parseFloat(document.querySelector(`[data-char-id="${id}"]`)?.style.left); if (x !== last) { last = x; __saw.push([Date.now(), x]); } if (performance.now() < end) requestAnimationFrame(look); };
        look();
      }, hero(0));
      await page.mouse.move(...from); await page.mouse.down();
      for (let i = 1; i <= 60; i++) { await page.mouse.move(from[0] + i, from[1] + 8); await wait(16); }
      await page.mouse.move(...from); await page.mouse.up(); await wait(1200);
      const hand = await page.evaluate(() => __hand), saw = (await D.page.evaluate(() => __saw)).slice(1);
      for (const [t, x] of saw) { const h = hand.find(([, hx]) => Math.abs(hx - x) < 0.01); if (h && t > h[0]) lag.push(t - h[0]); }
    }
    note('latency', 'a drag: how far behind the DM sees it', { median: median(lag), slowest: Math.max(...lag), 'updates per drag': Math.round(lag.length / 4) });
  }

  await watch('the DM moves an NPC: the players see it', P, async r => D.page.evaluate(async ([path, to]) => { const t = Date.now(); store.patch(path, to); return t; }, [`${base}/maps/one/monsters/m0`, at(7, 1 + r % 2)]),
    r => `ctx.monsterData.m0.y === ${at(7, 1 + r % 2).y} && ${left('monster', 'm0')} > 0`);
  await watch('an attack: the others see it start', all.filter(w => w !== P[1]), async () => P[1].page.evaluate(([f, from, to]) => { const t = Date.now(); eval(f)({ from, to, effect: 'fire-2', targetKind: 'monster', targetId: 'm5' }); return t; }, [fxEvent, at(2, 1), at(8, 3)]),
    () => 'document.querySelector("#fx").childElementCount > 0', 3500);

  // In a battle: an area attack on six NPCs, with the damage typed.
  await db.put(`${base}/battle`, { id: 'b', mapId: 'one', phase: 'turns', order: [{ key: `c:${hero(1)}`, name: 'Birch', init: 9 }, { key: 'm:k0', name: 'Goblin', init: 3 }], turn: { n: 1, i: 0, round: 1, key: `c:${hero(1)}`, charId: hero(1), used: 0, dashed: false, confirmed: false } });
  await wait(1000);
  const six = ['m0', 'm1', 'm2', 'm3', 'm4', 'm5'];
  const fire = r => P[1].page.evaluate(([f, from, to, ids]) => {
    const t = Date.now(), hit = ids.map(id => ({ kind: 'monster', id }));
    eval(f)({ from, to, effect: 'fire-2', caught: hit, lands: true, points: hit.map(h => ({ ...h, n: 1 })) });
    return t;
  }, [fxEvent, at(2, 1), at(8, 3), six]);
  await watch('damage to 1 of 6 NPCs: everyone sees it', all, fire, r => `ctx.monsterData.m0.hp.cur === ${199 - r}`, 3500);
  await db.patch(`${base}/maps/one/monsters`, Object.fromEntries(six.map(id => [`${id}/hp/cur`, 200])));
  await wait(800);
  await watch('damage to all 6 NPCs: everyone sees it', all, fire, r => `${JSON.stringify(six)}.every(id => ctx.monsterData[id].hp.cur === ${199 - r})`, 3500);
  await db.put(`${base}/battle`, null);

  await watch('the DM reveals a room: light starts', P, async r => D.page.evaluate(([path, v]) => { const t = Date.now(); store.write(path, v); return t; }, [`${base}/maps/one/fog`, r % 2 ? table.fog : { ...table.fog, ...block(18, 0, 23, 6) }]).then(async t => (r % 2 ? t : t)),
    r => (r % 2 ? 'ctx.revealed.size === 252' : 'ctx.spread.now()'), 5500);

  // Changing tabs: gone to before, and back.
  const tab = async (w, name) => w.page.evaluate(n => { const t = Date.now(); [...document.querySelectorAll('#tabs .tab')].find(b => b.textContent.includes(n)).click(); return t; }, name);
  for (const w of [P[0], P[4]]) {
    const took = [], down = w.stats.down;
    for (let r = 0; r < 6; r++) {
      const to = r % 2 ? 'One' : 'Two', id = r % 2 ? 'one' : 'two';
      const t0 = await tab(w, to);
      const t = await w.page.evaluate(i => __when(`ctx.viewMapId === '${i}' && ctx.grid && document.querySelector('#mapImg').complete && document.querySelector('#mapImg').naturalWidth > 0`, 30000), id);
      took.push(t - t0);
      await wait(1500);
    }
    note('latency', `changing tabs on a ${w.line} line`, { first: took[0], 'later median': median(took.slice(2)), 'MB fetched for 6': +((w.stats.down - down) / 1e6).toFixed(1) });
  }
  for (const w of all) await w.close();
}

// ---------------------------------------------------------------- how hard a window works

// One window at a time with the machine to itself, slowed down to a quarter
// (a modest laptop); the other players are writes to the database. Counted is
// the page's main thread, which does everything but the final drawing: while it
// is busy nothing moves or answers. The drawing itself is left out: this
// machine has no graphics card and does it in software, so it says nothing.
async function traced(cdp, play) {
  const events = [], add = e => events.push(...e.value);
  cdp.on('Tracing.dataCollected', add);
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'devtools.timeline,cc,toplevel,disabled-by-default-devtools.timeline' });
  const t0 = performance.now();
  await play();
  const secs = (performance.now() - t0) / 1000, done = new Promise(r => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', add);
  // Only the page's own process: it is the one that runs the app's functions.
  const page = events.find(e => e.name === 'FunctionCall' && String(e.args?.data?.url).includes('/js/')) ?? events.find(e => e.name === 'ProxyMain::BeginMainFrame');
  const mine = events.filter(e => e.ph === 'X' && e.pid === page?.pid && e.tid === page?.tid);
  const tasks = mine.filter(e => e.name === 'RunTask'), waits = mine.filter(e => e.name === 'Commit'); // Commit: waiting for the drawing
  const spent = tasks.map(t => (t.dur - waits.filter(w => w.ts >= t.ts && w.ts <= t.ts + t.dur).reduce((n, w) => n + w.dur, 0)) / 1000);
  return { secs, spent, frames: waits.length };
}

// PROFILE=1: which functions the time goes to, instead.
async function profiled(cdp, name, play) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.start');
  await play();
  const { profile } = await cdp.send('Profiler.stop'), self = new Map(), all = new Map();
  const nodes = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map(profile.nodes.flatMap(n => (n.children || []).map(c => [c, n.id])));
  const label = n => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
  profile.samples.forEach((id, i) => {
    const ms = profile.timeDeltas[i] / 1000;
    self.set(label(nodes.get(id)), (self.get(label(nodes.get(id))) || 0) + ms);
    const seen = new Set();
    for (let at = id; at; at = parent.get(at)) seen.add(label(nodes.get(at)));
    for (const l of seen) all.set(l, (all.get(l) || 0) + ms);
  });
  const top = m => [...m].filter(([l]) => !/^\((idle|root|program)/.test(l)).sort((a, b) => b[1] - a[1]).slice(0, 14);
  console.log(`\n== ${name}\n  itself:`);
  for (const [l, ms] of top(self)) console.log(`  ${String(Math.round(ms)).padStart(6)}  ${l}`);
  console.log('  with what it calls:');
  for (const [l, ms] of top(all)) console.log(`  ${String(Math.round(ms)).padStart(6)}  ${l}`);
}

async function draw() {
  const move = (i, c, r) => db.put(`${base}/characters/${hero(i)}/positions/one`, at(c, r));
  const shot = (id, o) => db.put(`${base}/fx/${id}`, { sid: 'x', mapId: 'one', targetKind: null, targetId: null, attackName: 'x', by: 'x', at: Date.now(), ...o });
  const EFFECTS = ['fire-2', 'lightning-2', 'arrow-1', 'cleave-2', 'ice-3'];
  let walked = 0; // everybody is somewhere new each time, or nothing would be sent
  const scenes = {
    'nothing happens': async () => wait(5000),
    'ordinary play: everyone walks, NPCs too': async () => {
      for (let r = 0; r < 12; r++) {
        const row = 1 + walked++ % 7 % 5;
        await Promise.all([move(r % 5, 1 + r % 5, row), r % 2 && db.patch(`${base}/maps/one/monsters/m${r % 12}`, at(7 + r % 4, row))]);
        await wait(420);
      }
    },
    'five attacks at once, three times, with damage': async () => {
      for (let v = 0; v < 3; v++) {
        await Promise.all(EFFECTS.map((effect, i) => shot(`s${v}${i}${Date.now()}`, { from: at(1 + i, 1), to: at(7 + i % 4, 3), effect, targetKind: 'monster', targetId: `m${4 + i % 4}` })));
        await wait(500);
        for (let i = 0; i < 5; i++) { await db.put(`${base}/maps/one/monsters/m${4 + i % 4}/hp/cur`, 180 - v * 5 - i); await wait(40); }
        await wait(1100);
      }
    },
    'a big reveal': async () => { await db.patch(`${base}/maps/one/fog`, block(18, 0, 29, 20)); await wait(5500); await db.put(`${base}/maps/one/fog`, table.fog); await wait(800); },
    'five drags at once': async () => {
      for (let k = 0; k < 40; k++) {
        await Promise.all(players.map((p, i) => db.put(`${base}/drags/s${i}`, { by: p.uid, startX: at(1 + i, 1).x, startY: at(1 + i, 1).y, x: at(1 + i, 1).x, y: at(1, 1).y + k * 10, charId: p.charId, mapId: 'one' })));
        await wait(90);
      }
      await db.del(`${base}/drags`); await wait(500);
    },
    'moving round the map': async w => {
      const { mouse } = w.page;
      for (let i = 0; i < 6; i++) { await mouse.move(700, 450); await mouse.wheel(0, -120); await wait(120); }
      await mouse.move(700, 800); await mouse.down();
      for (let i = 0; i < 120; i++) { await mouse.move(700 + Math.sin(i / 9) * 260, 800 - Math.abs(Math.cos(i / 9)) * 200); await wait(16); }
      await mouse.up();
      for (let i = 0; i < 12; i++) { await mouse.wheel(0, 120); await wait(60); }
    },
  };
  for (const [who, role] of [[players[0], 'player'], [dm, 'DM']]) {
    await db.put(`${base}/rooms/one/atmosphere`, TORCHLIT);
    const w = await table.join(who, 'good'), { page, cdp } = w;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await wait(4000);
    for (const [name, play] of Object.entries(scenes)) {
      await db.put(`${base}/maps/one/fog`, table.fog);
      await wait(1200);
      if (process.env.PROFILE) { await profiled(cdp, name, () => play(w)); continue; }
      const { secs, spent, frames } = await traced(cdp, () => play(w)), total = spent.reduce((n, v) => n + v, 0);
      note('draw', `${role}: ${name}`, {
        'busy ms a second': Math.round(total / secs), 'longest freeze ms': Math.round(Math.max(0, ...spent)),
        'freezes over 50 ms': spent.filter(v => v > 50).length, 'redraws a second': Math.round(frames / secs),
      });
    }
    await w.close();
  }
}

// ---------------------------------------------------------------- how long opening takes

async function load() {
  await db.put(`${base}/rooms/one/atmosphere`, TORCHLIT);
  const BOARD = `document.querySelector('#rail') && document.querySelectorAll('#characters .token').length === 5 && document.querySelector('#mapImg')?.complete && document.querySelector('#mapImg').naturalWidth > 0`;
  for (const line of ['usual', 'poor']) {
    const form = [], cold = [], warm = [], mb = [];
    for (let r = 0; r < 3; r++) {
      const w = await table.join(players[r], line);
      mb.push(w.stats.down / 1e6);
      form.push(w.opened.form); cold.push(w.opened.board);
      await wait(1500);
      const t0 = Date.now();
      await w.page.reload({ waitUntil: 'commit' });
      warm.push(await w.page.evaluate(t => __when(t, 60000), BOARD) - t0);
      await w.close();
    }
    note('load', `first visit, ${line} line`, { 'sign-in form ms': median(form), 'then board ms': median(cold), MB: +median(mb).toFixed(1) });
    note('load', `opened again, ${line} line`, { 'board ms': median(warm) });
  }
}

try {
  if (wants('latency')) await latency();
  if (wants('draw')) await draw();
  if (wants('load')) await load();
} finally {
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ lines: LINES, results }, null, 1));
  await table.close();
}
process.exit();
