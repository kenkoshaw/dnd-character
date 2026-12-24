import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { charDataPath } from '../paths.js';
import { cropCircle } from './cropper.js';
import { esc } from './esc.js';
import { askConfirm } from './ask.js';
import { ddbEnabled, syncCharacter, setOverride, setAttackHidden, unlink } from '../ddbSync.js';
import { effective, ago, attackText } from '../ddb.js';
import { attackEffectsHtml, bindAttackEffects } from './attackEffects.js';

const OVERRIDES = [['walk', 'Walk (ft)'], ['jumpLong', 'Long jump (ft)'], ['jumpHigh', 'High jump (ft)'], ['hpMax', 'Max HP']];

// A ring colour picked but not saved yet: {charId, color}. Only this screen
// shows it.
let unsavedRing = null;

export function showCharacterPanel(rail, charId) {
  const ch = ctx.characters?.[charId];
  if (!ch) return;
  const linked = ddbEnabled() && Boolean(ch.ddb?.id); // proxy off → plain walk box again
  // A D&D Beyond portrait is used until the player uploads their own picture.
  const portrait = ch.ddb?.avatar;
  const ownPicture = ch.imageChoice === 'own';
  // Kept when the panel redraws itself (a resync, say), dropped when it closes.
  const ringColor = unsavedRing?.charId === charId ? unsavedRing.color : null;
  const previewRing = color => {
    unsavedRing = color ? { charId, color } : null;
    ctx.layers?.tokens?.previewRing(charId, color);
  };
  rail.showPopover(p => {
    p.innerHTML = `<h3>Your character</h3>
      <label>Name</label><input id="cpName" value="${esc(ch.name)}">
      ${linked ? '' : `<label>Walk speed (ft)</label><input id="cpSpeed" type="number" step="5" min="0" value="${esc(ch.speed)}">`}
      <label>Replace image</label><input id="cpImg" type="file" accept="image/*">
      ${portrait && !ownPicture ? '<div class="help">Using your D&D Beyond picture. Choose a file to use your own instead.</div>' : ''}
      ${portrait && ownPicture ? '<button id="cpDdbPic">Use D&D Beyond picture</button>' : ''}
      ${linked ? `<label>Ring colour</label><input id="cpRing" type="color" value="${esc(ringColor || ch.ringColor || '#52c46a')}">
      <div class="help">Your token shows the colour as you pick it. The others see it once you press Save.</div>` : ''}
      <button class="primary" id="cpSave">Save</button>
      ${attackEffectsHtml(ch)}
      ${ddbEnabled() ? ddbSection(ch) : ''}`;
    p.querySelector('#cpRing')?.addEventListener('input', e => previewRing(e.target.value));
    p.querySelector('#cpSave').onclick = async () => {
      const updates = { name: p.querySelector('#cpName').value.trim() || ch.name };
      // Once linked, walk speed comes from D&D Beyond (or the override box below).
      if (!linked) updates.speed = Math.max(0, Number(p.querySelector('#cpSpeed').value) || ch.speed);
      if (linked && unsavedRing) updates.ringColor = unsavedRing.color;
      try {
        const file = p.querySelector('#cpImg').files[0];
        if (file) {
          const b64 = await cropCircle(file);
          if (!b64) return; // crop cancelled — keep editing
          updates.imageB64 = b64;
          updates.imageChoice = 'own'; // beats the D&D Beyond portrait, also after resyncs
        }
        await store.patch(charDataPath(ctx.cid, charId), updates);
        rail.closePopover();
      } catch (e) { toast(e.message); }
    };
    p.querySelector('#cpDdbPic')?.addEventListener('click', async () => {
      await store.patch(charDataPath(ctx.cid, charId), { imageChoice: null });
      showCharacterPanel(rail, charId);
    });
    bindAttackEffects(p, charId, () => showCharacterPanel(rail, charId));
    if (ddbEnabled()) bindDdb(rail, p, charId, ch);
  }, { side: 'right', name: 'character', onClose: () => previewRing(null) });
  if (ringColor) previewRing(ringColor); // showPopover closed the panel this one replaces
}

function ddbSection(ch) {
  if (!ch.ddb?.id) {
    return `<h3 class="ddb-head">D&D Beyond</h3>
      <label>Character link</label><input id="ddbLink" placeholder="dndbeyond.com/characters/…">
      <button id="ddbLinkBtn">Link</button>
      <div class="help">The character must be <b>Public</b> on D&D Beyond.</div>`;
  }
  const d = ch.ddb;
  const eff = effective(d);
  const o = d.overrides || {};
  const synced = { walk: d.walk, jumpLong: d.jump?.long, jumpHigh: d.jump?.high, hpMax: d.hp?.max };
  const overrideRows = OVERRIDES.map(([field, label]) => `
      <label>${label}${o[field] != null ? ' (manual)' : ''}</label>
      <input data-override="${field}" type="number" min="0" placeholder="${esc(String(synced[field] ?? ''))}" value="${esc(String(o[field] ?? ''))}">`).join('');
  const attackRows = Object.entries(d.attacks || {})
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key, a]) => `
      <label class="ddb-attack"><input type="checkbox" data-attack="${esc(key)}" ${d.hiddenAttacks?.[key] ? '' : 'checked'}>
        ${esc(attackText(a))}</label>`)
    .join('');
  return `<h3 class="ddb-head">D&D Beyond</h3>
    <div class="help">Linked to <b>${esc(d.name || '')}</b> · synced ${esc(ago(d.syncedAt))}</div>
    <button id="ddbResync">Resync</button><button id="ddbUnlink">Unlink</button>
    <div class="help">HP ${esc(`${eff.hpCur}/${eff.hpMax}${eff.hpTemp ? ` (+${eff.hpTemp} temp)` : ''}`)}</div>
    <div class="help">Leave a box empty to use the D&D Beyond value.</div>
    ${overrideRows}
    <label>Attacks shown on the board</label>
    ${attackRows || '<div class="help">No attacks found.</div>'}`;
}

function bindDdb(rail, p, charId, ch) {
  const reopen = () => showCharacterPanel(rail, charId); // ctx is already updated by the local write
  const q = sel => p.querySelector(sel);
  const runSync = async (button, linkOrId) => {
    button.disabled = true;
    const result = await syncCharacter(ctx.cid, charId, linkOrId);
    if (!result.ok) { toast(result.error); button.disabled = false; return; }
    toast(result.warning || 'Synced ✓');
    reopen();
  };
  q('#ddbLinkBtn')?.addEventListener('click', e => runSync(e.target, q('#ddbLink').value));
  q('#ddbResync')?.addEventListener('click', e => runSync(e.target, ch.ddb.id));
  q('#ddbUnlink')?.addEventListener('click', async () => {
    if (!await askConfirm('Unlink from D&D Beyond? The health ring and synced numbers go away.', { ok: 'Unlink' })) return;
    await unlink(ctx.cid, charId);
    reopen();
  });
  p.querySelectorAll('[data-override]').forEach(input => input.addEventListener('change', async () => {
    if (await setOverride(ctx.cid, charId, ch.ddb, input.dataset.override, input.value)) reopen();
    else toast('Please enter a number, or leave the box empty.');
  }));
  p.querySelectorAll('[data-attack]').forEach(box => box.addEventListener('change',
    () => setAttackHidden(ctx.cid, charId, box.dataset.attack, !box.checked)));
}
