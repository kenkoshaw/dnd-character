// The light and weather of the room on screen, and its ambience (js/atmosphere.js).
// Both lie on the map and the NPCs but under the fog, exactly as big as the map:
// for a player hidden map stays the page's own colour, so they give away nothing
// about its size. Characters are above the fog and never darkened.
import { ctx } from '../campaign.js';
import { cleanAtmosphere, glowFeet } from '../atmosphere.js';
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
// Two sheets each, near and far, painted the first time they are needed.
const SHEETS = { rain: [[70, drop], [110, drop]], snow: [[55, flake], [90, flake]], mist: [[16, wisp], [16, wisp]] };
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
  let shownRoom = null, light = null;
  let draft = null; // {room, atmosphere}: what the DM is trying out, seen and heard here only
  let hideTimer = null, frame = null;
  let onRoom = () => {};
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
    drawWeather(now.weather);
    drawLight(now.light, moved);
    setAmbience(now);
    if (moved) onRoom();
  }

  function drawWeather(weather) {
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
  function drawLight(next, atOnce) {
    lightEl.classList.toggle('for-dm', ctx.role?.kind === 'dm');
    if (next === light && !atOnce) return;
    light = next;
    clearTimeout(hideTimer);
    if (light) {
      if (lightEl.hidden) { lightEl.hidden = false; lightEl.offsetWidth; } // drawn once as daylight, to fade from
      if (glowFeet(light)) follow();
    } else if (!lightEl.hidden) {
      hideTimer = setTimeout(() => { lightEl.hidden = true; }, atOnce ? 0 : CHANGE_MS);
    }
    lightEl.classList.toggle('at-once', atOnce);
    lightEl.dataset.light = light || '';
    const glow = glowFeet(light);
    if (glow) lightEl.style.setProperty('--glow', glow / 5);
  }

  // A light goes with each character on the map, also while it is dragged or drifts.
  const glows = new Map(); // character id → its element
  function follow() {
    cancelAnimationFrame(frame);
    if (!glowFeet(light)) { for (const el of glows.values()) el.remove(); glows.clear(); return; }
    frame = requestAnimationFrame(follow);
    const seen = new Set();
    for (const token of worldEl.querySelectorAll('#characters .token')) {
      const id = token.dataset.charId;
      seen.add(id);
      let el = glows.get(id);
      if (!el) {
        el = document.createElement('div');
        el.append(document.createElement('i'));
        el.style.setProperty('--n', glows.size);
        lightEl.append(el);
        glows.set(id, el);
      }
      const [dx = 0, dy = 0] = getComputedStyle(token).translate.split(' ').map(v => parseFloat(v) || 0); // its drift
      const half = parseFloat(token.style.width) / 2;
      const at = `${(parseFloat(token.style.left) + half + dx).toFixed(1)}px ${(parseFloat(token.style.top) + half + dy).toFixed(1)}px`;
      if (el.style.translate !== at) el.style.translate = at;
    }
    for (const [id, el] of glows) if (!seen.has(id)) { el.remove(); glows.delete(id); }
  }

  return {
    refresh, saved,
    // atmosphere: to try out on this screen, or null to go back to what is saved
    preview: atmosphere => { draft = atmosphere && { room: ctx.viewMapId, atmosphere }; refresh(); },
    onRoomChange: fn => { onRoom = fn; },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(hideTimer);
      setAmbience(null);
    },
  };
}
