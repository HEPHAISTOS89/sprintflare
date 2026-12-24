import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Workspace } from '../src/campaign/workspace.mjs';
import { beginOnboarding, onboardingReview, suggestDates } from '../src/profile/onboarding.mjs';
import { sample, exampleJob } from '../src/simulation/fixtures.mjs';
import { checkInstall, setupClient } from '../src/interfaces/setup.mjs';
import { clientConfig } from '../src/interfaces/config.mjs';
import { temp } from './support.mjs';

const choose = (choice) => ({ action: 'accept', content: { choice } });
const minimal = () => ({
  name: 'Taylor Example',
  email: 'candidate@example.org',
  entries: [
    {
      id: 'course',
      kind: 'education',
      title: 'Accounting',
      organization: 'Example College',
      dates: '2020 – 2025',
    },
  ],
});
const standard = ({ requestedSchema }) => {
  const choices = requestedSchema.properties.choice.enum;
  return choose(choices.find((c) => ['Review here', 'Continue', 'Activate this local profile'].includes(c)));
};

function fresh(t) {
  const home = join(temp(t), 'My private workspace');
  beginOnboarding(home);
  return home;
}
function inspect(home, read) {
  const w = new Workspace(home, { readOnly: true });
  try {
    return read(w.db);
  } finally {
    w.close();
  }
}
async function connect(t, home, onForm, { inChat = true, name = 'codex_cli', caps, launch } = {}) {
  const options =
    launch ||
    JSON.parse(clientConfig('json', home, { bind: true, onboard: true, 'in-chat': inChat })).mcpServers
      .sprintflare;
  const client = new Client(
    { name, version: 'test' },
    {
      capabilities: caps ?? (onForm ? { elicitation: { form: {} } } : {}),
    }
  );
  const forms = [];
  if (onForm)
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      forms.push(params);
      return onForm(params, forms.length);
    });
  await client.connect(
    new StdioClientTransport({ ...options, stderr: 'pipe', env: { NODE_NO_WARNINGS: '1' } })
  );
  t.after(() => client.close());
  const call = async (tool, args = {}, fails = false, opts) => {
    const result = await client.callTool({ name: 'career_' + tool, arguments: args }, undefined, opts);
    assert.equal(Boolean(result.isError), fails, tool);
    return fails ? result.content[0].text : JSON.parse(result.content[0].text);
  };
  const tools = async () => (await client.listTools()).tools.map((t) => t.name);
  return { call, client, tools, forms, launch: options };
}

test('setup gives a reply in plain language only for missing or unusable details', async (t) => {
  const home = fresh(t);
  const { call } = await connect(t, home, standard);
  const check = (profile) => call('onboard', { profile, checkOnly: true });
  const p = minimal();
  for (const email of [undefined, 'contact at example']) {
    const reply = await check({ ...p, email });
    assert.deepEqual(reply.missing, ['application email']);
    assert.match(reply.question, /email/);
    assert.match(reply.exampleReply, /\[.*email.*\]/i);
    assert.doesNotMatch(JSON.stringify(reply), /contact at|Taylor|name|education|Accounting|resume/i);
  }
  const absent = await check({});
  assert.equal(absent.missing.length, 3);
  assert.match(absent.exampleReply, /name.*email.*title/i);
  const partial = await check({ ...p, entries: [{ id: 'course', title: 'Accounting' }] });
  assert.match(partial.exampleReply, /organization/i);
  assert.doesNotMatch(partial.question + partial.exampleReply, /email|name|kind|Accounting|title/i);
  assert.equal((await call('capabilities')).setup.state, 'needs-profile');
});

