import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { root } from '../src/common/safety.mjs';
import { setup, temp, write } from './support.mjs';
import { exampleJob } from '../src/simulation/fixtures.mjs';

function cli(home, args, { failure = false, text = false } = {}) {
  const r = spawnSync(process.execPath, [join(root, 'bin/sprintflare.mjs'), ...args, '--home', home], {
    env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1' },
    encoding: 'utf8',
    timeout: 20000,
  });
  if (failure) {
    assert.ok(r.status !== 0);
    return r.stderr;
  }
  assert.equal(r.status, 0, r.stderr);
  return text ? r.stdout : JSON.parse(r.stdout);
}
test('annual pay review runs offline, hides the amount by default and rejects pasted ranges', (t) => {
  const dir = temp(t), file = join(dir, 'review.json'), home = join(dir, 'unused');
  const scope = { country: 'US', currency: 'USD', employment: 'internship' };
  const input = {
    agreement: { ...scope, approved: true, hoursPerYear: 2000, purpose: 'required-annual-base-equivalent' },
    field: { ...scope, required: true, basis: 'base', type: 'number', unit: 'year', decimals: 0 },
    hourly: '41', observed: '4143',
  };
  write(file, input);
  const result = cli(home, ['review-pay', file]);
  assert.equal(result.result, 'mismatch');
  assert.equal(result.expected, undefined);
  assert.equal(cli(home, ['review-pay', file, '--private']).expected, '82000');
  write(file, { ...input, hourly: '41-43' });
  assert.doesNotMatch(cli(home, ['review-pay', file], { failure: true }), /41-43/);
  assert.equal(existsSync(home), false);
});
test('CLI first run, demo idempotence, no live actions and portable changes in a path with spaces', (t) => {
  const dir = temp(t),
    home = join(dir, 'My Example');
  const call = (...args) => cli(home, args);
  assert.match(cli(home, ['help'], { text: true }), /never submit/i);
  const a = call('demo');
  assert.equal(a.stats.distinct, 18);
  assert.equal(call('demo').stats.distinct, 18);
  assert.equal(call('run').submitted, 0);
  const held = call('screening', '--lane', 'check', '--limit', '1');
  assert.equal(held.items.length, 1);
  assert.equal(held.total, held.counts.check);
  assert.equal(held.nextOffset, 1);
  assert.match(cli(home, ['screening', '--lane', 'allow-all'], { failure: true }), /Choose check/);
  const data = call('list', '--status', 'rehearsed', '--limit', '1');
  assert.equal(data.items.length, 1);
  const id = data.items[0].id;
  assert.equal(call('inspect', id).journey.submitted, false);
  const pdf = call('resume', id);
  assert.ok(existsSync(pdf.path));
  assert.equal(pdf.report.pages, 1);
  assert.match(cli(home, ['scan', '--boards', 'not-a-file'], { failure: true }), /allow-public/);
  assert.match(cli(home, ['submit', id], { failure: true }), /Unknown/);
  const trial = call(
    'designs',
    id,
    '--entry-style',
    'byline',
    '--spacing',
    'relaxed',
    '--style',
    'editorial',
    '--paper',
    'a4',
    '--list',
    'numbered'
  );
  assert.equal(trial.pages.length, 6);
  assert.ok(
    trial.pages.every(
      (p) =>
        p.entryStyle === 'byline' &&
        p.spacing === 'relaxed' &&
        p.style === 'editorial' &&
        p.paper === 'a4' &&
        p.list === 'numbered'
    )
  );
  assert.match(
    cli(home, ['designs', id, '--style', '/private/image'], { failure: true }),
    /Invalid design trial/
  );
  assert.equal(call('resume', id).reused, true);
  const observed = call('doctor');
  assert.ok(observed.readOnly.includes('greenhouse'));
});
test('CLI real-mode fixtures: bring your own profile, board export and answers; approve locally and continue', (t) => {
  const dir = temp(t),
    home = join(dir, 'Private');
  const call = (...args) => cli(home, args);
  const config = [
    'init',
    '--profile',
    join(root, 'examples/candidate.json'),
    '--policy',
    join(root, 'examples/campaign.json'),
  ];
  assert.match(cli(home, config, { failure: true }), /Confirm/);
  call(...config, '--confirm');
  const { id, version, provider, seenAt, synthetic, warnings, ...job } = exampleJob();
  const file = write(join(dir, 'roles.json'), [job]);
  assert.equal(call('import', file).added, 1);
  const pending = call('questions');
  assert.equal(pending.length, 2);
  const exp = join(dir, 'Portable copy');
  assert.match(cli(home, ['export-profile', exp], { failure: true }), /Confirm/);
  const result = call('export-profile', exp, '--confirm');
  assert.deepEqual(result.written, ['profile.json', 'policy.json']);
  assert.ok(!JSON.stringify(result).includes('maya@'));
  assert.match(cli(home, ['export-profile', exp, '--confirm'], { failure: true }), /Never overwrite/);
  const copy = join(dir, 'Independent');
  cli(copy, [
    'init',
    '--profile',
    join(exp, 'profile.json'),
    '--policy',
    join(exp, 'policy.json'),
    '--confirm',
  ]);
  assert.deepEqual(cli(copy, ['memory']).entries, call('memory').entries);
  assert.equal(cli(copy, ['list']).stats.distinct, 0);
  const answers = write(
    join(dir, 'answers.json'),
    pending.map((q) => ({ key: q.key, value: q.kind === 'authorization' }))
  );
  const preview = call('impact', answers);
  assert.deepEqual(preview.pending, { before: 2, after: 0 });
  assert.equal(preview.affected, 1);
  assert.equal(call('questions').length, 2);
  const confirm = ['answer', answers, '--confirm', '--revision', String(preview.revision)];
  call(...confirm);
  assert.match(cli(home, confirm, { failure: true }), /Refresh/);
  assert.equal(call('questions').length, 0);
  assert.equal(call('memory').answers.length, 2);
  assert.equal(call('run').byStatus.rehearsed, 1);
  const entry = call('list').items[0];
  call('track', entry.id, 'skip', '--confirm');
  assert.equal(call('list').items[0].status, 'skip');
  call('forget', 'decisions', pending[0].key, '--confirm');
  assert.equal(call('memory').answers.length, 1);
  assert.equal(call('history').verified, true);
  assert.match(cli(home, ['demo'], { failure: true }), /profile exists/);
});
test('the Agent Skill names only real tools and keeps protocol metadata portable', () => {
  const doc = readFileSync(join(root, 'skills/sprintflare/SKILL.md'), 'utf8');
  assert.match(doc, /^---\nname: sprintflare\ndescription:/);
  assert.doesNotMatch(doc, /TODO|FIXME|\/Users\/|\/Volumes\//);
  const tools = readFileSync(join(root, 'src/interfaces/mcp.mjs'), 'utf8');
  const names = [...tools.matchAll(/\btool\(\s*['"]([a-z_]+)['"]/g)].map((m) => m[1]);
  for (const [, name] of doc.matchAll(/\bcareer_([a-z_]+)\b/g)) assert.ok(names.includes(name), name);
  assert.match(doc, /Never infer legal eligibility/);
  assert.match(doc, /not independent proof/);
});
test('stdio setup uses an argv array with literal spaces, no shell, no API key, and no host configuration write', (t) => {
  const home = join(temp(t), 'Candidate data');
  for (const client of ['claude', 'cursor', 'json', 'claude-desktop', 'gemini']) {
    const conf = cli(home, ['config', client]);
    assert.deepEqual(conf.mcpServers.sprintflare.args, [
      join(root, 'bin', 'sprintflare.mjs'),
      'mcp',
      '--home',
      home,
    ]);
    assert.equal(conf.mcpServers.sprintflare.command, process.execPath);
  }
  const vscode = cli(home, ['config', 'vscode']).servers.sprintflare;
  assert.deepEqual(vscode, {
    type: 'stdio',
    command: process.execPath,
    args: [join(root, 'bin', 'sprintflare.mjs'), 'mcp', '--home', home],
  });
  const open = cli(home, ['config', 'opencode']).mcp.servers.sprintflare;
  assert.deepEqual(open, { type: 'local', command: [process.execPath, ...vscode.args] });
  const enabled = cli(home, [
    'config',
    'cursor',
    '--inline-review',
    '--share-evidence',
    '--boards',
    '/local/demo boards.json',
    '--questions',
    '2',
    '--allow-public',
  ]);
  const args = enabled.mcpServers.sprintflare.args;
  assert.ok(
    args.includes('--inline-review') && args.includes('--share-evidence') && args.includes('--allow-public')
  );
  assert.equal(args.at(-1), '2');
  assert.equal(args[args.indexOf('--boards') + 1].endsWith('demo boards.json'), true);
  assert.match(cli(home, ['config', 'codex', '--boards', 'unused'], { failure: true }), /--allow-public/);
  const toml = cli(home, ['config', 'codex'], { text: true });
  assert.match(toml, /^\[mcp_servers\.sprintflare\]/);
  assert.equal(existsSync(home), false);
});

test('form wave planning in the CLI is stateless and never schedules a submission', (t) => {
  const dir = temp(t);
  const home = join(dir, 'unused');
  const form = write(join(dir, 'wave.json'), {
    transport: 'independent-tabs',
    items: [{ id: 'a'.repeat(24), tab: 1, phase: 'attempt' }],
  });
  const result = cli(home, ['plan-forms', form]);
  assert.equal(result.held[0].reason, 'reconcile');
  const changed = write(join(dir, 'change.json'), {
    transport: 'shared-focus',
    items: [
      { id: 'b'.repeat(24), tab: 1, phase: 'review',
        readback: [{ field: 'employment', expected: [2, 3], observed: [2, 3, 4] }] },
    ],
  });
  const comparison = cli(home, ['plan-forms', changed]);
  assert.deepEqual(comparison.next[0].differences, ['employment']);
  assert.equal(comparison.next[0].action, 'read-back');
  assert.equal(result.authorized, false);
  assert.equal(existsSync(home), false);
});

test('Named directions and mixed type run from CLI without altering the candidate', (t) => {
  const { home, jobs, w } = setup(t);
  const rev = w.db.revision();
  const gallery = cli(home, [
    'designs',
    jobs[0].id,
    '--directions',
    'precision,atlas',
    '--type-from',
    'editorial',
    '--list',
    'dash',
  ]);
  assert.deepEqual(
    gallery.pages.map((p) => p.direction),
    ['precision', 'atlas']
  );
  assert.ok(gallery.pages.every((p) => p.style === 'editorial' && p.list === 'dash'));
  assert.equal(w.db.revision(), rev);
});

test('Node version guard checks 24.14+ floor and prints actionable guidance for humans and AI agents', async () => {
  const { isSupportedNode, nodeVersionMessage, assertSupportedNode } = await import(
    '../src/common/node-version.mjs'
  );
  assert.equal(isSupportedNode('20.18.0'), false);
  assert.equal(isSupportedNode('22.12.0'), false);
  assert.equal(isSupportedNode('24.13.9'), false);
  assert.equal(isSupportedNode('24.14.0'), true);
  assert.equal(isSupportedNode('24.14.1'), true);
  assert.equal(isSupportedNode('25.0.0'), true);
  const msg = nodeVersionMessage('20.18.0');
  assert.match(msg, /Use Node 24\.14 or newer \(detected Node v20\.18\.0\)/);
  assert.match(msg, /node:sqlite/);
  assert.match(msg, /Do not install third-party sqlite packages/);
  assert.match(msg, /ask the user for permission before installing Node 24/);
  assert.throws(() => assertSupportedNode('22.0.0'), (err) => err.code === 'ERR_UNSUPPORTED_NODE_VERSION');
});
