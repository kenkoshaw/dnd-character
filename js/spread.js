// How light spreads into newly revealed squares, on the players' screens. Pure:
// no DOM, no Firebase; spreadPlay.js plays it and render/fogLayer.js draws it.
//
// It comes in from what the players could see already:
//   - along every edge between the two with no wall on it: each gap in a wall is
//     a source, and without walls all of the shared side is
//   - only walls between them: from the middle of the shared side
//   - fog between them: from the middle of the new squares, in a circle
//   - a player's own character stands in them, and could not see until now (it came
//     out of a portal, or its room was locked): from the character
// Separate new areas each follow their own case. Walls inside an area hold the
// light up: it goes round them, and a part it can't get into lights up from the
// middle of the wall it shares, once the light gets there.
//
// The answer is a distance field: how far (in squares) light has come when it
// reaches a spot, for SAMPLES × SAMPLES spots to a square.
import { cellKey, parseCellKey } from './geometry.js';
import { edgeKey, cellInMap } from './walls.js';

const BIG = 2500;        // squares: a box larger than this gets fewer spots to a square
export const SOFT = 1.3; // squares from the full light to the dark at its rim

const SIDES = [ // neighbour, and the edge between
  { dc: 0, dr: -1, edge: (c, r) => ['h', c, r] }, { dc: 0, dr: 1, edge: (c, r) => ['h', c, r + 1] },
  { dc: -1, dr: 0, edge: (c, r) => ['v', c, r] }, { dc: 1, dr: 0, edge: (c, r) => ['v', c + 1, r] },
];

// Groups of squares that touch side to side. blocked(edge key): may not cross there.
function groups(cells, blocked = () => false) {
  const left = new Set(cells), found = [];
  for (const first of left) {
    left.delete(first);
    const group = [first];
    for (const key of group) {
      const { col, row } = parseCellKey(key);
      for (const { dc, dr, edge } of SIDES) {
        const next = cellKey(col + dc, row + dr);
        if (left.has(next) && !blocked(edgeKey(...edge(col, row)))) { left.delete(next); group.push(next); }
      }
    }
    found.push(group);
  }
  return found;
}

// The edges between a group of squares and the ones in `known`, with or without a wall.
function sharedEdges(group, known, walls) {
  const open = [], walled = [];
  for (const key of group) {
    const { col, row } = parseCellKey(key);
    SIDES.forEach(({ dc, dr, edge }, side) => {
      if (!known.has(cellKey(col + dc, row + dr))) return;
      const [kind, c, r] = edge(col, row);
      (walls.has(edgeKey(kind, c, r)) ? walled : open).push({ col, row, side, kind, c, r });
    });
  }
  return { open, walled };
}

// The middle of the longest straight piece of these edges, in squares.
function middleOfSide(edges) {
  const lines = new Map();
  for (const { kind, c, r, side } of edges) {
    const key = `${side},${kind === 'h' ? r : c}`;
    if (!lines.has(key)) lines.set(key, { kind, at: kind === 'h' ? r : c, along: [] });
    lines.get(key).along.push(kind === 'h' ? c : r);
  }
  let best = null;
  for (const { kind, at, along } of lines.values()) {
    along.sort((a, b) => a - b);
    let from = along[0];
    along.forEach((v, i) => {
      if (along[i + 1] === v + 1) return;
      if (!best || v + 1 - from > best.length) best = { kind, at, mid: (from + v + 1) / 2, length: v + 1 - from };
      from = along[i + 1];
    });
  }
  return best.kind === 'h' ? { x: best.mid, y: best.at } : { x: best.at, y: best.mid };
}

// The middle of a group of squares, or the square nearest to it when that lies outside.
function middleOf(group) {
  const cells = group.map(parseCellKey);
  const x = cells.reduce((s, c) => s + c.col + 0.5, 0) / cells.length;
  const y = cells.reduce((s, c) => s + c.row + 0.5, 0) / cells.length;
  const inside = c => x >= c.col && x <= c.col + 1 && y >= c.row && y <= c.row + 1;
  const near = cells.reduce((a, b) => (Math.hypot(b.col + 0.5 - x, b.row + 0.5 - y) < Math.hypot(a.col + 0.5 - x, a.row + 0.5 - y) ? b : a));
  return { key: cellKey(near.col, near.row), at: inside(near) ? { x, y } : { x: near.col + 0.5, y: near.row + 0.5 } };
}

