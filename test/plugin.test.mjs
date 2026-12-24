import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Workspace } from '../src/campaign/workspace.mjs';
import { root } from '../src/common/safety.mjs';
import { beginOnboarding, decideProfile, proposeProfile } from '../src/profile/onboarding.mjs';
import { demoPolicy, sample } from '../src/simulation/fixtures.mjs';
import { clientConfig } from '../src/interfaces/config.mjs';
import { temp, write } from './support.mjs';

const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
// Start exactly what each manifest declares, as its client resolves it.
function launch(client) {
  if (client === 'codex') {
    const { command, args, cwd } = json('plugin/codex.json').mcpServers.sprintflare;
    assert.equal(command, 'node');
    return { args, cwd: join(root, cwd) };
  }
  const { command, args } = json('.claude-plugin/plugin.json').mcpServers.sprintflare;
  assert.equal(command, 'node');
  return { args: args.map((a) => a.replace('${CLAUDE_PLUGIN_ROOT}', root)) };
}
async function connect(t, client, home, extra = [], onForm) {
  const cli = new Client({ name: client, version: 'fixture' }, { capabilities: { elicitation: { form: {} } } });
  if (onForm) cli.setRequestHandler(ElicitRequestSchema, async ({ params }) => onForm(params.requestedSchema.properties));
  const { args, cwd } = launch(client);
  await cli.connect(new StdioClientTransport({ command: process.execPath, args: [...extra, ...args], cwd, stderr: 'pipe',
    env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: '1' } }));
  t.after(() => cli.close());
  return cli;
}
const read = async (cli, name) => (await cli.callTool({ name, arguments: {} })).content[0].text;
const caps = async (cli) => JSON.parse(await read(cli, 'career_capabilities'));

test('plugin manifests agree on identity, version and shipped files', () => {
  const claude = json('.claude-plugin/plugin.json'), codex = json('.codex-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json');
  assert.equal(codex.version, json('package.json').version);
  assert.deepEqual([claude.name, codex.name, market.name, market.plugins[0].name], Array(4).fill('sprintflare'));
  assert.equal(market.plugins[0].source, './');
  for (const path of [codex.mcpServers, codex.onboardingSkill, 'skills/sprintflare/SKILL.md'])
    assert(existsSync(join(root, path)), path);
});

test('a first plugin start creates one private workspace that Claude Code and Codex share', async (t) => {
  const home = temp(t);
  const [claude, codex] = await Promise.all([connect(t, 'claude', home), connect(t, 'codex', home)]);
  const [a, b] = [await caps(claude), await caps(codex)];
  assert.equal(a.workspaceTag, b.workspaceTag);
  assert.equal(a.setup.state, 'needs-profile');
  assert.equal(a.setup.review, 'available');
  if (process.platform !== 'win32')
    assert.equal(statSync(join(home, '.sprintflare-private')).mode & 0o077, 0);
  const again = await caps(await connect(t, 'codex', home));
  assert.equal(again.workspaceTag, a.workspaceTag);
});

test('a plugin restart after activation keeps the profile and offers personal review', async (t) => {
  const home = temp(t);
  const tag = (await caps(await connect(t, 'claude', home))).workspaceTag;
  const w = new Workspace(join(home, '.sprintflare-private', 'workspace'));
  try {
    const { noCurrentConnections, ...profile } = sample();
    proposeProfile(w.db, { profile, policy: demoPolicy() }, 'other');
    decideProfile(w.db, w.db.get('intake').id, 'accept', true);
  } finally {
    w.close();
  }
  const cli = await connect(t, 'codex', home);
  const current = await caps(cli);
  assert.equal(current.initialized, true);
  assert.equal(current.workspaceTag, tag);
  const names = (await cli.listTools()).tools.map((x) => x.name);
  assert(names.includes('career_review') && !names.includes('career_onboard'));
});

test('a plugin explains a missing database and never replaces it', async (t) => {
  const home = temp(t), folder = join(home, '.sprintflare-private', 'workspace');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const cli = await connect(t, 'claude', home);
  assert.deepEqual((await cli.listTools()).tools.map((x) => x.name), ['sprintflare_problem']);
  assert.match(await read(cli, 'sprintflare_problem'), /could not open its private folder/);
  assert.deepEqual(readdirSync(folder), []);
});

test('a plugin explains an outdated Node before touching any file', async (t) => {
  const home = temp(t);
  const old = write(join(home, 'old-node.mjs'),
    "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '22.1.0' } });");
  const cli = await connect(t, 'claude', home, ['--import', old]);
  assert.match(await read(cli, 'sprintflare_problem'), /needs Node\.js 24\.14 or later.*22\.1\.0/);
  assert(!existsSync(join(home, '.sprintflare-private')));
});