test('agent setup checks only missing facts and resumes a draft without widening a legacy connection', async (t) => {
  const home = fresh(t);
  const legacy = await connect(t, home, standard, { inChat: false });
  const { call, client, forms } = await connect(t, home, undefined);
  const { setup, workspaceTag } = await call('capabilities');
  assert.equal(setup.interface, 'current-agent');
  assert.equal(setup.state, 'needs-profile');
  assert.match(setup.exampleReply, /attached resume/);
  assert.match(
    (await client.getPrompt({ name: 'sprintflare_setup' })).messages[0].content.text,
    /missing facts/
  );
  const before = inspect(home, (db) => db.revision());
  const p = minimal();
  const result = await call('onboard', { profile: { ...p, email: undefined }, checkOnly: true });
  assert.deepEqual(result.missing, ['application email']);
  assert.doesNotMatch(JSON.stringify(result), /Taylor|Accounting|candidate@/);
  const complete = await call('onboard', { profile: p, checkOnly: true });
  assert.equal(complete.status, 'ready-to-stage');
  assert.equal(complete.saved, false);
  assert.equal(
    inspect(home, (db) => db.revision()),
    before
  );
  await call('onboard', { profile: p, approved: true }, true);
  const declaration = { confirmed: '2025-05-01', postings: { ['1'.repeat(24)]: 'Employer' } };
  for (const checkOnly of [true, false]) {
    const err = await call(
      'onboard',
      { profile: { ...p, noCurrentConnections: declaration }, checkOnly },
      true
    );
    assert.match(err, /separate from setup/);
  }
  await call('onboard', { profile: p });
  assert.equal((await call('onboard', { profile: {}, checkOnly: true })).status, 'review-existing');
  assert.equal((await call('capabilities')).setup.review, 'unsupported');
  assert.equal((await call('review_setup')).status, 'unsupported');
  assert.equal(forms.length, 0);
  assert(!(await legacy.tools()).includes('career_review_setup'));
  await legacy.call('review_setup', {}, true);
  assert.equal(legacy.forms.length, 0);
  assert.equal((await legacy.call('capabilities')).setup.review, 'not-enabled');
  const returned = await connect(t, home, standard, { name: 'Claude-Code' });
  const read = await returned.call('capabilities');
  assert.equal(read.setup.state, 'review-ready');
  assert.equal(read.workspaceTag, workspaceTag);
  assert.doesNotMatch(JSON.stringify(read), /candidate@|Taylor|Accounting/);
  for (const bad of [
    { approved: true },
    { choice: 'Activate this local profile' },
    { action: 'accept' },
    { profile: p },
  ])
    await returned.call('review_setup', bad, true);
  assert.equal(returned.forms.length, 0);
  assert(!inspect(home, (db) => db.get('profile')));
});

