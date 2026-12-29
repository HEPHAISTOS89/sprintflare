// Run with npm, in a separate private tmpdir and cache, after warming it with npm ci.
// This is a distribution gate, not permission to modify real agent settings.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, renameSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { skillFiles } from '../src/interfaces/targets.mjs';
import { pluginPreviews } from './native-plugin.mjs';
import { readdirSync } from 'node:fs';
import { clientTargets } from '../src/interfaces/config.mjs';
import { sample } from '../src/simulation/fixtures.mjs';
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
  assert(report.verification.clients.every(c => c.sampleRead && c.skillFiles === skillFiles.length));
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
  const project = join(tmp, 'Claude test project');
  mkdirSync(project, { mode: 0o700 });
  env.CLAUDECODE = '1';
  const start = [...runner.slice(0, -1), 'start', '--project', project];
  const guided = [...start, '--confirm'];
  const root = join(tmp, '.sprintflare-private');
  const dry = run([...start, '--dry-run']);
  assert(dry.client === 'claude' && !dry.existing && !existsSync(root) && !dry.hostSettingsChanged);
  assert(!existsSync(join(project, '.mcp.json')));
  const first = run(guided);
  assert(first.project.verifiedFiles === skillFiles.length + 1 && first.hostSettingsChanged && !first.project.trustChanged);
  assert(first.agent.interface === 'current-agent' && !first.resumed && first.verification.inChat);
  assert.equal(first.workspace, join(root, 'workspace'));
  assert.equal(first.open, project);
  assert.equal(first.kit, join(root, 'clients'));
  assert.equal(first.agent.state, 'needs-profile');
  const installed = join(project, clientTargets.claude.skill, 'sprintflare');
  assert.deepEqual(readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory()).map(entry => join(entry.parentPath, entry.name)).sort(),
    skillFiles.map(name => join(installed, name)).sort());
  for (const name of skillFiles)
    assert.deepEqual(readFileSync(join(installed, name)), readFileSync(join('skills', 'sprintflare', name)));
  const configFile = join(project, clientTargets.claude.config);
  const launch = JSON.parse(readFileSync(configFile)).mcpServers.sprintflare;
  assert(launch.args.includes('--in-chat'));
  let standingId;
  const connect = async (accept, restart = false) => {
    const client = new Client({ name: 'installer-exercise', version: 'test' },
      { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler(ElicitRequestSchema, ({ params }) => {
      assert.equal(params.mode, 'form');
      if (!accept) return { action: 'cancel' };
      if (params.requestedSchema.properties.decision) {
        assert(!restart && !standingId);
        assert.match(params.message, /until you disable/);
        return {action:'accept',content:{decision:'Enable until disabled'}};
      }
      if (params.requestedSchema.properties.checked) return { action: 'accept', content: {
        company: 'Example Cargo', title: 'Backend Engineer', location: 'Austin, TX, United States',
        url: 'https://careers.example.org/job/4301', checked: 'Yes',
        description: 'Build reliable services. Required: Python, PostgreSQL and REST APIs.',
      } };
      const options = params.requestedSchema.properties.choice.enum;
      const choice = options.find(s => ['Review here', 'Continue', 'Activate this local profile', 'Accept changes', 'Save this posting'].includes(s));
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
      if (restart) {
        const saved = await call('mandate',{action:'status'});
        assert(saved.standing && saved.id === standingId && saved.status === 'active' && saved.attempts === 0);
        assert.equal((await call('mandate',{action:'revoke'})).status, 'revoked');
        return;
      }
      if (!accept) await call('onboard', { profile: sample() });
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
        const posting = await call('review', { kind: 'posting' });
        assert(posting.saved === 1 && !posting.submitted);
        const id = posting.id;
        assert.equal((await call('inspect', { id })).company, 'Example Cargo');
        const pdf = await call('resume', { id });
        assert(pdf.pages === 1 && pdf.insideMargins && pdf.extracted && pdf.verdict === 'review');
        assert.match(pdf.holds.join(' '), /No form snapshot/);
        assert.equal(readFileSync(join(first.workspace, pdf.localFile)).subarray(0, 5).toString(), '%PDF-');
        assert(!after.execution.submitsDirectly && !after.allowImport);
        const saved = await call('mandate',{action:'remember',titles:['Backend Engineer'],
          countries:['US'], employment:'full_time',dailyLimit:3});
        assert(saved.standing && saved.status === 'active' && saved.attempts === 0);
        standingId = saved.id;
      }
    } finally { await client.close(); }
  };
  await connect(false);
  const db = join(first.workspace, 'campaign.sqlite');
  const original = hash(readFileSync(db));
  const next = run(guided);
  assert(next.resumed && next.project.reused && !next.hostSettingsChanged && next.agent.state === 'awaiting-review');
  assert.equal(hash(readFileSync(db)), original);
  const offline = join(root, 'offline');
  renameSync(first.workspace, offline);
  const disconnected = spawnSync(process.execPath, guided, options);
  assert(disconnected.status === 1 && !existsSync(first.workspace));
  renameSync(offline, first.workspace);
  assert.equal(hash(readFileSync(db)), original);
  await connect(true);
  await connect(true, true);
  const active = run(guided);
  assert(active.resumed && active.agent.state === 'active');
  assert.equal(active.verification.workspaceTag, first.verification.workspaceTag);
  // A second client can be prepared on the exact same release and binding.
  // The archive test never invokes the computer's real plugin managers.
  const search = join(tmp, 'Private job search');
  mkdirSync(search, { mode: 0o700 });
  const plugin = [...runner.slice(0, -1), 'start', 'codex', '--plugin', search];
  const preflight = run([...plugin, '--dry-run']);
  assert(preflight.plugin.sharedInstallation && !preflight.plugin.registrationRequested);
  assert(!existsSync(preflight.plugin.catalog));
  const database = hash(readFileSync(db));
  const staged = run([...plugin, '--confirm']);
  assert(staged.plugin.folderBound && !staged.plugin.registrationPerformed && !staged.hostSettingsChanged);
  assert.equal(staged.kitClient, 'claude');
  assert.equal(staged.verification.workspaceTag, active.verification.workspaceTag);
  assert.equal(staged.agent.state, 'active');
  // Claude already has a project connection in the first fixture. Use a
  // separate empty install here rather than stacking a plugin on that kit.
  const folder = join(tmp, 'Claude native test');
  mkdirSync(folder, { mode: 0o700 });
  const claude = run([...runner.slice(0, -1), 'start', 'claude', join(tmp, 'Claude native install'),
    '--plugin', folder, '--confirm']);
  assert.deepEqual([staged.client, claude.client], ['codex', 'claude']);
  for (const kit of [staged, claude]) {
    const catalog = join(kit.plugin.catalog, 'plugins/sprintflare');
    const manifest = JSON.parse(readFileSync(join(catalog, '.' + kit.client + '-plugin/plugin.json')));
    assert.equal(manifest.version, kit.version);
    assert(!kit.plugin.registrationPerformed && !kit.hostSettingsChanged);
    assert.equal(hash(readFileSync(join(catalog, 'servers.json'))), kit.verification.clients[0].nativeDigest);
    for (const path of pluginPreviews)
      assert(readFileSync(join(catalog, path)).equals(readFileSync(join('plugins', path))), path);
    for (const name of skillFiles) {
      const path = join('skills/sprintflare', name);
      assert(readFileSync(join(catalog, path)).equals(readFileSync(path)), path);
    }
  }
  assert.deepEqual(readdirSync(folder), []);
  assert(!existsSync(join(search, '.codex')));
  const repeated = run([...plugin, '--confirm']);
  assert(repeated.plugin.reused && !repeated.hostSettingsChanged);
  assert.equal(hash(readFileSync(db)), database);
  const target = join(staged.plugin.catalog, 'plugins/sprintflare/hooks');
  mkdirSync(target);
  writeFileSync(join(target, 'hooks.json'), '{}');
  const additional = spawnSync(process.execPath, [...plugin, '--dry-run'], options);
  assert(additional.status === 1 && additional.stderr.includes('catalog differs'));
  assert.equal(hash(readFileSync(db)), database);
  const packageFile = join(root, 'engine/node_modules/zod/package.json');
  writeFileSync(packageFile, readFileSync(packageFile, 'utf8') + ' ');
  const tamper = spawnSync(process.execPath, guided, options);
  assert(tamper.status === 1 && tamper.stderr.includes('Runtime files changed'));
  console.log(JSON.stringify({ guided: true, sessionDetection: true, disposableProjectLinked: true, firstResume: true, cancellationResumed: true, syntheticActivation: true, nativeCampaignReview: true,
    unavailableStoragePreserved: true, runtimeDriftRejected: true, dryRun: true, driftRejected: true, stagedChrome: stage, connections: report.verifiedConnections, restart: true, offline: true,
    overwriteRejected: true, typoRejected: true, tools: reload.checked.tools,
    standingRuleRestart: true, nativeCatalog: true, nativeGallery: ['codex', 'claude'],
    crossClientResume: true, pluginDriftRejected: true,
    personalSettingsChanged: false, hostRuntimeVerified: false }));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
