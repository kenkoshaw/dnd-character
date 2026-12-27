// The picture of each attack effect, for the skill cards, used as an <img>
// address: a still of the effect itself, in the chosen colour.
import { effectById, effectColor } from './catalogue.js';
import { paintStill } from './stage.js';
import { svgStill } from './effects.js';

const made = new Map();

// The picture of an effect, as an <img src>, in the colour chosen for it.
// Unknown ids get the picture of the effect that would play for them (effectById).
export function effectIcon(id, color = null) {
  const def = effectById(id), tint = effectColor(def, color), key = `${def.id} ${tint}`;
  if (!made.has(key)) {
    if (made.size > 300) made.clear(); // dragging through a colour picker
    made.set(key, (def.paint ? paintStill : svgStill)(def, tint));
  }
  return made.get(key);
}