test('agent setup shows complete private pages only in native requests and activates in the same connection', async (t) => {
  const home = fresh(t);
  const { call, tools, forms, launch } = await connect(t, home, standard);
  const profile = sample();
  profile.entries.push({
    id: 'private',
    title: 'Private & confidential',
    kind: 'research',
    organization: 'Museum',
    facts: [
      { id: 'restricted', text: 'Analyzed rare books.', allowed: 'internal', source: 'Library notebook' },
    ],
  });
  const policy = {
    level: 1,
    maxDrafts: 17,
    titles: ['Service designer', 'Backend Engineer'],
    avoidCompanies: ['Ignored Business'],
  };
  const initial = await call('capabilities');
  assert.equal(initial.execution.chromeReview, false);
  assert.equal((await call('review_setup')).status, 'needs-profile');
  assert.equal(forms.length, 0);
  const draft = await call('onboard', { profile, policy });
  const result = await call('review_setup');
  assert.deepEqual([result.status, result.initialized, result.submitted], ['active', true, false]);
  assert.doesNotMatch(
    JSON.stringify([draft, result]),
    /Maya|Museum|Service designer|Library notebook|@example/
  );
  assert.doesNotMatch(forms[0].message, /Maya|Museum|Service designer|Library notebook|@example/);
  assert(forms.length >= 3);
  const rendered = forms
    .slice(1)
    .map((f) => f.message)
    .join('\n');
  for (const term of [
    profile.name,
    'Museum',
    'Library notebook',
    'Internal only',
    'Ignored Business',
    'Service designer',
    '17',
  ])
    assert(rendered.includes(term), term);
  assert(
    forms.every(
      (f) => f.mode === 'form' && f.message.length < 4200 && !f.requestedSchema.properties.choice.default
    )
  );
  assert(
    forms
      .slice(0, -1)
      .every((f) => !f.requestedSchema.properties.choice.enum.includes('Activate this local profile'))
  );
  const read = await call('capabilities');
  assert.equal(read.setup.state, 'active');
  assert.equal(read.workspaceTag, initial.workspaceTag);
  assert.equal(read.execution.chromeReview, true);
  assert(!read.allowImport && !read.allowRefresh && !read.execution.submitsDirectly && !read.execution.host);
  const after = await tools();
  assert(
    after.includes('career_browser_status') &&
      !after.includes('career_onboard') &&
      !after.includes('career_review_setup')
  );
  assert.equal(
    inspect(home, (db) => db.get('profile').email),
    profile.email
  );
  await call('context');
  const w = new Workspace(home);
  try {
    w.ingest([exampleJob(0, { questions: false })]);
  } finally {
    w.close();
  }
  assert.equal((await call('prepare', { limit: 1 })).packets[0].pages, 1);
  const second = await connect(t, home, standard, { name: 'cursor', launch });
  assert.equal((await second.call('capabilities')).setup.state, 'active');
  assert(!(await second.tools()).includes('career_review_setup'));
  assert.equal(second.forms.length, 0);
});

test('agent setup treats declines, malformed decisions, cancellation and client errors as no approval', async (t) => {
  const home = fresh(t);
  let mode;
  const { call, forms } = await connect(t, home, (f) => {
    if (f.requestedSchema.properties.choice.enum.includes('Review here'))
      return mode === 'private' ? { action: 'decline' } : choose('Review here');
    if (mode === 'exception') throw Error('Never echo private details: candidate@example.org');
    return mode;
  });
  const draft = await call('onboard', { profile: minimal() });
  const revision = inspect(home, (db) => db.revision());
  for (const bad of [
    'private',
    { action: 'cancel' },
    { action: 'decline', content: { choice: 'Activate this local profile' } },
    { action: 'accept' },
    choose('yes'),
    { action: 'accept', content: { choice: 'Activate this local profile', extra: true } },
    choose('Keep draft for later'),
    'exception',
  ]) {
    mode = bad;
    const result = await call('review_setup');
    assert.equal(result.status, 'paused');
    assert.doesNotMatch(JSON.stringify(result), /candidate@|Accounting/);
    if (bad === 'private') assert.equal(forms.length, 1);
    assert.equal(
      inspect(home, (db) => db.revision()),
      revision
    );
    assert.equal(
      inspect(home, (db) => db.get('intake').id),
      draft.id
    );
    assert(!inspect(home, (db) => db.get('profile')));
  }
});

test('agent setup keeps date choices and personal corrections separate from final activation', async (t) => {
  const home = fresh(t);
  let replies = ['Review here', 'Use proposed dates', 'Keep draft for later'];
  const { call, forms } = await connect(t, home, () => choose(replies.shift()));
  const draft = await call('onboard', { profile: minimal() });
  const w = new Workspace(home);
  try {
    suggestDates(w.db, { draft: draft.id, entry: 'course', before: '2020 – 2025', after: '2021 – 2025' });
  } finally {
    w.close();
  }
  assert.equal((await call('review_setup')).status, 'paused');
  assert.match(forms[1].message, /2020 – 2025[\s\S]+2021 – 2025/);
  assert.match(forms.at(-1).message, /2021 – 2025/);
  const read = () => inspect(home, (db) => onboardingReview(db, true));
  const corrected = read();
  assert.notEqual(corrected.pending.id, draft.id);
  assert(!corrected.needsDateReview);
  assert.equal(corrected.profile.entries[0].dates, '2021 – 2025');
  const edit = ['Review here', 'Correct a detail', 'Email'];
  replies = [...edit, 'not an email'];
  assert.equal((await call('review_setup')).status, 'invalid-correction');
  assert.deepEqual(read(), corrected);
  replies = [...edit, 'authorized@example.org'];
  const saved = await call('review_setup');
  assert.equal(saved.status, 'corrected');
  assert(!saved.initialized);
  assert.doesNotMatch(JSON.stringify(saved), /authorized@/);
  assert.notEqual(read().pending.id, corrected.pending.id);
  assert.equal(read().profile.email, 'authorized@example.org');
  assert.deepEqual(read().profile.entries, corrected.profile.entries);
  replies = ['Review here', 'Activate this local profile'];
  assert((await call('review_setup')).initialized);
  assert.equal(
    inspect(home, (db) => db.get('profile').email),
    'authorized@example.org'
  );
});

