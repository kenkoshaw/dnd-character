// Plays an attack effect inside its own small picture, so that you can see what
// it looks like before choosing it. Only on this screen, and without sound.
import { effectById } from './catalogue.js';
import { playEffect } from './effects.js';
import { supportShot } from './stage.js';

const HOLD_MS = 1000; // how long the pointer rests on it before it plays, unless told otherwise
const PAUSE_MS = 400; // between two runs
const SPEED = 0.35;   // a shot across so small a box is over in a blink

// trigger: what the pointer rests on. img: the picture, whose parent must be
// positioned. effectOf() → the effect's id; colorOf() → the colour chosen for it,
// if any. It repeats until the pointer leaves. A tap counts as the pointer coming
// to rest, so it plays on a touch screen too. → a function that stops it, for when
// the picture is hidden from under the pointer.
export function playOnHover(trigger, img, effectOf, colorOf = () => null, holdMs = HOLD_MS) {
  let timer = null, stage = null;
  const stop = () => {
    clearTimeout(timer);
    stage?.remove();
    stage = null;
  };
  trigger.addEventListener('mouseenter', () => {
    stop();
    timer = setTimeout(() => {
      if (!img.isConnected) return; // redrawn meanwhile
      stage = document.createElement('div');
      stage.className = 'fx-stage';
      stage.style.cssText = `left:${img.offsetLeft}px;top:${img.offsetTop}px;width:${img.offsetWidth}px;height:${img.offsetHeight}px`;
      img.parentElement.appendChild(stage);
      repeat(stage, effectOf, colorOf);
    }, holdMs);
  });
  trigger.addEventListener('mouseleave', stop);
  return stop;
}

async function repeat(stage, effectOf, colorOf) {
  const w = stage.offsetWidth, h = stage.offsetHeight;
  while (stage.isConnected) {
    const effect = effectById(effectOf());
    const melee = effect.kind === 'melee';
    if (effect.kind === 'support') {
      const { u, from, to } = supportShot(effect, w);
      await new Promise(onEnd => playEffect(stage, effect.id, from, to, { cellPx: u, color: colorOf(), silent: true, onEnd }));
      continue;
    }
    await new Promise(onEnd => playEffect(stage, effect.id, { x: w * 0.1, y: h * (melee ? 0.5 : 0.85) },
      melee ? { x: w / 2, y: h / 2 } : { x: w * 0.72, y: h * 0.32 },
      { cellPx: w * (melee ? 0.42 : effect.paint || effect.svg ? 0.36 : 0.5), color: colorOf(), silent: true, speed: SPEED, onEnd }));
    await new Promise(r => setTimeout(r, PAUSE_MS));
  }
}
