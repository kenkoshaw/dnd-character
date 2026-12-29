import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  edgeKey, parseEdgeKey, cornerPoint, snapCorner, wallKeysBetween, edgeSegment, bodyBlocked, slideTo, wallClearance, sameKeys,
  segmentBlocked, cellInMap, insideMap, cutToPicture, reachable, mapCellCount, castRay, pullAxis, pullEnd, nearestEdge, readWalls, wallChanges, WINDOW,
} from '../js/walls.js';

// Cell (col,row) spans x 10+50·col .. 60+50·col, y 20+50·row .. 70+50·row.
const grid = { cellPx: 50, offX: 10, offY: 20 };
const centre = (col, row) => ({ x: 10 + (col + 0.5) * 50, y: 20 + (row + 0.5) * 50 });
const set = (...keys) => new Set(keys);
const near = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${msg || ''} expected ${expected}, got ${actual}`);
const nearPoint = (p, x, y, msg) => { near(p.x, x, `${msg || ''} x`); near(p.y, y, `${msg || ''} y`); };

// ---- keys, corners, snapping ----

test('parseEdgeKey and edgeKey round-trip, negatives included; junk is null', () => {
  assert.deepEqual(parseEdgeKey('h_3_-1'), { kind: 'h', col: 3, row: -1 });
  assert.deepEqual(parseEdgeKey('v_-2_0'), { kind: 'v', col: -2, row: 0 });
  assert.equal(edgeKey('v', -2, 0), 'v_-2_0');
  for (const bad of ['x_1_1', 'h_1', 'h_a_b', '1_1', 'h_1_1_1', '']) assert.equal(parseEdgeKey(bad), null, bad);
});

test('cornerPoint puts corner (col,row) at offset + index × cell', () => {
  assert.deepEqual(cornerPoint({ col: 0, row: 0 }, grid), { x: 10, y: 20 });
  assert.deepEqual(cornerPoint({ col: 3, row: -1 }, grid), { x: 160, y: -30 });
});

test('snapCorner picks the nearest corner, with a grid offset', () => {
  assert.deepEqual(snapCorner(10, 20, grid), { col: 0, row: 0 });
  assert.deepEqual(snapCorner(34, 44, grid), { col: 0, row: 0 });   // just before the half-way point
  assert.deepEqual(snapCorner(36, 46, grid), { col: 1, row: 1 });   // just past it
  assert.deepEqual(snapCorner(158, 119, grid), { col: 3, row: 2 });
  assert.deepEqual(snapCorner(-30, -10, grid), { col: -1, row: -1 }); // left/above the grid origin
});

test('snapCorner never returns -0 (it breaks deepEqual and prints as "0" only by luck)', () => {
  const c = snapCorner(0, 0, { cellPx: 50, offX: 25, offY: 25 }); // exactly half-way: rounds toward -0
  assert.ok(Object.is(c.col, 0) && Object.is(c.row, 0));
});

test('wallKeysBetween: runs in all four directions', () => {
  const at = (col, row) => ({ col, row });
  assert.deepEqual(wallKeysBetween(at(1, 2), at(4, 2)), ['h_1_2', 'h_2_2', 'h_3_2']); // right
  assert.deepEqual(wallKeysBetween(at(4, 2), at(1, 2)), ['h_1_2', 'h_2_2', 'h_3_2']); // left: same edges
  assert.deepEqual(wallKeysBetween(at(2, 1), at(2, 3)), ['v_2_1', 'v_2_2']);          // down
  assert.deepEqual(wallKeysBetween(at(2, 3), at(2, 1)), ['v_2_1', 'v_2_2']);          // up
  assert.deepEqual(wallKeysBetween(at(-1, 0), at(1, 0)), ['h_-1_0', 'h_0_0']);        // across the origin
  assert.deepEqual(wallKeysBetween(at(0, -2), at(0, 0)), ['v_0_-2', 'v_0_-1']);
});

test('wallKeysBetween: no run for the same corner or a diagonal', () => {
  assert.deepEqual(wallKeysBetween({ col: 2, row: 2 }, { col: 2, row: 2 }), []);
  assert.deepEqual(wallKeysBetween({ col: 0, row: 0 }, { col: 2, row: 3 }), []);
});

test('edgeSegment: h runs right from its corner, v runs down', () => {
  assert.deepEqual(edgeSegment('h_1_2', grid), { x1: 60, y1: 120, x2: 110, y2: 120 });
  assert.deepEqual(edgeSegment('v_1_2', grid), { x1: 60, y1: 120, x2: 60, y2: 170 });
  assert.equal(edgeSegment('nope', grid), null);
});

test('sameKeys compares sets by content', () => {
  assert.ok(sameKeys(set('a', 'b'), set('b', 'a')));
  assert.ok(!sameKeys(set('a'), set('a', 'b')));
  assert.ok(!sameKeys(set('a', 'c'), set('a', 'b')));
});

// ---- segmentBlocked ----

test('segmentBlocked: no walls, or walls far away, never block', () => {
  assert.equal(segmentBlocked({ x: 0, y: 0 }, { x: 500, y: 500 }, set(), grid), false);
  assert.equal(segmentBlocked({ x: 0, y: 0 }, { x: 500, y: 500 }, undefined, grid), false);
  assert.equal(segmentBlocked({ x: 35, y: 45 }, { x: 85, y: 45 }, set('v_9_9', 'h_-5_-5'), grid), false);
});

test('segmentBlocked: crossing a vertical wall, both directions', () => {
  const walls = set('v_2_1'); // x = 110, y 70..120
  assert.equal(segmentBlocked({ x: 85, y: 95 }, { x: 135, y: 95 }, walls, grid), true);
  assert.equal(segmentBlocked({ x: 135, y: 95 }, { x: 85, y: 95 }, walls, grid), true);
  assert.equal(segmentBlocked({ x: 85, y: 95 }, { x: 105, y: 95 }, walls, grid), false); // stops short
  assert.equal(segmentBlocked({ x: 85, y: 130 }, { x: 135, y: 130 }, walls, grid), false); // below its end
  assert.equal(segmentBlocked({ x: 85, y: 60 }, { x: 135, y: 60 }, walls, grid), false);  // above its start
});

test('segmentBlocked: crossing a horizontal wall, both directions', () => {
  const walls = set('h_1_2'); // y = 120, x 60..110
  assert.equal(segmentBlocked({ x: 85, y: 95 }, { x: 85, y: 145 }, walls, grid), true);
  assert.equal(segmentBlocked({ x: 85, y: 145 }, { x: 85, y: 95 }, walls, grid), true);
  assert.equal(segmentBlocked({ x: 85, y: 95 }, { x: 85, y: 115 }, walls, grid), false);
  assert.equal(segmentBlocked({ x: 120, y: 95 }, { x: 120, y: 145 }, walls, grid), false); // beside its end
});

test('segmentBlocked: a slanted segment crosses a wall', () => {
  const walls = set('v_2_1');
  assert.equal(segmentBlocked({ x: 90, y: 75 }, { x: 130, y: 115 }, walls, grid), true);
  assert.equal(segmentBlocked({ x: 90, y: 125 }, { x: 130, y: 160 }, walls, grid), false); // passes below it
});

test('segmentBlocked: touching counts, at an end point or on the wall', () => {
  const walls = set('h_1_1'); // y = 70, x 60..110
  assert.equal(segmentBlocked({ x: 85, y: 40 }, { x: 85, y: 70 }, walls, grid), true);  // ends on it
  assert.equal(segmentBlocked({ x: 85, y: 70 }, { x: 85, y: 100 }, walls, grid), true); // starts on it
  assert.equal(segmentBlocked({ x: 110, y: 40 }, { x: 110, y: 70 }, walls, grid), true); // ends on its tip
  assert.equal(segmentBlocked({ x: 60, y: 40 }, { x: 60, y: 90 }, walls, grid), true);  // runs through the other tip
  assert.equal(segmentBlocked({ x: 111, y: 40 }, { x: 111, y: 90 }, walls, grid), false); // a pixel past the tip
  assert.equal(segmentBlocked({ x: 85, y: 70 }, { x: 85, y: 70 }, walls, grid), true);  // a point on it
  assert.equal(segmentBlocked({ x: 85, y: 71 }, { x: 85, y: 71 }, walls, grid), false);
});

test('segmentBlocked: parallel segments block only when on the wall itself', () => {
  const walls = set('h_1_1'); // y = 70, x 60..110
  assert.equal(segmentBlocked({ x: 60, y: 60 }, { x: 110, y: 60 }, walls, grid), false); // beside it
  assert.equal(segmentBlocked({ x: 65, y: 70 }, { x: 105, y: 70 }, walls, grid), true);  // along it
  assert.equal(segmentBlocked({ x: 40, y: 70 }, { x: 80, y: 70 }, walls, grid), true);   // overlapping its start
  assert.equal(segmentBlocked({ x: 110, y: 70 }, { x: 160, y: 70 }, walls, grid), true); // just touching its end
  assert.equal(segmentBlocked({ x: 120, y: 70 }, { x: 160, y: 70 }, walls, grid), false); // collinear but past it
  assert.equal(segmentBlocked({ x: 10, y: 70 }, { x: 50, y: 70 }, walls, grid), false);   // collinear but before it
  const vert = set('v_2_1'); // x = 110, y 70..120
  assert.equal(segmentBlocked({ x: 110, y: 90 }, { x: 110, y: 200 }, vert, grid), true);
  assert.equal(segmentBlocked({ x: 109, y: 90 }, { x: 109, y: 200 }, vert, grid), false);
});

test('segmentBlocked: a diagonal step past a corner where two walls meet is blocked', () => {
  // An L: v_1_0 (x=60, y 20..70) and h_1_1 (y=70, x 60..110) meet at corner (1,1) = (60,70).
  const walls = set('v_1_0', 'h_1_1');
  // Centre of (0,0) → centre of (1,1) and centre of (0,1) → centre of (1,0) both pass through (60,70).
  assert.equal(segmentBlocked(centre(0, 0), centre(1, 1), walls, grid), true);
  assert.equal(segmentBlocked(centre(1, 1), centre(0, 0), walls, grid), true);
  assert.equal(segmentBlocked(centre(0, 1), centre(1, 0), walls, grid), true);
  // The walls on their own do not stop the other diagonals of the neighbourhood.
  assert.equal(segmentBlocked(centre(0, 1), centre(1, 2), walls, grid), false);
});

test('segmentBlocked: past the tip of a single wall — touching blocks, clearing it does not', () => {
  const walls = set('h_1_1'); // y = 70, x 60..110, tip at (60,70)
  assert.equal(segmentBlocked(centre(0, 0), centre(1, 1), walls, grid), true);        // exactly through the tip
  assert.equal(segmentBlocked({ x: 30, y: 45 }, { x: 80, y: 95 }, walls, grid), false); // crosses y=70 at x=55: left of the tip
  assert.equal(segmentBlocked({ x: 40, y: 45 }, { x: 90, y: 95 }, walls, grid), true);  // crosses at x=65: through the wall
});

test('segmentBlocked agrees with a brute-force check on random segments and walls', () => {
  // Independent orientation-test intersection; random floats never touch exactly.
  const orient = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const cross = (a, b, c, d) => orient(a, b, c) !== orient(a, b, d) && orient(c, d, a) !== orient(c, d, b);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (const wallCount of [3, 250]) { // few walls → set walk; many → bounding-box lookups
    const walls = new Set();
    while (walls.size < wallCount) walls.add(edgeKey(rnd() < 0.5 ? 'h' : 'v', Math.floor(rnd() * 14) - 2, Math.floor(rnd() * 14) - 2));
    for (let i = 0; i < 300; i++) {
      const long = i % 3 === 0;
      const p1 = { x: rnd() * 700, y: rnd() * 700 };
      const reach = long ? 400 : 60;
      const p2 = { x: p1.x + (rnd() - 0.5) * reach, y: p1.y + (rnd() - 0.5) * reach };
      let expected = false;
      for (const k of walls) {
        const s = edgeSegment(k, grid);
        if (cross(p1, p2, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })) { expected = true; break; }
      }
      assert.equal(segmentBlocked(p1, p2, walls, grid), expected, `${wallCount} walls, segment ${i}`);
    }
  }
});

test('segmentBlocked ignores malformed keys', () => {
  assert.equal(segmentBlocked({ x: 0, y: 0 }, { x: 300, y: 300 }, set('junk', 'h_x_1'), grid), false);
});

// ---- the map edge ----

test('insideMap: all four edges with a grid offset (map 400 × 300, cells start at 10,20)', () => {
  const W = 400, H = 300;
  const inside = (x, y) => insideMap(x, y, grid, W, H);
  // left: the square left of x=10 has its centre at -15
  assert.equal(inside(9.99, 100), false);
  assert.equal(inside(10, 100), true);
  // right: the last square spans 360..410 with its centre at 385, inside; the next centres at 435
  assert.equal(inside(399, 100), true);
  assert.equal(inside(405, 100), true);  // off the picture but its square's centre is on it
  assert.equal(inside(410, 100), false);
  // top: the square above y=20 has its centre at -5, so even y=15 (on the picture) is out
  assert.equal(inside(100, 15), false);
  assert.equal(inside(100, 20), true);
  // bottom: last square spans 270..320, centre 295, inside; next centre 345
  assert.equal(inside(100, 299), true);
  assert.equal(inside(100, 319), true);
  assert.equal(inside(100, 320), false);
  // far away
  assert.equal(inside(-500, -500), false);
  assert.equal(inside(5000, 5000), false);
});

test('insideMap with no offset: a square is in when its centre is', () => {
  const g = { cellPx: 50, offX: 0, offY: 0 };
  assert.equal(insideMap(0, 0, g, 100, 100), true);
  assert.equal(insideMap(99, 99, g, 100, 100), true);
  assert.equal(insideMap(100, 50, g, 100, 100), false);
  assert.equal(insideMap(-1, 50, g, 100, 100), false);
  const odd = { cellPx: 50, offX: 0, offY: 0 }; // 120 wide: last square 100..150, centre 125 > 120
  assert.equal(insideMap(110, 10, odd, 120, 100), false);
  assert.equal(insideMap(110, 10, odd, 130, 100), true);  // centre 125 < 130
});

test('cellInMap matches insideMap square by square', () => {
  assert.equal(cellInMap(0, 0, grid, 400, 300), true);
  assert.equal(cellInMap(-1, 0, grid, 400, 300), false);
  assert.equal(cellInMap(7, 5, grid, 400, 300), true);
  assert.equal(cellInMap(8, 5, grid, 400, 300), false);
  assert.equal(cellInMap(7, 6, grid, 400, 300), false);
});

test('the edge of the map stops a drag exactly as fog does', () => {
  const g = { cellPx: 100, offX: 0, offY: 0 }, map = { w: 400, h: 300 };
  const fogged = (col, row) => col >= 0 && col < 4 && row >= 0 && row < 3; // the same ground, on a bigger map
  const walls = new Set(['v_2_0']);
  for (const from of [{ x: 350, y: 250 }, { x: 120, y: 50 }]) {
    for (const to of [{ x: 900, y: 250 }, { x: 900, y: 120 }, { x: -500, y: 40 }, { x: 350, y: -80 }, { x: 700, y: 900 }, { x: 210, y: 260 }]) {
      const edge = slideTo(from, to, 45, walls, g, null, map), fog = slideTo(from, to, 45, walls, g, fogged, { w: 2000, h: 2000 });
      assert.ok(Math.hypot(edge.x - fog.x, edge.y - fog.y) < 1.5, JSON.stringify({ from, to, edge, fog }));
      assert.ok(insideMap(edge.x, edge.y, g, map.w, map.h));
    }
  }
  assert.deepEqual(slideTo({ x: 350, y: 50 }, { x: 900, y: 250 }, 45, new Set(), g, null, map), { x: 399, y: 250 }); // slides along it
  // no further than the picture where it ends inside a square, nor into one it hardly reaches
  assert.equal(slideTo({ x: 350, y: 50 }, { x: 900, y: 50 }, 45, new Set(), g, null, { w: 470, h: 300 }).x, 469);
  assert.equal(slideTo({ x: 350, y: 50 }, { x: 900, y: 50 }, 45, new Set(), g, null, { w: 430, h: 300 }).x, 399);
  // the DM can bring back a token that stands off the map
  assert.equal(slideTo({ x: 700, y: 50 }, { x: 250, y: 50 }, 45, new Set(), g, null, map).x, 250);
});

test('cutToPicture: a line ends where it leaves the picture', () => {
  const map = { w: 400, h: 300 }, from = { x: 200, y: 100 };
  assert.deepEqual(cutToPicture(from, { x: 300, y: 200 }, map), { x: 300, y: 200 });
  assert.deepEqual(cutToPicture(from, { x: 600, y: 200 }, map), { x: 400, y: 150 });
  assert.deepEqual(cutToPicture(from, { x: 200, y: -100 }, map), { x: 200, y: 0 });
  assert.deepEqual(cutToPicture(from, { x: 1000, y: 900 }, map), { x: 400, y: 300 });
});

// ---- reachable ----

const bounds = (cols, rows) => (c, r) => c >= 0 && c < cols && r >= 0 && r < rows;

test('reachable: open ground, same square, and the target must be in the map', () => {
  const opts = { walls: set(), inMap: bounds(5, 5) };
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 4 }, opts), true);
  assert.equal(reachable({ col: 2, row: 2 }, { col: 2, row: 2 }, opts), true);
  assert.equal(reachable({ col: 0, row: 0 }, { col: 5, row: 0 }, opts), false); // off the map
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 4 }), true);        // no options at all
});

test('reachable: a wall across the map blocks, a gap lets you through', () => {
  const across = ['v_2_0', 'v_2_1', 'v_2_2', 'v_2_3', 'v_2_4']; // between columns 1 and 2
  const opts = walls => ({ walls: new Set(walls), inMap: bounds(5, 5) });
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, opts(across)), false);
  assert.equal(reachable({ col: 4, row: 0 }, { col: 0, row: 0 }, opts(across)), false);
  assert.equal(reachable({ col: 0, row: 0 }, { col: 1, row: 4 }, opts(across)), true); // same side
  const gap = across.filter(k => k !== 'v_2_2');
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, opts(gap)), true);   // through the gap
});

test('reachable: goes around a wall that does not span the map', () => {
  const walls = set('v_2_0', 'v_2_1', 'v_2_2'); // leaves rows 3 and 4 open
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, { walls, inMap: bounds(5, 5) }), true);
  // the same wall on a map only 3 rows tall has no way round
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, { walls, inMap: bounds(5, 3) }), false);
});

test('reachable: a big open map needs a bigger maxCells than the default', () => {
  const grid = { cellPx: 50, offX: 0, offY: 0 };
  const cols = 300, rows = 300; // 90,000 squares
  const opts = { walls: set(), inMap: bounds(cols, rows) };
  const far = { col: 299, row: 299 };
  assert.equal(reachable({ col: 0, row: 0 }, far, opts), false); // default 40,000 gives up
  const maxCells = mapCellCount(grid, cols * 50, rows * 50) + 1000;
  assert.ok(maxCells >= cols * rows);
  assert.equal(reachable({ col: 0, row: 0 }, far, { ...opts, maxCells }), true);
});

test('mapCellCount: an upper bound on the squares whose centre is on the map', () => {
  const grid = { cellPx: 50, offX: 10, offY: 20 };
  let n = 0;
  for (let c = -2; c < 30; c++) for (let r = -2; r < 30; r++) if (cellInMap(c, r, grid, 500, 300)) n++;
  assert.ok(mapCellCount(grid, 500, 300) >= n);
});

test('reachable: a walled-in square is closed from both sides, horizontal walls count too', () => {
  const box = set('h_2_2', 'h_2_3', 'v_2_2', 'v_3_2'); // around cell (2,2)
  const opts = { walls: box, inMap: bounds(5, 5) };
  assert.equal(reachable({ col: 0, row: 0 }, { col: 2, row: 2 }, opts), false);
  assert.equal(reachable({ col: 2, row: 2 }, { col: 0, row: 0 }, opts), false);
  assert.equal(reachable({ col: 2, row: 1 }, { col: 2, row: 3 }, opts), true); // around the box
  const open = { walls: set('h_2_2', 'h_2_3', 'v_2_2'), inMap: bounds(5, 5) }; // right side left open
  assert.equal(reachable({ col: 0, row: 0 }, { col: 2, row: 2 }, open), true);
});

test('reachable: isOpen closes squares to the search', () => {
  const hidden = (c, r) => c !== 2; // column 2 is fogged all the way down
  const opts = { walls: set(), isOpen: hidden, inMap: bounds(5, 5) };
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, opts), false);
  assert.equal(reachable({ col: 0, row: 0 }, { col: 2, row: 0 }, opts), false); // the target itself is closed
  assert.equal(reachable({ col: 0, row: 0 }, { col: 1, row: 3 }, opts), true);
  const gapOpen = (c, r) => c !== 2 || r === 4;
  assert.equal(reachable({ col: 0, row: 0 }, { col: 4, row: 0 }, { ...opts, isOpen: gapOpen }), true);
});

test('reachable: the start square need not be open, and an unbounded search gives up', () => {
  const opts = { walls: set(), isOpen: (c, r) => !(c === 0 && r === 0), inMap: bounds(3, 3) };
  assert.equal(reachable({ col: 0, row: 0 }, { col: 2, row: 2 }, opts), true);
  // surrounded on all sides, no inMap: must terminate (false) rather than flood forever
  const ring = new Set(['h_0_0', 'h_0_1', 'v_0_0', 'v_1_0']);
  assert.equal(reachable({ col: 0, row: 0 }, { col: 9, row: 9 }, { walls: ring }), false);
  assert.equal(reachable({ col: 5, row: 5 }, { col: 99999, row: 0 }, { walls: set(), maxCells: 200 }), false);
});

// ---- castRay ----

test('castRay: nothing in the way ends at range', () => {
  const to = { x: 235, y: 95 };
  const r = castRay(centre(0, 1), to, { walls: set(), grid, targets: [] });
  assert.deepEqual(r, { end: to, hitId: null, stoppedBy: 'range' });
  assert.deepEqual(castRay(centre(0, 1), to, { grid }), { end: to, hitId: null, stoppedBy: 'range' }); // options optional
});

test('castRay: stops at the first wall along the way, either direction', () => {
  const walls = set('v_3_1', 'v_5_1'); // x = 160 and 260, rows y 70..120
  const r = castRay(centre(0, 1), { x: 335, y: 95 }, { walls, grid });
  assert.equal(r.stoppedBy, 'wall');
  assert.equal(r.hitId, null);
  nearPoint(r.end, 160, 95);
  const back = castRay({ x: 335, y: 95 }, centre(0, 1), { walls, grid }); // from the other side: meets x=260 first
  assert.equal(back.stoppedBy, 'wall');
  nearPoint(back.end, 260, 95);
});

test('castRay: a slanted ray stops where it meets a horizontal wall', () => {
  const walls = set('h_0_3', 'h_1_3'); // y = 170, x 10..110
  const r = castRay(centre(0, 0), { x: 85, y: 245 }, { walls, grid }); // (35,45) → (85,245): slope 4
  assert.equal(r.stoppedBy, 'wall');
  nearPoint(r.end, 35 + (170 - 45) / 4, 170);
});

test('castRay: a wall beyond the range end does not stop it', () => {
  const to = { x: 100, y: 95 };
  assert.equal(castRay(centre(0, 1), to, { walls: set('v_5_1'), grid }).stoppedBy, 'range');
});

test('castRay: stops at the first hidden square, in every direction', () => {
  const open = (blocked) => (c, r) => !blocked.some(([bc, br]) => bc === c && br === r);
  // right: square (3,1) hidden → boundary at x = 160
  let r = castRay(centre(0, 1), { x: 335, y: 95 }, { grid, isOpen: open([[3, 1]]) });
  assert.equal(r.stoppedBy, 'fog'); nearPoint(r.end, 160, 95);
  // left: from (4,1) toward the left, (1,1) hidden → boundary at its right side, x = 60
  r = castRay(centre(4, 1), { x: 20, y: 95 }, { grid, isOpen: open([[1, 1]]) });
  assert.equal(r.stoppedBy, 'fog'); nearPoint(r.end, 110, 95);
  // down and up
  r = castRay(centre(1, 0), { x: 85, y: 345 }, { grid, isOpen: open([[1, 4]]) });
  assert.equal(r.stoppedBy, 'fog'); nearPoint(r.end, 85, 220);
  r = castRay(centre(1, 5), { x: 85, y: 25 }, { grid, isOpen: open([[1, 1]]) });
  assert.equal(r.stoppedBy, 'fog'); nearPoint(r.end, 85, 120);
  // a hidden square the ray never enters is ignored
  r = castRay(centre(0, 1), { x: 135, y: 95 }, { grid, isOpen: open([[5, 1], [2, 2], [2, 0]]) });
  assert.equal(r.stoppedBy, 'range');
});

test('castRay: a diagonal ray through square corners checks the squares it crosses', () => {
  // (35,45) → far down-right passes exactly through every corner on the way.
  const open = (c, r) => !(c === 3 && r === 3);
  const r = castRay(centre(0, 0), { x: 335, y: 345 }, { grid, isOpen: open });
  assert.equal(r.stoppedBy, 'fog');
  nearPoint(r.end, 160, 170); // the corner where it enters square (3,3)
  // squares that only touch the corner point are not entered
  const side = castRay(centre(0, 0), { x: 335, y: 345 }, { grid, isOpen: (c, r) => !(c === 2 && r === 1) });
  assert.equal(side.stoppedBy, 'range');
});

test('castRay: the shooter\'s own square is never checked', () => {
  const r = castRay(centre(0, 1), { x: 135, y: 95 }, { grid, isOpen: (c) => c !== 0 });
  assert.equal(r.stoppedBy, 'range');
});

test('castRay: stops at the nearest target circle, entry point as the end', () => {
  const targets = [{ id: 'far', x: 235, y: 95, r: 20 }, { id: 'near', x: 135, y: 95, r: 15 }];
  const r = castRay(centre(0, 1), { x: 335, y: 95 }, { grid, targets });
  assert.equal(r.stoppedBy, 'target');
  assert.equal(r.hitId, 'near');
  nearPoint(r.end, 120, 95);
});

test('castRay: targets off the line, behind `to`, or around the shooter do not count', () => {
  const to = { x: 200, y: 95 };
  const targets = [
    { id: 'beside', x: 135, y: 150, r: 15 },    // line passes 55 px away
    { id: 'beyond', x: 300, y: 95, r: 15 },     // past the end
    { id: 'self', x: 35, y: 95, r: 20 },        // contains the start
    { id: 'behind', x: -40, y: 95, r: 15 },     // opposite direction
  ];
  const r = castRay(centre(0, 1), to, { grid, targets });
  assert.deepEqual(r, { end: to, hitId: null, stoppedBy: 'range' });
});

test('castRay: a diagonal ray hits a circle on its line', () => {
  const r = castRay(centre(0, 0), { x: 335, y: 345 }, { grid, targets: [{ id: 'g', x: 135, y: 145, r: 10 }] });
  assert.equal(r.hitId, 'g');
  const d = Math.hypot(135 - 35, 145 - 45) - 10; // distance to the near side along the line
  nearPoint(r.end, 35 + d / Math.SQRT2, 45 + d / Math.SQRT2);
});

test('castRay: whichever comes first wins — wall, fog or target', () => {
  const to = { x: 335, y: 95 };
  const target = [{ id: 't', x: 235, y: 95, r: 15 }];               // enters at x = 220
  const wallBefore = castRay(centre(0, 1), to, { grid, walls: set('v_3_1'), targets: target });
  assert.equal(wallBefore.stoppedBy, 'wall'); nearPoint(wallBefore.end, 160, 95);
  const wallAfter = castRay(centre(0, 1), to, { grid, walls: set('v_5_1'), targets: target });
  assert.equal(wallAfter.stoppedBy, 'target'); nearPoint(wallAfter.end, 220, 95); // wall at x=260 is behind it
  const fogBefore = castRay(centre(0, 1), to, { grid, isOpen: c => c < 3, targets: target });
  assert.equal(fogBefore.stoppedBy, 'fog'); nearPoint(fogBefore.end, 160, 95);
  assert.equal(fogBefore.hitId, null);
  const fogAfter = castRay(centre(0, 1), to, { grid, isOpen: c => c < 5, targets: target }); // hidden from x=260
  assert.equal(fogAfter.stoppedBy, 'target'); assert.equal(fogAfter.hitId, 't');
  const fogVsWall = castRay(centre(0, 1), to, { grid, walls: set('v_3_1'), isOpen: c => c < 3 }); // both at x=160
  assert.equal(fogVsWall.stoppedBy, 'wall');
});

test('castRay: a zero-length ray ends where it starts', () => {
  const p = centre(1, 1);
  assert.deepEqual(castRay(p, p, { grid, walls: set('v_9_9'), isOpen: () => true, targets: [{ id: 't', x: 300, y: 300, r: 10 }] }),
    { end: p, hitId: null, stoppedBy: 'range' });
});

// ---- the wall tool's press-hold-pull ----

test('pullAxis: nothing within a quarter square of the corner, then the axis further along', () => {
  const corner = { col: 2, row: 2 }; // world (110, 120)
  assert.equal(pullAxis(corner, { x: 110, y: 120 }, grid), null);
  assert.equal(pullAxis(corner, { x: 120, y: 128 }, grid), null);   // 10 and 8 px
  assert.equal(pullAxis(corner, { x: 122.5, y: 120 }, grid), null); // exactly a quarter (12.5): not over
  assert.equal(pullAxis(corner, { x: 124, y: 120 }, grid), 'h');
  assert.equal(pullAxis(corner, { x: 96, y: 120 }, grid), 'h');
  assert.equal(pullAxis(corner, { x: 110, y: 140 }, grid), 'v');
  assert.equal(pullAxis(corner, { x: 110, y: 100 }, grid), 'v');
  assert.equal(pullAxis(corner, { x: 140, y: 155 }, grid), 'v');   // further down than across
  assert.equal(pullAxis(corner, { x: 150, y: 140 }, grid), 'h');   // further across
  assert.equal(pullAxis(corner, { x: 140, y: 150 }, grid), 'h');   // tie → across
});

test('pullAxis: the direction can change mid-pull, once the other axis clearly leads', () => {
  const corner = { col: 2, row: 2 }; // world (110, 120)
  // pulled right (h), then the pointer swings down past the diagonal
  assert.equal(pullAxis(corner, { x: 210, y: 130 }, grid, 'h'), 'h');
  assert.equal(pullAxis(corner, { x: 160, y: 173 }, grid, 'h'), 'h'); // down leads by 3 px: within the slack (5)
  assert.equal(pullAxis(corner, { x: 160, y: 176 }, grid, 'h'), 'v'); // leads by 6 px: now a wall running down
  // and back again
  assert.equal(pullAxis(corner, { x: 166, y: 176 }, grid, 'v'), 'v'); // equal: stays
  assert.equal(pullAxis(corner, { x: 172, y: 176 }, grid, 'v'), 'h'); // across leads by 6 px
  // back near the corner: no wall, whatever it was
  assert.equal(pullAxis(corner, { x: 115, y: 125 }, grid, 'v'), null);
});

test('nearestEdge: the side of the square nearest the point', () => {
  // Square (2,1) spans x 110..160, y 70..120.
  assert.equal(nearestEdge(135, 75, grid), 'h_2_1');   // near its top
  assert.equal(nearestEdge(135, 116, grid), 'h_2_2');  // near its bottom
  assert.equal(nearestEdge(113, 95, grid), 'v_2_1');   // near its left
  assert.equal(nearestEdge(157, 95, grid), 'v_3_1');   // near its right
  assert.equal(nearestEdge(135, 69, grid), 'h_2_1');   // just above the line: the same edge
  assert.equal(nearestEdge(115, 75, grid), 'h_2_1');   // tie (5 px from each) → the wall running across
  assert.equal(nearestEdge(-15, 22, grid), 'h_-1_0');  // left of the grid origin
  assert.deepEqual(edgeSegment(nearestEdge(135, 75, grid), grid), { x1: 110, y1: 70, x2: 160, y2: 70 });
});

test('pullEnd: the corner nearest the pointer along the axis', () => {
  const start = { col: 2, row: 1 }; // world (110, 70)
  assert.deepEqual(pullEnd(start, 'h', { x: 235, y: 200 }, grid), { col: 5, row: 1 }); // y ignored
  assert.deepEqual(pullEnd(start, 'h', { x: -30, y: 70 }, grid), { col: -1, row: 1 });
  assert.deepEqual(pullEnd(start, 'v', { x: 400, y: 205 }, grid), { col: 2, row: 4 }); // x ignored
  assert.deepEqual(pullEnd(start, 'v', { x: 110, y: -20 }, grid), { col: 2, row: -1 });
  // a full pull: press, pull right to x=235, keys come out in order
  assert.deepEqual(wallKeysBetween(start, pullEnd(start, 'h', { x: 235, y: 70 }, grid)), ['h_2_1', 'h_3_1', 'h_4_1']);
});

test('bodyBlocked and slideTo: a wall overlaps a token by a twentieth of its width at most', () => {
  const g = { cellPx: 100, offX: 0, offY: 0 };
  const walls = new Set(['v_2_0', 'v_2_1', 'v_2_2']); // x = 200, y 0..300
  const r = wallClearance(100);
  assert.equal(r, 45);
  assert.equal(bodyBlocked({ x: 50, y: 150 }, { x: 155, y: 150 }, r, walls, g), false);
  assert.equal(bodyBlocked({ x: 50, y: 150 }, { x: 156, y: 150 }, r, walls, g), true);
  assert.equal(bodyBlocked({ x: 150, y: 150 }, { x: 250, y: 150 }, r, walls, g), true); // across
  // already overlapping: along or away is fine, closer is not
  assert.equal(bodyBlocked({ x: 180, y: 150 }, { x: 180, y: 250 }, r, walls, g), false);
  assert.equal(bodyBlocked({ x: 180, y: 150 }, { x: 100, y: 150 }, r, walls, g), false);
  assert.equal(bodyBlocked({ x: 180, y: 150 }, { x: 190, y: 150 }, r, walls, g), true);
  const near = (p, x, y) => { assert.ok(Math.abs(p.x - x) < 0.01 && Math.abs(p.y - y) < 0.01, `${p.x},${p.y}`); };
  near(slideTo({ x: 50, y: 150 }, { x: 350, y: 150 }, r, walls, g), 155, 150); // stops at the edge
  near(slideTo({ x: 155, y: 100 }, { x: 250, y: 200 }, r, walls, g), 155, 200); // slides down it
  near(slideTo({ x: 155, y: 100 }, { x: 250, y: 250 }, r, walls, g, (col, row) => row < 2), 155, 199); // not into fog
});

test('slideTo: squares that are not open stop a drag, however long the step', () => {
  const g = { cellPx: 100, offX: 0, offY: 0 };
  const open = (...keys) => (col, row) => keys.includes(`${col}_${row}`);
  const go = (from, to, isOpen) => slideTo(from, to, 45, new Set(), g, isOpen);
  const near = (p, x, y) => { assert.ok(Math.abs(p.x - x) < 0.01 && Math.abs(p.y - y) < 0.01, `${p.x},${p.y}`); };
  const gap = open('0_0', '1_0', '3_0', '4_0'); // 2_0 is hidden
  near(go({ x: 50, y: 50 }, { x: 450, y: 50 }, gap), 199, 50); // one step from side to side
  near(go({ x: 450, y: 50 }, { x: 50, y: 50 }, gap), 301, 50); // and back
  near(go({ x: 199, y: 50 }, { x: 450, y: 50 }, gap), 199, 50); // pulling on doesn't creep in
  near(go({ x: 199.5, y: 50 }, { x: 450, y: 80 }, gap), 199.5, 80); // it slides along the edge
  near(go({ x: 50, y: 50 }, { x: 150, y: 50 }, gap), 150, 50); // open ground is free
  // round a corner through open squares
  near(go({ x: 50, y: 50 }, { x: 150, y: 150 }, open('0_0', '1_0', '1_1')), 150, 150);
  // squares that touch only at a corner don't join
  const p = go({ x: 50, y: 50 }, { x: 150, y: 150 }, open('0_0', '1_1'));
  assert.ok(p.x < 100 && p.y < 100, `${p.x},${p.y}`);
  // a token whose own square is hidden stays put
  near(go({ x: 250, y: 50 }, { x: 350, y: 50 }, gap), 250, 50);
});

test('readWalls: a window is a wall, but not to light', () => {
  const { walls, windows, darkWalls } = readWalls({ h_1_1: true, v_2_2: 'window' });
  assert.deepEqual([[...walls], [...windows], [...darkWalls]], [['h_1_1', 'v_2_2'], ['v_2_2'], ['h_1_1']]);
  assert.equal(readWalls(null).walls.size, 0);
});

test('wallChanges: a click toggles its own kind and turns the other into it', () => {
  const at = { walls: new Set(['h_1_1', 'v_2_2']), windows: new Set(['v_2_2']) }, all = ['h_1_1', 'v_2_2', 'h_9_9'];
  assert.deepEqual(wallChanges(all, { ...at, click: true }), { h_1_1: null, v_2_2: true, h_9_9: true });
  assert.deepEqual(wallChanges(all, { ...at, click: true, kind: WINDOW }), { h_1_1: WINDOW, v_2_2: null, h_9_9: WINDOW });
  assert.deepEqual(wallChanges(all, at), { v_2_2: true, h_9_9: true }); // a pull never takes down
  assert.deepEqual(wallChanges(all, { ...at, kind: WINDOW, keep: new Set(['h_1_1']) }), { h_9_9: WINDOW });
  assert.deepEqual(wallChanges(all, { ...at, kind: WINDOW, erase: true }), { h_1_1: null, v_2_2: null });
});
