// Plays an attack effect inside its own small picture, so that you can see what
// it looks like before choosing it. Only on this screen, and without sound.
import { effectById, playEffect } from './effects.js';

const HOLD_MS = 1000; // how long the pointer rests on it before it plays
const PAUSE_MS = 400; // between two runs
const SPEED = 0.35;   // a shot across so small a box is over in a blink

// trigger: what the pointer rests on. img: the picture, whose parent must be
// positioned. effectOf() → the effect's id. It repeats until the pointer leaves.
export function playOnHover(trigger, img, effectOf) {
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
      repeat(stage, effectOf);
    }, HOLD_MS);
  });
  trigger.addEventListener('mouseleave', stop);
}

async function repeat(stage, effectOf) {
  const w = stage.offsetWidth, h = stage.offsetHeight;
  while (stage.isConnected) {
    const effect = effectById(effectOf());
    const melee = effect.kind === 'melee';
    playEffect(stage, effect.id, { x: w * 0.1, y: h * (melee ? 0.5 : 0.85) },
      melee ? { x: w / 2, y: h / 2 } : { x: w * 0.72, y: h * 0.32 },
      { cellPx: w * (melee ? 0.42 : 0.5), silent: true });
    const running = stage.getAnimations({ subtree: true });
    running.forEach(a => { a.playbackRate = SPEED; });
    await Promise.allSettled(running.map(a => a.finished));
    await new Promise(r => setTimeout(r, PAUSE_MS));
  }
}
