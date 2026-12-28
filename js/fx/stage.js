// Draws the painted attack effects: one canvas per shot, just big enough for
// it, removed when it is over. Also paints their still pictures.
import { impactTime } from './catalogue.js';
import { makeKit } from './kit.js';
import { MAGIC } from './paintMagic.js';
import { SUPPORT } from './paintSupport.js';

const PAINTERS = { ...MAGIC, ...SUPPORT };
const MARGIN = 3;          // squares round the shot: nothing is drawn further out
const MAX_SIDE = 4096;     // canvas pixels
const MAX_AREA = 6_000_000;
const MANY = 6;            // with more playing at once, each new one is drawn less sharp

// One frame. shot: as makeKit, less what the effect itself knows.
export function paintFrame(g, def, shot) {
  PAINTERS[def.paint](makeKit(g, { tail: def.tail, spell: def.spell, ...shot }), def.v);
}

// Plays effect `def` in `layer`: shot = { u, widest, from, to, impact, hit, color,
// speed, crowd }. crowd: how many others play. u, color and speed are read anew for every frame; widest: the most u can be.
// → the canvas. onEnd is called once it is over; the caller removes the canvas.
export function runPainted(layer, def, shot, onEnd) {
  const { widest, from, to } = shot, m = MARGIN * widest;
  const x = Math.min(from.x, to.x) - m, y = Math.min(from.y, to.y) - m;
  const w = Math.abs(to.x - from.x) + m * 2, h = Math.abs(to.y - from.y) + m * 2;
  const canvas = layer.ownerDocument.createElement('canvas');
  canvas.setAttribute('style', `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;max-width:none;pointer-events:none`);
  layer.appendChild(canvas);
  // As sharp as the screen shows it at this zoom, within reason.
  const sharp = (canvas.getBoundingClientRect().width / w || 1) * (globalThis.devicePixelRatio || 1);
  const scale = Math.min(sharp, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA * Math.min(1, MANY / (shot.crowd + 1)) / (w * h)));
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const g = canvas.getContext('2d');
  let last = performance.now(), ms = 0;

  function frame(now) {
    ms += Math.max(0, now - last) * shot.speed;
    last = Math.max(last, now);
    if (!canvas.isConnected || ms > shot.impact + def.tail) { onEnd(); return; }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    paintFrame(g, def, { ...shot, ms });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return canvas;
}

// Where a support effect stands in a small square picture, and how big.
export function supportShot(def, side) {
  const y = side * 0.56;
  return def.flows ? { u: side * 0.26, from: { x: side * 0.2, y }, to: { x: side * 0.8, y } }
    : { u: side * 0.34, from: { x: side / 2, y }, to: { x: side / 2, y } };
}

// A still of effect `def` at its best moment, as an <img src>.
export function paintStill(def, color, side = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const g = canvas.getContext('2d');
  const back = g.createRadialGradient(side / 2, side * 0.46, 0, side / 2, side / 2, side * 0.72);
  back.addColorStop(0, '#4a4560');
  back.addColorStop(1, '#0d0b14');
  g.fillStyle = back;
  g.fillRect(0, 0, side, side);
  if (def.kind === 'support') {
    paintFrame(g, def, { ...supportShot(def, side), impact: def.land, hit: true, color, ms: (def.land + def.tail) * 0.45 });
    return canvas.toDataURL();
  }
  const from = { x: -side * 0.15, y: side * 1.25 }, to = { x: side * 0.92, y: side * 0.24 };
  const u = side * 0.52;
  if (def.fromSky) Object.assign(to, { x: side / 2, y: side * 0.7 });
  const impact = impactTime(def, Math.hypot(to.x - from.x, to.y - from.y) / u);
  paintFrame(g, def, { u, from, to, impact, hit: true, color, ms: def.fromSky ? impact + 45 : impact * 0.72 });
  return canvas.toDataURL();
}
