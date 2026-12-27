import { EFFECTS } from '../js/fx/catalogue.js';
import { playEffect, hitReaction } from '../js/fx/effects.js';
import { SOUND_IDS, playSound, playHitSound, setMuted, isMuted } from '../js/fx/sounds.js';

const $ = id => document.getElementById(id);
const world = $('world'), layer = $('fxLayer');
let cell = 70;

const tokens = [
  { name: 'A', color: '#3b6fb6', x: 3.5, y: 4.5 },
  { name: 'B', color: '#b64a3b', x: 10.5, y: 4.5 },
].map(t => {
  const el = document.createElement('div');
  el.className = 'token demo-token';
  el.textContent = t.name;
  el.style.background = t.color;
  world.appendChild(el);
  return { ...t, el };
});
const [A, B] = tokens;

function layout() {
  const size = cell * 0.9;
  world.style.width = `${cell * 14}px`;
  world.style.height = `${cell * 9}px`;
  world.style.background = `linear-gradient(#ffffff22 1px, transparent 1px) 0 0 / ${cell}px ${cell}px, linear-gradient(90deg, #ffffff22 1px, transparent 1px) 0 0 / ${cell}px ${cell}px, #2a2a34`;
  world.style.fontSize = `${cell * 0.5}px`;
  for (const t of tokens) {
    t.el.style.cssText += `;width:${size}px;height:${size}px;left:${t.x * cell - size / 2}px;top:${t.y * cell - size / 2}px;font-size:${cell * 0.5}px`;
  }
  world.style.transform = `translate(20px, 20px) scale(${$('zoom').value})`;
}

// drag tokens, in world pixels (divide by zoom)
for (const t of tokens) {
  t.el.addEventListener('pointerdown', e => {
    t.el.setPointerCapture(e.pointerId);
    const move = ev => {
      const r = world.getBoundingClientRect(), z = Number($('zoom').value);
      t.x = (ev.clientX - r.left) / z / cell;
      t.y = (ev.clientY - r.top) / z / cell;
      layout();
    };
    t.el.addEventListener('pointermove', move);
    t.el.addEventListener('pointerup', () => t.el.removeEventListener('pointermove', move), { once: true });
  });
}

const center = t => ({ x: t.x * cell, y: t.y * cell });

function fire(id) {
  const [src, dst] = $('swap').checked ? [B, A] : [A, B];
  const hit = $('hit').checked;
  playEffect(layer, id, center(src), center(dst), { cellPx: cell, hit }).then(() => {
    if (hit) hitReaction(dst.el);
  });
}

for (const e of EFFECTS) {
  const b = document.createElement('button');
  b.textContent = e.label;
  b.title = `${e.kind}, sound: ${e.sound}`;
  b.onclick = () => fire(e.id);
  $('effects').appendChild(b);
}
$('all').onclick = () => EFFECTS.forEach((e, i) => setTimeout(() => fire(e.id), i * 220));

for (const id of SOUND_IDS) {
  const b = document.createElement('button');
  b.textContent = id;
  b.onclick = () => playSound(id);
  $('sounds').appendChild(b);
}
const rnd = document.createElement('button');
rnd.textContent = 'random hit';
rnd.onclick = playHitSound;
$('sounds').appendChild(rnd);

$('hitA').onclick = () => hitReaction(A.el);
$('hitB').onclick = () => hitReaction(B.el);
$('mute').checked = isMuted();
$('mute').onchange = e => setMuted(e.target.checked);
$('cell').onchange = e => { cell = Number(e.target.value); layout(); };
$('zoom').onchange = layout;
layout();
