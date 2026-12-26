// Use the exact same payload for a private checkout and a portable npx archive.
// No checkout install, global packages or lifecycle hooks are needed.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join, basename } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { clientTargets } from '../src/interfaces/targets.mjs';
import { root } from '../src/common/safety.mjs';
import { checkReleasePath, validatePayload } from './agent-install.mjs';

const npm = process.env.npm_execpath;
assert(npm && basename(npm) === 'npm-cli.js', 'Run from npm start or npm run bundle.');
export const pack = (cwd, ...args) => JSON.parse(execFileSync(process.execPath,
  [npm, 'pack', '--ignore-scripts', '--json', ...args], { cwd, encoding: 'utf8' }))[0];
export function sourceBundle() {
  const { version, files } = pack(root, '--dry-run');
  const entries = [...files.map(f => f.path), 'package-lock.json'].map(path => {
    checkReleasePath(path);
    const f = join(root, path);
    assert.equal(realpathSync(f), join(realpathSync(root), path));
    const bytes = readFileSync(f);
    return { path, digest: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.toString('base64') };
  });
  validatePayload(entries);
  return { version, clients: Object.keys(clientTargets), files: entries };
}
