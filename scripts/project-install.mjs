// A dedicated, user-selected chat folder only. Never merge settings, set
// trust or write a personal/global registration. Keep the checked kit intact.
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';

export function selectClient(requested, env = process.env) {
  if (requested && requested !== 'auto') return requested;
  // Session markers are hints, not grants. Installed binaries and API keys do
  // not identify the client that the candidate is actually talking to.
  const claude = env.CLAUDECODE === '1';
  const codex = Boolean(env.CODEX_THREAD_ID || env.CODEX_SESSION_ID);
  assert(claude !== codex,
    'No single active client detected. Specify claude or codex in the current agent. Nothing installed.');
  return claude ? 'claude' : 'codex';
}

const inspect = path => lstatSync(path, { throwIfNoEntry: false });
const inside = (root, path) => {
  const sub = relative(root, path);
  return !isAbsolute(sub) && sub !== '..' && !sub.startsWith('..' + sep);
};
const owned = info => process.platform === 'win32' ||
  (info.uid === process.getuid() && (info.mode & 0o022) === 0);

export function connectionBytes(file) {
  const info = inspect(file);
  assert(info?.isFile() && info.nlink === 1 && owned(info) && info.size <= 1_000_000 &&
    realpathSync(file) === file, 'Missing or unsafe connection file. Preserve the original folder.');
  return readFileSync(file);
}

export function projectDirectory(client, requested, out) {
  assert(['claude', 'codex'].includes(client), 'In-place setup is only available for Claude Code and Codex.');
  assert(isAbsolute(requested) && !/[\x00-\x1f\x7f]/.test(requested), 'Choose an absolute project path.');
  const folder = realpathSync(requested);
  const info = inspect(folder);
  assert(inspect(resolve(requested))?.isDirectory() && info?.isDirectory() && owned(info) &&
    !inside(out, folder) && !inside(folder, out) && folder !== realpathSync(homedir()),
    'Choose a dedicated, unlinked, personally owned folder separate from the installation.');
  for (let p = folder; ; p = dirname(p)) {
    assert(!inspect(join(p, '.git')) && !/^(?:_npx|node_modules|\.codex|\.claude|\.agents)$/i.test(basename(p)),
      'Use an empty private folder outside Git, package trees and client settings.');
    if (p === dirname(p)) break;
  }
  return { folder, info };
}

export function projectPlan(client, requested, out, files) {
  const { folder, info } = projectDirectory(client, requested, out);
  const [config, skills] = client === 'claude'
    ? ['.mcp.json', '.claude/skills/sprintflare'] : ['.codex/config.toml', '.agents/skills/sprintflare'];
  const prefix = 'skills/sprintflare/';
  const copies = files.filter(f => f.path.startsWith(prefix)).map(f => join(skills, f.path.slice(prefix.length)));
  assert(copies.includes(join(skills, 'SKILL.md')), 'The release has no matching Skill.');
  copies.push(config); // Publish the launch entry only after all Skill files are in place.
  const empty = () => readdirSync(folder).every(n => n === '.DS_Store');
  const reuse = !empty();
  if (reuse) {
    assert(inspect(join(out, 'installation.json'))?.isFile() && inspect(join(folder, config))?.isFile(),
      'Project is not empty. Do not replace its settings. Reuse the original kit or choose an empty private folder.');
    // Detect a mismatched binding even on a read-only preflight. Repeat
    // after the kit's independent runtime check, in case either copy changed.
    for (const file of copies)
      assert(connectionBytes(join(folder, file)).equals(connectionBytes(join(out, 'clients', file))),
        'Project connection differs. No settings replaced.');
  }
  return {
    folder, config, skills, reuse,
    connect(kit) {
      const source = copies.map(file => [file, connectionBytes(join(kit, file))]);
      const now = inspect(folder);
      assert(now?.dev === info.dev && now.ino === info.ino && owned(now) && realpathSync(folder) === folder,
        'Project changed during setup. No settings replaced.');
      if (!reuse) {
        assert(empty(), 'Project changed during setup. Do not replace its settings.');
        const made = new Set([folder]);
        function make(dir) {
          if (made.has(dir)) return;
          make(dirname(dir));
          mkdirSync(dir, { mode: 0o700 });
          made.add(dir);
        }
        for (const [file, data] of source) {
          const target = join(folder, file);
          make(dirname(target));
          assert(realpathSync(dirname(target)) === dirname(target), 'Unexpected linked folder.');
          writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
        }
      }
      for (const [file, data] of source)
        assert(connectionBytes(join(folder, file)).equals(data), 'Project connection differs. No settings replaced.');
      return { folder, config, skills, reused: reuse, verifiedFiles: copies.length, trustChanged: false };
    },
  };
}
