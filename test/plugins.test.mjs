import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { install } from '../scripts/agent-install.mjs';
import { nativePlan } from '../scripts/native-plugin.mjs';
import { checkHost, registerPlugin } from '../scripts/register-plugin.mjs';
import { clientConfig, launchConfig } from '../src/interfaces/config.mjs';
import { skillFiles } from '../src/interfaces/targets.mjs';
import { pluginScope } from '../src/interfaces/plugin-scope.mjs';
import { hash, root } from '../src/common/safety.mjs';
import { beginOnboarding } from '../src/profile/onboarding.mjs';
import { temp, write } from './support.mjs';

const json = path => JSON.parse(readFileSync(path));
const { version } = json(join(root, 'package.json'));
const binding = '01'.repeat(16);
const tag = binding.slice(0, 12);
const gallery = ['01-search.png', '02-shortlist.png', '03-resume.png', '04-memory.png'];

function fixture(t, client = 'codex') {
  const dir = realpathSync(temp(t));
  const out = join(dir, 'Private installation');
  const folder = join(dir, 'My search & work');
  mkdirSync(folder, { mode: 0o700 });
  const files = ['LICENSE', ...skillFiles.map(f => 'skills/sprintflare/' + f)].map(path =>
    ({ path, bytes: readFileSync(join(root, path)).toString('base64') }));
  // Even an extra file beside an approved Skill must not be auto-loaded.
  files.push({ path: 'skills/sprintflare/extra.md', bytes: 'WA==' });
  const bundle = { version, files };
  const kit = join(out, 'clients/.mcp.json');
  write(kit, { args: ['--workspace-id', binding], command: 'DO_NOT_USE' });
  const plan = () => nativePlan(client, folder, out, bundle, 'claude');
  const args = [join(out, 'engine/bin/sprintflare.mjs'), 'mcp', '--home', join(out, 'workspace'),
    '--workspace-id', binding, '--onboard', '--in-chat', '--plugin-scope', pluginScope(folder)];
  const digest = hash(launchConfig('json', process.execPath, args, {}) + '\n');
  return { dir, folder, out, plan, digest, args, kit, bundle };
}

test('native setup requires one folder, one client and explicit opt-in for registration', t => {
  const folder = realpathSync(temp(t));
  let loaded = false;
  for (const argv of [
    ['start', 'codex', '--plugin', folder],
    ['start', 'claude', '--project', folder, '--plugin', folder, '--confirm'],
    ['start', 'codex', '--plugin', folder, '--confirm', '--dry-run'],
    ['start', 'codex', '--project', folder, '--register-with', '/bin/codex', '--confirm'],
    ['start', 'claude', '--plugin', folder, '--register-with', '/a', '--register-with', '/b', '--confirm'],
    ['install', 'codex', '--plugin', folder, '--confirm'],
  ]) assert.throws(() => install(argv, () => { loaded = true; }));
  assert(!loaded);
  assert.throws(() => checkHost('claude', 'claude'));
  assert.throws(() => checkHost('codex', process.execPath));
  assert.deepEqual(readdirSync(folder), []);
  assert.throws(() => nativePlan('cursor', folder, join(folder, 'unused'), {}, 'claude'), /Claude Code and Codex/);
});

