import { MAX_SOURCE_BYTES } from '../imageUtil.js';
import { clampCrop } from '../rooms.js';

// Rectangle crop for room maps. Shows the whole picture: drag to draw the
// room's rectangle, drag inside it to move it, drag a corner to resize.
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
      const k = Math.min(560 / W, 400 / H, 1); // stage px per image px
      const SW = Math.round(W * k), SH = Math.round(H * k);
      const base = file.name.replace(/\.[^.]+$/, '');
      let made = 0;
      let rect = { x: 0, y: 0, w: W, h: H }; // image px; w/h go negative while drawing up/left
      const wrap = document.createElement('div');
      wrap.className = 'modal-backdrop';
      wrap.innerHTML = `<div class="modal" style="width:${Math.max(380, SW + 42)}px">
        <h2>Crop a room</h2>
        <p class="help">Drag to draw the room's rectangle. Drag inside it to move it,
        or drag a corner to resize it.</p>
        <div class="crop-stage rect-stage"><canvas width="${SW}" height="${SH}"></canvas></div>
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
      const corners = r => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
      function draw() {
        const r = shown();
        g.clearRect(0, 0, SW, SH);
        g.drawImage(img, 0, 0, SW, SH);
        g.fillStyle = 'rgba(0,0,0,.55)'; // dim outside the rectangle
        g.beginPath();
        g.rect(0, 0, SW, SH);
        g.rect(r.x * k, r.y * k, r.w * k, r.h * k);
        g.fill('evenodd');
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.strokeRect(r.x * k, r.y * k, r.w * k, r.h * k);
        g.fillStyle = '#fff';
        for (const [cx, cy] of corners(r)) g.fillRect(cx * k - 5, cy * k - 5, 10, 10);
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
        const corner = corners(r).findIndex(([cx, cy]) => Math.abs(p.x - cx) <= grab && Math.abs(p.y - cy) <= grab);
        if (corner >= 0) {
          const [ax, ay] = corners(r)[3 - corner]; // the opposite corner stays put
          drag = { kind: 'size', ax, ay };
        } else if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) {
          drag = { kind: 'move', dx: p.x - r.x, dy: p.y - r.y, w: r.w, h: r.h };
        } else {
          drag = { kind: 'size', ax: p.x, ay: p.y }; // start a new rectangle here
          rect = { x: p.x, y: p.y, w: 0, h: 0 };
        }
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        draw();
      });
      canvas.addEventListener('pointermove', e => {
        if (!drag) return;
        const p = toImg(e);
        rect = drag.kind === 'size'
          ? { x: drag.ax, y: drag.ay, w: p.x - drag.ax, h: p.y - drag.ay }
          : { x: Math.max(0, Math.min(W - drag.w, p.x - drag.dx)),
              y: Math.max(0, Math.min(H - drag.h, p.y - drag.dy)), w: drag.w, h: drag.h };
        draw();
      });
      const end = () => { drag = null; };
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
