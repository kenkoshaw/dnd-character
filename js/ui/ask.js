// Questions in the app's own dialog, in place of the browser's pop-ups.
import { esc } from './esc.js';

// → true when agreed to, false when cancelled
export const askConfirm = (text, { ok = 'OK', danger = false } = {}) =>
  open(`<p>${esc(text)}</p>`, { ok, danger }, () => true).then(Boolean);

// → the text typed (trimmed), or null when cancelled.
// match: only this exact text is accepted (typing a name to confirm).
export const askText = (text, { value = '', ok = 'OK', danger = false, match = null } = {}) =>
  open(`<label for="askText">${esc(text)}</label>
      ${match === null ? '' : `<p class="help">Type <b>${esc(match)}</b> to confirm.</p>`}
      <input id="askText" maxlength="80" autocomplete="off" value="${esc(value)}">`, { ok, danger }, box => {
    const typed = box.querySelector('#askText').value.trim();
    return typed && (match === null || typed === match.trim()) ? typed : null;
  });

// answer(box) → what to resolve with, or null while OK must stay disabled
function open(html, { ok, danger }, answer) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop ask';
    wrap.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true">${html}
      <div class="ask-buttons"><button class="${danger ? 'danger' : 'primary'}" data-ask="ok">${esc(ok)}</button>
      <button data-ask="cancel">Cancel</button></div></div>`;
    document.body.appendChild(wrap);
    const box = wrap.firstChild;
    const okButton = box.querySelector('[data-ask=ok]');
    const input = box.querySelector('input');
    const finish = result => {
      removeEventListener('hashchange', cancel);
      wrap.remove();
      resolve(result);
    };
    const cancel = () => finish(null);
    const update = () => { okButton.disabled = answer(box) === null; };
    const accept = () => { if (answer(box) !== null) finish(answer(box)); };
    okButton.onclick = accept;
    box.querySelector('[data-ask=cancel]').onclick = cancel;
    input?.addEventListener('input', update);
    input?.addEventListener('keydown', e => { if (e.key === 'Enter') accept(); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } });
    addEventListener('hashchange', cancel); // left the page: the question goes too
    update();
    (input || okButton).focus();
    input?.select();
  });
}
