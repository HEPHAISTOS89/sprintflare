import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBridge, executionStamp, normalize, resolveQuestions, resumeCampaign, Workspace } from '../src/index.mjs';
import { setup } from './support.mjs';
import { basicFields } from '../src/simulation/fixtures.mjs';

import { createChromeKit } from '../src/browser/kit.mjs';
import { frame, messages } from '../src/browser/native.mjs';
import { identify, nextPosting } from '../src/browser/identity.mjs';
import { contactEvidence } from '../src/profile/contact.mjs';
import { mailboxProof } from '../src/browser/extension/identity.js';
import { pageOperation } from '../src/browser/extension/inspect.js';
import { hash } from '../src/common/safety.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const select = (label) => ({ label, type: 'radio', options: ['Yes', 'No'], required: true });
const choices = [
  select('Are you open to being considered for other roles?'),
  select('Can we keep your application for 12 months and reach out if we find roles that fit your skills and experience?'),
  select('Are you currently or have been a Driver, delivered with Example Eats, and/or delivered with Example Freight?'),
];
const basic = basicFields().slice(0, 3);
const offer = (n, changes = {}) => normalize({
  title: 'Backend Engineer Intern, Summer 2027', company: 'Example', country: 'US',
  location: 'Austin, TX', url: 'https://jobs.example.org/jobs/' + n,
  fields: basic, employment: 'internship', status: 'open', login: 'none',
  description: 'Build shipment services, prevent duplicate events and verify recovery after a retry. Required: Python, PostgreSQL and REST APIs. Preferred: Docker and Testing.',
  ...changes,
});

async function client(t, w, portal) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const bridge = createBridge(w, { bound: true, portal });
  const c = new Client({ name: 'test', version: '1.0.0' });
  await bridge.connect(right);
  await c.connect(left);
  t.after(async () => { await c.close(); await bridge.close(); });
  const tools = (await c.listTools()).tools;
  return { tools, call: async (name, args, fails = false) => {
    const result = await c.callTool({ name: 'career_' + name, arguments: args });
    assert.equal(!!result.isError, fails, name);
    if (!fails) return JSON.parse(result.content[0].text);
  } };
}

function permissions(w) {
  const grants = new Map();
  return {
    grant(id, action) { return grants.get(id + action); },
    allow(id, ...actions) {
      const state = w.state();
      const job = state.jobs.find((j) => j.id === id);
      for (const a of actions) grants.set(id + a, {
        stamp: executionStamp(state, job, a), expires: new Date(Date.now() + 60000).toISOString(),
      });
    },
  };
}

test('Scoped employer choices survive restart, apply once and change only matching answers', async (t) => {
  const two = [1, 2].map((n) => offer(n, { fields: choices }));
  const ids = two.map((j) => j.id);
  const { w, home } = setup(t, { jobs: two });
  const { call } = await client(t, w);
  const q = await call('resolve_questions', { ids });
  assert.equal(q.groups.length, 3);
  assert.equal(q.repeatedAvoided, 3);
  assert(q.groups.every((g) => g.kind === 'employer-choice'));
  const values = q.groups.map(({ key, wording }) => ({ key, value: !wording.includes('driver') }));
  const suggestion = await call('learn_from_execution', values[0]);
  assert(suggestion.pending);
  assert.equal(w.state().decisions.length, 0);
  w.review(suggestion.id, 'accept', true);
  w.answer(values.slice(1), true);
  const reopened = new Workspace(home);
  t.after(() => reopened.close());
  const grouped = resolveQuestions(reopened, ids);
  assert.equal(grouped.groups.length, 0);
  assert(grouped.items.every((x) => x.reused === 3));
  const changed = offer(3, { fields: [select(choices[1].label.replace('12 months', '24 months'))] });
  const newJobs = [changed, offer(4, { tenant: 'tenantB', fields: choices }),
    offer(5, { title: 'Backend Engineer Intern, Summer 2028', fields: choices }),
    offer(6, { fields: choices, company: 'Another' }),
    offer(7, { fields: choices, url: 'https://other.example.org/job/7' }),
    offer(8, { fields: choices, country: 'CA', location: 'Toronto, Canada' })];
  reopened.ingest(newJobs);
  assert(resolveQuestions(reopened, newJobs.map((j) => j.id)).items.every((r) => r.reused === 0));
  reopened.answer([{ ...values[0], value: !values[0].value }], true);
  const packet = reopened.run({ persist: false }).results.find((r) => r.id === ids[1]);
  assert.equal(packet.fields.find((f) => f.source === 'decision.' + values[0].key).value,
    values[0].value ? 'No' : 'Yes');
});

test('Repeated school facts group, while transcription stays personal and branch answers stay local', (t) => {
  const fields = [
    { label: 'High School Name', type: 'long', required: true },
    { label: 'Year of High School Graduation', type: 'select', required: true, options: ['2020', '2021', 'Other'] },
    select('Do you consent to transcription of your interview?'),
    choices[0], { ...choices[1], when: { field: 3, equals: 'Yes' } },
  ];
  const jobs = [offer(1, { fields }), offer(2, { fields })];
  const { w } = setup(t, { jobs });
  {
    const ids = jobs.map((j) => j.id);
    const result = resolveQuestions(w, ids);
    assert.deepEqual(result.groups.map((g) => g.kind).sort(), ['employer-choice', 'school-name', 'school-year']);
    assert(result.items.every((r) => r.manual.includes(2)));
    w.answer([{ key: result.groups.find((g) => g.kind === 'employer-choice').key, value: true }], true);
    const next = resolveQuestions(w, ids);
    assert.equal(next.groups.filter((g) => g.jobIds.length === 1).length, 2);
  }
});

test('Default MCP exposes honest handoffs and never takes an authority, credential or URL from a tool', async (t) => {
  const jobs = [offer(1, { login: 'existing' }), offer(2), offer(3, { fields: [
    { label: 'Provide two professional references', required: true },
  ] })];
  const { w } = setup(t, { jobs });
  const { call } = await client(t, w);
  const { id } = jobs[1];
  const revision = w.db.revision();
  const result = await call('resume_campaign', {});
  assert.equal(result.items[0].id, id);
  assert.equal(result.totals.references, 1);
  for (const action of ['account_status', 'authenticate', 'verify_email', 'fill_form',
    'validate_application', 'submit_application', 'verify_submission']) {
    assert.equal((await call(action, { id })).status, 'host-required');
    await call(action, { id, approved: true, code: 'not-a-code' }, true);
  }
  await call('scan_forms', { ids: [id], source: 'public' }, true);
  await call('scan_forms', { ids: [id], url: jobs[1].url }, true);
  await call('resolve_questions', { ids: [id, id] }, true);
  assert.equal(w.db.revision(), revision);
  assert.throws(() => createBridge(w, { portal: permissions(w) }), /bound/);
});