for (const client of ['claude', 'codex']) {
  test('native catalog for ' + client + ' binds the checked server and only the shared Skill', t => {
    const { folder, plan, digest, args } = fixture(t, client);
    const p = plan();
    assert(!p.reuse && !existsSync(p.catalog));
    assert.throws(() => p.stage(tag, 'incorrect'), /differs/);
    assert(!existsSync(p.catalog));
    const result = p.stage(tag, digest);
    assert(!result.registrationPerformed && result.folderBound);
    assert.equal(result.scope, client === 'claude' ? 'local' : 'user');
    const local = client === 'claude' ? ['--scope', 'local'] : [];
    assert.deepEqual(result.register, [
      [client, 'plugin', 'marketplace', 'add', p.catalog, ...local],
      [client, 'plugin', client === 'claude' ? 'install' : 'add', result.id, ...local, '--json'],
    ]);
    const marketplace = json(join(p.catalog, client === 'claude' ?
      '.claude-plugin/marketplace.json' : '.agents/plugins/marketplace.json'));
    assert.equal(marketplace.plugins.length, 1);
    const entry = marketplace.plugins[0];
    assert.equal(result.id, entry.name + '@' + marketplace.name);
    assert.equal(client === 'claude' ? entry.source : entry.source.path, './plugins/sprintflare');
    const pkg = join(p.catalog, 'plugins/sprintflare');
    const manifest = json(join(pkg, '.' + client + '-plugin/plugin.json'));
    assert.equal(manifest.version, version);
    assert.equal(manifest.mcpServers, './servers.json');
    assert.deepEqual(readdirSync(join(pkg, 'assets')).sort(), [...gallery, 'icon.png']);
    if (client === 'codex') assert.deepEqual(manifest.interface.screenshots, gallery.map(name => './assets/' + name));
    else assert(!('screenshots' in manifest) && !manifest.interface?.screenshots);
    const readme = readFileSync(join(pkg, 'README.md'), 'utf8');
    let previous = -1;
    for (const name of gallery) {
      const path = 'assets/' + name;
      const image = readFileSync(join(pkg, path));
      assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert(image.equals(readFileSync(join(root, 'plugins', path))), path);
      const index = readme.indexOf(path);
      assert(index > previous, 'Missing or out-of-order README preview: ' + path);
      previous = index;
    }
    assert.equal(result.skill, 'sprintflare:sprintflare');
    assert.deepEqual(json(join(pkg, manifest.mcpServers)), {
      mcpServers: { sprintflare: { command: process.execPath, args } },
    });
    for (const file of skillFiles) {
      const path = join('skills/sprintflare', file);
      assert.deepEqual(readFileSync(join(pkg, path)), readFileSync(join(root, path)));
    }
    assert(existsSync(join(pkg, manifest.icon ?? manifest.interface.logo)));
    assert(!existsSync(join(pkg, 'skills/sprintflare/extra.md')));
    assert.deepEqual(readdirSync(folder), []);
    assert.equal(p.verifyCache(pkg), result.verifiedFiles - 1);
    assert(plan().stage(tag, digest).reused);
    write(join(pkg, 'hooks/hooks.json'), '{}');
    assert.throws(plan, /catalog differs/);
    assert.throws(() => p.verifyCache(pkg), /catalog differs/);
    assert(existsSync(join(pkg, 'hooks/hooks.json')));
  });

  test(client + ' preserves missing or edited gallery files instead of repairing a stale install', t => {
    const { dir, plan, digest } = fixture(t, client);
    const p = plan();
    p.stage(tag, digest);
    const pkg = join(p.catalog, 'plugins/sprintflare');
    const image = join(pkg, 'assets', gallery[0]);
    renameSync(image, join(dir, 'original.png'));
    assert.throws(plan, /catalog differs/);
    assert.throws(() => p.verifyCache(pkg), /catalog differs/);
    assert(!existsSync(image));
    write(image, 'changed');
    assert.throws(plan, /catalog differs/);
    assert.throws(() => p.verifyCache(pkg), /catalog differs/);
    assert.equal(readFileSync(image, 'utf8'), 'changed');
  });
}

test('native reinstallation only accepts a detached, byte-identical Claude cache with a valid marker', t => {
  const { dir, plan, digest } = fixture(t, 'claude');
  const p = plan();
  const kit = p.stage(tag, digest);
  const cache = join(dir, 'Copy');
  cpSync(join(p.catalog, 'plugins/sprintflare'), cache, { recursive: true });
  assert.throws(() => p.verifyCache(cache, true));
  const marker = write(join(cache, '.orphaned_at'), String(Date.now()));
  assert.equal(p.verifyCache(cache, true), kit.verifiedFiles - 1);
  assert.throws(() => p.verifyCache(cache), /catalog differs/);
  write(marker, 'wrong');
  assert.throws(() => p.verifyCache(cache, true), /catalog differs/);
  write(marker, String(Date.now()));
  write(join(cache, 'servers.json'), '{}');
  assert.throws(() => p.verifyCache(cache, true), /catalog differs/);
});

test('native setup rejects settings conflicts, changed folders, invalid bindings and missing files', t => {
  const { folder, plan, digest, kit, bundle } = fixture(t);
  const old = plan();
  renameSync(folder, folder + ' before');
  mkdirSync(folder, { mode: 0o700 });
  assert.throws(() => old.stage(tag, digest), /approved folder changed/);
  const current = plan();
  write(kit, { args: ['--workspace-id', 'f'.repeat(32)] });
  assert.throws(() => current.stage(tag, digest), /binding/);
  write(join(folder, '.mcp.json'), 'leave alone');
  assert.throws(plan, /empty private project/);
  assert.equal(readFileSync(join(folder, '.mcp.json'), 'utf8'), 'leave alone');
  assert(!existsSync(current.catalog));
  bundle.files.shift();
  assert.throws(plan, /missing the Skill or license/);
});

