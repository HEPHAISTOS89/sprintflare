import { mkdirSync, realpathSync, writeFileSync, statSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { assert, within, root } from '../common/safety.mjs';

// A new private directory only. Exclude browser claims, local root grants,
// tracking and decisions. This is a profile export, not a full DB backup.
export function exportProfile(state, path) {
  assert(
    state.profile && typeof path === 'string' && path.trim(),
    'Specify a new private export directory.'
  );
  const full = resolve(path),
    parent = realpathSync(dirname(full));
  const dir = join(parent, basename(full));
  assert(!within(realpathSync(root), dir), 'Keep a profile export outside the source tree.');
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch {
    throw new Error('Choose a new directory inside an existing private parent. Never overwrite an export.');
  }
  assert(
    process.platform === 'win32' || (statSync(dir).mode & 0o077) === 0,
    'A private destination is required.'
  );
  for (const [file, value] of [
    ['profile.json', state.profile],
    ['policy.json', state.policy],
  ]) {
    writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  return {
    written: ['profile.json', 'policy.json'],
    example: state.demo,
    revision: state.revision,
    warning:
      'Private files include personal and internal profile facts. This is not a backup. Re-authorize sources in a new workspace.',
  };
}
