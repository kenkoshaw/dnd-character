// The light and weather of the room on screen, and its ambience (js/atmosphere.js).
// Both lie on the map and the NPCs but under the fog, exactly as big as the map:
// for a player hidden map stays the page's own colour, so they give away nothing
// about its size. Characters are above the fog and never darkened. Torchlight, from
// characters and from the DM's spots, shines in the map's light as far as the walls let it (windows do).
import { ctx } from '../campaign.js';
import { cleanAtmosphere, lightColor, NORMAL } from '../atmosphere.js';
import { litOutline, frameShadows, burning } from '../light.js';
import { sameKeys } from '../walls.js';
import { setAmbience } from '../fx/ambience.js';

const TILE_PX = 512;
const CHANGE_MS = 1500; // how long a new light takes to come (.atmosphere-light in app.css)

// A square picture that repeats without a seam. draw(g, random) paints one
// thing, and is called `count` times; whatever sticks out comes in at the other side.
function tile(count, seed, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE_PX;
  const g = canvas.getContext('2d');
  let s = seed;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const x = random() * TILE_PX, y = random() * TILE_PX, start = s;
    for (const dx of [-TILE_PX, 0, TILE_PX]) for (const dy of [-TILE_PX, 0, TILE_PX]) {
      s = start; // the same thing at every side
      g.setTransform(1, 0, 0, 1, x + dx, y + dy);
      draw(g, random);
    }
  }
  return `url(${canvas.toDataURL()})`;
}
const drop = (g, random) => {
  const length = 26 + random() * 40, fade = g.createLinearGradient(0, 0, 0, length);
  fade.addColorStop(0, 'rgba(205,222,245,0)');
  fade.addColorStop(1, `rgba(215,230,250,${0.35 + random() * 0.4})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 1.6, length);
};
const flake = (g, random) => {
  g.fillStyle = `rgba(255,255,255,${0.5 + random() * 0.5})`;
  g.beginPath();
  g.arc(0, 0, 1.5 + random() * 3, 0, Math.PI * 2);
  g.fill();
};
const wisp = (g, random) => {
  const r = 70 + random() * 110, puff = g.createRadialGradient(0, 0, 0, 0, 0, r);
  puff.addColorStop(0, `rgba(222,228,236,${0.16 + random() * 0.16})`);
  puff.addColorStop(1, 'rgba(222,228,236,0)');
  g.fillStyle = puff;
  g.fillRect(-r, -r, r * 2, r * 2);
};
// Two sheets each, near and far, and two more that come in above normal strength.
// Painted the first time they are needed.
const SHEETS = {
  rain: [[70, drop], [110, drop], [80, drop], [110, drop]],
  snow: [[55, flake], [90, flake], [60, flake], [90, flake]],
  mist: [[16, wisp], [16, wisp], [16, wisp], [16, wisp]],
};
const painted = {};
const sheets = weather => painted[weather] ??= SHEETS[weather].map(([count, draw], i) => tile(count, 7919 * (i + 1), draw));

export function createAtmosphereLayer(worldEl, fogEl) {
  const add = className => {
    const el = document.createElement('div');
    el.className = className;
    el.hidden = true;
    worldEl.insertBefore(el, fogEl);
    return el;
  };
  const weatherEl = add('atmosphere-weather');
  const lightEl = add('atmosphere-light');
  let shownRoom = null, shownColor = null;
  let torch = null;        // {ft, characters, spots} while there is torchlight to draw
  let draft = null; // {room, atmosphere}: what the DM is trying out, seen and heard here only
  let hideTimer = null, frame = null;
  let onRoom = () => {}, onRefresh = () => {};
  let disposed = false; // a panel that closes afterwards must not start the music again

  const saved = () => cleanAtmosphere(ctx.rooms.find(r => r.id === ctx.viewMapId)?.atmosphere);

  // The room, its atmosphere, its grid or the role may have changed.
  function refresh() {
    if (disposed) return;
    const room = ctx.viewMapId, moved = room !== shownRoom;
    if (draft && draft.room !== room) draft = null;
    shownRoom = room;
    const now = !room ? cleanAtmosphere(null) : draft ? draft.atmosphere : saved();
    worldEl.style.setProperty('--cell', `${ctx.grid?.cellPx || 50}px`);
    drawWeather(now.weatherAt ? now.weather : null, now.weatherAt / NORMAL);
    drawLight(now, moved);
    setAmbience(now);
    if (moved) onRoom(); else onRefresh();
  }

  // strength: 1 is normal, 2 the most
  function drawWeather(weather, strength) {
    weatherEl.style.setProperty('--strength', strength);
    weatherEl.style.setProperty('--more', Math.max(0, strength - 1));
    if ((weatherEl.dataset.weather || null) === weather) return;
    weatherEl.hidden = !weather;
    weatherEl.dataset.weather = weather || '';
    weatherEl.replaceChildren(...(weather ? sheets(weather) : []).map(picture => {
      const slant = document.createElement('div'), sheet = document.createElement('i');
      sheet.style.backgroundImage = picture;
      slant.append(sheet);
      return slant;
    }));
  }

  // at once: another room opened, so there is nothing to change from
  function drawLight(now, atOnce) {
    const color = lightColor(now.light, now.lightAt, ctx.role?.kind === 'dm');
    lightEl.classList.toggle('at-once', atOnce);
    lightEl.classList.toggle('trying', Boolean(draft)); // keeps up with the DM's slider
    const css = color ? `rgb(${color})` : null;
    if (css !== shownColor || atOnce) {
      shownColor = css;
      clearTimeout(hideTimer);
      if (css && lightEl.hidden) { lightEl.hidden = false; lightEl.offsetWidth; } // drawn once as daylight, to fade from
      if (!css && !lightEl.hidden) hideTimer = setTimeout(() => { lightEl.hidden = true; }, atOnce ? 0 : CHANGE_MS);
      lightEl.style.backgroundColor = css || '#fff';
      if (atOnce) lightEl.offsetWidth; // drawn now: the next refresh would fade it in from daylight
    }
    lightEl.dataset.light = css ? now.light : '';
    // In full daylight a torch adds nothing, so there is none to draw.
    torch = css && ctx.grid?.cellPx > 0 && (now.torches || now.spots.length)
      ? { ft: now.torchFt, characters: now.torches, spots: burning(now.spots, ctx.revealed, ctx.grid) } : null;
    follow();
  }

  // The torches: a glow each, cut off where walls stand in the way. A character's
  // goes with their token, also while it is dragged or drifts.
  const glows = new Map(); // 'char:<id>' | 'spot:<id>' → {el, now: what it was drawn from}
  let walls = new Set(), windows = new Set(), wallsRead = 0; // counts up when the walls really change
  function follow() {
    cancelAnimationFrame(frame);
    const lights = [];
    if (torch) {
      if (walls !== ctx.darkWalls) {
        if (!sameKeys(walls, ctx.darkWalls) || !sameKeys(windows, ctx.windows)) wallsRead++;
        ({ darkWalls: walls, windows } = ctx);
      }
      for (const s of torch.spots) lights.push([`spot:${s.id}`, s.x, s.y]);
      if (torch.characters) {
        frame = requestAnimationFrame(follow);
        for (const token of worldEl.querySelectorAll('#characters .token')) {
          const [dx = 0, dy = 0] = getComputedStyle(token).translate.split(' ').map(v => parseFloat(v) || 0); // its drift
          const half = parseFloat(token.style.width) / 2;
          lights.push([`char:${token.dataset.charId}`, parseFloat(token.style.left) + half + dx, parseFloat(token.style.top) + half + dy]);
        }
      }
    }
    const seen = new Set();
    for (const [key, x, y] of lights) { seen.add(key); shine(key, x, y); }
    for (const [key, { el }] of glows) if (!seen.has(key)) { el.remove(); glows.delete(key); }
  }
  function shine(key, x, y) {
    let glow = glows.get(key);
    if (!glow) {
      const el = document.createElement('div');
      el.dataset.torch = key;
      el.append(document.createElement('i'), document.createElement('b'), document.createElement('s')); // the light, the shade over what came through a window, and the shadows of its frame
      el.style.setProperty('--n', glows.size);
      lightEl.append(el);
      glows.set(key, glow = { el });
    }
    const reach = torch.ft / 5 * ctx.grid.cellPx;
    const now = [x.toFixed(1), y.toFixed(1), reach, wallsRead, ctx.grid.cellPx, ctx.grid.offX, ctx.grid.offY].join();
    if (glow.now === now) return;
    glow.now = now;
    glow.el.style.setProperty('--reach', `${reach}px`);
    glow.el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    const outline = litOutline({ x, y }, reach, ctx.darkWalls, ctx.grid);
    const points = list => list.map(([px, py]) => `${(px + reach).toFixed(1)}px ${(py + reach).toFixed(1)}px`);
    // It goes to two corners of the glow and back along the same line, which adds nothing to it:
    // with a wall as its outermost edge, Chromium draws a bright line on from the wall's ends.
    const ends = [[-reach, -reach], [reach, reach]];
    glow.el.style.clipPath = outline ? `polygon(${points([...outline, ...ends.flatMap(end => [outline[0], end]), outline[0]])})` : '';
    // What lies outside the outline it would have if windows were walls has come through one.
    const near = ctx.windows.size ? litOutline({ x, y }, reach, ctx.walls, ctx.grid) : null;
    const [, shade, frame] = glow.el.children;
    shade.hidden = frame.hidden = !near;
    if (!near) return;
    const all = points(outline || [[-reach, -reach], [reach, -reach], [reach, reach], [-reach, reach]]), direct = points(near);
    shade.style.clipPath = `polygon(evenodd, ${[...all, all[0], ...direct, direct[0]]})`;
    frame.style.clipPath = `path("${frameShadows({ x, y }, reach, ctx.windows, ctx.grid)
      .map(quad => `M${quad.map(([px, py]) => `${(px + reach).toFixed(1)} ${(py + reach).toFixed(1)}`).join('L')}Z`).join('')}")`;
  }

  return {
    refresh, saved,
    // atmosphere: to try out on this screen, or null to go back to what is saved
    preview: atmosphere => { draft = atmosphere && { room: ctx.viewMapId, atmosphere }; refresh(); },
    // room: another one opened; other: anything else may have changed, the fog too
    listen: (room, other) => { onRoom = room; onRefresh = other; },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(hideTimer);
      setAmbience(null);
    },
  };
}