test('native setup refuses linked paths and a catalog bound to another folder', t => {
  const { dir, folder, plan, digest, out, bundle } = fixture(t);
  const p = plan();
  p.stage(tag, digest);
  const other = join(dir, 'Other');
  mkdirSync(other, { mode: 0o700 });
  assert.throws(() => nativePlan('codex', other, out, bundle, 'claude'), /catalog differs/);
  if (process.platform !== 'win32') {
    const file = join(p.catalog, 'plugins/sprintflare/servers.json');
    renameSync(file, file + '.original');
    symlinkSync(file + '.original', file);
    assert.throws(plan, /catalog differs|unsafe connection/);
    symlinkSync(other, join(folder, '.claude'));
    assert.throws(plan, /dedicated folder/);
  }
});

test('native registration stops at a conflicting catalog without exposing host output or running a write', t => {
  const { plan, digest, dir } = fixture(t);
  const p = plan();
  const staged = p.stage(tag, digest);
  if (process.platform === 'win32') return assert.throws(() => checkHost('codex', 'C:\\tools\\codex'));
  // A disposable CLI stub, not a developer's installed client. No real settings.
  const host = write(join(dir, 'codex'), `#!/usr/bin/env node
import('node:fs').then(fs => {
  const args = process.argv.slice(2).join(' ');
  fs.appendFileSync(process.env.HOME + '/calls', args + '\\n');
  console.log(JSON.stringify(args === 'plugin marketplace list --json' ?
    {marketplaces:[{name:'sprintflare-private',root:'DO_NOT_PRINT'}]} : {installed:[]}));
});`);
  chmodSync(host, 0o700);
  const before = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
  try {
    process.env.HOME = dir;
    process.env.CODEX_HOME = join(dir, '.codex');
    assert.throws(() => registerPlugin(staged, p, version, host), err =>
      /different or disabled/.test(err.message) && !err.message.includes('DO_NOT_PRINT'));
    assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n'),
      ['plugin marketplace list --json', 'plugin list --json']);
    assert(!existsSync(process.env.CODEX_HOME));
  } finally {
    for (const [key, value] of Object.entries(before))
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('native MCP checks the launch folder before touching a profile, including after replacement', async t => {
  const dir = realpathSync(temp(t));
  const folder = join(dir, 'Only here'), home = join(dir, 'Private');
  mkdirSync(folder, { mode: 0o700 });
  beginOnboarding(home);
  const cfg = JSON.parse(clientConfig('json', home, { bind: true, onboard: true, 'in-chat': true }));
  const launch = cfg.mcpServers.sprintflare;
  launch.args.push('--plugin-scope', pluginScope(folder));
  async function read(cwd) {
    const cli = new Client({ name: 'scope-test', version: '1.0.0' });
    try {
      await cli.connect(new StdioClientTransport({ ...launch, cwd, stderr: 'pipe' }));
      const result = await cli.callTool({ name: 'career_capabilities', arguments: {} });
      const caps = JSON.parse(result.content[0].text);
      const tools = (await cli.listTools()).tools.map(x => x.name);
      return { caps, tools };
    } finally { await cli.close(); }
  }
  const { caps, tools } = await read(folder);
  assert(caps.bound && caps.workspaceTag && !caps.initialized && !caps.allowImport);
  assert.equal(caps.mode, 'simulation-only');
  assert(tools.includes('career_onboard') && tools.includes('career_review_setup'));
  const outside = await read(dir);
  assert.deepEqual(outside.tools, ['career_capabilities']);
  assert(!outside.caps.bound && !outside.caps.workspaceTag);
  assert.equal(outside.caps.setup.state, 'outside-plugin-folder');
  assert(!JSON.stringify(outside).includes(dir));
  renameSync(folder, folder + ' old');
  mkdirSync(folder, { mode: 0o700 });
  renameSync(home, home + ' offline');
  assert.deepEqual(await read(folder), outside);
  assert(!existsSync(home));
});
