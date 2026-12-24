// Run with npm, in a separate private tmpdir and cache, after warming it with npm ci.
// This is a distribution gate, not permission to modify real agent settings.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync, renameSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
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
  // Exercise the candidate's actual guided path. Use only an isolated
  // first-use profile. The base all-client installer is deliberately separate.
  const guided = [...runner.slice(0, -1), 'start', 'claude'];
  const root = join(tmp, '.sprintflare-private');
  const first = run(guided);
  assert(first.agent.interface === 'current-agent' && !first.resumed && first.verification.inChat);
  assert.equal(first.workspace, join(root, 'workspace'));
  assert.equal(first.agent.state, 'needs-profile');
  const configFile = join(first.open, clientTargets.claude.config);
  const launch = JSON.parse(readFileSync(configFile)).mcpServers.sprintflare;
  assert(launch.args.includes('--in-chat'));
  const connect = async (accept) => {
    const client = new Client({ name: 'installer-exercise', version: 'test' },
      { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler(ElicitRequestSchema, ({ params }) => {
      assert.equal(params.mode, 'form');
      if (!accept) return { action: 'cancel' };
      const options = params.requestedSchema.properties.choice.enum;
      const choice = options.find(s => ['Review here', 'Continue', 'Activate this local profile', 'Accept changes'].includes(s));
      assert(choice);
      return { action: 'accept', content: { choice } };
    });
    try {
      await client.connect(new StdioClientTransport({ ...launch, env, cwd: tmp, stderr: 'pipe' }));
      const call = async (tool, args = {}) => {
        const result = await client.callTool({ name: 'career_' + tool, arguments: args });
        assert(!result.isError);
        return JSON.parse(result.content[0].text);
      };
      const caps = await call('capabilities');
      assert.equal(caps.workspaceTag, first.verification.workspaceTag);
      if (!accept) await call('onboard', { profile: {
        name: 'Test Applicant', email: 'fixture@example.org',
        entries: [{ id: 'degree', kind: 'education', organization: 'Example College', title: 'Business' }],
      } });
      const result = await call('review_setup');
      assert.equal(result.initialized, accept);
      assert.equal(result.submitted, false);
      const after = await call('capabilities');
      assert.equal(after.initialized, accept);
      assert.equal(after.personalReview.status, accept ? 'available' : 'awaiting-profile');
      if (accept) {
        const pending = await call('suggest', { proposal: {
          kind: 'preferences', changes: { layout: 'timeline' }, source: 'other',
        } });
        const reviewed = await call('review', { kind: 'proposals', ids: [pending.id] });
        assert.equal(reviewed.status, 'accepted');
        assert.equal(reviewed.submitted, false);
        assert.equal((await call('memory')).pending.length, 0);
      }
    } finally { await client.close(); }
  };
  await connect(false);
  const db = join(first.workspace, 'campaign.sqlite');
  const original = hash(readFileSync(db));
  const next = run(guided);
  assert(next.resumed && next.agent.state === 'awaiting-review');
  assert.equal(hash(readFileSync(db)), original);
  const offline = join(root, 'offline');
  renameSync(first.workspace, offline);
  const disconnected = spawnSync(process.execPath, guided, options);
  assert(disconnected.status === 1 && !existsSync(first.workspace));
  renameSync(offline, first.workspace);
  assert.equal(hash(readFileSync(db)), original);
  await connect(true);
  const active = run(guided);
  assert(active.resumed && active.agent.state === 'active');
  assert.equal(active.verification.workspaceTag, first.verification.workspaceTag);
  const packageFile = join(root, 'engine/node_modules/zod/package.json');
  writeFileSync(packageFile, readFileSync(packageFile, 'utf8') + ' ');
  const tamper = spawnSync(process.execPath, guided, options);
  assert(tamper.status === 1 && tamper.stderr.includes('Runtime files changed'));
  console.log(JSON.stringify({ guided: true, cancellationResumed: true, syntheticActivation: true, nativeCampaignReview: true,
    unavailableStoragePreserved: true, runtimeDriftRejected: true, dryRun: true, driftRejected: true, stagedChrome: stage, connections: report.verifiedConnections, restart: true, offline: true,
    overwriteRejected: true, typoRejected: true, tools: reload.checked.tools,
    hostSettingsChanged: false, hostRuntimeVerified: false }));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
