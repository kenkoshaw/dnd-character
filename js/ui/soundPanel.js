// The DM's sound panel: a press plays that sound for everyone in the campaign,
// whatever room they look at.
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { sessionId } from '../session.js';
import { DM_SOUNDS, DM_SOUND_LIFETIME_MS, soundEvent } from '../dmSounds.js';

export function createSoundPanel(rail) {
  const play = id => store.pushExpiring(`campaigns/${ctx.cid}/fx`,
    soundEvent({ sid: sessionId, id, uid: ctx.uid, at: store.serverNow() }), DM_SOUND_LIFETIME_MS).catch(err => toast(err.message));

  const open = () => rail.showPopover(p => {
    p.innerHTML = `<h3>Sounds for the table</h3>
      <p class="help">Click one: everyone hears it at once, whichever room they are in.</p>
      <div class="table-sounds">${DM_SOUNDS.map(s => `<button data-sound="${s.id}">${s.icon} ${s.label}</button>`).join('')}</div>`;
    p.querySelectorAll('[data-sound]').forEach(b => { b.onclick = () => play(b.dataset.sound); });
  }, { side: 'right', name: 'sounds' });

  return { toggle: () => rail.togglePopover('sounds', open) };
}
