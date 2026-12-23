// Explicit personal registration only. Use the official CLI for TOML; never
// replace user settings, change trust, pass secrets or execute a kit command.
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { lstatSync, readdirSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import { assert, hash, readSmall, root } from '../common/safety.mjs';
import { checkInstall, skillFiles } from './setup.mjs';

function info(path) {
  return lstatSync(path, { throwIfNoEntry: false });
}
function checkSkill(folder) {
  const existing = info(folder);
  if (!existing) return false;
  assert(existing.isDirectory() && realpathSync(folder) === folder, 'Refusing a linked Skill.');
  const files = readdirSync(folder, { recursive: true, withFileTypes: true });
  assert(files.every(f => f.isFile() || f.isDirectory()) &&
    files.filter(f => f.isFile()).length === skillFiles.length &&
    skillFiles.every(rel => hash(readSmall(join(folder, rel))) === hash(readSmall(join(root, 'skills', 'sprintflare', rel)))),
    'An existing Skill differs. Do not replace it automatically.');
  return true;
}

export async function connectCodex(kit, home, host, confirm, inChat = false, handoff) {
  assert(confirm === true && kit && home && host && isAbsolute(host) && /^codex(?:\.exe)?$/i.test(basename(host)),
    'Requires explicit permission, a Codex first-use kit, --home DIR, --host ABSOLUTE_TRUSTED_CODEX and --confirm.');
  const verified = await checkInstall('codex', kit, home, inChat, handoff);
  const data = realpathSync(home);
  const { openStore } = await import('../common/store.mjs');
  const db = openStore(data, { readOnly: true });
  const args = [join(root, 'bin', 'sprintflare.mjs'), 'mcp', '--home', data, '--workspace-id', db.workspaceId, '--onboard'];
  db.close();
  if (inChat) args.push('--in-chat');
  if (handoff) args.push('--handoff', resolve(handoff));
  assert(verified.workspaceTag === args[5].slice(0, 12), 'Workspace changed during registration.');
  const user = realpathSync(homedir());
  const config = resolve(process.env.CODEX_HOME || join(user, '.codex'));
  assert(!info(config) || (info(config).isDirectory() && realpathSync(config) === config),
    'Use an unlinked Codex configuration folder.');
  const toml = join(config, 'config.toml');
  assert(!info(toml) || (info(toml).isFile() && info(toml).nlink === 1), 'Unsafe Codex settings path.');
  const parent = join(user, '.agents', 'skills');
  for (const part of [join(user, '.agents'), parent])
    assert(!info(part) || info(part).isDirectory(), 'Refusing a linked Skill parent.');
  const skill = join(parent, 'sprintflare');
  const installed = checkSkill(skill);
  const run = (...argv) => spawnSync(host, ['mcp', ...argv], {
    cwd: user, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true,
  });
  function inspect() {
    const result = run('get', 'sprintflare', '--json');
    if (result.status === 1 && /No MCP server named ['"]sprintflare['"] found/i.test(result.stderr)) return false;
    assert(result.status === 0, 'Cannot verify Codex settings. No automatic replacement.');
    let server;
    try { server = JSON.parse(result.stdout); } catch { throw Error('Cannot verify the Codex CLI response.'); }
    const t = server.transport;
    assert(server.name === 'sprintflare' && server.enabled === true && t?.type === 'stdio' &&
      t.command === process.execPath && hash(t.args || []) === hash(args) &&
      !Object.keys(t.env || {}).length && !t.env_vars?.length && !t.cwd &&
      !server.disabled_tools?.length && !server.enabled_tools, 'Conflicting or disabled Sprintflare server. Keep existing settings.');
    return true;
  }
  const registered = inspect();
  if (!registered) {
    const r = run('add', 'sprintflare', '--', process.execPath, ...args);
    assert(r.status === 0 && inspect(), 'Registration was not confirmed. Inspect Codex before retrying.');
  }
  if (!installed) {
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    assert(realpathSync(parent) === parent, 'Unexpected Skill directory.');
    mkdirSync(skill, { mode: 0o700 });
    for (const sub of ['agents', 'references']) mkdirSync(join(skill, sub), { mode: 0o700 });
    for (const rel of skillFiles) writeFileSync(join(skill, rel), readSmall(join(root, 'skills', 'sprintflare', rel)),
      { mode: 0o600, flag: 'wx' });
  }
  assert(checkSkill(skill), 'Check the installed Skill before use.');
  return { registered: true, registrationAdded: !registered, skillAdded: !installed,
    hostRuntimeVerified: false, workspaceTag: verified.workspaceTag,
    next: 'Refresh the server list in this host if supported. Check the Skill, call career_capabilities and compare workspaceTag. Keep setup in the conversation. If connection is pending, do not register it twice.' };
}
