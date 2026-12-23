// The box beside a HUD button while the pointer is over it: its name, what it
// does and its shortcut. A click hides it, so it never covers the map while
// the tool is in use.
import { esc } from './esc.js';

let box = null;

export function hideHint() { box?.remove(); box = null; }

// side: 'right' (left rail) | 'below' (top bar)
export function bindHint(button, { name, text = '', keys = '' }, side = 'right') {
  button.setAttribute('aria-label', name);
  if (keys) button.setAttribute('aria-keyshortcuts', keys);
  const show = () => {
    hideHint();
    box = document.createElement('div');
    box.className = 'hint';
    box.innerHTML = `<b>${esc(name)}</b>${keys ? ` <kbd>${esc(keys)}</kbd>` : ''}${text ? `<p>${esc(text)}</p>` : ''}`;
    document.body.appendChild(box);
    const r = button.getBoundingClientRect();
    const left = side === 'right' ? r.right + 10 : r.right - box.offsetWidth;
    const top = side === 'right' ? r.top + r.height / 2 - box.offsetHeight / 2 : r.bottom + 8;
    box.style.left = `${Math.max(8, left)}px`;
    box.style.top = `${Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, top))}px`;
  };
  button.addEventListener('mouseenter', show);
  button.addEventListener('focus', () => { if (button.matches(':focus-visible')) show(); });
  for (const type of ['mouseleave', 'blur', 'click']) button.addEventListener(type, hideHint);
}
