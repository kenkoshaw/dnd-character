// The small label beside the token (or the DM's pin) the mouse is on. What it
// says comes from the element itself: its tipHtml().
// isHeld(id): is this token being dragged? Its tip stays as it is.
export function createTokenTip(worldEl, isHeld) {
  const tooltip = document.createElement('div');
  tooltip.className = 'tooltip';
  tooltip.style.display = 'none';
  document.body.appendChild(tooltip);
  let tipOwner = null;
  let hideTimer = null;
  let pointer = { x: -1, y: -1 };
  const track = e => { pointer = { x: e.clientX, y: e.clientY }; };
  addEventListener('pointermove', track, { passive: true });
  // Panning, zooming and dragging move tokens away from a tooltip.
  const viewport = document.querySelector('#viewport') || document;
  viewport.addEventListener('pointerdown', () => hideTip());
  viewport.addEventListener('wheel', () => hideTip(), { passive: true });

  function showTip(el) {
    clearTimeout(hideTimer);
    tipOwner = el;
    tooltip.innerHTML = el.tipHtml();
    tooltip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const w = tooltip.offsetWidth;
    tooltip.style.left = `${r.right + 4 + w > innerWidth ? Math.max(4, r.left - 4 - w) : r.right + 4}px`;
    tooltip.style.top = `${r.top + r.height / 2 - tooltip.offsetHeight / 2}px`;
  }
  function hideTipSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(hideTip, 80); }
  function hideTip() { clearTimeout(hideTimer); tooltip.style.display = 'none'; tipOwner = null; }

  // A redraw can replace or move the tooltip's token, which then never gets
  // its mouseleave. Follow the same token if the pointer is still on it (HP
  // may have changed); otherwise close, as when undo moves it away.
  function refreshTip() {
    if (!tipOwner) return;
    const { charId, monsterId } = tipOwner.dataset;
    if (!charId && !monsterId) { if (!tipOwner.isConnected) hideTip(); return; } // a pin's (pinLayer.js)
    if (isHeld(charId || monsterId)) return;
    const next = worldEl.querySelector(charId ? `[data-char-id="${charId}"]` : `[data-monster-id="${monsterId}"]`);
    const under = el => {
      const r = el.getBoundingClientRect();
      return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
    };
    if (next && under(next)) showTip(next);
    else hideTip();
  }

  const dispose = () => { removeEventListener('pointermove', track); clearTimeout(hideTimer); tooltip.remove(); };
  return { showTip, hideTip, hideTipSoon, refreshTip, dispose };
}
