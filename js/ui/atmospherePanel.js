// The DM's atmosphere panel, for the room on screen: every choice shows and
// sounds on the DM's own screen at once, and for the players after Save. Also
// each person's own volume for it.
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { CHOICES, TORCH_FT, sameAtmosphere, lightColor } from '../atmosphere.js';
import { setRoomAtmosphere } from '../roomOps.js';
import { ambienceVolume, setAmbienceVolume } from '../fx/ambience.js';
import { createTorchTool } from '../tools/torchTool.js';

const SLOTS = [['sound', 'Ambience'], ['music', 'Music']];
const volumeHtml = () => SLOTS.map(([slot, label]) => `<label for="amMy-${slot}">${label}</label>
  <input type="range" id="amMy-${slot}" data-my="${slot}" min="0" max="100" value="${ambienceVolume(slot)}">`).join('');
const bindVolume = p => p.querySelectorAll('[data-my]').forEach(b => { b.oninput = () => setAmbienceVolume(b.dataset.my, Number(b.value)); });

export function showAmbienceVolume(rail) {
  rail.showPopover(p => {
    p.innerHTML = `<h3>Music and ambience</h3>${volumeHtml()}
      <p class="help">Only for you. 🔊 turns every sound off, attacks too.</p>`;
    bindVolume(p);
  }, { side: 'right', name: 'ambience' });
}

const bar = (key, label, min, max, step) => `<label><span>${label}</span><input type="range" data-bar="${key}" min="${min}" max="${max}" step="${step}"><output></output></label>`;
const choiceHtml = ({ key, label, none, options, bar: barLabel }) => `<div class="mood" role="group" aria-label="${label}"><b>${label}</b>
  ${[{ id: '', label: none }, ...options].map(o => `<button data-key="${key}" data-id="${o.id}">${o.icon ? `${o.icon} ` : ''}${o.label}</button>`).join('')}
  ${bar(`${key}At`, barLabel, 0, 100, 1)}</div>`;
const TORCH_HTML = `<div class="mood" role="group" aria-label="Torchlight"><b>Torchlight</b>
  <button id="amCarried">🔥 Characters carry torches</button><button id="amPlace">＋ Place torches</button>
  ${bar('torchFt', 'Reach', TORCH_FT.min, TORCH_FT.max, 5)}<p class="help" id="amTorchHelp"></p></div>`;

export function createAtmospherePanel(rail) {
  const layer = ctx.layers.atmosphere;

  function open() {
    if (!ctx.viewMapId) { toast('Open a room first.'); return; }
    let chosen = layer.saved(), mark = () => {}, undo = () => {};
    const change = changes => { chosen = { ...chosen, ...changes }; layer.preview(chosen); mark(); };
    const save = async () => {
      const room = ctx.viewMapId;
      torches.letGo(); // the one on the pointer is not on the map yet
      await setRoomAtmosphere(ctx.cid, room, chosen);
      if (ctx.viewMapId === room) mark(); // something else may be chosen by now
      toast('Saved. The players in this room see and hear it now.');
    };
    const work = {
      question: "Your atmosphere changes aren't saved yet. The players see and hear them once you save.",
      changed: () => !sameAtmosphere(chosen, layer.saved()),
      finish: save,
      drop: () => undo(),
    };
    const torches = createTorchTool(rail, document.querySelector('#viewport'), { spots: () => chosen.spots, change: spots => change({ spots }) });
    rail.showPopover(p => {
      const box = document.createElement('div');
      p.append(box);
      const draw = () => {
        const room = ctx.rooms.find(r => r.id === ctx.viewMapId);
        if (!room) { rail.closePopover('right'); return; }
        chosen = layer.saved();
        torches.draw();
        const [light, ...others] = CHOICES;
        box.innerHTML = `<h3>Atmosphere: ${esc(room.name)}</h3>
          <p class="help">You see and hear a change at once, the players after you press Save. It changes no rules and hides nothing: that is what fog is for.</p>
          ${choiceHtml(light)}${TORCH_HTML}${others.map(choiceHtml).join('')}
          <div class="mood-save"><button class="primary" id="amSave">Save</button><button id="amUndo">Undo changes</button></div>
          <details><summary>Your own volume</summary>${volumeHtml()}</details>`;
        bindVolume(box);
        const $ = sel => box.querySelector(sel);
        mark = () => {
          box.querySelectorAll('[data-key]').forEach(b => b.setAttribute('aria-pressed', String((chosen[b.dataset.key] || '') === b.dataset.id)));
          $('#amCarried').setAttribute('aria-pressed', String(chosen.torches));
          const n = chosen.spots.length, anyTorch = chosen.torches || n > 0;
          box.querySelectorAll('[data-bar]').forEach(b => {
            const key = b.dataset.bar;
            b.value = chosen[key];
            b.disabled = key === 'torchFt' ? !anyTorch : !chosen[key.slice(0, -2)];
            b.nextElementSibling.textContent = key === 'torchFt' ? `${chosen[key]} ft` : chosen[key];
          });
          $('#amTorchHelp').textContent = [
            anyTorch && !lightColor(chosen.light, chosen.lightAt, false) && 'Torches show once the map light is dimmed: pick one above.',
            n && `${n} placed. Click one to put it out or light it, drag to move it, right-click to take it away. Under fog it stays out until you reveal its square.`,
          ].filter(Boolean).join(' ') || 'Walls stop torchlight.';
          $('#amSave').disabled = $('#amUndo').disabled = sameAtmosphere(chosen, layer.saved());
        };
        mark();
        box.querySelectorAll('[data-key]').forEach(b => { b.onclick = () => change({ [b.dataset.key]: b.dataset.id || null }); });
        box.querySelectorAll('[data-bar]').forEach(b => { b.oninput = () => change({ [b.dataset.bar]: Number(b.value) }); });
        $('#amCarried').onclick = () => change({ torches: !chosen.torches });
        $('#amPlace').onclick = e => { e.target.blur(); torches.place(); };
        $('#amUndo').onclick = undo;
        $('#amSave').onclick = () => save().catch(e => toast(e.message));
      };
      undo = () => { torches.letGo(); layer.preview(null); draw(); };
      draw();
      layer.listen(() => { mark = () => {}; torches.letGo(); layer.preview(null); draw(); }, torches.draw); // another tab: its own atmosphere, and nothing unsaved goes with it
    }, { side: 'right', name: 'atmosphere', work, onClose: () => {
      mark = () => {};
      torches.dispose();
      layer.listen(() => {}, () => {});
      layer.preview(null);
    } });
  }

  return { toggle: () => rail.togglePopover('atmosphere', open) };
}
