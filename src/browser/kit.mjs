import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync, chmodSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { openStore } from '../common/store.mjs';
import { isOnboarding } from '../profile/onboarding.mjs';
import { assert, hash, root } from '../common/safety.mjs';

const quoted = x => "'" + x.replaceAll("'", "'\\''") + "'";
const name = 'org.sprintflare.browser';

export function createChromeKit(home, destination) {
  assert(['darwin', 'linux'].includes(process.platform), 'Chrome kits are available for macOS and Linux.');
  assert(home && destination && isAbsolute(destination) && !/[\r\n]/.test(destination + home),
    'Specify --home and an absolute new kit folder.');
  const db = openStore(home, { readOnly: true });
  let workspace, dir, initialized;
  try {
    assert(!db.get('demo') && (db.get('profile') || isOnboarding(db)), 'Personal workspace required.');
    workspace = db.workspaceId;
    dir = db.home;
    initialized = !!db.get('profile');
  } finally { db.close(); }
  const dest = resolve(destination);
  const parent = realpathSync(dirname(dest));
  const folder = join(parent, basename(dest));
  for (const base of [realpathSync(root), dir])
    assert(folder !== base && !folder.startsWith(base + sep), 'Use a separate private directory.');
  for (let p = parent; ; p = dirname(p)) {
    assert(!existsSync(join(p, '.git')), 'Keep browser kits outside repositories.');
    if (p === dirname(p)) break;
  }
  const ext = join(folder, 'Extension');
  const launcher = join(folder, 'sprintflare-host');
  const host = name + '.json';
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' });
  const extensionId = Array.from(hash(key).slice(0, 32), c => 'abcdefghijklmnop'[parseInt(c, 16)]).join('');
  const origin = 'chrome-extension://' + extensionId + '/';
  mkdirSync(folder, { mode: 0o700 });
  mkdirSync(ext, { mode: 0o700 });
  const put = (file, content, mode = 0o600) => writeFileSync(file, content, { flag: 'wx', mode });
  const json = (file, content) => put(file, JSON.stringify(content, null, 2) + '\n');
  for (const src of ['inspect.js', 'identity.js', 'router.html', 'router.js', 'popup.html', 'popup.css', 'popup.js']) {
    copyFileSync(join(import.meta.dirname, 'extension', src), join(ext, src));
    chmodSync(join(ext, src), 0o600);
  }
  json(join(ext, 'manifest.json'), {
    manifest_version: 3, name: 'Sprintflare Review', version: '0.1.0', minimum_chrome_version: '106',
    key: key.toString('base64'), permissions: ['activeTab', 'scripting', 'nativeMessaging', 'identity', 'identity.email', 'storage'],
    action: { default_title: 'Review this posting', default_popup: 'popup.html' },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'; connect-src 'none'" },
  });
  put(launcher, '#!/bin/sh\nexec ' + [process.execPath, '--no-warnings', join(import.meta.dirname, 'native.mjs'),
    dir, workspace, extensionId].map(quoted).join(' ') + ' "$@"\n', 0o700);
  json(join(folder, host), { name, type: 'stdio', description: 'Sprintflare local review', path: launcher,
    allowed_origins: [origin] });
  const location = process.platform === 'darwin' ? '~/Library/Application Support/Google/Chrome/NativeMessagingHosts/' :
    '~/.config/google-chrome/NativeMessagingHosts/';
  put(join(folder, 'CONNECT.md'), [
    '# Sprintflare Review · Google Chrome', '',
    'Not registered. Optional local developer preview; only proceed if you trust this code, Node runtime and workspace.',
    'Keep this folder private and in place. Use one kit per Chrome user. Do not share the launcher or install a replacement extension.',
    '1. Inspect the launcher, host JSON and Extension source. Confirm the engine and workspace paths.',
    '2. In chrome://extensions, only if allowed, enable Developer mode and Load unpacked → Extension. Verify ID: ' + extensionId + '.',
    '3. Copy only ' + host + ' into ' + location + ' for this user. Create a private directory if needed. Never overwrite an existing host.',
    '4. This optional kit can compare the signed-in Chrome address to the approved candidate. Chrome identity is not proof of mailbox or employer access.',
    '5. To link Gmail, open the correct Gmail account and invoke Review there. Only the visible Google account header is checked; an exact match keeps just a tab number in this browser session for up to 30 minutes. Never share a code in chat.',
    '6. Activate your reviewed profile separately. Request inspect on one open posting. Open the exact reviewed HTTPS URL in Chrome, click Sprintflare Review, then Inspect fields. Counts are not proof of completion.',
    '7. Optional: choose Route requests here in each participating profile. Leave the local tab open for at most 30 minutes. Only matching tabs see queued listings. Close it to stop.',
    '8. Only direct, simple forms are eligible for more. Review the site, every field, PDF and all terms personally. A fill can disclose data. Send is a separate, one-time action, never proof of receipt.',
    'To disconnect, remove this extension, remove only your matching host JSON, then close all review popups. Reconcile pending attempts before retrying.',
    'A different profile, runtime, moved folder or upgraded extension may require a new kit. Never approve requests for unexpected sites.', '',
  ].join('\n'));
  return { folder, extensionId, initialized, registered: false, hostRuntimeVerified: false };
}
