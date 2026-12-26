// Optional, explicit registration through the *selected* host's own CLI.
// No shell, PATH lookup, edits to config, implicit trust, or credential prompts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, lstatSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { connectionBytes } from './project-install.mjs';

const stat = file => lstatSync(file, { throwIfNoEntry: false });
const collision = 'A different or disabled Sprintflare connection exists. Preserve it; do not add a second one.';
const inaccessible = 'Cannot verify this native client. Preserve the catalog and check this client before resuming.';
const source = 'sprintflare-private';

export function checkHost(client, host) {
  assert(['darwin', 'linux'].includes(process.platform) && isAbsolute(host) && basename(host) === client,
    'Native registration requires the trusted absolute path to the matching local CLI on Mac or Linux.');
  const file = statSync(host);
  assert(file.isFile() && !(file.mode & 0o022) && [0, process.getuid()].includes(file.uid), inaccessible);
  accessSync(host, constants.X_OK);
}

function inspectPaths(client, config, cache, user) {
  // Never ask a manager to follow linked settings or overwrite a global Skill.
  const claude = client === 'claude';
  const dir = path => {
    const item = stat(path);
    assert(!item || (item.isDirectory() && realpathSync(path) === path &&
      item.uid === process.getuid() && !(item.mode & 0o022)), inaccessible);
  };
  dir(config);
  for (const path of ['plugins', 'plugins/cache', 'plugins/marketplaces', 'plugins/cache/' + source,
    'plugins/cache/' + source + '/sprintflare']) dir(join(config, path));
  dir(cache);
  for (const name of claude ? ['settings.json', 'plugins/known_marketplaces.json', 'plugins/installed_plugins.json']
    : ['config.toml']) {
    const item = stat(join(config, name));
    assert(!item || (item.isFile() && item.nlink === 1 && item.uid === process.getuid() &&
      !(item.mode & 0o022)), inaccessible);
  }
  for (const parent of claude ? [config] : [config, join(user, '.agents')])
    assert(!stat(join(parent, 'skills', 'sprintflare')), collision);
}

export function registerPlugin(kit, plan, version, host) {
  const { client, folder, catalog, id } = kit;
  checkHost(client, host);
  const claude = client === 'claude';
  const user = realpathSync(homedir());
  const variable = claude ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME';
  const config = process.env[variable] || join(user, '.' + client);
  assert(isAbsolute(config), inaccessible);
  const cache = join(config, 'plugins', 'cache', source, 'sprintflare', version);
  const plugin = join(catalog, 'plugins', 'sprintflare');
  const expected = JSON.parse(connectionBytes(join(plugin, 'servers.json'))).mcpServers.sprintflare;
  // In particular, do not inherit login tokens or package-local .bin entries.
  const env = {
    HOME: user, [variable]: config, PATH: [dirname(process.execPath), dirname(host), '/usr/bin', '/bin'].join(':'),
    DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    NO_COLOR: '1', NODE_NO_WARNINGS: '1', ...(process.env.TMPDIR && { TMPDIR: process.env.TMPDIR }),
  };
  const call = args => spawnSync(host, args, {
    env, cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 8_000_000,
  });
  function json(result) {
    assert(result.status === 0, inaccessible);
    try { return JSON.parse(result.stdout); } catch { throw Error(inaccessible); }
  }
  let verifiedCacheFiles;
  function inspect() {
    plan.recheck();
    inspectPaths(client, config, cache, user);
    const catalogs = json(call(['plugin', 'marketplace', 'list', '--json']));
    const all = json(call(['plugin', 'list', '--json']));
    const markets = claude ? catalogs : catalogs.marketplaces;
    const entries = claude ? all : all.installed;
    assert(Array.isArray(markets) && Array.isArray(entries), inaccessible);
    const hits = markets.filter(m => m.name === source);
    const found = entries.filter(p => (claude ? p.id : p.pluginId)?.startsWith('sprintflare@'));
    const [m] = hits, [p] = found;
    assert(hits.length <= 1 && found.length <= 1, collision);
    if (m) assert(claude ? m.source === 'directory' && m.path === catalog :
      m.root === catalog && m.marketplaceSource?.sourceType === 'local' && m.marketplaceSource.source === catalog,
    collision);
    const standalone = call(['mcp', 'get', 'sprintflare', ...(claude ? [] : ['--json'])]);
    if (claude || !p)
      assert(standalone.status === 1 && /No MCP server named ['"]sprintflare['"]/i.test(standalone.stderr), collision);
    if (!p) {
      if (stat(cache)) {
        assert(claude, collision);
        plan.verifyCache(cache, true);
      }
      return m ? 'catalog' : 'absent';
    }
    assert(m && p.version === version && p.enabled === true && (claude ?
      p.id === id && p.scope === 'local' && p.installPath === cache &&
      p.readFromFolder === plugin && p.projectPath === folder :
      p.pluginId === id && p.source?.source === 'local' && p.source.path === plugin), collision);
    const server = claude ? null : json(standalone);
    if (!claude) assert(server.name === 'sprintflare' && server.enabled && server.transport?.type === 'stdio', collision);
    const actual = claude ? p.mcpServers?.sprintflare : server.transport;
    assert(actual && actual.command === expected.command && !actual.cwd && !Object.keys(actual.env || {}).length &&
      !actual.env_vars?.length && JSON.stringify(actual.args) === JSON.stringify(expected.args), collision);
    verifiedCacheFiles = plan.verifyCache(cache);
    return 'installed';
  }
  const before = inspect();
  let status = before;
  // A previous interrupted add may have created just the catalog. Never
  // replace a different source, enable a disabled plugin or retry blindly.
  for (const [index, [name, ...args]] of kit.register.entries()) {
    if (status === 'installed' || (!index && status === 'catalog')) continue;
    assert(name === client, inaccessible);
    plan.recheck();
    assert(call(args).status === 0,
      'Registration interrupted. Check the client for partial changes. Keep the original setup; do not reset it.');
    status = inspect();
    assert(status === (index ? 'installed' : 'catalog'), inaccessible);
  }
  assert(status === 'installed', inaccessible);
  return { registrationVerified: true, registrationPerformed: before !== 'installed',
    previousRegistration: before, verifiedCacheFiles, trustGranted: false };
}
