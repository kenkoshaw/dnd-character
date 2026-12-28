import * as store from '../store.js';
import { authMessage } from '../accounts.js';
import { esc } from './esc.js';

// Signed out: sign in, create an account, or ask for a password reset email.
// Signing in needs nothing more here: main.js routes on the auth change.
export function showAuthScreen(root) {
  const wrap = document.createElement('div');
  wrap.className = 'landing auth';
  root.appendChild(wrap);
  let mode = 'in'; // 'in' | 'up' | 'reset'
  let email = '';
  render();

  function render(info = '') {
    const button = { in: 'Sign in', up: 'Create account', reset: 'Send reset email' }[mode];
    wrap.innerHTML = `<h1>D&amp;D Campaign Map</h1>
      ${location.hash.startsWith('#/c/') ? '<p class="help">Sign in to open this campaign.</p>' : ''}
      <form id="auForm">
        ${mode === 'up' ? '<input id="auName" placeholder="Display name" autocomplete="nickname" maxlength="40" required>' : ''}
        <input id="auEmail" type="email" placeholder="Email" autocomplete="email" required value="${esc(email)}">
        ${mode === 'reset' ? '' : `<input id="auPw" type="password" placeholder="Password" required
          autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}">`}
        <button type="submit">${button}</button>
      </form>
      <p class="err" id="auErr"></p>
      ${info ? `<p class="help">${esc(info)}</p>` : ''}
      <p class="auth-links">${mode === 'in'
        ? '<a href="" data-mode="up">Create an account</a> · <a href="" data-mode="reset">Forgot password?</a>'
        : '<a href="" data-mode="in">Back to sign in</a>'}</p>
      <p class="auth-links">New here? <a href="tutorial/" target="_blank">See how it works</a></p>`;
    wrap.querySelectorAll('[data-mode]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      email = wrap.querySelector('#auEmail').value.trim();
      mode = a.dataset.mode;
      render();
    }));
    wrap.querySelector('#auForm').onsubmit = submit;
  }

  async function submit(e) {
    e.preventDefault();
    const err = wrap.querySelector('#auErr');
    const btn = wrap.querySelector('#auForm button');
    email = wrap.querySelector('#auEmail').value.trim();
    const password = wrap.querySelector('#auPw')?.value || '';
    err.textContent = '';
    btn.disabled = true;
    try {
      if (mode === 'in') await store.signIn(email, password);
      if (mode === 'up') {
        const name = wrap.querySelector('#auName').value.trim();
        if (!name) { err.textContent = 'Enter a display name.'; btn.disabled = false; return; }
        await store.signUp(name, email, password);
      }
      if (mode === 'reset') {
        // Never reveal whether the email has an account.
        await store.resetPassword(email).catch(ex => { if (ex.code !== 'auth/user-not-found') throw ex; });
        mode = 'in';
        render(`If an account exists for ${email}, a reset link is on its way. Check your email.`);
      }
    } catch (ex) {
      err.textContent = authMessage(ex.code);
      btn.disabled = false;
    }
  }
}