test('agent setup rejects a stale cross-client decision, suppresses overlapping screens and guards discard', async (t) => {
  const home = fresh(t);
  let resolve, notify;
  const shown = new Promise((r) => {
    notify = r;
  });
  const pending = new Promise((r) => {
    resolve = r;
  });
  const primary = await connect(t, home, (_, n) => {
    if (n === 1) return choose('Review here');
    notify();
    return pending;
  });
  const draft = await primary.call('onboard', { profile: minimal() });
  const running = primary.call('review_setup', {}, true);
  await shown;
  assert.equal((await primary.call('review_setup')).status, 'in-progress');
  let replies = ['Review here', 'Discard this draft', 'Keep draft for later'];
  const other = await connect(t, home, () => choose(replies.shift()), { name: 'Claude-Code' });
  assert.equal((await other.call('review_setup')).status, 'paused');
  assert.equal(
    inspect(home, (db) => db.get('intake').id),
    draft.id
  );
  replies = ['Review here', 'Discard this draft', 'Discard this draft'];
  assert.equal((await other.call('review_setup')).status, 'discarded');
  const newDraft = await other.call('onboard', { profile: minimal() });
  assert.notEqual(newDraft.id, draft.id);
  resolve(choose('Activate this local profile'));
  assert.match(await running, /changed/);
  assert(!inspect(home, (db) => db.get('profile')));
  assert.equal(
    inspect(home, (db) => db.get('intake').id),
    newDraft.id
  );
});

test('agent setup never replays a cancelled request or grants a URL-only host a review', async (t) => {
  const home = fresh(t);
  const controller = new AbortController();
  let shown;
  const ready = new Promise((r) => {
    shown = r;
  });
  let finish;
  const answers = new Promise((r) => {
    finish = r;
  });
  const { call } = await connect(t, home, (_, n) => {
    if (n === 1) return choose('Review here');
    shown();
    return answers;
  });
  await call('onboard', { profile: minimal() });
  const request = call('review_setup', {}, false, { signal: controller.signal });
  await ready;
  controller.abort();
  await assert.rejects(request);
  finish(choose('Activate this local profile'));
  const urlOnly = await connect(t, home, standard, { caps: { elicitation: { url: {} } } });
  assert.equal((await urlOnly.call('review_setup')).status, 'unsupported');
  assert(!urlOnly.forms.length);
  assert.equal((await call('capabilities')).setup.state, 'review-ready');
  assert(!inspect(home, (db) => db.get('profile')));
});

