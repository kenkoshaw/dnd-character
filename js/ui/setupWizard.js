import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { openRoomCropper } from './rectCropper.js';
import { createRoom } from '../roomOps.js';
import { openCalibration } from '../tools/calibrate.js';

// First-run guided setup — the campaign creator is assumed to be the DM.
// Upload map → calibration flow (step 2) → paint fog → share link.
export function runSetup(rail) {
  stepUpload();

  function stepUpload() {
    rail.showPopover(p => {
      p.innerHTML = `<h3>Set up your campaign — step 1 of 3</h3>
        <p class="help">Upload the battle map your party will play on.
        PNG or JPG, up to 8&nbsp;MB. You'll crop it to your first room; add more
        rooms later with <b>＋</b> on the tab bar.</p>
        <label for="suFile">Map image</label>
        <input id="suFile" type="file" accept="image/*">`;
      // Refresh mid-setup: the earlier upload survives. Its room loads a
      // moment after this popover opens, so the button waits for the rooms.
      let uploading = false;
      const offerContinue = () => {
        if (!p.isConnected || uploading || !ctx.viewMapId || p.querySelector('#suContinue')) return;
        const btn = document.createElement('button');
        btn.id = 'suContinue';
        btn.textContent = 'Continue with the already-uploaded map';
        btn.onclick = async () => {
          const m = await store.readOnce(`campaigns/${ctx.cid}/maps/${ctx.viewMapId}`);
          if (m) openCalibration(rail, ctx.viewMapId, m, stepFog);
        };
        p.appendChild(btn);
      };
      // Registered after the campaign's own rooms subscription, so the view is chosen first.
      ctx.unsubs.push(store.sub(`campaigns/${ctx.cid}/rooms`, offerContinue));
      p.querySelector('#suFile').onchange = async e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        uploading = true; // the new room is not an "already-uploaded" one
        try {
          let mapId = null;
          await openRoomCropper(file, {
            onCreate: async (canvas, name) => { mapId = await createRoom(ctx.cid, canvas, name, { unlocked: true }); },
          });
          if (!mapId) return; // crop closed without creating a room
          ctx.setView(mapId);
          const m = await store.readOnce(`campaigns/${ctx.cid}/maps/${mapId}`);
          openCalibration(rail, mapId, m, stepFog); // step 2 of 3 is calibration
        } catch (err) { toast(err.message); } finally { uploading = false; }
      };
    });
  }

  function stepFog() {
    // Activate the fog tool first (its popover opens via the tool listener),
    // then replace that popover with the wizard's instructions — tool stays on.
    rail.setTool('fog', rail.rail.querySelector('button[data-tool="fog"]'));
    rail.showPopover(p => {
      p.innerHTML = `<h3>Fog of war — step 3 of 3</h3>
        <p class="help">The map starts fully visible. Paint fog over anything the
        party shouldn't see yet: <b>press or drag</b> to hide squares; hold
        <b>Ctrl</b> (or ⌘) to reveal them again. You can change fog any time
        during play with the ☁ tool.</p>
        <button class="primary" id="suDone">Finish setup</button>`;
      p.querySelector('#suDone').onclick = async () => {
        await store.write(`campaigns/${ctx.cid}/meta/setupDone`, true);
        share();
      };
    });
  }

  function share() {
    rail.showPopover(p => {
      p.innerHTML = `<h3>Invite your players</h3>
        <p class="help">Players sign in, open this link (or paste it into <b>Join a
        campaign</b> in their lobby) and bring one of their characters. It's the
        same link every session — everything is saved automatically.</p>
        <input id="suLink" readonly>
        <button class="primary" id="suCopy">Copy link</button>
        <button id="suClose">Start playing</button>`;
      p.querySelector('#suLink').value = location.href;
      p.querySelector('#suCopy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          p.querySelector('#suCopy').textContent = 'Copied ✓';
        } catch {
          p.querySelector('#suLink').select(); // clipboard blocked: leave it selected
        }
      };
      p.querySelector('#suClose').onclick = () => rail.closePopover();
    });
  }
}