test('Host scans bind the posting, refuse untrusted controls, and isolate account permissions', async (t) => {
  const jobs = [offer(1, { login: 'existing', fields: [] }), offer(2, { fields: [] }), offer(3, { fields: [] })];
  const { w } = setup(t, { jobs });
  const ids = jobs.map((j) => j.id);
  const [id] = ids;
  const host = {
    ...permissions(w),
    scan: async ({ id }) => ({ posting: id === ids[1] ? ids[0] : id,
      fields: id === ids[2] ? [{ label: 'Password', required: true }] : choices }),
    account_status: async () => ({ posting: id, identityMatched: true, status: 'signed-out' }),
    authenticate: async () => ({ posting: id, identityMatched: false, status: 'authenticated' }),
    verify_email: async () => { throw Error('hidden-mail-content'); },
  };
  for (const key of ids) host.allow(key, 'scan');
  const { call } = await client(t, w, host);
  const result = await call('scan_forms', { ids, source: 'host' });
  assert.deepEqual(result.items.map((i) => i.status).sort(), ['captured', 'unverified', 'unverified']);
  assert.equal((await call('resolve_questions', { ids })).groups.length, 3);
  assert.equal((await call('account_status', { id })).status, 'not-authorized');
  host.allow(id, 'account_status', 'authenticate', 'verify_email');
  assert.equal((await call('account_status', { id })).status, 'signed-out');
  assert.equal((await call('authenticate', { id })).status, 'manual');
  assert.deepEqual(await call('verify_email', { id }), { id, status: 'unverified' });
  const proof = { posting: id, identityMatched: true, status: 'verified', senderMatched: true,
    recipientMatched: true, purposeMatched: true };
  host.verify_email = async () => proof;
  assert.equal((await call('verify_email', { id })).status, 'manual');
  proof.freshSingleMatch = true;
  assert.equal((await call('verify_email', { id })).status, 'verified');
  assert.equal(w.db.get('jobs', ids[2]).fields.length, 0);
  assert.equal(w.db.get('jobs', ids[1]).fields.length, 0);
});

test('Durable dispatch locks before the host call, rejects drift and survives an uncertain return', async (t) => {
  const job = offer(1), { id } = job;
  const { w, home } = setup(t, { jobs: [job] });
  let submitted = 0, page, receipt, fields = job.fields;
  const host = {
    ...permissions(w),
    scan: async () => ({ posting: id, fields }),
    fill_form: async (_, input) => { page = structuredClone(input); },
    validate_application: async () => page,
    submit_application: async () => {
      assert.equal(w.db.get('host', id).phase, 'pending');
      submitted++;
      throw Error('transport interrupted');
    },
    verify_submission: async () => receipt,
  };
  const { call, tools } = await client(t, w, host);
  assert(tools.find((x) => x.name === 'career_submit_application').annotations.destructiveHint);
  host.allow(id, 'fill_form');
  assert.equal((await w.resume(id)).verdict, 'ready-for-review');
  assert.equal((await call('fill_form', { id })).status, 'not-authorized');
  host.allow(id, 'fill_form', 'validate_application', 'submit_application');
  assert.equal((await call('fill_form', { id })).status, 'filled');
  assert.equal((await call('validate_application', { id })).status, 'validated');
  page.controls[2].values[0][0] ^= 1;
  assert.equal((await call('submit_application', { id })).status, 'mismatch');
  page.controls[2].values[0][0] ^= 1;
  fields = [...job.fields, choices[0]];
  assert.equal((await call('submit_application', { id })).status, 'rescan');
  assert.equal(submitted, 0);
  fields = job.fields;
  const attempts = await Promise.all([call('submit_application', { id }), call('submit_application', { id }, true)]);
  assert.equal(attempts[0].status, 'reconcile');
  assert.equal(submitted, 1);
  const reopened = new Workspace(home);
  t.after(() => reopened.close());
  assert.equal(resumeCampaign(reopened).totals.reconcile, 1);
  const fresh = (await client(t, reopened, host)).call;
  assert.equal((await fresh('submit_application', { id })).status, 'reconcile');
  host.allow(id, 'verify_submission');
  receipt = { posting: id, version: job.version, identityMatched: true, document: 'wrong', received: true };
  assert.equal((await fresh('verify_submission', { id })).status, 'reconcile');
  receipt.document = w.state().packets[id].hashes['Resume.pdf'];
  assert.equal((await fresh('verify_submission', { id })).status, 'received');
  assert.equal((await call('submit_application', { id })).status, 'received');
  assert.equal(submitted, 1);
  assert.equal(w.observed(id).item.phase, 'received');
});

test('Native host reads a real browser page, checks the PDF and dispatches just one intercepted POST', async (t) => {
  const { launchLocalBrowser } = await import('./browser.mjs');
  const { nativeFormPortal, inspectNativeForm } = await import('../src/interfaces/native-form.mjs');
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const job = offer(9, { fields: [...basic, { label: 'Send me job updates', type: 'checkbox', required: false }] });
  const { w } = setup(t, { jobs: [job] });
  const { id } = job;
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const html = '<h1>' + job.title + '</h1><form action="/submit" method="post" enctype="multipart/form-data">' +
    '<label for="a">Full name</label><input name="name" required id="a">' +
    '<label for="b">Email address</label><input name="email" required type="email" id="b">' +
    '<label for="c">Resume</label><input name="pdf" type="file" required id="c">' +
    '<label for="d">Send me job updates</label><input name="news" type="checkbox" id="d">' +
    '<button type="submit">Submit application</button></form>';
  const posts = [];
  await page.route('**/*', async (route) => {
    const r = route.request();
    if (r.url() === job.url && r.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: html });
    if (r.url() === 'https://jobs.example.org/submit' && r.method() === 'POST') {
      posts.push(r.postDataBuffer());
      return route.fulfill({ contentType: 'text/html', body: '<p>Received</p>' });
    }
    return route.abort();
  });
  await page.goto(job.url);
  const { seal } = await inspectNativeForm(page, job);
  const permissionsForPage = permissions(w);
  const adapter = nativeFormPortal({ lookup: () => ({ page, job, seal }), grant: permissionsForPage.grant });
  const { call } = await client(t, w, adapter);
  await w.resume(id);
  permissionsForPage.allow(id, 'fill_form', 'validate_application', 'submit_application');
  await page.locator('#b').fill('unrelated@example.org');
  assert.equal((await call('fill_form', { id })).status, 'unverified');
  assert.equal(await page.locator('#a').inputValue(), '');
  await page.locator('#b').fill('');
  assert.equal((await call('fill_form', { id })).status, 'filled');
  await page.locator('#d').check();
  assert.equal((await call('submit_application', { id })).status, 'mismatch');
  await page.locator('#d').uncheck();
  await page.locator('form').evaluate((f) => f.setAttribute('action', '/new-destination'));
  assert.equal((await call('submit_application', { id })).status, 'unverified');
  assert.equal(posts.length, 0);
  await page.locator('form').evaluate((f) => f.setAttribute('action', '/submit'));
  assert.equal((await call('validate_application', { id })).status, 'validated');
  assert.equal((await call('submit_application', { id })).status, 'reconcile');
  assert.equal((await call('submit_application', { id })).status, 'reconcile');
  assert.equal(posts.length, 1);
  assert(posts[0].includes(Buffer.from('%PDF-')));
  assert(!posts[0].includes(Buffer.from('name="news"')));
});

test('A confirmed batch has no blanket effect on external, former or financial connections', async (t) => {
  const { sample } = await import('../src/simulation/fixtures.mjs');
  const known = [
    select('Do you know anyone at Example?'),
    select('Do you have any family members working at Example?'),
    select('Are you related to anyone who works at Example?'),
  ];
  const jobs = [offer(12, { fields: [...known,
    select('Do you know anyone at Example or an affiliate?'),
    select('Do you know anyone at Vendor?'),
    select('Do you have any family members working at Example or who previously worked there?'),
    select('Do you have any financial interests at Example?'),
    select('Do you know anyone at Example? If yes, provide their name.'),
    { ...known[0], options: ['Yes', 'No', 'Unknown'] },
  ] }), offer(13, { fields: known })];
  const profile = { ...sample(), noCurrentConnections: {
    postings: { [jobs[0].id]: 'Example' }, confirmed: '2026-01-01',
  } };
  const { home, w } = setup(t, { jobs, profile });
  const second = new Workspace(home);
  t.after(() => second.close());
  for (const workspace of [w, second]) {
    const result = resolveQuestions(workspace, jobs.map((j) => j.id));
    assert.equal(result.items.find((x) => x.id === jobs[0].id).reused, 3);
    assert.equal(result.items.find((x) => x.id === jobs[1].id).reused, 0);
    const values = workspace.run({ persist: false }).results.find((r) => r.id === jobs[0].id).fields;
    assert.deepEqual(values.slice(0, 3).map((f) => f.value), ['No', 'No', 'No']);
    assert(values.slice(3).every((f) => f.state !== 'filled'));
  }
});