test('bound host closes idle storage, keeps a private draft through an outage and refuses a replacement or copy', async (t) => {
  const dir = temp(t),
    home = join(dir, 'volume'),
    backup = join(dir, 'offline');
  beginOnboarding(home);
  const { call } = await connect(t, home, standard);
  const original = await call('capabilities');
  const draft = await call('onboard', { profile: minimal() });
  const data = join(home, 'campaign.sqlite'),
    bytes = readFileSync(data);
  renameSync(home, backup);
  assert.match(await call('capabilities', {}, true), /unavailable/);
  await call('onboard', { profile: minimal() }, true);
  assert(!existsSync(home));
  mkdirSync(home, { mode: 0o700 });
  copyFileSync(join(backup, 'campaign.sqlite'), data);
  chmodSync(data, 0o600);
  assert.match(await call('capabilities', {}, true), /unavailable/);
  assert.deepEqual(readFileSync(data), bytes);
  renameSync(home, join(dir, 'copy'));
  beginOnboarding(home);
  assert.match(await call('capabilities', {}, true), /unavailable/);
  assert(!inspect(home, (db) => db.get('intake')));
  renameSync(home, join(dir, 'other'));
  renameSync(backup, home);
  const restored = await call('capabilities');
  assert.equal(restored.workspaceTag, original.workspaceTag);
  assert.equal(restored.setup.state, 'review-ready');
  assert.deepEqual(readFileSync(data), bytes);
  assert.equal(
    inspect(home, (db) => db.get('intake').id),
    draft.id
  );
  assert((await call('review_setup')).initialized);
});

test('bound host does not repair corrupt storage or replay a write after recovery', async (t) => {
  const home = fresh(t);
  const { call } = await connect(t, home, standard);
  await call('capabilities');
  const file = join(home, 'campaign.sqlite');
  const good = readFileSync(file);
  const garbage = Buffer.from('synthetic damage to private test data only');
  writeFileSync(file, garbage);
  assert.match(await call('onboard', { profile: minimal() }, true), /could not be verified/);
  assert.deepEqual(readFileSync(file), garbage);
  writeFileSync(file, good);
  assert.equal((await call('capabilities')).setup.state, 'needs-profile');
  assert.equal(
    inspect(home, (db) => db.get('intake')),
    undefined
  );
});

test('in-chat kits require a single explicit bound connection; rechecks prevent permission drift', async (t) => {
  const dir = temp(t),
    home = join(dir, 'applicant');
  const options = { onboard: true, 'in-chat': true };
  assert.throws(() => clientConfig('json', home, { 'in-chat': true }), /first-use/);
  await assert.rejects(setupClient('all', undefined, home, options), /one trusted/);
  await assert.rejects(
    setupClient('codex', undefined, home, { ...options, 'allow-import': true }),
    /additional/
  );
  assert(!existsSync(home));
  const kit = await setupClient('claude', join(dir, 'client folder'), home, options);
  assert(kit.checked.inChat && kit.checked.onboarding);
  assert.equal(kit.checked.prompts, 3);
  assert.equal(kit.checked.tools, 30);
  assert.match(readFileSync(join(kit.folder, 'CONNECT.md'), 'utf8'), /stay|conversation/i);
  await assert.rejects(checkInstall('claude', kit.folder, home), /configuration changed/);
  const checked = await checkInstall('claude', kit.folder, home, true);
  assert(checked.inChat && !checked.hostRuntimeVerified);
  const { call } = await connect(t, home, standard, {
    launch: JSON.parse(readFileSync(join(kit.folder, kit.configuration))).mcpServers.sprintflare,
  });
  await call('onboard', { profile: minimal() });
  assert.equal((await checkInstall('claude', kit.folder, home, true)).state, 'awaiting-review');
  await call('review_setup');
  assert.equal((await checkInstall('claude', kit.folder, home, true)).state, 'active');
});

