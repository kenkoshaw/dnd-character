// The brushes the SVG effects are drawn with (melee.js, ranged.js). Sizes are in
// squares. Pure apart from the shapes it adds through c (makeCtx in effects.js).

export const RAD = Math.PI / 180;

// "x,y x,y ..." from pairs in squares, scaled by u.
export const pts = (u, ...n) => n.reduce((s, v, i) => s + (i % 2 ? `${v * u} ` : `${v * u},`), '').trim();

// Each adds one shape to the group g.
export function brushes(c) {
  const u = c.u;

  function group() {
    return c.el('g');
  }

  // Only M/L/H/V/Q/C/S/T/Z commands are used below.
  // No arc flags or SVG transforms need special scale handling.
  function path(g, d, fill, stroke = null, width = 0, opacity = 1) {
    const scaled = d.replace(/-?(?:\d+\.?\d*|\.\d+)/g, n => String(Number(n) * u));
    const attrs = { d: scaled, fill, opacity };
    if (stroke) {
      attrs.stroke = stroke;
      attrs['stroke-width'] = width * u;
      attrs['stroke-linejoin'] = 'round';
      attrs['stroke-linecap'] = 'round';
    }
    return c.el('path', attrs, g);
  }

  function line(g, d, color, width, opacity = 1) {
    return path(g, d, 'none', color, width, opacity);
  }

  function poly(g, coordinates, fill, stroke = null, width = 0, opacity = 1) {
    const attrs = { points: pts(u, ...coordinates), fill, opacity };
    if (stroke) {
      attrs.stroke = stroke;
      attrs['stroke-width'] = width * u;
      attrs['stroke-linejoin'] = 'round';
    }
    return c.el('polygon', attrs, g);
  }

  function oval(g, x, y, rx, ry, fill, stroke = null, width = 0, opacity = 1) {
    const attrs = { cx: x*u, cy: y*u, rx: rx*u, ry: ry*u, fill, opacity };
    if (stroke) {
      attrs.stroke = stroke;
      attrs['stroke-width'] = width*u;
    }
    return c.el('ellipse', attrs, g);
  }

  function rect(g, x, y, w, h, r, fill, stroke = null, width = 0) {
    const attrs = { x:x*u, y:y*u, width:w*u, height:h*u, rx:r*u, fill };
    if (stroke) {
      attrs.stroke = stroke;
      attrs['stroke-width'] = width*u;
    }
    return c.el('rect', attrs, g);
  }

  return { group, path, line, poly, oval, rect };
}
