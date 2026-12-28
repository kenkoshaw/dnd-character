import { bindHint, hideHint } from './hint.js';

// The HUD around the map:
//   #rail      left: the tools. One is on at a time; "move" is on when no other is.
//   #topbar    top right: battle, settings, sound, leaving
//   #side      right, under the top bar: the battle panel and the open panel
//   #toolopts  bottom: the few controls of the tool that is on
// Panels (.popover) open on the right, except map setup's, which stays on the
// left so the whole map can be clicked.
export function createRail(role) {
  document.querySelectorAll('#rail, #topbar, #side, #toolopts, .popover').forEach(x => x.remove()); // a prior role's
  hideHint();
  const add = (id, tag = 'div') => {
    const el = document.createElement(tag);
    el.id = id;
    document.body.appendChild(el);
    return el;
  };
  const rail = add('rail');
  const topbar = add('topbar');
  const side = add('side');
  const viewport = document.querySelector('#viewport');

  let activeTool = null;           // 'fog' | 'wall' | 'measure' | null (move)
  const popovers = {};             // side → { el, name, onClose }: 'left' (map setup) and 'right'
  let options = null;
  const toolListeners = [];

  // One exclusive interaction (e.g. calibration) may hold the world's clicks;
  // opening another, switching tools, or rebuilding the rail must close it.
  let exclusiveClose = null;
  function setExclusive(closeFn) { exclusiveClose?.(); exclusiveClose = closeFn; }
  function clearExclusive(closeFn) { if (exclusiveClose === closeFn) exclusiveClose = null; }
  function closeExclusive() { const f = exclusiveClose; exclusiveClose = null; f?.(); }

  // hint: {name, text, keys} shown on hover. bar: 'left' (tools) | 'top'
  function button(label, hint, onClick, bar = 'left') {
    const b = document.createElement('button');
    b.textContent = label;
    bindHint(b, hint, bar === 'left' ? 'right' : 'below');
    b.onclick = e => {
      if (e.detail) b.blur(); // a mouse click must not leave Space or Enter pressing it again
      onClick(b);
    };
    (bar === 'left' ? rail : topbar).appendChild(b);
    return b;
  }

  // A line between two groups of buttons on the left.
  const gap = () => rail.appendChild(document.createElement('hr'));

  // A button that switches a tool on and off. name null: the move tool.
  function toolButton(name, icon, hint) {
    const b = button(icon, hint, () => setTool(name));
    b.dataset.tool = name ?? 'move';
    b.classList.toggle('active', activeTool === name);
    return b;
  }

  // Switches to a tool; the same one again, or null, goes back to moving.
  function setTool(name) {
    closeExclusive();
    activeTool = activeTool === name ? null : name;
    rail.querySelectorAll('button[data-tool]').forEach(x =>
      x.classList.toggle('active', x.dataset.tool === (activeTool ?? 'move')));
    if (activeTool) viewport.dataset.tool = activeTool; else delete viewport.dataset.tool;
    closePopover('right');
    options?.remove();
    options = null;
    toolListeners.forEach(fn => fn(activeTool));
  }

  // The strip at the bottom while a tool is on. onDone: in place of putting the tool away.
  function showOptions(buildFn, { done: label = 'Done', onDone = null } = {}) {
    options?.remove();
    options = add('toolopts');
    buildFn(options);
    const done = document.createElement('button');
    done.textContent = label;
    if (onDone) done.className = 'primary';
    done.onclick = () => (onDone ? onDone() : setTool(null));
    options.appendChild(done);
  }

  // While a tool has to be finished first (fog), nothing around the map can be used.
  const around = () => [rail, topbar, side, document.querySelector('#tabs')].filter(Boolean);
  function lock(on) {
    hideHint(); // its button may never see the mouse leave
    around().forEach(el => { el.inert = on; });
  }
  // Is this press on a locked button or panel? (An inert element lets it through to the map.)
  const covers = e => around().some(el => el.inert && (el === side || el.id === 'tabs' ? [...el.children] : [el]).some(x => {
    const r = x.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }));

  // name: lets togglePopover close the panel its own button opened.
  // onClose: runs when it goes, also when another panel takes its place.
  function showPopover(buildFn, { side: where = 'left', name = null, onClose = null } = {}) {
    closePopover(where);
    const el = document.createElement('div');
    el.className = 'popover';
    popovers[where] = { el, name, onClose };
    (where === 'right' ? side : document.body).appendChild(el);
    buildFn(el);
    if (where === 'right') {
      const close = document.createElement('button');
      close.className = 'popover-close';
      close.textContent = '✕';
      close.setAttribute('aria-label', 'Close');
      close.onclick = () => closePopover('right');
      el.prepend(close);
    }
  }
  // where: only that side's panel; left out: both.
  function closePopover(where) {
    for (const s of where ? [where] : Object.keys(popovers)) {
      const p = popovers[s];
      delete popovers[s];
      p?.el.remove();
      p?.onClose?.();
    }
  }
  // Buttons and hotkeys: open the named panel, or close it when it is open.
  function togglePopover(name, open) {
    if (popovers.right?.name === name) closePopover('right'); else open();
  }

  // Esc: the tool first, then the open panel (map setup stays).
  function escape() {
    if (activeTool) setTool(null);
    else closePopover('right');
  }

  return {
    button, toolButton, gap, setTool, showOptions, showPopover, closePopover, togglePopover, escape,
    lock, covers, setExclusive, clearExclusive, closeExclusive,
    hasExclusive: () => Boolean(exclusiveClose),
    getTool: () => activeTool,
    onToolChange: fn => toolListeners.push(fn),
    isDm: role.kind === 'dm',
    dispose: () => {
      [rail, topbar, side].forEach(el => el.remove());
      options?.remove();
      closePopover();
      hideHint();
      delete viewport.dataset.tool;
    },
  };
}
