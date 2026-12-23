import { MAX_SOURCE_BYTES } from '../imageUtil.js';
import { clampCrop } from '../rooms.js';

// Rectangle crop for room maps. Starts with the whole picture; drag on it to
// draw the room's rectangle, then drag inside to move it or an edge or corner
// to resize it.
// onCreate(canvas, name) runs for each room made (full-resolution crop); if
// it throws, the message shows in the modal. allowMany adds "Create and crop
// another" so one picture can become several rooms. Resolves on close.
export function openRoomCropper(file, { allowMany = false, onCreate }) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_SOURCE_BYTES) {
      reject(new Error('Image larger than 8 MB — please resize it first.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); build(img); };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load image — file may be corrupt or unsupported.'));
    };
    img.src = url;

    function build(img) {
      const W = img.naturalWidth, H = img.naturalHeight;
      // Stage px per image px: small enough that the buttons below stay on screen.
      const k = Math.min(560 / W, Math.min(400, Math.max(160, innerHeight * 0.92 - 370)) / H, 1);
      const SW = Math.round(W * k), SH = Math.round(H * k);
      const base = file.name.replace(/\.[^.]+$/, '');
      let made = 0;
      let rect = { x: 0, y: 0, w: W, h: H }; // image px; w/h go negative while drawing up/left
      const wrap = document.createElement('div');
      wrap.className = 'modal-backdrop';
      wrap.innerHTML = `<div class="modal" style="width:${Math.max(380, SW + 42)}px;max-height:92vh">
        <h2>Crop a room</h2>
        <p class="help"><b>Drag across the picture</b> to draw the room. Then drag inside
        the box to move it, or drag an edge or corner to resize it.</p>
        <div class="crop-stage rect-stage"><canvas width="${SW}" height="${SH}"></canvas></div>
        <p class="crop-size"><span id="rcSize"></span>
          <button id="rcWhole">Use the whole picture</button></p>
        <label for="rcName">Room name</label>
        <input id="rcName">
        <button class="primary" id="rcCreate">Create room</button>
        ${allowMany ? '<button id="rcMore">Create and crop another</button>' : ''}
        <button id="rcClose">Close</button>
        <p class="help" id="rcNote"></p>
        <p class="err" id="rcErr"></p>
      </div>`;
      document.body.appendChild(wrap);
      const canvas = wrap.querySelector('canvas');
      const g = canvas.getContext('2d');
      const nameIn = wrap.querySelector('#rcName');
      const err = wrap.querySelector('#rcErr');
      nameIn.value = base;

      const shown = () => clampCrop(rect, W, H, 1) || { x: 0, y: 0, w: 0, h: 0 };
      const isWhole = r => r.x === 0 && r.y === 0 && r.w === W && r.h === H;
      const HANDLES = [[0, 0], [.5, 0], [1, 0], [0, .5], [1, .5], [0, 1], [.5, 1], [1, 1]]; // corners and edges
      function draw() {
        const r = shown();
        g.clearRect(0, 0, SW, SH);
        g.drawImage(img, 0, 0, SW, SH);
        g.fillStyle = 'rgba(0,0,0,.7)'; // dim outside the rectangle
        g.beginPath();
        g.rect(0, 0, SW, SH);
        g.rect(r.x * k, r.y * k, r.w * k, r.h * k);
        g.fill('evenodd');
        g.strokeStyle = '#ffd23c'; // inset, so it also shows along the picture's edge
        g.lineWidth = 3;
        g.strokeRect(r.x * k + 1.5, r.y * k + 1.5, Math.max(0, r.w * k - 3), Math.max(0, r.h * k - 3));
        g.fillStyle = '#ffd23c';
        for (const [fx, fy] of HANDLES) {
          const x = (r.x + fx * r.w) * k, y = (r.y + fy * r.h) * k;
          g.fillRect(Math.min(SW - 10, Math.max(0, x - 5)), Math.min(SH - 10, Math.max(0, y - 5)), 10, 10);
        }
        wrap.querySelector('#rcSize').textContent = isWhole(r) ? 'Whole picture' : `Cropped to ${r.w} × ${r.h} px`;
        wrap.querySelector('#rcWhole').hidden = isWhole(r);
      }

      const toImg = e => {
        const b = canvas.getBoundingClientRect();
        return { x: (e.clientX - b.left) / b.width * W, y: (e.clientY - b.top) / b.height * H };
      };
      let drag = null;
      canvas.addEventListener('pointerdown', e => {
        const p = toImg(e);
        const r = shown();
        const grab = 10 / k; // 10 screen px, in image px
        const near = (v, edge) => Math.abs(v - edge) <= grab;
        const inX = p.x > r.x - grab && p.x < r.x + r.w + grab, inY = p.y > r.y - grab && p.y < r.y + r.h + grab;
        const left = inY && near(p.x, r.x), right = inY && !left && near(p.x, r.x + r.w);
        const top = inX && near(p.y, r.y), bottom = inX && !top && near(p.y, r.y + r.h);
        if (left || right || top || bottom) {
          // The sides that weren't grabbed stay put.
          drag = { kind: 'size', ax: left ? r.x + r.w : r.x, ay: top ? r.y + r.h : r.y,
            w: left || right ? null : r.w, h: top || bottom ? null : r.h };
        } else if (!isWhole(r) && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) {
          drag = { kind: 'move', dx: p.x - r.x, dy: p.y - r.y, w: r.w, h: r.h };
        } else {
          // Outside the rectangle, or it still covers the whole picture (moving
          // that could do nothing): start a new one here.
          drag = { kind: 'size', ax: p.x, ay: p.y, w: null, h: null };
        }
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        draw();
      });
      canvas.addEventListener('pointermove', e => {
        if (!drag) return;
        const p = toImg(e);
        rect = drag.kind === 'size'
          ? { x: drag.ax, y: drag.ay, w: drag.w ?? p.x - drag.ax, h: drag.h ?? p.y - drag.ay }
          : { x: Math.max(0, Math.min(W - drag.w, p.x - drag.dx)),
              y: Math.max(0, Math.min(H - drag.h, p.y - drag.dy)), w: drag.w, h: drag.h };
        draw();
      });
      const end = () => { drag = null; };
      wrap.querySelector('#rcWhole').onclick = () => { rect = { x: 0, y: 0, w: W, h: H }; draw(); };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);

      const close = () => { wrap.remove(); resolve(); };
      async function create(more) {
        err.textContent = '';
        const r = clampCrop(rect, W, H);
        if (!r) { err.textContent = 'Make the room bigger (at least 100 × 100 pixels).'; return; }
        const name = nameIn.value.trim() || base;
        const out = document.createElement('canvas');
        out.width = r.w; out.height = r.h;
        out.getContext('2d').drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        const buttons = [...wrap.querySelectorAll('button')];
        buttons.forEach(b => { b.disabled = true; });
        try {
          await onCreate(out, name);
        } catch (e) {
          err.textContent = e.message;
          return;
        } finally {
          buttons.forEach(b => { b.disabled = false; });
        }
        made++;
        if (!more) { close(); return; }
        wrap.querySelector('#rcNote').textContent = `Created "${name}". Draw the next room.`;
        nameIn.value = `${base} ${made + 1}`;
      }
      wrap.querySelector('#rcCreate').onclick = () => create(false);
      wrap.querySelector('#rcMore')?.addEventListener('click', () => create(true));
      wrap.querySelector('#rcClose').onclick = close;
      draw();
    }
  });
}
