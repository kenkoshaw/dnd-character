// Questions in the app's own dialog, in place of the browser's pop-ups.
import { esc } from './esc.js';
import { typedPoints } from '../hp.js';

// → true when agreed to, false when cancelled
export const askConfirm = (text, { ok = 'OK', danger = false } = {}) =>
  open(`<p>${esc(text)}</p>`, { ok, danger }, () => true).then(Boolean);

// Something isn't saved yet and the person is about to leave it.
// → 'save', 'discard', or null to stay
export const askUnsaved = text =>
  open(`<p>${esc(text)}</p>`, { ok: 'Save', other: "Don't save", cancel: 'Stay' }, () => 'save')
    .then(answer => (answer === 'other' ? 'discard' : answer));

// → the text typed (trimmed), or null when cancelled.
// match: only this exact text is accepted (typing a name to confirm).
export const askText = (text, { value = '', ok = 'OK', danger = false, match = null } = {}) =>
  open(`<label for="askText">${esc(text)}</label>
      ${match === null ? '' : `<p class="help">Type <b>${esc(match)}</b> to confirm.</p>`}
      <input id="askText" maxlength="80" autocomplete="off" value="${esc(value)}">`, { ok, danger }, box => {
    const typed = box.querySelector('#askText').value.trim();
    return typed && (match === null || typed === match.trim()) ? typed : null;
  });

// The points rolled for an attack, one box for each token it hits.
//   names: what to call them; with several, a box above fills them all in
//   optional: an empty box counts as 0
// → the points in the order of `names`, or null when cancelled
export function askPoints(title, help, names, { ok, optional = false }) {
  const box = (id, label, all = '') => `<div class="points-row"><label for="${id}">${esc(label)}</label>
    <input id="${id}" ${all || 'data-points'} inputmode="numeric" maxlength="4" autocomplete="off"></div>`;
  const several = names.length > 1;
  return open(`<h2>${esc(title)}</h2><p class="help">${esc(help)}</p>
      ${several ? box('pointsAll', 'Everyone', 'data-all') : ''}
      ${names.map((name, i) => box(`points${i}`, several ? `${i + 1}. ${name}` : name)).join('')}`,
  { ok, className: 'points' }, wrap => {
    const points = [...wrap.querySelectorAll('[data-points]')].map(i => (optional && !i.value.trim() ? 0 : typedPoints(i.value)));
    return points.includes(null) ? null : points;
  }, wrap => {
    const own = new Set(); // typed for one token: "Everyone" leaves it alone
    wrap.addEventListener('input', e => {
      if (e.target.matches('[data-points]')) { if (e.target.value) own.add(e.target); else own.delete(e.target); return; }
      wrap.querySelectorAll('[data-points]').forEach(i => { if (!own.has(i)) i.value = e.target.value; });
    });
  });
}

// setUp(box): called once, before the box is shown to the person
// other: a third button, which resolves with 'other'
// answer(box) → what to resolve with, or null while OK must stay disabled
function open(html, { ok, danger, other = null, cancel: cancelLabel = 'Cancel', className = '' }, answer, setUp) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = `modal-backdrop ask ${className}`;
    wrap.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true">${html}
      <div class="ask-buttons"><button class="${danger ? 'danger' : 'primary'}" data-ask="ok">${esc(ok)}</button>
      ${other ? `<button data-ask="other">${esc(other)}</button>` : ''}
      <button data-ask="cancel">${esc(cancelLabel)}</button></div></div>`;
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
    if (other) box.querySelector('[data-ask=other]').onclick = () => finish('other');
    setUp?.(box);
    box.addEventListener('input', update);
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); accept(); } });
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } });
    addEventListener('hashchange', cancel); // left the page: the question goes too
    update();
    (input || okButton).focus();
    input?.select();
  });
}