test('the plugin covers the whole journey, from a new profile to a PDF resume, across both clients', async (t) => {
  const home = temp(t), folder = join(home, '.sprintflare-private', 'workspace');
  const pick = (choices) => choices.at(-1) === 'Discard this draft'
    ? choices.find((c) => ['Continue', 'Activate this local profile'].includes(c)) : choices.at(-1);
  // Stands in for the person answering native forms.
  const person = (fields) => ({ action: 'accept', content: fields.choice ? { choice: pick(fields.choice.enum) } : {
    company: 'Test Cargo', title: 'Backend Engineer', location: 'Austin, TX',
    url: 'https://careers.example.org/job/4301',
    description: 'Build reliable services. Required: Python, PostgreSQL and REST APIs.', checked: 'Yes',
  } });
  const use = async (cli, name, args = {}) => {
    const r = await cli.callTool({ name: 'career_' + name, arguments: args });
    assert(!r.isError, name + ': ' + r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  const tools = async (cli) => (await cli.listTools()).tools.map((x) => x.name).sort();

  const claude = await connect(t, 'claude', home, [], person);
  await use(claude, 'onboard', { profile: sample(), policy: { level: 1 } });
  assert.equal((await use(claude, 'review_setup')).initialized, true);
  const role = await use(claude, 'review', { kind: 'posting' });
  assert.equal(role.saved, 1);

  const codex = await connect(t, 'codex', home, [], person);
  const proposal = await use(codex, 'suggest', { proposal: { source: 'other', kind: 'preferences', changes: { layout: 'timeline' } } });
  assert.equal((await use(codex, 'review', { kind: 'proposals', ids: [proposal.id] })).status, 'accepted');
  const cv = await use(codex, 'resume', { id: role.id });
  assert.equal(cv.pages, 1);
  assert.equal(cv.style.layout, 'timeline');
  assert(readdirSync(folder, { recursive: true }).some((f) => f.endsWith('.pdf')));

  // The guided installer's connection must stay usable on the same folder and
  // offer the same tools, so moving to the plugin loses nothing.
  const kit = JSON.parse(clientConfig('json', folder, { bind: true, 'personal-review': true })).mcpServers.sprintflare;
  kit.args = kit.args.filter((a) => a !== '--personal-review').concat('--onboard', '--in-chat');
  const guided = new Client({ name: 'claude', version: 'fixture' }, { capabilities: { elicitation: { form: {} } } });
  await guided.connect(new StdioClientTransport({ ...kit, stderr: 'pipe', env: { NODE_NO_WARNINGS: '1' } }));
  t.after(() => guided.close());
  assert.deepEqual(await tools(codex), await tools(guided));
  assert.equal((await caps(guided)).workspaceTag, (await caps(codex)).workspaceTag);
});

test('a plugin opens an existing guided installation without changing its files or data', async (t) => {
  const home = temp(t), folder = join(home, '.sprintflare-private', 'workspace');
  write(join(home, '.sprintflare-private', 'installation.json'), '{"existing":true}');
  chmodSync(join(home, '.sprintflare-private'), 0o700);
  beginOnboarding(folder);
  const state = () => {
    const w = new Workspace(folder, { readOnly: true });
    try { return [w.db.workspaceId, w.db.revision()]; } finally { w.close(); }
  };
  const before = state();
  for (const client of ['claude', 'codex'])
    assert.equal((await caps(await connect(t, client, home))).workspaceTag, before[0].slice(0, 12));
  assert.deepEqual(state(), before);
  assert.deepEqual(readdirSync(join(home, '.sprintflare-private')).sort(), ['installation.json', 'workspace']);
  assert.equal(readFileSync(join(home, '.sprintflare-private', 'installation.json'), 'utf8'), '{"existing":true}');
});

test('a plugin without packages survives its folder being replaced during the first start', async (t) => {
  // Codex copies plugins without node_modules and can swap the folder at startup.
  const home = temp(t), copy = join(temp(t), 'plugin');
  for (const path of ['package.json', 'package-lock.json', 'plugin', ...json('package.json').files])
    cpSync(join(root, path), join(copy, path), { recursive: true });
  const cache = process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE || join(homedir(), '.npm');
  const open = (args, cwd) => {
    const cli = new Client({ name: 'codex', version: 'fixture' }, { capabilities: {} });
    t.after(() => cli.close());
    return cli.connect(new StdioClientTransport({ command: process.execPath, args, cwd, stderr: 'pipe', env: { PATH: process.env.PATH,
      HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: '1', npm_config_cache: cache, npm_config_offline: 'true' } })).then(() => cli);
  };
  const runtime = join(home, '.cache', 'sprintflare');
  const pending = open([join(copy, 'plugin', 'launch.mjs')], home);
  while (!existsSync(runtime) || !readdirSync(runtime).length) await new Promise((done) => setTimeout(done, 5));
  rmSync(copy, { recursive: true, force: true });
  const first = await caps(await pending);
  assert.equal(first.setup.state, 'needs-profile');
  assert.equal(readdirSync(runtime).length, 1);
  assert(!readdirSync(runtime)[0].startsWith('.stage-'));
});