// before, after: Sets of revealed squares; walls: a Set of edge keys. from: where the
// player's character stands, in squares; it counts only when that square is a new one.
// Parts of the map that its light can't reach follow later the further away they are.
// → null when nothing new is on the map, else
//   { cells: the new squares, reachedAt: Map(square → distance of its middle), far: the longest distance,
//     col, row, cols, rows: the box of `field`, samples: spots to a square, field: distance per spot, by row }
export function planSpread({ before, after, walls, grid, mapW, mapH, from = null }) {
  const cells = [...after].filter(k => {
    if (before.has(k)) return false;
    const { col, row } = parseCellKey(k);
    return cellInMap(col, row, grid, mapW, mapH);
  });
  if (!cells.length) return null;

  // One empty square round the box, so that every spot has neighbours.
  let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity;
  for (const k of cells) {
    const { col, row } = parseCellKey(k);
    c0 = Math.min(c0, col - 1); r0 = Math.min(r0, row - 1); c1 = Math.max(c1, col + 1); r1 = Math.max(r1, row + 1);
  }
  const cols = c1 - c0 + 1, rows = r1 - r0 + 1, n = cols * rows > BIG ? 2 : 4;
  const W = cols * n, H = rows * n;
  const field = new Float32Array(W * H).fill(Infinity); // counted in spots until the end
  const cellAt = (x, y) => Math.floor(y / n) * cols + Math.floor(x / n);
  const part = new Int32Array(cols * rows); // which part a square belongs to; 0: not a new one
  const wallRight = new Uint8Array(cols * rows), wallBelow = new Uint8Array(cols * rows);
  for (const k of cells) {
    const { col, row } = parseCellKey(k), i = (row - r0) * cols + col - c0;
    if (walls.has(edgeKey('v', col + 1, row))) wallRight[i] = 1;
    if (walls.has(edgeKey('h', col, row + 1))) wallBelow[i] = 1;
  }

  const crosses = (a, b) => part[a] === part[b] // from a square to the one beside it
    && !(b === a + 1 ? wallRight[a] : b === a - 1 ? wallRight[b] : b > a ? wallBelow[a] : wallBelow[b]);

  // Light from the spots in `seeds` ([index, distance]) through one part, nearest
  // first. Each spot is lit in a straight line from where its light last turned
  // a corner, so the front stays round.
  const turned = new Int32Array(W * H); // spot → where that was
  function flow(seeds) {
    const queue = [], done = new Uint8Array(W * H);
    const put = (i, d, from) => { if (d < field[i]) { field[i] = d; turned[i] = from; (queue[Math.floor(d * 2)] ??= []).push(i); } };
    for (const [i, d] of seeds) put(i, d, i);
    for (let q = 0; q < queue.length; q++) for (const i of queue[q] || []) { // the list grows meanwhile
      if (done[i]) continue;
      done[i] = 1;
      const x = i % W, y = (i - x) / W, a = cellAt(x, y);
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (done[j]) continue;
        const jx = j % W, jy = (j - jx) / W, b = cellAt(jx, jy);
        if (a !== b && !crosses(a, b)) continue;
        const from = sees(turned[i], jx, jy) ? turned[i] : i, fx = from % W, fy = (from - fx) / W;
        put(j, field[from] + Math.hypot(jx - fx, jy - fy), from);
      }
    }
  }
  // Is there a straight line from a spot to another, with no wall across it?
  function sees(from, x, y) {
    const fx = from % W, fy = (from - fx) / W, dx = x - fx, dy = y - fy;
    let cx = Math.floor(fx / n), cy = Math.floor(fy / n);
    const toX = Math.floor(x / n), toY = Math.floor(y / n), sx = Math.sign(dx), sy = Math.sign(dy);
    while (cx !== toX || cy !== toY) {
      // How far along the line the next square to the side and the next one up or down begin.
      const tx = cx === toX ? Infinity : ((cx + (sx > 0 ? 1 : 0)) * n - fx - 0.5) / dx;
      const ty = cy === toY ? Infinity : ((cy + (sy > 0 ? 1 : 0)) * n - fy - 0.5) / dy;
      const at = cy * cols + cx, side = at + sx, down = at + sy * cols;
      if (Math.abs(tx - ty) < 1e-9) { // right through a corner: past it on either side will do
        const on = down + sx;
        if (!(crosses(at, side) && crosses(side, on)) && !(crosses(at, down) && crosses(down, on))) return false;
        cx += sx; cy += sy;
      } else if (tx < ty) {
        if (!crosses(at, side)) return false;
        cx += sx;
      } else {
        if (!crosses(at, down)) return false;
        cy += sy;
      }
    }
    return true;
  }
  // The spots right round a point (in squares), of one part.
  function around({ x, y }, id) {
    const px = (x - c0) * n, py = (y - r0) * n, spots = [];
    for (let sy = Math.floor(py) - 1; sy <= py + 1; sy++) for (let sx = Math.floor(px) - 1; sx <= px + 1; sx++) {
      const d = Math.hypot(sx + 0.5 - px, sy + 0.5 - py);
      if (d <= 1 && part[cellAt(sx, sy)] === id) spots.push([sy * W + sx, d]);
    }
    return spots;
  }

  const fromKey = from && cellKey(Math.floor(from.x), Math.floor(from.y));
  const fromNew = Boolean(from) && cells.includes(fromKey);
  let parts = 0;
  for (const area of groups(cells)) {
    // A part: squares of the area with no wall that keeps them apart.
    let waiting = groups(area, edge => walls.has(edge)).map(list => {
      const id = ++parts;
      for (const k of list) { const { col, row } = parseCellKey(k); part[(row - r0) * cols + col - c0] = id; }
      return { id, list, ...sharedEdges(list, before, walls) };
    });
    const lit = new Set();
    const light = (p, seeds) => { flow(seeds); p.list.forEach(k => lit.add(k)); };
    const start = fromNew && waiting.find(p => p.list.includes(fromKey));
    const touching = start ? [start] : waiting.filter(p => p.open.length || p.walled.length);
    for (const p of touching) {
      light(p, start ? around(from, p.id) : p.open.length
        ? p.open.flatMap(({ col, row, side }) => Array.from({ length: n }, (_, i) => {
          const x = (col - c0) * n + [i, i, 0, n - 1][side], y = (row - r0) * n + [0, n - 1, i, i][side];
          return [y * W + x, 0.5];
        }))
        : around(middleOfSide(p.walled), p.id));
    }
    waiting = waiting.filter(p => !touching.includes(p));
    if (!touching.length) {
      const { key, at } = middleOf(area), p = waiting.find(q => q.list.includes(key));
      const wait = fromNew ? n * Math.hypot(at.x - from.x, at.y - from.y) : 0;
      light(p, around(at, p.id).map(([i, d]) => [i, wait + d]));
      waiting = waiting.filter(q => q !== p);
    }
    while (waiting.length) {
      // Every part of an area touches another, so this always finds one.
      const p = waiting.find(q => (q.walled = sharedEdges(q.list, lit, walls).walled).length);
      const at = middleOfSide(p.walled);
      let since = Infinity; // when the light gets to the other side of that wall
      for (let id = 1; id <= parts; id++) if (id !== p.id) for (const [i] of around(at, id)) since = Math.min(since, field[i]);
      light(p, around(at, p.id).map(([i, d]) => [i, since + d]));
      waiting = waiting.filter(q => q !== p);
    }
  }

  let far = 0;
  for (let i = 0; i < field.length; i++) {
    field[i] /= n;
    if (field[i] < Infinity) far = Math.max(far, field[i]);
  }
  // The middle of a square lies between four spots.
  const reachedAt = new Map(cells.map(k => {
    const { col, row } = parseCellKey(k), i = ((row - r0) * n + n / 2) * W + (col - c0) * n + n / 2;
    return [k, (field[i] + field[i - 1] + field[i - W] + field[i - W - 1]) / 4];
  }));
  // Spots just outside take their neighbour's distance: the picture is drawn
  // larger and smoothed, and would otherwise show a bright line at its edge.
  const inside = field.slice();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (inside[i] < Infinity) continue;
    for (let dy = -W; dy <= W; dy += W) for (let dx = -1; dx <= 1; dx++) field[i] = Math.min(field[i], inside[i + dy + dx]);
  }
  return { cells, reachedAt, far, col: c0, row: r0, cols, rows, samples: n, field };
}

// How long it takes to watch: longer for a longer way, within limits.
export const spreadMs = far => Math.round(Math.max(1200, Math.min(4500, 900 + far * 170)));

// How far the light has come after `ms` of `total`. The rim is dark, SOFT behind
// it the light is full: at the end that is so everywhere.
export function frontAt(ms, total, far) {
  const t = Math.max(0, Math.min(1, ms / total));
  return (far + SOFT) * (t + t * (2 - t)) / 2; // slows down a little
}

// How dark a spot still is, 0 to 1.
export function darkness(distance, front) {
  const t = Math.max(0, Math.min(1, (distance - front) / SOFT + 1));
  return t * t * (3 - 2 * t);
}

// A square counts as revealed once its middle is half lit.
export const isReached = (distance, front) => distance <= front - SOFT / 2;
