import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBridge, executionStamp, normalize, resolveQuestions, resumeCampaign, Workspace } from '../src/index.mjs';
import { setup } from './support.mjs';
import { basicFields } from '../src/simulation/fixtures.mjs';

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
