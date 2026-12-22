// Run with npm, in a separate private tmpdir and cache, after warming it with npm ci.
// This is a distribution gate, not permission to modify real agent settings.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { clientTargets } from '../src/interfaces/config.mjs';
import { hash } from '../src/common/safety.mjs';

const npm = process.env.npm_execpath;
const tgz = realpathSync(process.argv[2]);
assert(npm && basename(npm) === 'npm-cli.js');
assert.equal(hash(readFileSync(tgz)), process.argv[3], 'Installer digest mismatch.');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'New computer ')));
const env = { PATH: process.env.PATH, HOME: tmp, NODE_NO_WARNINGS: '1',
  npm_config_cache: process.env.npm_config_cache, npm_config_offline: 'true',
  ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, USERPROFILE: tmp } : {}) };
const options = { cwd: tmp, encoding: 'utf8', env, timeout: 180000 };
const runner = [npm, 'exec', '--ignore-scripts', '--yes', '--offline', '--package=' + tgz, '--',
  'sprintflare', 'install'];
const dest = join(tmp, 'New private installation');
const run = args => JSON.parse(execFileSync(process.execPath, args, options));
try {
  const bad = spawnSync(process.execPath, [...runner, 'typo', dest], options);
  assert(bad.status === 1 && bad.stderr.includes('Unknown client') && !existsSync(dest));
  const stage = ['darwin', 'linux'].includes(process.platform);
  const flags = stage ? ['--chrome-kit'] : [];
  const plan = run([...runner.slice(0, -1), 'plan', dest, ...flags]);
  assert(!plan.installationCreated && !existsSync(dest));
  assert.deepEqual(plan.targets, Object.keys(clientTargets));
  const report = run([...runner, dest, ...flags]);
  assert(report.verification.clients.every(c => c.sampleRead && c.skillFiles === 6));
  assert.equal(report.verification.workspaceTag.length, 12);
  assert.equal(report.checkCommand[0], process.execPath);
  assert.equal(report.verifiedConnections, Object.keys(clientTargets).length);
  assert.equal(report.hostRuntimeVerified, false);
  assert.equal(report.hostSettingsChanged, false);
  if (['darwin', 'linux'].includes(process.platform)) {
    const staged = report.optionalChromeKit;
    assert(staged.staged && !staged.registered);
    const ext = join(staged.folder, 'Extension');
    const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json')));
    assert.equal(manifest.manifest_version, 3);
    for (const asset of ['popup.js', 'identity.js', 'inspect.js', 'router.js', 'router.html'])
      assert.equal(hash(readFileSync(join(ext, asset))), hash(readFileSync(join(dest, 'engine', 'src', 'browser', 'extension', asset))));
  }
  const config = join(report.open, 'codex', clientTargets.codex.config);
  const before = readFileSync(config, 'utf8');
  const again = spawnSync(process.execPath, [...runner, 'codex', dest], options);
  assert(again.status === 1 && again.stderr.includes('already exists'));
  assert.equal(readFileSync(config, 'utf8'), before);
  for (const [client, target] of Object.entries(clientTargets)) {
    const folder = join(report.open, client);
    const check = JSON.parse(readFileSync(join(folder, 'check.json'), 'utf8'));
    assert.equal(check.check.mode, 'simulation-only');
    for (const [name, digest] of Object.entries(check.manifest))
      assert.equal(hash(readFileSync(join(folder, name), 'utf8')), digest);
    const text = readFileSync(join(folder, target.config), 'utf8');
    assert(text.includes(JSON.stringify(report.engine)) && !text.includes('_npx'));
  }
  // A second project must launch using only the durable engine path.
  const reload = run([report.engine, 'setup', 'codex', join(tmp, 'restart'), '--onboard', '--home', report.workspace]);
  assert.equal(reload.checked.workspaceTag, JSON.parse(readFileSync(join(report.open, 'codex', 'check.json'))).check.workspaceTag);
  assert.equal(readFileSync(join(reload.folder, reload.configuration), 'utf8'), before);
  writeFileSync(config, before + 'unexpected = true\n');
  const drift = spawnSync(process.execPath, report.checkCommand.slice(1), options);
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /configuration changed/);
  writeFileSync(config, before);
  console.log(JSON.stringify({ dryRun: true, driftRejected: true, stagedChrome: stage, connections: report.verifiedConnections, restart: true, offline: true,
    overwriteRejected: true, typoRejected: true, tools: reload.checked.tools,
    hostSettingsChanged: false, hostRuntimeVerified: false }));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
