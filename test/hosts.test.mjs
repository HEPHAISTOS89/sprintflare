import { skillFiles as manifestSkills } from '../src/interfaces/targets.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { clientConfig, clientTargets } from '../src/interfaces/config.mjs';
import { Workspace } from '../src/campaign/workspace.mjs';
import { hash, root } from '../src/common/safety.mjs';
import { exampleJob, sample } from '../src/simulation/fixtures.mjs';
import { setup, temp, write } from './support.mjs';
const cli = join(root, 'bin', 'sprintflare.mjs');
const env = {
  PATH: process.env.PATH,
  NODE_NO_WARNINGS: '1',
  ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
};
const local = (cwd, ...args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], { cwd, env, timeout: 90000, encoding: 'utf8' })
  );
function failed(cwd, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  return r.stderr;
}
const json = (path) => JSON.parse(readFileSync(path));
const host = async (t, home, flags = {}) => {
  const launch = JSON.parse(clientConfig('json', home, { bind: true, ...flags })).mcpServers.sprintflare;
  const c = new Client({ name: 'sprintflare-local-check', version: '1.0.0' });
  const transport = new StdioClientTransport({ ...launch, stderr: 'pipe', env });
  await c.connect(transport);
  t.after(() => c.close());
  async function use(tool, args = {}, failure = false) {
    const result = await c.callTool({ name: 'career_' + tool, arguments: args });
    assert.equal(!!result.isError, failure, tool);
    return failure ? null : JSON.parse(result.content[0].text);
  }
  return { c, use };
};

