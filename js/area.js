// The area an attack covers (a Fireball's 20 ft, a dragon's cone) and who is in
// it. It belongs to the attack, never to the effect that plays. Pure: no DOM.
// An area is { shape, size, width? }, in feet; width only for a line over 5 ft
// wide. Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
import { segmentBlocked } from './walls.js';

// self: it starts at the attacker, so there is no distance to aim over.
const SHAPES = {
  circle: { label: 'Circle, aimed', text: n => `${n} ft radius` },
  square: { label: 'Square, aimed', text: n => `${n} ft square` },
  cone: { label: 'Cone', text: n => `${n} ft cone`, self: true },
  line: { label: 'Line', text: n => `${n} ft line`, self: true },
  front: { label: 'Square in front', text: n => `${n} ft square in front`, self: true },
  around: { label: 'All round', text: n => `${n} ft all round`, self: true },
};
export const AREA_SHAPES = Object.freeze(Object.entries(SHAPES).map(([id, { label }]) => [id, label]));

const MAX_FT = 500;
const feet = v => Math.min(MAX_FT, Math.round(Number(v))) || 0;

// A usable area, or null (one target).
export function cleanArea(area) {
  const size = feet(area?.size), width = feet(area?.width);
  if (!Object.hasOwn(SHAPES, area?.shape ?? '') || size < 5) return null;
  return { shape: area.shape, size, ...(area.shape === 'line' && width > 5 ? { width } : {}) };
}

export const fromSelf = area => Boolean(SHAPES[area?.shape]?.self);
// "20 ft radius"; '' without an area.
export function areaText(area) {
  const a = cleanArea(area);
  return a ? SHAPES[a.shape].text(a.size) : '';
}
export const sameArea = (a, b) => JSON.stringify(cleanArea(a)) === JSON.stringify(cleanArea(b));

// Where it lies on the map: { circle: {x, y, r} } or { points: [{x, y}] }
// (convex). from: the attacker; at: where the aim lands (circle, square);
// towards: the pointer. extraCells: as reachPx in attack.js. One that starts
// at the attacker starts at its edge.
export function placeArea(area, { from, at, towards, extraCells = 0, grid }) {
  const px = ft => ft / 5 * grid.cellPx;
  const edge = (0.5 + extraCells) * grid.cellPx, size = px(area.size);
  if (area.shape === 'circle') return { circle: { x: at.x, y: at.y, r: size } };
  if (area.shape === 'around') return { circle: { x: from.x, y: from.y, r: edge + size } };
  if (area.shape === 'square') {
    const h = size / 2;
    return { points: [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => ({ x: at.x + x, y: at.y + y })) };
  }
  const d = direction(from, towards);
  // `along` px from the attacker's edge, `side` px off the middle
  const p = (along, side) => ({ x: from.x + d.x * (edge + along) - d.y * side, y: from.y + d.y * (edge + along) + d.x * side });
  // A cone is as wide as it is long.
  if (area.shape === 'cone') return { points: [p(0, 0), p(size, -size / 2), p(size, size / 2)] };
  const half = area.shape === 'line' ? px(area.width || 5) / 2 : size / 2;
  return { points: [p(0, -half), p(size, -half), p(size, half), p(0, half)] };
}

export function direction(from, towards) {
  const x = towards.x - from.x, y = towards.y - from.y, d = Math.hypot(x, y);
  return d > 0 ? { x: x / d, y: y / d } : { x: 1, y: 0 };
}

function inside(p, { circle, points }, slack) {
  if (circle) return Math.hypot(p.x - circle.x, p.y - circle.y) <= circle.r + slack;
  return points.every((a, i) => {
    const b = points[(i + 1) % points.length];
    return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y) >= -slack;
  });
}

// The centres of the squares a target circle {x, y, r} stands on.
function squaresOf(t, cellPx) {
  const n = Math.max(1, Math.round(2 * t.r / cellPx)), out = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push({ x: t.x + (i - (n - 1) / 2) * cellPx, y: t.y + (j - (n - 1) / 2) * cellPx });
  return out;
}

// The targets caught in a placed area: the centre of one of their squares is in
// it, with no wall between that and `origin`, where the area comes from.
export function caughtInArea(place, { origin, targets, walls, grid }) {
  return targets.filter(t => squaresOf(t, grid.cellPx).some(p =>
    inside(p, place, grid.cellPx * 0.03) && !segmentBlocked(origin, p, walls, grid)));
}

// ---- D&D Beyond (docs/ddb-calculations.md §6) ----

const ACTION_SHAPES = { 1: 'cone', 2: 'cube', 3: 'cylinder', 4: 'line', 5: 'sphere', 9: 'square', 13: 'square', 14: 'emanation' };

function sheetShape(type, self) {
  if (type === 'cone' || type === 'line') return type;
  if (type === 'emanation') return 'around';
  if (type === 'sphere' || type === 'cylinder') return self ? 'around' : 'circle';
  if (type === 'cube' || type === 'square') return self ? 'front' : 'square';
  return null;
}

export function spellArea(definition) {
  const r = definition.range || {};
  const width = / (\d+)[ -](?:foot|feet)[ -](?:thick|wide)/.exec(definition.description || '')?.[1];
  return cleanArea({ shape: sheetShape(String(r.aoeType || '').toLowerCase(), r.origin === 'Self'), size: r.aoeValue, width });
}

// An action's line has its length in `range` and its width in `aoeSize`.
export function actionArea(range) {
  const shape = sheetShape(ACTION_SHAPES[range?.aoeType], !range?.range);
  return cleanArea(shape === 'line' && range.range
    ? { shape, size: range.range, width: range.aoeSize } : { shape, size: range?.aoeSize });
}
