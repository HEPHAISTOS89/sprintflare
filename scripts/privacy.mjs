// Repository-only guard. Never print personal data, paths, or matching lines.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const reviewed = JSON.parse(readFileSync(new URL('../.github/reviewed-samples.json', import.meta.url)));
const personal = /@(?:gmail|googlemail|hotmail|outlook|live|icloud|yahoo|protonmail|proton|ttu)\./i;
const privatePath = /(?:^|\/)(?:\.env[^/]*|\.sprintflare(?:-kits)?|\.private|my-data|\.ssh|credentials\.json)(?:$|\/)|\.(?:docx?|xlsx?|pdf|csv|sqlite\d*|db)(?:-(?:wal|shm|journal))?$|\.(?:key|p12|pem|log|tgz|zip)$/i;
const git = (...args) => execFileSync('git', args, {
  cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
});
function requireSafe(condition, reason) {
  if (!condition) throw new Error('Privacy check failed: ' + reason);
}
export function checkFile(path, bytes) {
  requireSafe(!privatePath.test(path) && !personal.test(path), 'private filename');
  if (path === 'vendor/registry/boards.json.gz') bytes = gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 });
  const sample = /^(examples\/|scripts\/(?:profiles|showcase)\.mjs$|src\/simulation\/fixtures\.mjs$)/.test(path);
  const binary = bytes.includes(0);
  const text = bytes.toString('utf8');
  requireSafe(!personal.test(text), 'personal email provider');
  if (sample) {
    for (const [, domain] of text.matchAll(/[\w.+-]+@([\w.-]+\.[a-z]{2,})/gi)) {
      requireSafe(/^example\.(org|net|com)$/i.test(domain), 'non-example contact in sample');
    }
    requireSafe(!/(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)/i.test(text), 'local path in sample');
  }
  if (sample || binary || /\.(webp|png|jpe?g|gif|svg)$/i.test(path) || Object.hasOwn(reviewed, path)) {
    requireSafe(reviewed[path] === createHash('sha256').update(bytes).digest('hex'), 'sample or binary requires review');
  }
}
export function checkHistory(refs) {
  requireSafe(refs.length > 0 && refs.every(r => r === '--all' || /^[a-f0-9]{40}$/.test(r)), 'invalid revision');
  requireSafe(git('rev-parse', '--is-shallow-repository').trim() === 'false', 'full clone required');
  const metadata = git('log', '--format=%ae%n%ce%n%B', ...refs);
  requireSafe(!personal.test(metadata), 'personal address in commit metadata or message');
  const patches = git('log', '--format=', '-p', '-U0', '--no-ext-diff', '--no-textconv', ...refs);
  requireSafe(!patches.split('\n').some(line => line.startsWith('+') && personal.test(line)), 'personal email in history');
}
export function checkCheckout() {
  const tracked = new Set(git('ls-files', '-z').split('\0').filter(Boolean));
  const [pkg] = JSON.parse(execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline'], {
      cwd: root, encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'],
    }));
  requireSafe(pkg.files.length && pkg.files.every(f => tracked.has(f.path)), 'untracked item in npm package');
  for (const path of tracked) {
    const file = resolve(root, path);
    requireSafe(realpathSync(file) === resolve(realpathSync(root), path), 'linked file');
    checkFile(path, readFileSync(file));
  }
  // Keep npm pack and the installer bundle's machine-readable stdout clean.
  if (process.argv[2] !== '--pack') console.log('Privacy checks passed: %d tracked files; %d package entries.', tracked.size, pkg.files.length);
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--push') {
      const refs = readFileSync(0, 'utf8').trim().split('\n').map(line => line.split(' ')[1])
        .filter(id => id && !/^0+$/.test(id));
      if (refs.length) {
        checkHistory(refs);
        execFileSync('gitleaks', ['git', '--redact=100', '--ignore-gitleaks-allow', '--no-banner',
          '--log-opts=' + refs.join(' ') + ' --full-history', '.'], { cwd: root, stdio: 'ignore' });
      }
    } else {
      if (process.argv[2] !== '--pack') checkHistory(['--all']);
      checkCheckout();
    }
  } catch (error) {
    console.error(error.message.startsWith('Privacy check failed:') ? error.message :
      'Privacy check could not complete. Check Git, npm, Gitleaks (push only) and the checkout.');
    process.exitCode = 1;
  }
}