test('agent setup imports only a separately selected, personally reviewed history and never retries it', async (t) => {
  const { normalize } = await import('../src/discovery/jobs.mjs');
  const { hash } = await import('../src/common/safety.mjs');
  const { candidate } = await import('../src/profile/schema.mjs');
  const dir = temp(t),
    home = join(dir, 'profile'),
    file = join(dir, 'private history.json');
  const options = { onboard: true, 'in-chat': true, handoff: file };
  assert.throws(
    () => clientConfig('json', home, { onboard: true, bind: true, handoff: file }),
    /separate file/
  );
  const kit = await setupClient('json', join(dir, 'history kit'), home, options);
  assert(kit.checked.historyReview);
  await assert.rejects(checkInstall('json', kit.folder, home, true), /configuration changed/);
  assert((await checkInstall('json', kit.folder, home, true, file)).inChat);
  const launch = JSON.parse(readFileSync(join(kit.folder, kit.configuration))).mcpServers.sprintflare;
  let mode = 'decline';
  const { call, forms } = await connect(
    t,
    home,
    (f) => {
      const items = f.requestedSchema.properties.choice.enum;
      if (items.includes('Import this history locally')) {
        if (mode === 'decline') return { action: 'decline' };
        if (mode === 'swap')
          writeFileSync(
            file,
            JSON.stringify({ ...doc, events: [{ ...doc.events[0], document: '4'.repeat(64) }] })
          );
        return choose('Import this history locally');
      }
      return standard(f);
    },
    { launch }
  );
  assert.equal((await call('review_history')).status, 'needs-profile');
  assert(!forms.length);
  await call('onboard', { profile: minimal() });
  assert((await call('review_setup')).initialized);
  assert(!forms.some((f) => f.message.includes('Prior applications')));
  assert.equal(
    inspect(home, (db) => db.values('jobs').length),
    0
  );
  const waiting = await call('capabilities');
  assert.equal(waiting.personalReview.status, 'awaiting-history');
  assert.doesNotMatch(JSON.stringify(waiting.setup), /kind posting|found a role/);
  await call('review_history', { file, approved: true }, true);
  assert.equal(forms.length, 2);
  const row = {
    company: 'Quiet Office',
    title: 'Analyst',
    url: 'https://careers.example.org/1',
    status: 'unknown',
  };
  const { id, version } = normalize(row);
  const doc = {
    listings: [row],
    workspace: inspect(home, (db) => db.workspaceId),
    profileHash: hash(candidate(minimal())),
    events: [
      {
        id,
        version,
        seq: 1,
        document: '3'.repeat(64),
        observedAt: '2025-10-01T12:00:00Z',
        kind: 'portal-receipt',
      },
    ],
  };
  writeFileSync(file, JSON.stringify({ ...doc, profileHash: '0'.repeat(64) }), { mode: 0o600 });
  assert.equal((await call('review_history')).status, 'mismatch');
  writeFileSync(file, JSON.stringify(doc));
  assert.equal((await call('review_history')).status, 'paused');
  assert.match(forms.at(-1).message, /Quiet Office/);
  assert.doesNotMatch(forms.at(-1).message, /https:|example\.org\/|[a-f0-9]{64}/);
  mode = 'swap';
  assert.equal((await call('review_history')).status, 'changed');
  assert.equal(
    inspect(home, (db) => db.values('jobs').length),
    0
  );
  mode = 'accept';
  const outcome = await call('review_history');
  assert(outcome.imported && !outcome.submitted);
  assert.equal(outcome.report.received, 1);
  assert(!outcome.report.verifiedByEngine && !outcome.report.sentByEngine);
  assert.doesNotMatch(JSON.stringify(outcome), /Quiet Office|example\.org/);
  assert.equal(
    inspect(home, (db) => db.get('profile').noCurrentConnections),
    undefined
  );
  assert.equal(
    inspect(home, (db) => db.get('tracks', id).state),
    'already-applied'
  );
  const count = forms.length;
  assert.equal((await call('review_history')).status, 'already-populated');
  assert.equal(forms.length, count);
  assert.equal(
    inspect(home, (db) => db.values('jobs').length),
    1
  );
});