test('a single setup checks nine client launch shapes in a clean directory without touching host settings', (t) => {
  const cwd = temp(t);
  const r = local(cwd, 'setup');
  assert.equal(r.example, true);
  assert.equal(r.hostSettingsChanged, false);
  assert.equal(r.hostRuntimeVerified, false);
  assert.equal(r.protocolChecked, 9);
  assert.deepEqual(r.kits.map((k) => k.client).sort(), [
    'claude',
    'claude-desktop',
    'codex',
    'copilot',
    'cursor',
    'gemini',
    'json',
    'opencode',
    'vscode',
  ]);
  const paths = {
    codex: '.codex/config.toml',
    claude: '.mcp.json',
    'claude-desktop': 'claude_desktop_config.json',
    cursor: '.cursor/mcp.json',
    gemini: '.gemini/settings.json',
    copilot: '.mcp.json',
    vscode: '.vscode/mcp.json',
    opencode: 'opencode.json',
    json: 'mcp.json',
  };
  assert.deepEqual(readdirSync(cwd).sort(), ['.sprintflare', '.sprintflare-kits']);
  const tags = new Set();
  for (const { client, configuration } of r.kits) {
    assert.equal(configuration, paths[client]);
    const instructions = readFileSync(join(r.folder, client, 'CONNECT.md'), 'utf8');
    assert.doesNotMatch(instructions,/studio/i);
    assert.match(instructions,/Review in the current agent/);
    const kit = join(r.folder, client),
      file = join(kit, configuration),
      source = readFileSync(file, 'utf8');
    if (process.platform !== 'win32') {
      assert.equal(statSync(kit).mode & 0o077, 0);
      assert.equal(statSync(file).mode & 0o077, 0);
    }
    const { check, manifest } = json(join(kit, 'check.json'));
    tags.add(check.workspaceTag);
    assert.equal(check.protocol, 'stdio');
    assert.equal(check.tools, 27);
    assert.equal(check.resources, 16);
    assert.equal(check.prompts, 2);
    assert.equal(check.example, true);
    assert.deepEqual(check.publicReaders, []);
    assert.equal(check.localWrites.length, 13);
    for (const [name, sha] of Object.entries(manifest))
      assert.equal(hash(readFileSync(join(kit, name))), sha);
    assert.ok(Object.keys(manifest).includes(clientTargets[client].skill + '/sprintflare/SKILL.md'));
    assert.match(source, /--workspace-id/);
    assert.doesNotMatch(source, /--allow-|--share-|--inline-review|@example|\.sqlite/);
    if (client === 'copilot') assert.equal(JSON.parse(source).mcpServers.sprintflare.type, 'stdio');
    if (client === 'opencode') assert.equal(JSON.parse(source).mcp.servers.sprintflare.type, 'local');
    if (client === 'vscode') assert.equal(JSON.parse(source).servers.sprintflare.type, 'stdio');
  }
  assert.equal(tags.size, 1);
  assert.equal(local(cwd, 'queue', '--home', join(cwd, '.sprintflare', 'example')).counts.current, 0);
});
test('a personal kit is bound, cannot overwrite files and never copies private profile records', (t) => {
  const { home, dir, w } = setup(t),
    target = join(dir, 'Local candidate kit');
  const original = w.db.revision();
  const kit = local(dir, 'setup', 'cursor', target, '--home', home, '--read-only');
  assert.equal(kit.checked.tools, 14);
  assert.doesNotMatch(readFileSync(join(target, 'CONNECT.md'), 'utf8'), /['"]studio['"] ['"]--home['"]/);
  assert.ok(kit.checked.readOnly && !kit.checked.example);
  const config = readFileSync(join(target, kit.configuration), 'utf8');
  assert.match(config, /--read-only/);
  const info = json(join(target, 'check.json'));
  assert.doesNotMatch(JSON.stringify(info), /Maya|555[- ]0148|example\.org|\/Users\/|\.sqlite/);
  assert.deepEqual(info.check.localWrites, []);
  assert.equal(w.db.revision(), original);
  write(join(target, 'keep.txt'), 'Do not replace');
  failed(dir, 'setup', 'cursor', target, '--home', home);
  assert.equal(readFileSync(join(target, 'keep.txt'), 'utf8'), 'Do not replace');
  assert.equal(readFileSync(join(target, kit.configuration), 'utf8'), config);
  assert.match(failed(dir, 'setup', 'cursor', join(home, 'kit'), '--home', home), /outside/);
  assert.ok(!existsSync(join(home, 'kit')));
});
test('bound paths fail closed before creating, mutating or opening another candidate database', (t) => {
  const { dir, home, w } = setup(t),
    missing = join(dir, 'does not exist');
  for (const name of ['--bind', '--read-only']) {
    const args = name === '--bind' ? ['config', 'codex', name] : ['mcp', name];
    failed(dir, ...args, '--home', missing);
    assert.equal(existsSync(missing), false);
  }
  const second = new Workspace(join(dir, 'second'));
  try {
    second.demo();
    const before = second.db.revision();
    const msg = failed(dir, 'mcp', '--home', second.db.home, '--workspace-id', w.db.workspaceId);
    assert.match(msg, /binding mismatch/);
    assert.doesNotMatch(msg, /\.sqlite|Maya/);
    assert.equal(second.db.revision(), before);
    assert.throws(
      () => new Workspace(home, { readOnly: true, expectedWorkspace: second.db.workspaceId }),
      /binding/
    );
    assert.notEqual(w.db.workspaceId, second.db.workspaceId);
  } finally {
    second.close();
  }
  assert.throws(() => clientConfig('codex', join(dir, '$' + '{USER}')), /literal path/);
  assert.throws(() => clientConfig('json', join(dir, '{file:secret}')), /literal path/);
  assert.throws(() => clientConfig('constructor', home), /Choose/);
});
test('read-only is enforced by SQLite and the negotiated tool list, not only by Skill language', async (t) => {
  const { home, w, jobs } = setup(t),
    file = join(home, 'campaign.sqlite');
  const digest = hash(readFileSync(file)),
    rev = w.db.revision();
  const reader = new Workspace(home, { readOnly: true });
  t.after(() => reader.close());
  assert.throws(
    () => reader.propose({ source: 'other', kind: 'preferences', changes: { style: 'classic' } }),
    /read-only/
  );
  await assert.rejects(reader.prepareNext(1), /read-only/);
  await assert.rejects(reader.resume(jobs[0].id), /read-only/);
  await assert.rejects(reader.designs(jobs[0].id), /read-only/);
  const { c, use } = await host(t, home, { 'read-only': true });
  const { tools } = await c.listTools();
  assert.ok(
    tools.length === 14 && tools.every((t) => t.annotations.readOnlyHint && !t.annotations.openWorldHint)
  );
  const caps = await use('capabilities');
  assert.ok(caps.readOnly && caps.bound && !caps.example);
  assert.equal(caps.workspaceTag, w.db.workspaceId.slice(0, 12));
  for (const name of [
    'resume',
    'batch',
    'designs',
    'prepare',
    'rehearse',
    'suggest',
    'import',
    'refresh_projects',
    'ask',
    'retry',
  ])
    await use(name, { id: jobs[0].id }, true);
  assert.equal((await use('queue')).counts.ready, 1);
  assert.equal((await use('inspect', { id: jobs[0].id })).id, jobs[0].id);
  assert.equal(hash(readFileSync(file)), digest);
  assert.equal(w.db.revision(), rev);
  assert.deepEqual(readdirSync(home), ['campaign.sqlite']);
});
test('a configuration cannot silently broaden a review-only connection or accept an unsafe source', (t) => {
  const { home, dir } = setup(t);
  for (const name of [
    'allow-refresh',
    'allow-import',
    'inline-review',
    'allow-public',
    'boards',
    'lead-list',
    'questions',
  ])
    assert.throws(() => clientConfig('codex', home, { 'read-only': true, [name]: true }), /Read-only/);
  assert.match(failed(dir, 'mcp', '--read-only', '--allow-refresh', '--home', home), /Read-only/);
  assert.match(failed(dir, 'demo', '--read-only', '--home', home), /read-only/);
  assert.match(failed(dir, 'setup', 'codex', '--home', home, '--boards', 'x'), /allow-public/);
  assert.match(failed(dir, 'setup', 'codex', '--home', home, '--allow-public'), /fixed public source/);
  const unsafe = write(join(dir, 'board.json'), [
    { provider: 'greenhouse', board: '../other', company: 'Test' },
  ]);
  const target = join(dir, 'should not exist');
  assert.match(
    failed(dir, 'setup', 'codex', target, '--home', home, '--boards', unsafe, '--allow-public'),
    /Connection check/
  );
  assert.ok(!existsSync(target));
});
test('each approved optional capability is discovered by a kit probe without a public fetch', (t) => {
  const { home, dir, w } = setup(t),
    revision = w.db.revision();
  const test = local(
    dir,
    'setup',
    'claude',
    join(dir, 'With optional capabilities'),
    '--home',
    home,
    '--allow-refresh',
    '--allow-import',
    '--share-postings',
    '--share-evidence',
    '--inline-review',
    '--github',
    write(join(dir, 'Selected projects.json'), [{ id: 'sample', repository: 'team/project' }]),
    '--host-memory',
    write(join(dir, 'Selected notes.json'), [
      { id: 'notes', kind: 'claude-memory', file: join(dir, 'Not read at setup.md') },
    ]),
    '--boards',
    join(root, 'examples', 'boards.json'),
    '--allow-public',
    '--questions',
    '2',
    '--lead-list',
    'internships',
    '--map-plan',write(join(dir, 'Public search.json'), {query:'analyst'})
  );
  const { checked: c } = test;
  assert.equal(c.tools, 40);
  assert(c.localWrites.includes('career_feedback'));
  assert.equal(c.githubProjects, 1);
  assert.equal(c.memorySources, 1);
  assert.equal(c.shareEvidence, true);
  assert.equal(c.sharePostings, true);
  assert.deepEqual(c.publicReaders.sort(), ['career_discover', 'career_leads', 'career_map', 'career_scan_forms']);
  assert.equal(w.db.revision(), revision);
});
test('two independent stdio processes share queue claims and approvals without leaking private memory filters', async (t) => {
  const profile = sample();
  profile.preferences.avoid = ['Do not disclose employer'];
  const jobs = Array.from({ length: 8 }, (_, id) => exampleJob(0, { id, questions: false }));
  const { home, w } = setup(t, { profile, jobs });
  const a = await host(t, home),
    b = await host(t, home);
  assert.doesNotMatch(JSON.stringify(await a.use('memory')), /Do not disclose employer/);
  const proposal = {
    kind: 'preferences',
    source: 'claude',
    role: 'backend',
    changes: { spacing: 'compact' },
  };
  const staged = await a.use('suggest', { proposal });
  const rev = w.db.revision();
  assert.equal((await b.use('suggest', { proposal })).id, staged.id);
  assert.equal(w.db.revision(), rev);
  assert.equal((await b.use('memory')).pending.length, 1);
  const first = await Promise.all([a.use('prepare', { limit: 4 }), b.use('prepare', { limit: 4 })]);
  assert.ok(first.every((r) => r.packets.length === 4 && r.issues.length === 0 && r.externalWrites === 0));
  assert.equal(new Set(first.flatMap((r) => r.packets.map((x) => x.id))).size, 8);
  assert.equal((await a.use('queue')).counts.current, 8);
  await b.use('prepare', { limit: 26 }, true);
  await b.use('queue', { status: 'unknown' }, true);
  await b.use('prepare', { id: jobs[0].id, path: 'file' }, true);
  await b.use('retry', {}, true);
  const r = local(dirname(home), 'review', staged.id, 'accept', '--confirm', '--home', home);
  assert.equal(r.action, 'accept');
  assert.equal((await a.use('memory')).pending.length, 0);
  assert.equal((await b.use('queue')).counts.ready, 8);
  const changed = local(dirname(home), 'prepare-next', '--limit', '2', '--home', home);
  assert.equal(changed.packets.length, 2);
  assert.ok(changed.packets.every((p) => p.version === 2));
  assert.equal((await a.use('queue')).counts.ready, 6);
  assert.doesNotMatch(JSON.stringify([changed, first]), /Maya|@example|\/Volumes|\/Users|\.sqlite/);
});
test('the installed Skill and all four playbooks reference tools that a real MCP server advertises', async (t) => {
  const { home, dir } = setup(t),
    session = await host(t, home, {
      github: write(join(dir, 'selected.json'), [{ id: 'chosen', repository: 'org/selection' }]),
      'host-memory': write(join(dir, 'grants.json'), [
        { id: 'chosen', kind: 'codex-memory', file: join(dir, 'selected.md') },
      ]),
      'share-evidence': true,
      'share-postings': true,
      'allow-import': true,
      'allow-refresh': true,
      'inline-review': true,
      'host-browser': true,
      'career-twin': true,
      boards: join(root, 'examples/boards.json'),
      'lead-list': 'graduates',
      'map-plan': write(join(dir,'roles.json'),{query:'software engineer'}),
      'allow-public': true,
    });
  const names = new Set((await session.c.listTools()).tools.map((x) => x.name));
  const { createBridge, browserDirectory, nativeFormPortal, nativeRegistration } = await import('../src/index.mjs');
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
  const [a, b] = InMemoryTransport.createLinkedPair();
  const fixture = new Workspace(home);
  const deny = () => null;
  const paired = createBridge(fixture, { bound: true, portal: {
    ...nativeFormPortal({ lookup: deny, grant: deny }),
    ...nativeRegistration({ lookup: deny, accountStatus: deny }),
    directory: browserDirectory({ profiles: [{ family: 'in-app', url: 'https://mail.example.org/',
      page: {}, authorized: deny, selector: 'header' }] }),
  } });
  const pairedClient = new Client({ name: 'host', version: '1' });
  await paired.connect(b);
  await pairedClient.connect(a);
  t.after(async () => { await pairedClient.close(); await paired.close(); fixture.close(); });
  for (const tool of (await pairedClient.listTools()).tools) names.add(tool.name);
  // Session tools belong to an activated in-chat plugin, never the empty onboarding server.
  const activated = createBridge(fixture, {bound:true, onboard:true, inChat:true});
  const [clientSide,serverSide] = InMemoryTransport.createLinkedPair();
  const activatedClient = new Client({name:'activated-client', version:'1'});
  await activated.connect(serverSide);
  await activatedClient.connect(clientSide);
  for (const tool of (await activatedClient.listTools()).tools) names.add(tool.name);
  await activatedClient.close();
  await activated.close();
  const skill = join(root, 'skills', 'sprintflare'),
    main = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  const refs = [...main.matchAll(/\]\((references\/[a-z]+\.md)\)/g)].map((m) => m[1]);
  assert.equal(new Set(refs).size, 5);
  const cwd = temp(t),
    newHome = join(cwd, 'New Candidate');
  local(cwd, 'setup', 'json', '--home', newHome, '--onboard');
  const enrollment = await host(t, newHome, { onboard: true, 'in-chat': true, handoff: join(cwd, 'never read.json') });
  for (const item of (await enrollment.c.listTools()).tools) names.add(item.name);
  for (const text of [main, ...refs.map((p) => readFileSync(join(skill, p), 'utf8'))]) {
    for (const [tool] of text.matchAll(/\bcareer_[a-z_]+/g)) assert.ok(names.has(tool), tool);
  }
  assert.match(main, /read-only/);
  assert.match(main, /career_prepare/);
  assert.match(main, /career_queue/);
  assert.equal(names.has('career_submit'), false);
});
test('a strict three-packet cap survives a client restart and a lost MCP response across CLI and stdio', async (t) => {
  const jobs = Array.from({ length: 6 }, (_, id) => exampleJob(0, { id, questions: false }));
  const { home, dir, w } = setup(t, { jobs });
  const { use } = await host(t, home);
  const page = await use('queue', { status: 'ready', limit: 3 });
  const selected = write(join(dir, 'Quoted page.json'), page);
  assert.equal(page.selection.ids.length, 3);
  await use('prepare', { selection: page.selection });
  const cliReplay = local(dir, 'prepare-next', '--selection', selected, '--home', home);
  assert.equal(cliReplay.attempts, 0);
  const again = await host(t, home);
  assert.equal((await again.use('prepare', { selection: page.selection })).attempts, 0);
  assert.equal(w.queue().counts.ready, 3);
  assert.equal(w.db.values('versions').length, 3);
  await again.use('prepare', { selection: { ...page.selection, ids: Array(26).fill(jobs[0].id) } }, true);
  const later = await again.use('queue', { status: 'ready', limit: 2 });
  w.track(later.items[0].id, 'skip', true);
  await use('prepare', { selection: later.selection }, true);
  assert.equal(w.db.values('versions').length, 3);
  const rest = local(dir, 'queue', '--status', 'ready', '--home', home);
  write(selected, rest);
  const done = local(dir, 'prepare-next', '--selection', selected, '--home', home);
  assert.equal(done.packets.length, 2);
  assert.equal(w.queue().counts.ready, 0);
  assert.equal(w.queue().counts.current, 5);
});

test('private npx bootstrap refuses path escapes, transient destinations and incomplete or corrupt payloads', async t => {
  const { destinationFor, validatePayload } = await import('../scripts/agent-install.mjs');
  const dir = temp(t);
  assert.throws(() => destinationFor('relative'));
  assert.throws(() => destinationFor(dir));
  write(join(dir, 'repo', '.git', 'HEAD'), 'fixture');
  write(join(dir, '_npx', 'temporary'), 'fixture');
  for (const x of ['repo', '_npx']) assert.throws(() => destinationFor(join(dir, x, 'new')));
  const entries = ['package.json','package-lock.json','bin/sprintflare.mjs','skills/sprintflare/SKILL.md']
    .map(path => ({ path, bytes: 'eA==', digest: hash('x') }));
  assert.doesNotThrow(() => validatePayload(entries));
  assert.throws(() => validatePayload(entries.slice(1)));
  assert.throws(() => validatePayload([...entries, entries[0]]));
  for (const path of ['../escape', '/absolute', 'skills/.secret', 'src/node_modules/file', 'a\\b',
    'docs/private/draft.md', 'docs/Resume.PDF', 'docs/archive.sqlite-wal', 'public/contacts.csv',
    'examples/letters.docx', 'examples/work/data.json', 'docs/identity.pem'])
    assert.throws(() => validatePayload([...entries, { ...entries[0], path }]));
  assert.throws(() => validatePayload([...entries, { path: 'src/file', bytes: 'eQ==', digest: hash('x') }]));
});

test('First-use installation recheck detects modified commands, Skills and mismatched workspaces before launch', t => {
  const dir = temp(t), kit = join(dir, 'Private kit'), data = join(dir, 'private');
  local(dir, 'setup', 'cursor', kit, '--home', data, '--onboard');
  const args = ['check-install', 'cursor', kit, '--home', data];
  const result = local(dir, ...args);
  assert.equal(result.state, 'needs-profile');
  assert.equal(result.clients[0].tools, 28);
  assert(result.clients[0].sampleRead && result.clients[0].skillFiles === manifestSkills.length);
  assert(!result.hostSettingsChanged && !result.hostRuntimeVerified && !result.externalActions);
  const config = join(kit, '.cursor/mcp.json'), saved = readFileSync(config);
  const altered = json(config);
  altered.mcpServers.sprintflare.command = '/not-a-trusted-program';
  write(config, altered);
  assert.match(failed(dir, ...args), /configuration changed/);
  write(config, saved);
  const other = setup(t).home;
  assert.match(failed(dir, ...args.slice(0, -1), other), /configuration changed/);
  write(join(kit, '.cursor/skills/sprintflare/references/campaign.md'), 'unexpected replacement');
  assert.match(failed(dir, ...args), /kit component changed/);
});

test('Discovery grant carries explicit page and detail caps into a restarted personal MCP client', async t => {
  const { home, dir } = setup(t);
  const opts = { boards: join(root, 'examples/boards-expanded.json'), 'allow-public': true, pages: '3', details: '4' };
  const connection = await host(t, home, opts);
  const caps = await connection.use('capabilities');
  assert.deepEqual(caps.discoveryBudget, { pages: 3, details: 4, questionSets: 0 });
  assert.equal(caps.configuredBoards.length, 6);
  for (const item of [{ pages: '0' }, { details: '11' }, { boards: undefined }])
    assert.throws(() => clientConfig('codex', home, { ...opts, ...item }));
  assert.match(failed(dir, 'setup', 'codex', '--home', home, '--details', '1'), /budget/);
});

test('Codex personal registration needs an explicit decision and refuses unverified executable paths', t => {
  const dir = temp(t), kit = join(dir, 'kit'), home = join(dir, 'private');
  local(dir, 'setup', 'codex', kit, '--home', home, '--onboard');
  const args = ['connect-codex', kit, '--home', home, '--host'];
  assert.match(failed(dir, ...args, join(dir, 'codex')), /explicit permission/);
  assert.match(failed(dir, ...args, 'codex', '--confirm'), /explicit permission/);
  assert.match(failed(dir, ...args, join(dir, 'other'), '--confirm'), /explicit permission/);
});

test('GitHub configuration works for each bound personal launcher and is refused for onboarding, demo and read-only connections', async (t) => {
  const { dir, home } = setup(t);
  const github = write(join(dir, 'reviewed sources.json'), [
    { id: 'portfolio', repository: 'org/selection' },
  ]);
  const hostMemory = write(join(dir, 'approved local.json'), [
    { id: 'preferred', kind: 'claude-memory', file: join(dir, 'my-topic.md') },
  ]);
  for (const client of Object.keys(clientTargets)) {
    const source = clientConfig(client, home, { bind: true, github, 'host-memory': hostMemory });
    assert.match(source, /--github/);
    assert.match(source, /--host-memory/);
    assert.ok(!source.includes('my-topic.md'));
    assert.throws(() => clientConfig(client, home, { 'host-memory': hostMemory }), /Bind/);
    assert.throws(
      () => clientConfig(client, home, { bind: true, 'host-memory': hostMemory, onboard: true }),
      /additional grants/
    );
    assert.throws(
      () => clientConfig(client, home, { bind: true, 'host-memory': hostMemory, 'read-only': true }),
      /Read-only/
    );
    assert(!source.includes('org/selection'));
    assert.throws(() => clientConfig(client, home, { github }), /Bind/);
    assert.throws(
      () => clientConfig(client, home, { bind: true, github, onboard: true }),
      /additional grants/
    );
    assert.throws(() => clientConfig(client, home, { bind: true, github, 'read-only': true }), /Read-only/);
  }
  assert.match(
    failed(dir, 'setup', 'json', join(dir, 'demo launch'), '--github', github),
    /private workspace|personal workspace|private|example/i
  );
  const draft = local(
    dir,
    'setup',
    'json',
    join(dir, 'approved launch'),
    '--home',
    home,
    '--github',
    github,
    '--host-memory',
    hostMemory
  );
  assert.equal(draft.checked.githubProjects, 1);
  assert.equal(draft.checked.memorySources, 1);
  assert(!draft.checked.publicReaders.includes('career_github'));
});

test('agent-only front door: installer, README, Skills and kits do not refer a candidate to another interface', async (t) => {
  for (const path of [
    'README.md',
    'docs/install.md',
    'docs/plugins.md',
    'plugins/README.md',
    'docs/workflows.md',
    'docs/evidence.md',
    'docs/resumes.md',
    'docs/chrome.md',
    'skills/sprintflare/SKILL.md',
    ...['browser', 'campaign', 'exceptions', 'onboarding', 'writing'].map(
      (f) => 'skills/sprintflare/references/' + f + '.md'
    ),
  ])
    assert.doesNotMatch(
      readFileSync(join(root, path), 'utf8'),
      /\bstudio\b|npm run preview|localhost:/i,
      path
    );
  assert.ok(existsSync(join(root, 'src/interfaces/studio.mjs')));
  const { home, dir } = setup(t);
  for (const options of [{ 'read-only': true, bind: true }, { onboard: true, bind: true }, {}])
    assert.throws(() => clientConfig('json', home, { ...options, 'personal-review': true }));
  const r = local(dir, 'setup', 'codex', join(dir, 'Bound kit'), '--home', home, '--personal-review');
  assert.ok(r.checked.localWrites.includes('career_review'));
  assert.ok(!r.checked.localWrites.includes('career_ask'));
  assert.doesNotMatch(readFileSync(join(r.folder, 'CONNECT.md'), 'utf8'), /studio/i);
  assert.match(
    failed(dir, 'setup', 'all', join(dir, 'no'), '--home', home, '--personal-review'),
    /one trusted/
  );
});

test('guided start detects one active client but never uses an installed binary or an API key as consent', async () => {
  const { selectClient } = await import('../scripts/project-install.mjs');
  assert.equal(selectClient(undefined, { CLAUDECODE: '1' }), 'claude');
  assert.equal(selectClient('auto', { CODEX_THREAD_ID: 'fixture' }), 'codex');
  assert.equal(selectClient(undefined, { CODEX_SESSION_ID: 'fixture' }), 'codex');
  const both = { CLAUDECODE: '1', CODEX_THREAD_ID: 'fixture' };
  for (const env of [both, {}, { CLAUDECODE: '0', CODEX_HOME: 'unused', ANTHROPIC_API_KEY: 'unused' }])
    assert.throws(() => selectClient('auto', env), /No single active client/);
  assert.equal(selectClient('claude', both), 'claude');
  assert.equal(selectClient('cursor', both), 'cursor');
  const { install } = await import('../scripts/agent-install.mjs');
  assert.throws(() => install(['start','claude','--project','/unused']), /permission/);
  assert.throws(() => install(['start','codex','--confirm']), /only for attaching/);
  assert.throws(() => install(['start','codex','--project','/first','--project=/second','--confirm']), /single project/);
  assert.throws(() => install(['install','codex','/unused','--project','/tmp','--confirm']), /permission/);
});

test('scoped install only attaches the verified Skill and launch file to an empty Claude Code or Codex folder', async t => {
  const { projectPlan } = await import('../scripts/project-install.mjs');
  const { skillFiles } = await import('../src/interfaces/setup.mjs');
  const { mkdirSync, realpathSync, symlinkSync, writeFileSync } = await import('node:fs');
  const raw = temp(t), dir = realpathSync(raw);
  const files = skillFiles.map(file => ({ path: 'skills/sprintflare/' + file }));
  for (const client of ['claude', 'codex']) {
    const out = join(dir, 'install ' + client), kit = join(out, 'clients'), folder = join(dir, 'My jobs ' + client);
    const { config, skill } = clientTargets[client];
    mkdirSync(folder, { mode: 0o700 });
    write(join(out, 'installation.json'), '{}');
    write(join(kit, config), 'checked configuration');
    for (const name of skillFiles) write(join(kit, skill, 'sprintflare', name), name);
    const plan = projectPlan(client, folder, out, files);
    assert.deepEqual(readdirSync(folder), []);
    const attached = plan.connect(kit);
    assert(!attached.reused && !attached.trustChanged);
    assert.equal(attached.verifiedFiles, 8);
    assert.equal(readFileSync(join(folder, config), 'utf8'), 'checked configuration');
    assert.equal(readFileSync(join(folder, skill, 'sprintflare/SKILL.md'), 'utf8'), 'SKILL.md');
    assert(!existsSync(join(folder, 'workspace')) && !existsSync(join(folder, 'installation.json')));
    const before = statSync(join(folder, config));
    assert(projectPlan(client, folder, out, files).connect(kit).reused);
    assert.equal(statSync(join(folder, config)).ino, before.ino);
    const pending = projectPlan(client, folder, out, files);
    writeFileSync(join(folder, config), 'different settings');
    assert.throws(() => projectPlan(client, folder, out, files), /differs/);
    assert.throws(() => pending.connect(kit), /differs/);
    assert.equal(readFileSync(join(folder, config), 'utf8'), 'different settings');
    assert.throws(() => projectPlan(client, kit, out, files), /separate/);
    if (process.platform !== 'win32') {
      const linked = folder + '-link';
      symlinkSync(folder, linked);
      assert.throws(() => projectPlan(client, linked, out, files), /unlinked/);
    }
    const full = join(dir, client + '-existing');
    write(join(full, 'notes.md'), 'unrelated');
    assert.throws(() => projectPlan(client, full, out, files), /not empty/);
    assert.deepEqual(readdirSync(full), ['notes.md']);
    const race = join(dir, client + '-race');
    mkdirSync(race, { mode: 0o700 });
    const initial = projectPlan(client, race, out, files);
    write(join(race, config), 'not ours');
    assert.throws(() => initial.connect(kit), /changed/);
    assert.equal(readFileSync(join(race, config), 'utf8'), 'not ours');
    assert(!existsSync(join(race, skill)));
    const repo = join(dir, client + '-git');
    mkdirSync(join(repo, '.git'), { recursive: true, mode: 0o700 });
    assert.throws(() => projectPlan(client, repo, out, files), /outside Git/);
  }
});