async function pendingLink(t, index = 21, method = 'link') {
  const { hash } = await import('../src/common/safety.mjs');
  const job = offer(index), { id, version } = job;
  const { w, home } = setup(t, { jobs: [job] });
  const document = 'e'.repeat(64);
  w.observe({ workspace: w.state().workspaceId, events: [
    { id, version, document, kind: 'attempt', observedAt: new Date().toISOString(), seq: 1 },
  ] }, true);
  const base = { posting: id, version, document, identityMatched: true };
  let receipt = { ...base, received: false, verificationRequired: true, method };
  const host = { ...permissions(w), verify_submission: async () => receipt };
  host.allow(id, 'verify_submission');
  const { call } = await client(t, w, host);
  assert.equal((await call('verify_submission', { id })).status, 'awaiting-verification');
  const href = 'https://jobs.example.org/confirm-application?token=fictional_value_123';
  host.allow(id, 'verify_email');
  const rule = host.grant(id, 'verify_email').application = {
    sender: 'jobs@example.org', employer: job.company, recipient: w.state().profile.email,
    sequence: 2, document, purpose: 'application-confirmation', path: '/confirm-application',
    linkDigest: hash(href),
  };
  const message = { ...base, ...rule, senderAuthenticated: true, receivedAt: new Date().toISOString(),
    expires: new Date(Date.now() + 60000).toISOString(), actionCount: 1, href };
  return { id, job, w, home, host, rule, message, href, hash,
    received() { receipt = { ...base, received: true }; } };
}

test('Application link checks precede navigation; uncertain click locks survive restart and replay', async (t) => {
  const { host, id, w, home, message, href, hash, rule, received } = await pendingLink(t);
  let inbox = [], clicks = 0;
  host.inspectApplicationMail = async () => inbox;
  host.openApplicationLink = async () => {
    clicks++;
    assert.equal(w.db.get('host', id).events.at(-1).kind, 'verification-dispatched');
    throw Error(href);
  };
  const { call } = await client(t, w, host);
  const check = () => call('verify_email', { id });
  await call('verify_email', { id, href }, true);
  assert.equal((await check()).status, 'awaiting-verification');
  inbox = [message, message];
  assert.equal((await check()).status, 'manual');
  for (const mismatch of [{ purpose: 'password-reset' }, { sender: 'unknown' }, { recipient: 'other' },
    { employer: 'Another' }, { actionCount: 2 }, { senderAuthenticated: false }, { posting: 'wrong' },
    { version: 'other' }, { document: 'wrong' }, { receivedAt: '1998-01-01T00:00:00Z' },
    { receivedAt: 'bad' }, { expires: '2001-01-01T00:00:00Z' }, { href: href + 'extra' }]) {
    inbox = [{ ...message, ...mismatch }];
    assert.equal((await check()).status, 'manual');
  }
  for (const url of [href.replace('https:', 'http:'), href.replace('org/', 'org.other/'),
    href.replace('confirm-application', 'reset'), href + '&next=other', href + '#fragment']) {
    inbox = [{ ...message, href: url }];
    rule.linkDigest = hash(url);
    assert.equal((await check()).status, 'manual');
  }
  rule.linkDigest = hash(href);
  assert.equal(clicks, 0);
  inbox = [message];
  assert.deepEqual(await check(), { id, status: 'reconcile' });
  assert.equal(clicks, 1);
  const reopened = new Workspace(home);
  t.after(() => reopened.close());
  const second = (await client(t, reopened, host)).call;
  host.allow(id, 'verify_email', 'verify_submission');
  assert.equal((await second('verify_email', { id })).status, 'reconcile');
  assert.equal((await second('verify_submission', { id })).status, 'reconcile');
  assert.equal(clicks, 1);
  assert(!JSON.stringify(reopened.db.get('host', id)).includes('fictional_value'));
  received();
  assert.equal((await second('verify_submission', { id })).status, 'received');
});

test('A real browser follows one intercepted application link, then requires a separate receipt', async (t) => {
  const { launchLocalBrowser } = await import('./browser.mjs');
  const { nativeApplicationMail } = await import('../src/index.mjs');
  const { host, id, w, href, message, received } = await pendingLink(t, 22);
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false, serviceWorkers: 'block' });
  let requests = 0;
  await page.route('**/*', async (route) => {
    if (route.request().url() !== href) return route.abort();
    requests++;
    return route.fulfill({ contentType: 'text/html', body: '<p>Application confirmed.</p>' });
  });
  const link = '<a href="' + href + '">Confirm my application</a>';
  await page.setContent(link + link);
  Object.assign(host, nativeApplicationMail({
    read: async () => [{ page, proof: message }],
    confirm: async (p) => ({ ...message, confirmed: await p.locator('p').innerText() === 'Application confirmed.' }),
  }));
  const { call } = await client(t, w, host);
  assert.equal((await call('verify_email', { id })).status, 'manual');
  assert.equal(requests, 0);
  await page.setContent(link);
  assert.deepEqual(await call('verify_email', { id }), { id, status: 'verified', next: 'verify_submission' });
  assert.equal(w.observed(id).item.phase, 'pending');
  assert.equal(requests, 1);
  received();
  host.allow(id, 'verify_submission');
  assert.equal((await call('verify_submission', { id })).status, 'received');
  assert.equal((await call('verify_email', { id })).status, 'received');
  assert.equal(requests, 1);
});

test('Application codes stay inside the host; no link, login, changed form or retry can substitute', async (t) => {
  const { host, id, w, home, message, rule, received } = await pendingLink(t, 23, 'application-code');
  let actions = 0;
  const challengeId = 'opaque-challenge-id-23';
  const receipt = { ...message, origin: 'https://jobs.example.org', method: 'application-code',
    applicationOnly: true, formUnchanged: true, challengeId };
  for (const key of ['linkDigest', 'path', 'href']) delete receipt[key];
  let inbox = [receipt];
  host.inspectApplicationMail = host.openApplicationLink = host.verify_email = async () => {
    actions += 10;
  };
  host.inspectApplicationCode = async () => inbox;
  host.confirmApplicationCode = async (target, handle) => {
    actions++;
    assert.equal(handle, challengeId);
    assert.equal(w.db.get('host', id).events.at(-1).kind, 'verification-dispatched');
    return { ...receipt, confirmed: true, redirected: false };
  };
  const { call } = await client(t, w, host);
  const check = () => call('verify_email', { id });
  await call('verify_email', { id, code: 'never-a-code' }, true);
  assert.equal((await check()).status, 'not-authorized');
  delete rule.linkDigest;
  delete rule.path;
  Object.assign(rule, { method: 'application-code', challengeId });
  for (const mismatch of [{ origin: 'https://other.example.org' }, { recipient: 'somebody' },
    { method: 'mfa' }, { purpose: 'login' }, { applicationOnly: false }, { formUnchanged: false },
    { challengeId: 'unrelated-challenge' }, { code: 'never-a-code' }, { href: 'bad' }]) {
    inbox = [{ ...receipt, ...mismatch }];
    assert.equal((await check()).status, 'manual');
  }
  assert.equal(actions, 0);
  inbox = [receipt];
  assert.deepEqual(await check(), { id, status: 'verified', next: 'verify_submission' });
  assert.equal(w.observed(id).item.phase, 'pending');
  assert.equal(actions, 1);
  const reopened = new Workspace(home);
  t.after(() => reopened.close());
  const second = (await client(t, reopened, host)).call;
  host.allow(id, 'verify_email', 'verify_submission');
  assert.equal((await second('verify_email', { id })).status, 'reconcile');
  assert.equal(actions, 1);
  received();
  assert.equal((await second('verify_submission', { id })).status, 'received');
  assert(!JSON.stringify(reopened.db.get('host', id)).includes(challengeId));
});