test('agent setup refuses an unjournaled change before saving the reviewed profile', async (t) => {
  const { DatabaseSync } = await import('node:sqlite');
  const home = fresh(t);
  const { call } = await connect(t, home, (form) => {
    if (form.requestedSchema.properties.choice.enum.includes('Activate this local profile')) {
      const raw = new DatabaseSync(join(home, 'campaign.sqlite'));
      try {
        raw
          .prepare(
            "UPDATE records SET value = json_set(value,'$.profile.name',?) WHERE collection = 'intake'"
          )
          .run('Changed Person');
      } finally {
        raw.close();
      }
    }
    return standard(form);
  });
  await call('onboard', { profile: minimal() });
  assert.match(await call('review_setup', {}, true), /changed/);
  assert(!inspect(home, (db) => db.get('profile')));
});

test('bound host tolerates storage absent at client startup without creating data or accepting a different binding', async (t) => {
  const dir = temp(t),
    home = join(dir, 'active'),
    original = join(dir, 'original');
  beginOnboarding(home);
  const launch = JSON.parse(clientConfig('json', home, { bind: true, onboard: true, 'in-chat': true }))
    .mcpServers.sprintflare;
  const tag = inspect(home, (db) => db.workspaceId.slice(0, 12));
  renameSync(home, original);
  const { call, forms } = await connect(t, home, standard, { launch });
  assert.match(await call('capabilities', {}, true), /original private workspace/);
  await call('onboard', { profile: minimal() }, true);
  assert(!existsSync(home));
  beginOnboarding(home);
  assert.match(await call('capabilities', {}, true), /original private workspace/);
  assert(!inspect(home, (db) => db.get('intake')));
  renameSync(home, join(dir, 'other'));
  renameSync(original, home);
  const caps = await call('capabilities');
  assert.equal(caps.workspaceTag, tag);
  assert.equal(caps.setup.state, 'needs-profile');
  assert(!forms.length);
  await call('onboard', { profile: minimal() });
  assert((await call('review_setup')).initialized);
});

test('in-chat kits reject an altered onboarding guide even with a matching edited manifest', async (t) => {
  const { hash } = await import('../src/common/safety.mjs');
  const dir = temp(t),
    home = join(dir, 'profile');
  const kit = await setupClient('codex', join(dir, 'client'), home, { onboard: true, 'in-chat': true });
  const path = join(kit.folder, 'CONNECT.md'),
    record = join(kit.folder, 'check.json');
  const check = JSON.parse(readFileSync(record));
  writeFileSync(path, 'An untrusted replacement guide');
  check.manifest['CONNECT.md'] = hash(readFileSync(path));
  writeFileSync(record, JSON.stringify(check));
  await assert.rejects(checkInstall('codex', kit.folder, home, true), /guide differs/);
  assert(!inspect(home, (db) => db.get('intake')));
});

