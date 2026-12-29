// Grid overlay canvas, sized to the map image.
export function createGridLayer(worldEl) {
  const canvas = document.createElement('canvas');
  canvas.id = 'gridCanvas';
  worldEl.appendChild(canvas);

  let drawn = '', redraw = () => {}; // the room is written for every NPC that moves: draw again only when it matters
  function draw(grid, mapW, mapH) {
    const now = JSON.stringify([grid, mapW, mapH]);
    if (now === drawn) return;
    drawn = now;
    redraw = () => { drawn = ''; draw(grid, mapW, mapH); };
    canvas.width = mapW; canvas.height = mapH;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, mapW, mapH);
    if (!grid || grid.visible === false || !(grid.cellPx > 0)) return;
    g.strokeStyle = grid.color || '#000000';
    g.globalAlpha = grid.opacity ?? 0.4;
    g.lineWidth = grid.width || 1;
    g.beginPath();
    const startX = ((grid.offX % grid.cellPx) + grid.cellPx) % grid.cellPx;
    const startY = ((grid.offY % grid.cellPx) + grid.cellPx) % grid.cellPx;
    for (let x = startX; x <= mapW; x += grid.cellPx) { g.moveTo(x, 0); g.lineTo(x, mapH); }
    for (let y = startY; y <= mapH; y += grid.cellPx) { g.moveTo(0, y); g.lineTo(mapW, y); }
    g.stroke();
  }
  canvas.addEventListener('contextrestored', () => redraw()); // the graphics card has restarted
  return { draw };
}
