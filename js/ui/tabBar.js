import { ctx, toast, fallbackRoom } from '../campaign.js';
import { visibleRoomIds, roomOf, reorderIds } from '../rooms.js';
import { createRoom, setRoomUnlocked, renameRoom, reorderRooms, deleteRoom } from '../roomOps.js';
import { openRoomCropper } from './rectCropper.js';
import { calibrateRoom } from '../tools/calibrate.js';
import { cameInDark } from '../portals.js';
import { esc } from './esc.js';
import { askConfirm, askText } from './ask.js';

// Tabs along the top, one per room this role can see. Players: unlocked
// rooms only, with a dot on their character's room. DM: every room (🔒 =
// hidden from players), right-click menu, drag to reorder, ＋ to add.
export function createTabBar(rail) {
  document.querySelector('#tabs')?.remove();
  const bar = document.createElement('div');
  bar.id = 'tabs';
  document.querySelector('#app').appendChild(bar); // cleared with the page on leaving
  const isDm = rail.isDm;
  const fileIn = document.createElement('input');
  fileIn.type = 'file';
  fileIn.accept = 'image/*';
  fileIn.onchange = () => {
    const file = fileIn.files[0];
    fileIn.value = '';
    if (file) addRooms(file);
  };
  let dragId = null;
  let shown = null; // what the bar last drew; redraw only on change

  // Called on every character update (many per second while tokens move):
  // rebuilding the tabs each time would cancel a DM's tab drag mid-reorder.
  function render() {
    if (rail !== ctx.rail) return; // a newer role owns the tabs
    const visible = ctx.inDark === 'screen' ? [] : visibleRoomIds(ctx.rooms, isDm); // nothing says where my character is
    const me = ctx.role?.kind === 'char' ? ctx.characters[ctx.role.charId] : null;
    const myRoom = me && !ctx.inDark ? roomOf(me, fallbackRoom()) : null;
    // DM: who came out of a portal into each room and can't see yet.
    const inDark = isDm ? Object.values(ctx.characters).filter(ch => !ch.hidden && cameInDark(ch, ch.room)).map(ch => [ch.room, ch.name]) : [];
    const state = JSON.stringify([ctx.rooms, ctx.viewMapId, myRoom, ctx.inDark, inDark]);
    if (state === shown) return;
    shown = state;
    bar.innerHTML = '';
    for (const r of ctx.rooms) {
      if (!visible.includes(r.id)) continue;
      const tab = document.createElement('button');
      tab.className = `tab${r.id === ctx.viewMapId ? ' active' : ''}${r.unlocked ? '' : ' locked'}`;
      tab.innerHTML = `${r.unlocked ? '' : '🔒 '}${esc(r.name)}`
        + (r.id === myRoom ? '<span class="tab-dot" title="Your character is here">●</span>' : '');
      const waiting = inDark.filter(([room]) => room === r.id).map(([, name]) => name);
      if (waiting.length) tab.insertAdjacentHTML('beforeend',
        `<span class="tab-dark" title="${esc(waiting.join(', '))} came here through a portal and can't see yet. ${r.unlocked ? 'Reveal' : 'Unlock the room and reveal'} the square to show it.">${waiting.length} in the dark</span>`);
      tab.onclick = () => { if (r.id !== ctx.viewMapId) rail.leaveRoom(() => ctx.setView(r.id)); };
      if (isDm) {
        tab.title = 'Right-click for options; drag to reorder';
        tab.oncontextmenu = e => { e.preventDefault(); menu(e, r); };
        tab.draggable = true;
        tab.ondragstart = () => { dragId = r.id; };
        tab.ondragover = e => e.preventDefault();
        tab.ondrop = e => {
          e.preventDefault();
          if (dragId && dragId !== r.id)
            reorderRooms(ctx.cid, reorderIds(ctx.rooms.map(x => x.id), dragId, r.id)).catch(err => toast(err.message));
          dragId = null;
        };
      }
      bar.appendChild(tab);
    }
    if (isDm) {
      const add = document.createElement('button');
      add.className = 'tab add';
      add.textContent = '＋';
      add.title = 'Add a room from a picture';
      add.onclick = () => rail.leave(() => fileIn.click());
      bar.appendChild(add);
    } else if (!visible.length && !ctx.inDark) {
      bar.innerHTML = '<span class="tabs-empty">Waiting for the DM to open a room</span>';
    }
  }

  async function addRooms(file) {
    const made = [];
    try {
      await openRoomCropper(file, {
        allowMany: true,
        onCreate: async (canvas, name) => { made.push(await createRoom(ctx.cid, canvas, name, { unlocked: false })); },
      });
    } catch (err) { toast(err.message); }
    if (!made.length) return;
    await calibrateRoom(rail, made[made.length - 1]);
    toast(made.length > 1
      ? `${made.length} rooms added, all locked. Set each one's grid: right-click its tab → Calibrate grid.`
      : 'Room added, locked. Unlock it from its tab when the party gets there.');
  }

  function menu(e, r) {
    document.querySelector('.ctx-menu')?.remove();
    const div = document.createElement('div');
    div.className = 'ctx-menu';
    div.style.left = `${e.clientX}px`; div.style.top = `${e.clientY}px`;
    div.innerHTML = `<div data-a="lock">${r.unlocked ? 'Lock (hide from players)' : 'Unlock (show to players)'}</div>
      <div data-a="rename">Rename</div>
      <div data-a="grid">Calibrate grid</div>
      <div data-a="start">Start tile</div>
      <div data-a="delete">Delete room</div>`;
    document.body.appendChild(div);
    setTimeout(() => addEventListener('click', () => div.remove(), { once: true }));
    div.onclick = async ev => {
      const a = ev.target.dataset.a;
      div.remove();
      try {
        if (a === 'lock') await setRoomUnlocked(ctx.cid, r.id, !r.unlocked);
        if (a === 'rename') {
          const name = await askText('Room name', { value: r.name, ok: 'Rename' });
          if (name) await renameRoom(ctx.cid, r.id, name);
        }
        if (a === 'grid') rail.leave(() => calibrateRoom(rail, r.id).catch(err => toast(err.message)));
        if (a === 'start') rail.leave(() => {
          if (ctx.viewMapId !== r.id) ctx.setView(r.id);
          if (rail.getTool() !== 'start') rail.setTool('start');
        });
        if (a === 'delete') {
          const sure = await askConfirm(`Are you sure you want to delete "${r.name}" with its fog, walls and NPCs?`, { ok: 'Delete room', danger: true });
          if (sure) toast(await deleteRoom(ctx.cid, r.id));
        }
      } catch (err) { toast(err.message); }
    };
  }

  return { render };
}