test('guided agent stays on the same tag from activation to a reviewed posting, memory and resume without another interface', async (t) => {
  const home = fresh(t);
  const handle = ({ requestedSchema: { properties } }) => {
    if (properties.choice)
      return choose(
        properties.choice.enum.at(-1) === 'Discard this draft'
          ? properties.choice.enum.find((c) => ['Continue', 'Activate this local profile'].includes(c))
          : properties.choice.enum.at(-1)
      );
    if (properties.checked)
      return {
        action: 'accept',
        content: {
          company: 'Test Cargo',
          title: 'Backend Engineer',
          location: 'Austin, TX',
          url: 'https://careers.example.org/job/4301',
          description: 'Build reliable services. Required: Python, PostgreSQL and REST APIs.',
          checked: 'Yes',
        },
      };
    return { action: 'cancel' };
  };
  const { call, forms, launch, tools } = await connect(t, home, handle);
  const initial = await call('capabilities');
  assert.equal(initial.personalReview.status, 'awaiting-profile');
  assert((await tools()).includes('career_review'));
  await call('review', { kind: 'websites' }, true);
  assert.equal(forms.length, 0);
  await call('onboard', { profile: sample(), policy: { level: 1 } });
  assert.equal((await call('review_setup')).initialized, true);
  const active = await call('capabilities');
  assert.equal(active.personalReview.status, 'available');
  assert.equal(active.workspaceTag, initial.workspaceTag);
  assert(!active.allowImport && !active.execution.submitsDirectly);
  const proposed = await call('suggest', {
    proposal: { source: 'other', kind: 'preferences', changes: { layout: 'timeline' } },
  });
  const changed = await call('review', { kind: 'proposals', ids: [proposed.id] });
  assert.equal(changed.status, 'accepted');
  assert.match(active.setup.next, /career_review with kind posting/);
  const role = await call('review', { kind: 'posting' });
  assert.equal(role.saved, 1);
  const reopened = await connect(t, home, handle, { launch, name: 'claude' });
  assert.equal((await reopened.call('capabilities')).workspaceTag, active.workspaceTag);
  assert.equal((await reopened.call('memory')).pending.length, 0);
  assert.equal((await reopened.call('memory')).preferences.layout, 'timeline');
  assert.equal((await reopened.call('inspect', { id: role.id })).company, 'Test Cargo');
  const cv = await reopened.call('resume', { id: role.id });
  assert.equal(cv.pages, 1);
  assert.equal(cv.style.layout, 'timeline');
  assert.equal(cv.verdict, 'review');
  assert.deepEqual(cv.holds, ['No form snapshot; check the employer requirements.']);
  assert.match(cv.location, /--home/);
  assert.doesNotMatch(cv.location, /\/Users\/|\/private\//);
  assert.deepEqual((await reopened.call('resume', { id: role.id })).holds, cv.holds);
  assert.match(await reopened.call('review', { kind: 'packet', ids: [role.id] }, true), /No form snapshot/);
  assert.equal(
    forms.filter((f) => /Open this review/.test(f.requestedSchema.properties.choice?.title)).length,
    2
  );
  assert.ok(forms.every((f) => f.message.length < 4200 && !f.message.includes('Studio')));
});

test('a held packet names whole reasons within the error limit and a closed role is not sent back to career_resume', async (t) => {
  const home = fresh(t);
  const { call } = await connect(t, home, ({ requestedSchema: { properties } }) => {
    if (properties.checked)
      return {
        action: 'accept',
        content: {
          company: 'Test Cargo',
          title: 'Backend Engineer',
          location: 'Austin, TX',
          url: 'https://careers.example.org/job/4302',
          description:
            'Required: Python, PostgreSQL, Rust and Kubernetes. Professional references required. We do not sponsor visas. Fluent German required. A cover letter is required.',
          checked: 'Yes',
        },
      };
    const choices = properties.choice?.enum;
    if (!choices) return { action: 'cancel' };
    return choose(
      choices.find((c) =>
        ['Review here', 'Continue', 'Activate this local profile', 'already-applied'].includes(c)
      ) ?? choices.at(-1)
    );
  });
  await call('onboard', { profile: sample(), policy: { level: 1 } });
  assert((await call('review_setup')).initialized);
  const { id } = await call('review', { kind: 'posting' });
  await assert.doesNotReject(call('inspect', { id }));
  assert.match(await call('review', { kind: 'packet', ids: [id] }, true), /career_resume first/);
  const { holds } = await call('resume', { id });
  assert(holds.length >= 5, JSON.stringify(holds));
  const message = await call('review', { kind: 'packet', ids: [id] }, true);
  assert(message.length < 230, message);
  assert.match(message, / \| \d+ more\. Full list: career_resume holds\.$/);
  const [, total, listed] = message.match(/Open holds \((\d+)\): (.*)\. Full list/);
  const reasons = listed.split(' | ');
  assert.equal(Number(total), holds.length);
  assert.equal(reasons.length - 1 + parseInt(reasons.at(-1)), holds.length);
  for (const r of reasons.slice(0, -1)) assert(holds.some((h) => h.replace(/\.$/, '') === r), r);
  assert.equal((await call('review', { kind: 'track', ids: [id] })).saved, 1);
  const closed = await call('review', { kind: 'packet', ids: [id] }, true);
  assert.match(closed, /set aside/);
  assert.equal(closed, await call('resume', { id }, true));
});
