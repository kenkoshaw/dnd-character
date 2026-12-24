import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { charDataPath } from '../paths.js';
import { cropCircle } from './cropper.js';
import { esc } from './esc.js';
import { askConfirm } from './ask.js';
import { ddbEnabled, syncCharacter, setOverride, setAttackHidden, unlink } from '../ddbSync.js';
import { effective, ago, attackText, tokenImage } from '../ddb.js';
import { attackEffectsHtml, bindAttackEffects } from './attackEffects.js';

const OVERRIDES = [['walk', 'Walk (ft)'], ['jumpLong', 'Long jump (ft)'], ['jumpHigh', 'High jump (ft)'], ['hpMax', 'Max HP']];

// The ring colour and picture chosen but not saved yet: {charId, changes}.
// Only this screen shows them.
let unsaved = null;

export function showCharacterPanel(rail, charId) {
  const ch = ctx.characters?.[charId];
  if (!ch) return;
  const linked = ddbEnabled() && Boolean(ch.ddb?.id); // proxy off → plain walk box again
  // Kept when the panel redraws itself (a resync, say), dropped when it closes.
  const kept = unsaved?.charId === charId ? unsaved.changes : null;
  const setUnsaved = changes => {
    unsaved = changes && { charId, changes };
    ctx.layers?.tokens?.preview('char', charId, changes);
  };
  const shown = () => ({ ...ch, ...unsaved?.changes });
  rail.showPopover(p => {
    setUnsaved(kept); // closing the panel this one replaces dropped it
    p.innerHTML = `<h3>Your character</h3>
      <label>Name</label><input id="cpName" value="${esc(ch.name)}">
      ${linked ? '' : `<label>Walk speed (ft)</label><input id="cpSpeed" type="number" step="5" min="0" value="${esc(ch.speed)}">`}
      <label for="cpImg">Picture</label>
      <div class="pic-row"><img id="cpPic" alt=""><input id="cpImg" type="file" accept="image/*"></div>
      <div class="help" id="cpDdbHelp">Using your D&D Beyond picture. Choose a file to use your own instead.</div>
      <button id="cpDdbPic">Use D&D Beyond picture</button>
      ${linked ? `<label for="cpRing">Ring colour</label><input id="cpRing" type="color" value="${esc(kept?.ringColor || ch.ringColor || '#52c46a')}">` : ''}
      <div class="help">Your token changes as you choose. The others see it once you press Save.</div>
      <button class="primary" id="cpSave">Save</button>
      ${attackEffectsHtml(ch)}
      ${ddbEnabled() ? ddbSection(ch) : ''}`;
    // A D&D Beyond portrait is used until the player uploads their own picture.
    const drawPicture = () => {
      const now = shown(), portrait = Boolean(now.ddb?.avatar), own = now.imageChoice === 'own';
      p.querySelector('#cpPic').src = tokenImage(now);
      p.querySelector('#cpDdbHelp').hidden = !portrait || own;
      p.querySelector('#cpDdbPic').hidden = !portrait || !own;
    };
    const change = changes => { setUnsaved({ ...unsaved?.changes, ...changes }); drawPicture(); };
    p.querySelector('#cpRing')?.addEventListener('input', e => change({ ringColor: e.target.value }));
    p.querySelector('#cpImg').onchange = async e => {
      const file = e.target.files[0];
      e.target.value = ''; // so that the same file can be chosen again
      if (!file) return;
      try {
        const imageB64 = await cropCircle(file);
        // 'own' beats the D&D Beyond portrait, also after resyncs
        if (imageB64 && p.isConnected) change({ imageB64, imageChoice: 'own' });
      } catch (err) { toast(err.message); }
    };
    p.querySelector('#cpDdbPic').onclick = () => {
      const { imageB64, ...rest } = unsaved?.changes ?? {}; // a picture not saved yet is dropped
      setUnsaved({ ...rest, imageChoice: null });
      drawPicture();
    };
    p.querySelector('#cpSave').onclick = async () => {
      const updates = { name: p.querySelector('#cpName').value.trim() || ch.name };
      // Once linked, walk speed comes from D&D Beyond (or the override box below).
      if (!linked) updates.speed = Math.max(0, Number(p.querySelector('#cpSpeed').value) || ch.speed);
      try {
        await store.patch(charDataPath(ctx.cid, charId), { ...updates, ...unsaved?.changes });
        rail.closePopover();
      } catch (e) { toast(e.message); }
    };
    drawPicture();
    bindAttackEffects(p, charId, () => showCharacterPanel(rail, charId));
    if (ddbEnabled()) bindDdb(rail, p, charId, ch);
  }, { side: 'right', name: 'character', onClose: () => setUnsaved(null) });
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