test('A bank name is not a bank-details question; never relax the gate for sensitive requests', async (t) => {
  const { sample } = await import('../src/simulation/fixtures.mjs');
  const job = offer(109, { company: 'Example Bank', fields: [
    select('Do you know anyone at Example Bank?'),
    select('Are you related to anyone who works at Example Bank?'),
    select('Do you know anyone at Example Bank or an affiliate?'),
    select('Do you have a bank account with Example Bank?'),
    select('Do you know anyone at Example Bank? Provide a routing number.'),
    select('Do you know anyone at Another Bank?'),
  ] });
  const profile = { ...sample(), noCurrentConnections: {
    postings: { [job.id]: job.company }, confirmed: '2026-01-01',
  } };
  const { w } = setup(t, { jobs: [job], profile });
  const fields = w.run({ persist: false }).results[0].fields;
  assert.deepEqual(fields.slice(0, 2).map((f) => f.value), ['No', 'No']);
  assert(fields.slice(2).every((f) => f.state === 'manual'));
});

test('resumption counts all lanes before paging, leaves restricted cases behind independent work and never dispatches', async t => {
  const jobs = ['none', 'existing', 'email', 'new', 'mfa', 'unknown', 'none'].map((login, i) =>
    offer(880 + i, { login, ...(i === 0 ? { fields: [{ label: 'Provide two professional references', required: true }] } : {}) }));
  const { w } = setup(t, { jobs });
  const { call } = await client(t, w);
  const full = await call('resume_campaign', {});
  assert.equal(full.advisoryOnly, true);
  assert.deepEqual(full.items.slice(0, 5).map(i => i.lane), ['direct', 'inspect', 'sign-in', 'verify', 'register']);
  assert.equal(full.byLane.direct.stopped, 1);
  assert.equal(full.byLane.handoff.stopped, 1);
  assert.equal(full.items.find(i => i.id === jobs[4].id).next, 'handoff');
  assert.equal(full.byLane.session.total, 0);
  assert.equal(Object.values(full.byLane).reduce((n, x) => n + x.total, 0), jobs.length);
  const page = await call('resume_campaign', { limit: 1, offset: 1 });
  assert.deepEqual(page.items, [full.items[1]]);
  assert.deepEqual(page.byLane, full.byLane);
  assert.throws(() => resumeCampaign(w, { limit: 0 }));
});

test('MCP form review inherits ranked policy unless the caller explicitly selects another order', async t => {
  const jobs = [offer(910), offer(911), offer(912)];
  const { w } = setup(t, { jobs, policy: { level: 1, executionOrder: 'ranked' } });
  const { call } = await client(t, w);
  const { items: ranked } = await call('resume_campaign', {});
  const items = [2, 0, 1].map((idx, i) => ({ id: ranked[idx].id, phase: 'draft', tab: i + 1,
    access: ['register', 'sign-in', 'public'][i] }));
  const first = async (order) => (await call('environment', { inventory: {},
    forms: { transport: 'shared-focus', items, order } })).wave.next[0].id;
  assert.equal(await first(), items[1].id);
  assert.equal(await first('given'), items[0].id);
  assert.equal(await first('public-first'), items[2].id);
});

test('Chrome routing separates approved resume contact, primary profile, mailbox and queued posting', async t => {
  const a = offer(901, { login: 'existing' }), b = offer(902);
  const { w } = setup(t, { jobs: [a, b] });
  const email = w.db.get('profile').email;
  assert.deepEqual(contactEvidence(email + ' ' + email, email), { count: 1, status: 'matched' });
  assert.equal(contactEvidence(email + ' other@example.org', email).status, 'ambiguous');
  assert.equal(contactEvidence('Not supplied', email).status, 'missing');
  assert.equal(contactEvidence(email.replace('@', '+alt@'), email).status, 'different');
  const nonce = '1'.repeat(64), match = hash(nonce + '\n' + email.toLowerCase());
  const id = (primary, mailbox) => identify(w, nonce, { primary, mailbox, urlKey: null });
  assert.equal(id(match, null).route.mailbox, 'unknown');
  assert(!id(hash('other'), null).usable);
  assert(!id(match, hash('another')).usable);
  assert(id(null, match).usable);
  assert(!id(hash('other'), match).canWrite);
  assert(!id(hash('stale\n' + email), null).usable);
  assert(!JSON.stringify(id(match, match)).includes(email));
  const { call } = await client(t, w);
  assert((await call('capabilities', {})).execution.chromeReview);
  for (const job of [a,b]) await call('browser_request', { id: job.id, action: 'inspect' });
  assert.equal(nextPosting(w, 'aaff1234', id(match, null).route).url, b.url);
  assert.equal(nextPosting(w, 'aaff1234', id(match, null).route).url, b.url);
  const hints = (await call('browser_status', { id: b.id })).sightings;
  assert.deepEqual(hints.map(x => x.tag), ['aaff1234']);
  assert(!JSON.stringify(hints).includes(email));
  assert(!JSON.stringify(hints).includes(match));
  await call('browser_request', { id: b.id, action: 'cancel' });
  assert.equal(nextPosting(w).url, a.url);
  const { launchLocalBrowser } = await import('./browser.mjs');
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const tab = await browser.newPage({ serviceWorkers: 'block' });
  const header = '<header role="banner"><a href="https://accounts.google.com/SignOutOptions" aria-label="Account (' +
    email + ')">Profile</a></header>';
  await tab.route('**/*', r => r.fulfill({ contentType: 'text/html', body: header + '<p>other@example.org</p>' }));
  await tab.goto('https://mail.google.com/mail/u/2/#inbox');
  assert.equal(await tab.evaluate(mailboxProof, nonce), match);
  await tab.setContent(header + header);
  assert.equal(await tab.evaluate(mailboxProof, nonce), null);
  await tab.goto('https://mail.google.com.example.org/mail/u/2/');
  assert.equal(await tab.evaluate(mailboxProof, nonce), null);
});

