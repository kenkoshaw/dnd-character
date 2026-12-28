// The Dungeon Master's private pins on their own map (pins.js), above the fog
// and the tokens. Only the DM's screen has this layer (ui/pinPanel.js makes it),
// and it empties itself whenever the role is another.
import { ctx } from '../campaign.js';
import { kindOf, pinPlaces, shortText } from '../pins.js';
import { esc } from '../ui/esc.js';

const DROP = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31C12 31 2 18.5 2 11.5a10 10 0 1 1 20 0C22 18.5 12 31 12 31z"/></svg>';

// The look of one, also for the one on the pointer (tools/pinTool.js).
export function pinElement(kind) {
  const el = document.createElement('div');
  el.className = 'pin';
  el.innerHTML = `${DROP}<span></span>`;
  dress(el, kind);
  return el;
}
function dress(el, kind) {
  el.style.setProperty('--pin', kindOf(kind).color);
  el.lastChild.textContent = kindOf(kind).icon;
}

export function createPinLayer() {
  const el = document.createElement('div');
  el.id = 'pins';
  ctx.world.el.appendChild(el);
  const drawn = new Map(); // id → its element, kept so that one on an NPC glides after it
  const offZoom = ctx.world.onZoom(z => el.style.setProperty('--zoom', z));

  // list: pinList(…); lit: the one to stand out; carried: the one being dragged
  function draw(list, { lit = null, carried = null } = {}) {
    if (ctx.role?.kind !== 'dm' || !(ctx.grid?.cellPx > 0)) list = [];
    const cell = ctx.grid?.cellPx, places = pinPlaces(list, ctx.monsterData, cell);
    el.style.setProperty('--cell', `${cell || 0}px`);
    for (const [id, node] of drawn) if (!places[id]) { if (node.matches(':hover')) ctx.layers.tokens.hideTip(); node.remove(); drawn.delete(id); }
    for (const p of list) {
      let node = drawn.get(p.id);
      if (!node) {
        node = pinElement(p.kind);
        node.dataset.pin = p.id;
        node.addEventListener('mouseenter', () => ctx.layers.tokens.showTip(node));
        node.addEventListener('mouseleave', () => ctx.layers.tokens.hideTip());
        drawn.set(p.id, node);
        el.appendChild(node);
      }
      dress(node, p.kind);
      node.tipHtml = () => `<div class="tip-pin"><b>${esc(p.title)}</b>${p.text ? `<p>${esc(shortText(p.text))}</p>` : ''}</div>`;
      node.classList.toggle('lit', p.id === lit);
      node.classList.toggle('on-npc', Boolean(places[p.id].npc));
      if (p.id !== carried) put(node, places[p.id]);
    }
  }
  const put = (node, p) => { node.style.left = `${p.x}px`; node.style.top = `${p.y}px`; };

  return { draw, put, elementOf: id => drawn.get(id), dispose: () => { offZoom(); ctx.layers?.tokens?.hideTip(); el.remove(); } };
}
