// The DM's atmosphere panel, for the room on screen: every choice shows and
// sounds on the DM's own screen at once, and for the players after Save. Also
// the player's volume for it.
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { CHOICES, cleanAtmosphere, sameAtmosphere } from '../atmosphere.js';
import { setRoomAtmosphere } from '../roomOps.js';
import { ambienceVolume, setAmbienceVolume } from '../fx/ambience.js';

const volumeHtml = () => `<label for="amVolume">Your volume for music and ambience</label>
  <input type="range" id="amVolume" min="0" max="100" value="${ambienceVolume()}">`;
const bindVolume = p => { p.querySelector('#amVolume').oninput = e => setAmbienceVolume(Number(e.target.value)); };

export function showAmbienceVolume(rail) {
  rail.showPopover(p => {
    p.innerHTML = `<h3>Music and ambience</h3>${volumeHtml()}
      <p class="help">Only for you. 🔊 turns every sound off, attacks too.</p>`;
    bindVolume(p);
  }, { side: 'right', name: 'ambience' });
}

export function createAtmospherePanel(rail) {
  const layer = ctx.layers.atmosphere;

  function open() {
    if (!ctx.viewMapId) { toast('Open a room first.'); return; }
    rail.showPopover(p => {
      const box = document.createElement('div');
      p.append(box);
      const draw = () => {
        const room = ctx.rooms.find(r => r.id === ctx.viewMapId);
        if (!room) { rail.closePopover('right'); return; }
        const chosen = { ...layer.saved() };
        box.innerHTML = `<h3>Atmosphere: ${esc(room.name)}</h3>
          <p class="help">You see and hear a choice at once, the players after you press Save. It changes no rules and hides nothing: that is what fog is for.</p>
          ${CHOICES.map(({ key, label, none, options }) => `<div class="mood" role="group" aria-label="${label}"><b>${label}</b>
            ${[{ id: '', label: none }, ...options].map(o =>
    `<button data-key="${key}" data-id="${o.id}">${o.icon ? `${o.icon} ` : ''}${o.label}</button>`).join('')}</div>`).join('')}
          <button class="primary" id="amSave">Save</button><button id="amUndo">Undo changes</button>
          ${volumeHtml()}`;
        bindVolume(box);
        const mark = () => {
          box.querySelectorAll('[data-key]').forEach(b => b.setAttribute('aria-pressed', String((chosen[b.dataset.key] || '') === b.dataset.id)));
          box.querySelector('#amSave').disabled = box.querySelector('#amUndo').disabled = sameAtmosphere(chosen, layer.saved());
        };
        mark();
        box.querySelectorAll('[data-key]').forEach(b => {
          b.onclick = () => { chosen[b.dataset.key] = b.dataset.id || null; layer.preview({ ...chosen }); mark(); };
        });
        box.querySelector('#amUndo').onclick = () => { layer.preview(null); draw(); };
        box.querySelector('#amSave').onclick = async () => {
          try {
            await setRoomAtmosphere(ctx.cid, room.id, cleanAtmosphere(chosen));
            if (box.isConnected && ctx.viewMapId === room.id) mark(); // something else may be chosen by now
            toast('Saved. The players in this room see and hear it now.');
          } catch (e) { toast(e.message); }
        };
      };
      draw();
      layer.onRoomChange(draw); // another tab: its own atmosphere, and nothing unsaved goes with it
    }, { side: 'right', name: 'atmosphere', onClose: () => { layer.onRoomChange(() => {}); layer.preview(null); } });
  }

  return { toggle: () => rail.togglePopover('atmosphere', open) };
}