const posix = ['darwin', 'linux'].includes(process.platform);
test('Chrome review traverses MCP, native frames, popup and an intercepted form with one durable attempt',
  { skip: !posix, timeout: 60000 }, async t => {
  const job = offer(921), { id } = job;
  const { w, home, dir } = setup(t, { jobs: [job] });
  const kit = createChromeKit(home, join(dir, "Candidate's kit"));
  const host = JSON.parse(readFileSync(join(kit.folder, 'org.sprintflare.browser.json')));
  const origin = 'chrome-extension://' + kit.extensionId + '/';
  const root = join(kit.folder, 'Extension');
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json')));
  assert.deepEqual(host.allowed_origins, [origin]);
  assert(!manifest.host_permissions && !manifest.background && !manifest.content_scripts && !kit.registered);
  assert.throws(() => createChromeKit(home, join(home, 'forbidden')));
  assert.throws(() => createChromeKit(home, kit.folder));
  const denied = spawnSync(host.path, ['chrome-extension://' + 'a'.repeat(32) + '/'], { timeout: 4000 });
  assert.equal(denied.status, 1);
  assert.equal(denied.stdout.length, 0);
  const { call } = await client(t, w);
  const request = (action, fails = false) => call('browser_request', { id, action }, fails);
  const status = () => call('browser_status', { id });
  const { launchLocalBrowser } = await import('./browser.mjs');
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const html = '<h1>' + job.title + '</h1><form action="/submit" method="post" enctype="multipart/form-data">' +
    '<label for="a">Full name</label><input name="name" required id="a">' +
    '<label for="b">Email address</label><input name="email" required type="email" id="b">' +
    '<label for="c">Resume</label><input name="pdf" type="file" required id="c">' +
    '<button type="submit">Submit application</button></form>';
  const attempts = [];
  await page.route('**/*', route => {
    const r = route.request();
    if (r.method() === 'GET' && r.url() === job.url)
      return route.fulfill({ contentType: 'text/html', body: html });
    if (r.method() === 'POST' && r.url() === 'https://jobs.example.org/submit') {
      attempts.push({ phase: w.db.get('host', id)?.phase, bytes: r.postDataBuffer() });
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  await page.goto(job.url);
  // Exercise the shipped popup with test doubles only for privileged Chrome APIs.
  // The isolated HTTPS page, launcher, host and SQLite journal are real local components.
  async function popup(options = {}) {
    const child = spawn(host.path, [origin], { stdio: ['pipe', 'pipe', 'pipe'] });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    const win = await browser.newPage({ serviceWorkers: 'block' });
    win.setDefaultTimeout(10000);
    await win.route('**/*', route => {
      const url = new URL(route.request().url()), name = url.pathname.slice(1);
      if (url.origin !== 'https://popup.example.org' || !['popup.html','popup.css','popup.js','inspect.js','identity.js','router.html','router.js'].includes(name))
        return route.abort();
      return route.fulfill({ path: join(root, name) });
    });
    const iterator = messages(child.stdout);
    const events = [];
    await win.exposeFunction('bridge', async value => {
      const payload = frame(value);
      child.stdin.write(payload.subarray(0, 3));
      child.stdin.write(payload.subarray(3));
    });
    await win.exposeFunction('receive', async () => {
      const { value } = await iterator.next();
      events.push(value?.kind);
      return value || null;
    });
    await win.exposeFunction('operate', async input => {
      try { return await page.evaluate(pageOperation, input); }
      catch { return null; }
    });
    await win.addInitScript(({ url, email }) => {
      window.chrome = {
        tabs: { query: async () => [{ id: 15, url }] },
        storage: { session: { get: async () => ({}), set: async () => {} } },
        identity: { getProfileUserInfo: async () => ({ email }) },
        runtime: { connectNative(name) {
          if (name !== 'org.sprintflare.browser') throw Error('Host mismatch');
          let closed = false;
          return { postMessage: x => window.bridge(x), disconnect() { closed = true; },
            onDisconnect: { addListener() {} }, onMessage: { async addListener(h) {
              while (!closed) {
                const msg = await window.receive();
                if (!msg) return;
                h(msg);
              }
            } } };
        } },
        scripting: { executeScript: async ({ target, world, func, args }) => {
          if (world !== 'ISOLATED' || target.tabId !== 15 || func.name !== 'pageOperation' ||
              (args[0].shape && target.documentIds?.[0] !== 'doc')) throw Error('Target mismatch');
          return [{ documentId: 'doc', frameId: 0, result: await window.operate(args[0]) }];
        } },
      };
    }, { url: options.url || job.url, email: options.email || w.db.get('profile').email });
    await win.goto('https://popup.example.org/' + (options.router ? 'router.html' : 'popup.html'));
    const click = name => win.getByRole('button', { name, exact: true }).click();
    const expect = async title => {
      try { await win.getByRole('heading', { name: title, exact: true }).waitFor(); }
      catch (e) { console.error(events, await win.locator('#task').textContent(), child.exitCode); throw e; }
    };
    const close = async () => { child.stdin.end(); await win.close(); };
    return { win, click, expect, close, events };
  }
  await request('inspect');
  const mismatch = await popup({ router: true, email: 'different@example.org' });
  await mismatch.expect('Routing stopped');
  assert(!('sightings' in await status()));
  await mismatch.close();
  const ready = await popup({ router: true });
  await ready.expect('Posting ready for review');
  assert.equal(await ready.win.locator('#site').textContent(), job.url);
  assert.equal((await status()).sightings[0].primary, 'matched');
  await ready.click('Stop routing');
  await ready.expect('Routing stopped');
  await ready.close();
  const wrong = await popup({ email: 'different@example.org' });
  await wrong.expect('No matching route');
  await wrong.close();
  const stale = await popup({ url: job.url + '/other' });
  await stale.expect('Profile matched');
  await stale.close();
  const input = { step: 'inspect', urlKey: hash(job.url) };
  await page.setContent('<input type="password" value="fictional" required>');
  const login = await page.evaluate(pageOperation, input);
  assert.equal(login.route, 'login');
  assert(!JSON.stringify(login).includes('fictional'));
  await assert.rejects(page.evaluate(pageOperation, { ...input, step: 'shape' }));
  await page.setContent(html + '<p>I accept arbitration</p>');
  await assert.rejects(page.evaluate(pageOperation, { ...input, step: 'shape' }));
  await page.setContent(html);
  const count = await popup();
  await count.click('Inspect fields');
  await count.expect('Status: inspected');
  await count.close();
  assert.equal((await status()).coverage.invalidRequired, 3);
  await request('scan');
  const scan = await popup();
  await scan.click('Inspect fields');
  await scan.expect('Status: matched');
  await scan.close();
  assert.equal((await w.resume(id)).verdict, 'ready-for-review');
  await request('submit_application', true);
  await request('fill_form');
  const cancelled = await popup();
  await cancelled.click('Inspect fields');
  await cancelled.win.locator('#details').waitFor();
  await request('cancel');
  await cancelled.click('Fill and check');
  await cancelled.expect('Review stopped');
  await cancelled.close();
  assert.equal(await page.locator('#a').inputValue(), '');
  await request('fill_form');
  const fill = await popup();
  await fill.click('Inspect fields');
  await fill.click('Fill and check');
  await fill.expect('Status: filled');
  assert.deepEqual(fill.events.filter(x => x === 'control'), ['control', 'control']);
  await fill.close();
  assert.equal(await page.locator('#b').inputValue(), w.db.get('profile').email);
  await request('submit_application', true);
  const validate = async () => {
    await request('validate_application');
    const v = await popup();
    await v.click('Inspect fields');
    await v.click('Check answers');
    await v.expect('Status: validated');
    await v.close();
  };
  await validate();
  await request('submit_application');
  await page.locator('form').evaluate(form => form.action = '/different');
  const changed = await popup();
  await changed.click('Inspect fields');
  await changed.expect('Review stopped');
  await changed.close();
  assert(!w.db.get('host', id));
  await request('cancel');
  await page.locator('form').evaluate(form => form.action = '/submit');
  await validate();
  await request('submit_application');
  const send = await popup();
  await send.click('Inspect fields');
  await send.win.locator('#ack').waitFor();
  assert(await send.win.locator('#next').isDisabled());
  assert.equal(attempts.length, 0);
  await send.win.locator('#agree').check();
  await send.click('Submit once');
  await send.expect('Status: reconcile');
  await send.close();
  await page.waitForLoadState();
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].phase, 'pending');
  assert(attempts[0].bytes.includes('Resume.pdf'));
  assert.equal((await status()).status, 'reconcile');
  await request('submit_application', true);
  assert.equal(w.db.get('host', id).events.length, 1);
  assert(!JSON.stringify(await status()).includes(w.db.get('profile').email));
});

test('mandatory tax screening and social security inputs stop before drafts, requests or host actions', async (t) => {
  const fields = ['Social Security Number', 'Last four digits of SSN', 'WOTC Questionnaire',
    'Work Opportunity Tax Credit screening', 'Enter your S.S.N.'].map(label => ({ label, type: 'text', required: true }));
  const jobs = fields.map((f, i) => offer(930 + i, { fields: [...basic, f] }));
  jobs.push(offer(940, { description: 'Applicants must complete the WOTC questionnaire to apply for this paid summer internship.' }));
  const optional = offer(941, { fields: [...basic, { ...fields[2], required: false }] });
  const later = offer(942, { description: 'We build Python APIs. A Social Security number is required after hire for payroll only.' });
  const undecided = offer(943, { fields: [...basic, { ...fields[0], required: null }] });
  const { w } = setup(t, { jobs: [...jobs, optional, later, undecided], policy: { level: 2, restrictedForms: 'exclude-required' } });
  const run = w.run({ persist: false });
  const row = j => run.results.find(r => r.id === j.id);
  const host = { ...permissions(w), scan() { throw Error('unexpected'); } };
  const { call } = await client(t, w, host);
  for (const { id } of jobs) host.allow(id, 'scan', 'authenticate');
  const ids = jobs.map(j => j.id);
  const scan = await call('scan_forms', { ids, source: 'host' });
  assert.equal(scan.requests, 0);
  assert(scan.items.every(r => r.status === 'restricted-form'));
  assert.equal((await call('resolve_questions', { ids })).groups.length, 0);
  for (const job of jobs) {
    assert.equal(row(job).band, 'excluded');
    assert.equal(row(job).fields.length, 0);
    assert.equal((await call('authenticate', { id: job.id })).status, 'restricted-form');
  }
  assert.equal(row(undecided).band, 'review');
  assert.equal(row(optional).fields.at(-1).state, 'skipped');
  assert(!row(later).evaluation.blocks.length);
});

test('changed form holds survive restart without replacing the approved schema or freezing another job', async (t) => {
  const jobs = [offer(961), offer(962), offer(963)];
  const { w, home } = setup(t, { jobs });
  const host = { ...permissions(w), scan: async ({ id }) => ({ posting: id, fields: id === jobs[1].id ?
    basic : [...basic, { label: id === jobs[0].id ? 'New question' : 'SSN', required: true, type: 'text' }] }) };
  const ids = jobs.map(j => j.id);
  for (const id of ids) host.allow(id, 'scan');
  const { call } = await client(t, w, host);
  const results = (await call('scan_forms', { ids, source: 'host' })).items;
  assert.deepEqual(ids.map(id => results.find(r => r.id === id).status), ['changed','matched','restricted-form']);
  const restarted = new Workspace(home);
  t.after(() => restarted.close());
  const rows = () => resumeCampaign(restarted).items;
  for (const index of [0,2]) {
    const id = ids[index];
    assert.equal(restarted.db.get('jobs', id).version, jobs[index].version);
    assert.equal(rows().find(x => x.id === id).next, 'hold');
    assert.throws(() => restarted.track(id, 'active', true), /updated listing/);
    assert.equal((await call('submit_application', { id })).status, 'hold');
  }
  assert.notEqual(rows().find(x => x.id === ids[1]).next, 'hold');
  restarted.ingest([offer(961, { fields: [...basic, select('New question')] })], { replace: true });
  assert.equal(rows().find(x => x.id === ids[0]).next, 'hold');
  restarted.track(ids[0], 'active', true);
  assert.notEqual(rows().find(x => x.id === ids[0]).next, 'hold');
});

test('one listing, two private policies: answers, holds, reference choices and preferences cannot cross workspaces', async t => {
  const { sample } = await import('../src/simulation/fixtures.mjs');
  const { criteria } = await import('../src/campaign/evaluate.mjs');
  const label = 'Can you travel every week?';
  const other = offer(872, { company: 'Another', fields: [select(label)] });
  const target = offer(871, { fields: [select(label)] });
  const reference = offer(873, { fields: [{ label: 'Reference 1: email', type: 'text', required: true }] });
  const restricted = offer(874, { fields: [{ label: 'WOTC questionnaire', type: 'text', required: true }] });
  const optional = offer(875, { fields: [{ ...select(label), required: false }] });
  const website = offer(876, { fields: [{ label: 'Relevant website', type: 'url', required: true }] });
  const jobs = [target, other, reference, restricted, optional, website];
  const rule = { employer: target.company, label, action: 'exclude' };
  const profile = sample();
  const links = { github:'https://github.com/example', portfolio:'https://portfolio.example.org/' };
  const a = setup(t, { jobs, profile: { ...profile, links }, policy: { level: 2, references:'exclude-required',
    restrictedForms:'exclude-required', requiredFieldRules:[rule] } });
  const b = setup(t, { jobs, profile: { ...profile, name: 'Jamie Gray', links,
    preferences: { ...profile.preferences, linkOrder:['github','portfolio','linkedin'] } }, policy: {level: 2} });
  const clientA = await client(t, a.w), clientB = await client(t, b.w);
  const row = (w, j) => w.run({persist:false}).results.find(r => r.id === j.id);
  for (const job of [target, reference, restricted]) {
    assert.equal(row(a.w, job).band, 'excluded');
    assert.deepEqual(row(a.w, job).fields, []);
  }
  for (const job of [reference, restricted]) assert.equal(row(b.w, job).band, 'review');
  assert.equal(row(a.w, other).fields[0].state, 'ask');
  assert.equal(row(a.w, optional).fields[0].state, 'skipped');
  assert.equal(row(a.w, website).fields[0].value, links.portfolio);
  assert.equal(row(b.w, website).fields[0].value, links.github);
  const ids = [target.id];
  const blocked = await clientA.call('resolve_questions', {ids});
  assert.equal(blocked.items[0].checkpoint.owner, 'stop');
  assert.equal(blocked.groups.length, 0);
  const { groups } = await clientB.call('resolve_questions', {ids});
  assert.equal(groups.length, 1);
  b.w.answer([{key:groups[0].key, value:'Yes'}], true);
  assert.equal(row(b.w, target).fields[0].value, 'Yes');
  assert.equal(a.w.state().decisions.length, 0);
  assert.equal((await clientA.call('resolve_questions', {ids})).groups.length, 0);
  const wave = async c => (await c.call('environment', { inventory:{}, forms:{transport:'shared-focus',
    items:[{id:target.id,phase:'draft',tab:1,access:'public'}]} })).wave;
  assert.equal((await wave(clientA)).next.length, 0);
  assert.equal((await wave(clientB)).next.length, 1);
  for (const bad of [[rule,rule],[{...rule,action:'accept'}],[{...rule,answer:'yes'}]])
    assert.throws(() => criteria({requiredFieldRules:bad}));
});

test('workflow respects all five levels and reconciles owners across MCP, CLI, paging and restart', async t => {
  const { root } = await import('../src/common/safety.mjs');
  const jobs = [offer(981, { fields:[], login:'new' }), offer(982), offer(983, { login:'mfa' })];
  for (const level of [0,1,2,3,4]) {
    const {w,home} = setup(t, {jobs,policy:{level}});
    let scans=0;
    const portal = {...permissions(w),scan:async ({id}) => {scans++;return {posting:id,fields:basic};}};
    portal.allow(jobs[0].id,'scan');
    const {call} = await client(t,w,portal);
    const before = w.db.revision();
    const full = await call('resume_campaign',{});
    assert.equal('level' in full,false);
    assert.equal(Object.values(full.ownership).reduce((x,y)=>x+y,0),jobs.length);
    assert.deepEqual((await call('resume_campaign',{limit:1})).ownership,full.ownership);
    assert.equal(w.db.revision(),before);
    assert(full.advisoryOnly);
    if (level < 2) {
      assert(full.items.every(i=>i.next===(level?'prepare':'research')));
      const result=await call('scan_forms',{ids:[jobs[0].id],source:'host'});
      assert.equal(result.items[0].status,'check-policy');
      assert.equal(scans,0);
    } else {
      assert.equal(full.items.find(i=>i.id===jobs[0].id).checkpoint.owner,'host');
      assert.equal(full.items.find(i=>i.id===jobs[2].id).checkpoint.owner,'candidate');
    }
    const cli = spawnSync(process.execPath,[join(root,'bin/sprintflare.mjs'),'resume-campaign','--home',home],{ encoding:'utf8' });
    assert.equal(cli.status,0,cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout),full);
    const copy = new Workspace(home,{readOnly:true});
    try {assert.deepEqual(resumeCampaign(copy),full);}finally{copy.close();}
  }
});

