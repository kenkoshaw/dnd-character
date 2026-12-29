// The walls the finder suggests while the grid is lined up (js/tools/calibrate.js):
// red, doors and windows orange, one that is left out only a faint dashed line.
// They are nobody's walls until the grid is saved.
import { edgeSegment } from '../walls.js';

const NS = 'http://www.w3.org/2000/svg';

export function createFoundWalls(worldEl, size) {
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'foundWalls';
  svg.setAttribute('width', size.w);
  svg.setAttribute('height', size.h);
  worldEl.appendChild(svg);
  const paths = ['walls', 'doors', 'out'].map(name => {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', name);
    svg.appendChild(path);
    return path;
  });
  return {
    // Three lists of edge keys.
    draw(grid, walls, doors, out) {
      [walls, doors, out].forEach((keys, i) => paths[i].setAttribute('d', keys.map(k => {
        const s = edgeSegment(k, grid);
        return `M${s.x1} ${s.y1}L${s.x2} ${s.y2}`;
      }).join('')));
    },
    remove: () => svg.remove(),
  };
}
