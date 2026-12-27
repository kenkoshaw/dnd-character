// Plays an attack effect inside its own small picture, so that you can see what
// it looks like before choosing it. Only on this screen, and without sound.
import { effectById } from './catalogue.js';
import { playEffect } from './effects.js';
import { supportShot } from './stage.js';

const HOLD_MS = 1000; // how long the pointer rests on it before it plays, unless told otherwise
const PAUSE_MS = 400; // between two runs
const PACE = 0.35;    // a shot across so small a box is over in a blink

// Plays over img, whose parent must be positioned, again and again. effectOf() →
// the effect's id; lookOf() → the colour, size and speed chosen for it (look in
// playEffect), followed as they change. → a function that stops it.
export function play(img, effectOf, lookOf = () => null) {
  if (img.parentElement.querySelector('.fx-stage')) return () => {}; // it plays already
  const stage = document.createElement('div');
  stage.className = 'fx-stage';
  stage.style.cssText = `left:${img.offsetLeft}px;top:${img.offsetTop}px;width:${img.offsetWidth}px;height:${img.offsetHeight}px`;
  img.parentElement.appendChild(stage);
  repeat(stage, effectOf, lookOf);
  return () => stage.remove();
}

// trigger: what the pointer rests on. It plays until the pointer leaves. A tap
// counts as the pointer coming to rest, so it plays on a touch screen too. → a
// function that stops it, for when the picture is hidden from under the pointer.
export function playOnHover(trigger, img, effectOf, lookOf, holdMs = HOLD_MS) {
  let timer = null, stopPlaying = null;
  const stop = () => {
    clearTimeout(timer);
    stopPlaying?.();
    stopPlaying = null;
  };
  trigger.addEventListener('mouseenter', () => {
    stop();
    timer = setTimeout(() => { if (img.isConnected) stopPlaying = play(img, effectOf, lookOf); }, holdMs); // not if redrawn meanwhile
  });
  trigger.addEventListener('mouseleave', stop);
  return stop;
}

async function repeat(stage, effectOf, lookOf) {
  const w = stage.offsetWidth, h = stage.offsetHeight;
  while (stage.isConnected) {
    const effect = effectById(effectOf());
    const melee = effect.kind === 'melee';
    if (effect.kind === 'support') {
      const { u, from, to } = supportShot(effect, w);
      await new Promise(onEnd => playEffect(stage, effect.id, from, to, { cellPx: u, look: lookOf, silent: true, onEnd }));
      continue;
    }
    await new Promise(onEnd => playEffect(stage, effect.id, { x: w * 0.1, y: h * (melee ? 0.5 : 0.85) },
      melee ? { x: w / 2, y: h / 2 } : { x: w * 0.72, y: h * 0.32 },
      { cellPx: w * (melee ? 0.42 : 0.36), look: lookOf, silent: true, pace: PACE, onEnd }));
    await new Promise(r => setTimeout(r, PAUSE_MS));
  }
}