test('a revised role does not inherit an old receipt or grant; one held role never consumes independent work', async t => {
  const received = offer(985);
  const active = offer(986);
  const {w} = setup(t,{jobs:[received,active]});
  const event = { id:received.id, version:received.version, kind:'portal-receipt', document:'b'.repeat(64),
    seq:1, observedAt:'2024-02-01T00:00:00Z' };
  w.observe({workspace:w.db.workspaceId,events:[event]}, true);
  assert.equal(resumeCampaign(w).totals.received,1);
  const changed = offer(985, {title:'Software Analyst Intern, Summer 2027'});
  w.ingest([changed], {replace:true});
  const plan=resumeCampaign(w, {limit:1});
  assert.equal(plan.items[0].id,active.id);
  assert.equal(plan.totals['version-review'],1);
  assert.equal(plan.totals.received,undefined);
  const portal = { ...permissions(w),verify_submission:async()=>{throw Error('not allowed');} };
  portal.allow(changed.id,'verify_submission');
  const {call}=await client(t,w,portal);
  assert.equal((await call('verify_submission',{id:changed.id})).status,'version-review');
  assert.equal(w.observed(received.id).item.sequence,1);
  assert.equal(w.observed(received.id).item.phase,'received');
});

test('a new required control changes campaign routing, optional and conditional controls do not inherit an exclusion', async t => {
  const label='Are you available on weekends?';
  const jobs=[offer(990,{fields:[]}),offer(991,{fields:[select('Other'),{...select(label),when:{ field:0, equals:'Yes' }}]})];
  const {w}=setup(t,{jobs,policy:{level:2,requiredFieldRules:[{label,action:'exclude'}]}});
  const portal={...permissions(w),scan:async({id})=>({posting:id,fields:[select(label)]})};
  const {call}=await client(t,w,portal);
  const [direct, conditional] = jobs;
  assert.equal(w.run({persist:false}).results.find(x=>x.id===conditional.id).band,'review');
  portal.allow(direct.id,'scan');
  const ids=[direct.id];
  const batch=await call('scan_forms',{ids,source:'host'});
  assert.equal(batch.items[0].status,'policy-field');
  assert.equal((await call('resolve_questions',{ids})).items[0].checkpoint.owner,'stop');
  assert.equal(w.queue().counts.ready,0);
  w.policy({level:2},true);
  assert.equal((await call('resolve_questions',{ids})).groups.length,1);
  assert.equal(w.state().decisions.length,0);
});

