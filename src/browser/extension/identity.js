// Inject only into an explicitly selected Gmail tab. Ignore the message
// list, account switcher entries, message bodies, links and URL fragments.
export async function mailboxProof(nonce) {
  if (window.top !== window || location.origin !== 'https://mail.google.com' ||
      !/^\/mail\/u\/\d+\//.test(location.pathname)) return null;
  const controls = Array.from(document.querySelectorAll(
    '[role=banner] a[href^="https://accounts.google.com/SignOutOptions"][aria-label]'
  )).filter(a => a.getClientRects().length && getComputedStyle(a).visibility === 'visible' &&
    new URL(a.href).pathname === '/SignOutOptions');
  if (controls.length !== 1) return null;
  const addresses = controls[0].getAttribute('aria-label').match(/[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi);
  if (addresses?.length !== 1) return null;
  const bytes = new TextEncoder().encode(nonce + '\n' + addresses[0].toLowerCase());
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map(n => n.toString(16).padStart(2, '0')).join('');
}

export async function primaryProof(nonce) {
  const { email } = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
  if (!email) return null;
  const bytes = new TextEncoder().encode(nonce + '\n' + email.trim().toLowerCase());
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map(n => n.toString(16).padStart(2, '0')).join('');
}

export async function checkTab(tabId, nonce) {
  const result = await chrome.scripting.executeScript({
    target: { tabId }, world: 'ISOLATED', func: mailboxProof, args: [nonce],
  });
  return result.length === 1 && result[0].frameId === 0 ? result[0].result || null : null;
}
