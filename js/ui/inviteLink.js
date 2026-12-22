// This campaign's invite link with a Copy button (setup wizard, DM settings).
// Appends them to parent and returns their wrapper.
export function addInviteLink(parent) {
  const box = document.createElement('div');
  box.innerHTML = '<input readonly aria-label="Invite link"><button class="primary">Copy link</button>';
  const [input, copy] = box.children;
  input.value = location.href;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      copy.textContent = 'Copied ✓';
    } catch {
      input.select(); // clipboard blocked: leave it selected
    }
  };
  parent.appendChild(box);
  return box;
}