test('Machine preflight distinguishes declared tools, paired views and registration across a restart', async t => {
  const { launchLocalBrowser } = await import('./browser.mjs');
  const { browserDirectory, nativeRegistration } = await import('../src/index.mjs');
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const jobs = [11, 12].map(n => offer(n, { login: 'new', tenant: 'exampleHR' }));
  const { w, home } = setup(t, { jobs });
  const [job, other] = jobs, { id } = job;
  const direct = await client(t, w);
  const declared = await direct.call('environment', { inventory: {
    tools: ['gmail_search', 'browser_open'], agent: 'codex', browsers: ['edge'],
  } });
  assert.equal(declared.capabilities.declared.sessions, 0);
  assert.equal(declared.machine.adapters.profiles, false);
  assert.equal(declared.machine.client.family, 'other');
  assert(!direct.tools.some(x => /browser_profiles|create_account|fill_forms/.test(x.name)));
  const email = w.state().profile.email;
  const url = 'https://mail.example.org/account';
  let paired = true;
  const profiles = [];
  for (const family of ['firefox', 'in-app']) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const address = profiles.length ? email : 'different@example.org';
    await page.route('**/*', r => r.request().url() === url ?
      r.fulfill({ contentType: 'text/html', body: '<header>' + address +
        '</header><main>Message mentioning ' + email + '</main>' }) : r.abort());
    await page.goto(url);
    profiles.push({ family, page, url, selector: 'header', authorized: () => paired });
  }
  const directory = browserDirectory({ profiles });
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const origin = new URL(job.url).origin;
  const signup = origin + '/signup';
  const action = origin + '/register';
  let posts = 0;
  await page.route('**/*', r => {
    if (r.request().url() === signup && r.request().method() === 'GET')
      return r.fulfill({ contentType: 'text/html', body:
        '<form method="post" action="/register"><input type="email" name="email" value="' +
        email + '" required><button type="submit">Create account</button></form>' });
    if (r.request().url() === action && r.request().method() === 'POST' &&
        new URLSearchParams(r.request().postData()).get('email') === email) {
      posts++;
      return r.fulfill({ contentType: 'text/html', body: '<h1>Verify email</h1>' });
    }
    return r.abort();
  });
  await page.goto(signup);
  let tenant = 'other';
  const binding = { page, job, url: signup, action, email, notice: 'Create account',
    mailbox: profiles[1].page, authorized: () => true };
  const adapter = { ...permissions(w), directory, ...nativeRegistration({
    lookup: () => binding,
    accountStatus: async t => ({ posting: t.id, version: t.version, company: t.company,
      tenant, origin, identityMatched: true, status: posts ? 'awaiting-verification' : 'absent' }),
  }) };
  const { call } = await client(t, w, adapter);
  assert.equal((await call('environment', {})).machine.adapters.register, true);
  assert.equal((await call('browser_profiles', { id })).status, 'not-authorized');
  await call('browser_profiles', { id, email }, true);
  await w.resume(id);
  adapter.allow(id, 'browser_profiles', 'account_status');
  const route = await call('browser_profiles', { id });
  assert.equal(route.selected, 2);
  assert.equal(route.contact, 'matched');
  assert.equal(route.profiles[0].mailbox, 'different');
  assert.doesNotMatch(JSON.stringify(route), /@|https:|Message/);
  const change = text => profiles[0].page.locator('header').evaluate((el, t) => { el.innerText = t; }, text);
  await change(email);
  assert.equal((await call('browser_profiles', { id })).status, 'choose-profile');
  assert.equal((await browserDirectory({ profiles, preferred: 2 }).route(email)).summary.selected, 2);
  await change('different@example.org');
  assert.equal((await browserDirectory({ profiles, preferred: 1 }).route(email)).summary.selected, null);
  const conflict = profiles.map(v => ({ ...v, primary: async () => 'different' }));
  assert.equal((await browserDirectory({ profiles: conflict }).route(email)).page, null);
  const unpinned = profiles.map(v => ({ ...v, url: 'https://another.example.org/account' }));
  assert.equal((await browserDirectory({ profiles: unpinned }).route(email)).page, null);
  paired = false;
  assert.equal((await call('browser_profiles', { id })).status, 'no-match');
  paired = true;
  assert.equal((await call('create_account', { id })).status, 'not-authorized');
  adapter.allow(id, 'create_account');
  assert.equal((await call('create_account', { id })).status, 'check-account');
  assert.equal(posts, 0);
  tenant = job.tenant;
  assert.equal((await call('create_account', { id })).status, 'awaiting-verification');
  assert.equal(posts, 1);
  const reopened = new Workspace(home);
  t.after(() => reopened.close());
  adapter.allow(other.id, 'create_account', 'account_status', 'browser_profiles');
  const again = await client(t, reopened, adapter);
  assert.equal((await again.call('create_account', { id: other.id })).status, 'check-account');
  assert.equal(reopened.db.values('registrations').length, 1);
  assert.doesNotMatch(JSON.stringify(reopened.db.values('registrations')), /@|https:/);
  assert.equal(posts, 1);
});

test('Isolated public draft wave fills two native pages concurrently and never shares a context', async t => {
  const { launchLocalBrowser } = await import('./browser.mjs');
  const { nativeFormPortal, inspectNativeForm } = await import('../src/index.mjs');
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const jobs = [81, 82, 83].map(n => offer(n, { company: 'Example ' + n }));
  const { w } = setup(t, { jobs });
  const ids = jobs.map(j => j.id);
  const grants = permissions(w), pages = new Map();
  let posts = 0, active = 0, peak = 0;
  for (const job of jobs) {
    await w.resume(job.id);
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.route('**/*', r => {
      if (r.request().method() !== 'GET') posts++;
      if (r.request().url() !== job.url) return r.abort();
      return r.fulfill({ contentType: 'text/html', body:
        '<h1>' + job.title + '</h1><form action="/submit" method="post" enctype="multipart/form-data">' +
        '<label>Full name<input name="name" required></label>' +
        '<label>Email address<input name="email" required type="email"></label>' +
        '<label>Resume<input name="pdf" required type="file"></label>' +
        '<button type="submit">Apply</button></form>' });
    });
    await page.goto(job.url);
    const { seal } = await inspectNativeForm(page, job);
    pages.set(job.id, { job, page, seal });
  }
  const portal = nativeFormPortal({ lookup: id => pages.get(id), grant: grants.grant });
  const fill = portal.fill_form;
  portal.fill_form = async (...input) => {
    peak = Math.max(peak, ++active);
    try { await fill(...input); } finally { active--; }
  };
  const { call } = await client(t, w, portal);
  for (const id of ids.slice(0, 2)) grants.allow(id, 'fill_form');
  await call('fill_forms', { ids: [ids[0], ids[0]] }, true);
  await call('fill_forms', { ids: [...ids, ...ids] }, true);
  const original = portal.isolationKey;
  portal.isolationKey = () => 'shared';
  const blocked = await call('fill_forms', { ids: ids.slice(0, 2) });
  assert(blocked.items.every(r => r.status === 'shared-context'));
  assert.equal(peak, 0);
  portal.isolationKey = original;
  const result = await call('fill_forms', { ids });
  assert.equal(result.filled, 2, JSON.stringify(result));
  assert.equal(peak, 2);
  assert.equal(result.items.find(i => i.id === ids[2]).status, 'not-authorized');
  assert.equal(await pages.get(ids[2]).page.locator('[name=email]').inputValue(), '');
  assert.equal(posts, 0);
});

test('A changed account at the same URL is not a browser identity, even when only one profile matched', async () => {
  const { browserDirectory } = await import('../src/index.mjs');
  const url = 'https://mail.example.org/account';
  const email = 'candidate@example.org',
    other = 'different@example.org';
  let allowed = true;
  function view(read, primary) {
    const header = { count: async () => 1, isVisible: async () => true, innerText: read };
    const page = { url: () => url, locator: () => header };
    return { family: 'in-app', url, page, selector: 'header', primary, authorized: () => allowed };
  }
  let count = 0;
  const changed = view(async () => (++count === 1 ? email : other));
  const result = await browserDirectory({ profiles: [changed] }).route(email);
  assert.equal(result.page, null);
  assert.equal(count, 2);
  assert(!JSON.stringify(result).includes('@'));
  count = 0;
  const first = view(async () => email),
    second = view(async () => (++count === 1 ? other : email));
  assert.equal((await browserDirectory({ profiles: [first, second] }).route(email)).page, null);
  let ignored = 0;
  const unused = view(async () => {
    ignored++;
    return other;
  });
  assert.equal(
    (await browserDirectory({ profiles: [first, unused], preferred: 1 }).route(email)).page,
    first.page
  );
  assert.equal(ignored, 0);
  allowed = false;
  assert.equal((await browserDirectory({ profiles: [first] }).route(email)).page, null);
});

test(
  'An expired grant stops the next field, not a sibling or the whole wave, across two MCP clients',
  { timeout: 30000 },
  async (t) => {
    const { launchLocalBrowser } = await import('./browser.mjs');
    const { nativeFormPortal, inspectNativeForm } = await import('../src/index.mjs');
    const browser = await launchLocalBrowser();
    t.after(() => browser.close());
    const jobs = [1011, 1012, 1013].map((n) => offer(n, { company: 'Example ' + n }));
    const { w } = setup(t, { jobs });
    const ids = jobs.map((j) => j.id),
      permissionsForPage = permissions(w),
      bindings = new Map();
    let writes = 0;
    for (const job of jobs) {
      await w.resume(job.id);
      const page = await browser.newPage({ serviceWorkers: 'block' });
      await page.route('**/*', (r) => {
        if (r.request().method() !== 'GET') writes++;
        if (r.request().url() !== job.url) return r.abort();
        return r.fulfill({
          contentType: 'text/html',
          body:
            '<h1>' +
            job.title +
            '</h1><form action="/submit" method="post" enctype="multipart/form-data">' +
            '<label>Full name<input name="name" required></label>' +
            '<label>Email address<input name="email" type="email" required></label>' +
            '<label>Resume<input name="pdf" type="file" required></label>' +
            '<button type="submit">Apply</button></form>',
        });
      });
      await page.goto(job.url);
      const { seal } = await inspectNativeForm(page, job);
      bindings.set(job.id, { page, job, seal });
    }
    for (const id of ids) permissionsForPage.allow(id, 'fill_form');
    let revoked = false,
      notify,
      restart;
    const atFirstWrite = new Promise((res) => {
      notify = res;
    });
    const wait = new Promise((res) => {
      restart = res;
    });
    const portal = nativeFormPortal({
      lookup: (id) => bindings.get(id),
      grant(id, action) {
        if (id === ids[2]) throw Error('host missing');
        if (id === ids[0] && revoked) return null;
        return permissionsForPage.grant(id, action);
      },
    });
    const { page } = bindings.get(ids[0]);
    const locator = page.locator.bind(page);
    page.locator = (...args) => {
      const match = locator(...args);
      if (args[0] === 'form [name="name"]') {
        const fill = match.fill.bind(match);
        match.fill = async (value) => {
          await fill(value);
          notify();
          await wait;
        };
      }
      return match;
    };
    const one = await client(t, w, portal),
      two = await client(t, w, portal);
    const running = one.call('fill_forms', { ids });
    await atFirstWrite;
    try {
      assert.equal((await two.call('fill_form', { id: ids[0] })).status, 'shared-context');
    } finally {
      revoked = true;
      restart();
    }
    const wave = await running;
    assert.equal(wave.filled, 1);
    const status = (i) => wave.items.find((r) => r.id === ids[i]).status;
    assert.equal(status(0), 'unverified');
    assert.equal(status(1), 'filled');
    assert.equal(status(2), 'not-authorized');
    assert.equal(await page.locator('[name=email]').inputValue(), '');
    assert.equal(await page.locator('[name=pdf]').evaluate((el) => el.files.length), 0);
    assert.equal(writes, 0);
  }
);
