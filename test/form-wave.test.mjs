import test from 'node:test';
import assert from 'node:assert/strict';
import { planFormWave, formTracks, createFormReviewer } from '../src/campaign/form-wave.mjs';
import { bindFormPage } from '../src/campaign/readback.mjs';
import { normalize } from '../src/discovery/jobs.mjs';
import { archiveRecords } from '../src/discovery/history.mjs';
const item = (n, change = {}) => ({
  id: n.toString(16).padStart(24, '0'),
  tab: n,
  tenant: n,
  phase: 'draft',
  access: 'public',
  ...change,
});
const plan = (items, options = {}, tracks = {}) =>
  planFormWave({ transport: 'independent-tabs', items, ...options }, tracks);
const account = { portal: 9, tenant: 1, identity: 4 };
const signedIn = { access: 'session', portal: 9, target: account, presented: account };
test('local snapshots seal the baseline, compare independent values and return only slot numbers', () => {
  const role = 'fixture-posting-A';
  const cv = Buffer.from('bytes for one particular role');
  const expected = {
    posting: role,
    controls: [
      { key: 'cv', label: 'Your PDF', field: 'document', type: 'file', required: true, values: [cv] },
      { key: 's', label: 'Stack', field: 'skills', type: 'select', required: true, values: ['Red', 'Blue'] },
      { key: 'l', label: 'Profiles', field: 'links', type: 'url', required: false, values: ['first', 'second'] },
      { key: 'v', label: 'Terms', field: 'consent', type: 'checkbox', required: false, values: [] },
      { key: 'p', label: 'Annual', field: 'pay', type: 'number', required: true,
        values: ['81250', 'USD', 'year', 'base'] },
    ],
  };
  const settle = bindFormPage(expected);
  const fresh = structuredClone(expected);
  const review = (raw) => plan([item(1, { phase: 'review', ...settle(raw) })]);
  const clean = settle(fresh);
  assert.deepEqual(clean.readback[2], { field: 'document', expected: [1], observed: [1] });
  assert.doesNotMatch(JSON.stringify(clean), /fixture|Your PDF|81250|Blue|first|USD|[a-f0-9]{24}/);
  cv.fill(0);
  expected.controls[4].values[0] = '4040';
  assert.deepEqual(review(expected).next[0].differences, ['document', 'pay']);
  fresh.controls[1].values.reverse();
  fresh.controls.reverse();
  assert.equal(review(fresh).next[0].action, 'review-only');
  const get = (k) => fresh.controls.find((c) => c.key === k);
  get('l').values.reverse();
  get('s').values.push('Red');
  get('cv').values = null;
  assert.deepEqual(review(fresh).next[0].differences, ['document', 'skills', 'links']);
  get('v').values = [true];
  assert.equal(review(fresh).held[0].reason, 'consent');
  assert.equal(review({ ...fresh, posting: 'fixture-posting-B' }).held[0].reason, 'posting');
  assert.equal(review(null).held[0].reason, 'posting');
  assert.equal(review(null).authorized, false);
});
test('local snapshots catch new, relabelled and missing controls and hold unanswered required items', () => {
  const q = { key: 't', label: 'This summer?', type: 'radio', required: true, field: 'answer', values: ['Yes'] };
  const page = (...controls) => ({ posting: 'example', controls });
  const compare = bindFormPage(page(q));
  for (const controls of [[{ ...q, label: 'Permanently?' }], [{ ...q, required: false }],
    [q, { ...q, key: 'new' }], [{ ...q, type: 'select' }], []]) {
    const result = plan([item(1, { ...compare(page(...controls)), phase: 'review' })]);
    assert.equal(result.next[0].action, 'read-back');
    assert.ok(result.next[0].differences.includes('field-set'));
  }
  const blank = page({ ...q, values: [] });
  for (const observed of [blank, page(q), page({ ...q, values: null })]) {
    const held = plan([item(1, bindFormPage(blank)(observed)), item(2)]);
    assert.deepEqual(held.held, [{ id: item(1).id, reason: 'required' }]);
    assert.equal(held.next[0].id, item(2).id);
  }
  assert.throws(() => bindFormPage(page()));
  assert.throws(() => bindFormPage(page({ ...q, values: null })));
  assert.throws(() => bindFormPage(page({ ...q, values: ['  '] })));
  const many = new Uint8Array(1000000);
  assert.throws(() => compare(page({ ...q, field: 'document', type: 'file', values: Array(17).fill(many) })));
  assert.throws(() => compare(page(q, q)));
  assert.throws(() => compare(page(...Array.from({ length: 31 }, (_, i) => ({ ...q, key: String(i) })))));
  assert.throws(() => compare(page({ ...q, type: 'password' })));
  assert.throws(() => compare(page({ ...q, field: 'document', type: 'file', values: ['same.pdf'] })));
  assert.throws(() => compare(page({ ...q, field: 'document', type: 'file', values: [new Uint8Array()] })));
  assert.throws(() => compare(page({ ...q, session: 'ignored' })));
  assert.throws(() => plan([item(1, { readback: page(q) })]));
});
test('form readers contain exceptions, serialize recovery and never dispatch access or final controls', async () => {
  let active = 0, peak = 0;
  const visited = [], gate = Promise.withResolvers();
  const read = createFormReviewer(async ({ id, action }) => {
    visited.push(id);
    active++;
    peak = Math.max(active, peak);
    try {
      if (id === item(1).id) throw new Error('private error');
      if (id === item(2).id) await gate.promise;
      if (id === item(3).id) return { value: 'private observation' };
      if (id === item(4).id) return 'timeout';
      return 'read-back';
    } finally {
      active--;
    }
  });
  const run = (items, opts = {}) => read({ transport: 'independent-tabs', limit: 4, items, ...opts });
  const batch = [1, 2, 3, 4, 5].map((n) => item(n));
  const promise = run(batch);
  await assert.rejects(run(batch), /settle/);
  assert.equal(active, 1);
  gate.resolve();
  const first = await promise;
  assert.equal(peak, 2);
  assert.deepEqual(visited, batch.slice(0, 4).map((x) => x.id));
  assert.deepEqual(first.readings.map((r) => r.result), ['mismatch', 'read-back', 'mismatch', 'timeout']);
  assert.doesNotMatch(JSON.stringify(first), /private/);
  assert.equal(first.recent.at(-1), 'timeout');
  first.recent.length = 0;
  const fresh = [6, 7, 8, 9].map((n) => item(n));
  for (let n = 0; n < 3; n++) {
    const result = await run(fresh.slice(n), { recent: ['read-back', 'read-back', 'read-back'] });
    assert.equal(result.plan.capacity, 1);
    assert.equal(result.readings.length, 1);
  }
  const open = await run(fresh);
  assert.equal(open.readings.length, 4);
  assert.equal(open.plan.authorized, false);
  for (const change of [{ phase: 'review' }, { phase: 'attachment' }, { access: 'sign-in' },
    { phase: 'attempt' }, { access: 'register' }, { differences: ['consent'] }])
    assert.deepEqual((await run([item(10, change)])).readings, []);
  assert.equal((await run(fresh, { transport: 'shared-focus' })).readings.length, 1);
  assert.equal(active, 0);
});
test('form review preserves workspace holds, prior exact requisitions and personal restrictions', () => {
  const source = (n) => ({
    title: 'Analyst', company: 'Example Lab', url: 'https://careers.example.org/' + n,
    requisition: 'J-' + n,
  });
  const jobs = [source(1), { ...source(2), requisition: 'J-1' }, source(3),
    { ...source(4), status: 'closed' },
    { ...source(5), description: 'Do not use AI to apply.' },
    { ...source(6), fields: [{ type: 'text', required: true, label: 'Reference name' }] },
    source(7), source(8), { ...source(9), requisition: 'J-8' }].map((x) => normalize(x));
  const items = jobs.map((j, i) => item(i + 1, { id: j.id }));
  const locked = { [jobs[0].id]: { state: 'skip', phase: 'held', source: 'host' } };
  const past = archiveRecords([{ ...source(3), state: 'already-applied' }]);
  const result = plan(items, {}, formTracks(items, jobs, past, locked));
  assert.deepEqual(result.next.map((x) => x.id), [jobs[6].id]);
  assert.equal(result.held.length, 8);
  assert.deepEqual(result.held.find((x) => x.id === jobs[2].id), { id: jobs[2].id, reason: 'received' });
  assert.equal(Object.keys(locked).length, 1);
});
test('shared sign-in origins serialize different tenants, but never share a suggested login', () => {
  const other = { ...account, tenant: 2 };
  const x = item(1, signedIn);
  const y = item(2, { ...signedIn, target: other, presented: other });
  const mix = plan([x, y, item(3)], { limit: 4 });
  assert.deepEqual(mix.next.map((j) => j.id), [item(3).id, x.id]);
  assert.deepEqual(mix.deferred, [y.id]);
  for (const [key, reason] of [['tenant', 'employer'], ['identity', 'identity'], ['portal', 'portal']]) {
    const bad = { ...x, presented: { ...account, [key]: 12 } };
    assert.deepEqual(plan([bad]).held, [{ id: x.id, reason }]);
  }
  assert.equal(plan([{ ...x, tenant: 3 }]).held[0].reason, 'portal');
  assert.equal(plan([{ ...x, target: undefined }]).held[0].reason, 'portal');
  const missing = plan([item(1, { access: 'session' }), y]);
  assert.equal(missing.capacity, 1);
  assert.equal(missing.next[0].action, 'review-access');
  assert.equal(missing.authorized, false);
});
test('an application verification does not authorize account access, signup, reset, or MFA', () => {
  const check = (purpose, allowed, change = {}) =>
    plan([item(1, { ...signedIn, challenge: { purpose, allowed }, ...change })]);
  for (const purpose of ['login', 'registration', 'reset', 'mfa', 'unknown']) {
    assert.equal(check(purpose, 'application').held[0].reason, 'challenge');
    if (['reset', 'mfa', 'unknown'].includes(purpose))
      assert.equal(check(purpose, purpose).held[0].reason, 'challenge');
  }
  assert.equal(check('application').held[0].reason, 'challenge');
  assert.equal(check('login', 'login', { presented: undefined }).held[0].reason, 'challenge');
  const same = check('application', 'application');
  assert.equal(same.next[0].action, 'review-access');
  assert.equal(same.capacity, 1);
  assert.equal(same.authorized, false);
  assert.throws(() => check('login', 'login', { challenge: { purpose: 'login', code: 'private' } }));
  assert.equal(check('login', 'application', { phase: 'attempt' }).held[0].reason, 'reconcile');
});
test('account handoff separates saved items, registration, activation, sign-in and the exact role', () => {
  const state = (stage, changes = {}, more = {}) =>
    item(1, { ...signedIn, account: { stage, vault: 'matched', ...changes }, ...more });
  const reason = (...args) => plan([state(...args)]).held[0]?.reason;
  const action = (...args) => plan([state(...args)]).next[0]?.action;
  for (const stage of ['lookup', 'activated', 'signed-out', 'authenticated'])
    assert.equal(action(stage), 'review-access');
  assert.equal(reason('registration-requested'), 'reconcile-registration');
  assert.equal(reason('activation-pending'), 'await-activation');
  assert.equal(reason('activation-opened'), 'verify-activation');
  for (const stage of ['lookup', 'activated', 'authenticated', 'signed-out'])
    assert.equal(reason(stage, {}, { access: 'register' }), 'check-existing-account');
  assert.equal(reason('authenticated', { listing: 'other' }), 'posting');
  assert.equal(reason('lookup', { vault: 'stale' }), 'vault-mismatch');
  assert.equal(reason('lookup', { vault: 'domain-warning' }), 'domain-warning');
  assert.equal(action('authenticated', { listing: 'match' }), 'review-draft');
  assert.equal(action('authenticated', { listing: 'match' }, { presented: undefined }), 'review-access');
  assert.equal(reason('authenticated', { listing: 'match' }, { target: undefined }), 'portal');
  assert.equal(reason('authenticated', { listing: 'match' }, { presented: { ...account, identity: 6 } }), 'identity');
  assert.equal(reason('activated', {}, { phase: 'attempt' }), 'reconcile');
  assert.throws(() => action('activated', { credential: 'not-an-input' }));
});
test('account handoff isolates in-flight tenants, recovers capacity and distinguishes links from codes', () => {
  const activation = {
    purpose: 'registration', allowed: 'registration', method: 'link', allowedMethod: 'link',
    delivery: 'single-fresh-match',
  };
  const owner = (challenge) => item(1, { ...signedIn, access: 'register',
    account: { stage: 'activation-pending', vault: 'matched' }, challenge });
  const sibling = item(2, { tenant: 1, access: 'sign-in' });
  const wave = plan([sibling, owner(), item(3), item(4)]);
  assert.deepEqual(wave.held.map((x) => x.reason), ['account-in-progress', 'await-activation']);
  assert.deepEqual(wave.next.map((x) => x.id), [item(3).id, item(4).id]);
  for (const change of [{ purpose: 'login' }, { allowed: 'application' }, { method: 'code' },
    { method: undefined, allowedMethod: undefined }, { delivery: 'ambiguous' },
    { delivery: 'expired' }, { delivery: 'missing' }, { delivery: undefined }])
    assert.equal(plan([owner({ ...activation, ...change })]).held[0].reason, 'challenge');
  const exact = plan([owner(activation)]);
  assert.equal(exact.next[0].action, 'review-access');
  assert.equal(exact.capacity, 1);
  assert.equal(exact.authorized, false);
  assert.throws(() => plan([owner({ ...activation, message: 'do-not-send' })]));
  for (const purpose of ['registration', 'login', 'reset', 'mfa']) {
    const challenge = { purpose, allowed: purpose };
    assert.equal(plan([item(1, { ...signedIn, challenge })]).held[0].reason, 'challenge');
  }
});
test('readback catches a stale CV, dates, added employer, lost or reordered links and new fields', () => {
  const diff = (field, expected, observed) => ({ field, expected, observed });
  const readback = [
    diff('document', [1], [2]),
    diff('school', [3, 7], [3, 6]),
    diff('employment', [2, 4], [2, 4, 9]),
    diff('links', [1, 2], [2, 1]),
    diff('links', [1, 2], [1]),
    diff('field-set', [1, 2], [1, 2, 3]),
    diff('contact', [2], [2]),
  ];
  const review = plan([item(1, { readback }), item(2)]);
  assert.equal(review.capacity, 1);
  assert.equal(review.next[0].action, 'read-back');
  assert.deepEqual(review.next[0].differences, ['document','school','employment','links','field-set']);
  for (const field of ['posting', 'consent', 'signature', 'authorization', 'opt-in']) {
    const changed = plan([item(1, { readback: [...readback, diff(field, [], [1])] })]);
    assert.equal(changed.held[0].reason, field);
  }
  for (const unsafe of [['private'], [0], [-1], [1001], [null], Array(65).fill(1)]) {
    assert.throws(() => plan([item(1, { readback: [diff('document', [1], unsafe)] })]));
  }
  const ok = plan([item(1, { readback: readback.map((r) => ({ ...r, observed: r.expected })) })]);
  assert.deepEqual(ok.next, [{ id: item(1).id, action: 'review-draft' }]);
});
test('readback catches a stray skill after blur without confusing sorting with a substitution', () => {
  const check = (observed, expected = [3, 10, 1], field = 'skills') =>
    plan([item(1, { readback: [{ field, expected, observed }] }), item(2)]);
  const sorted = [1, 3, 10];
  assert.equal(check(sorted).next[0].action, 'review-draft');
  assert.deepEqual(sorted, [1, 3, 10]);
  for (const observed of [[1, 3, 10, 4], [1, 3, 3], [1, 3, 4], [1, 3], [], null]) {
    const wave = check(observed);
    assert.deepEqual(wave.next, [{ id: item(1).id, action: 'read-back', differences: ['skills'] }]);
    assert.deepEqual(wave.deferred, [item(2).id]);
    assert.equal(wave.authorized, false);
  }
  assert.equal(check(null, []).next[0].action, 'read-back');
  assert.equal(check([], []).next[0].action, 'review-draft');
  assert.equal(check(null, [], 'consent').held[0].reason, 'consent');
  assert.equal(check(sorted, [10, 3, 1], 'answer').next[0].action, 'read-back');
  assert.throws(() => check(['untrusted']));
});
test('pay readback requires amount, currency, period and basis to match after blur', () => {
  const check = (observed, expected = [1, 2, 3, 4]) =>
    plan([item(1, { readback: [{ field: 'pay', expected, observed }] }), item(2)]);
  assert.equal(check([1, 2, 3, 4]).next.length, 2);
  for (const seen of [null, [], [1], [5, 2, 3, 4], [1, 6, 3, 4], [1, 2, 7, 4], [1, 2, 3, 8]]) {
    const wave = check(seen);
    assert.deepEqual(wave.next, [{ id: item(1).id, action: 'read-back', differences: ['pay'] }]);
    assert.deepEqual(wave.deferred, [item(2).id]);
  }
  assert.equal(check([1], [1]).next[0].action, 'read-back');
  assert.throws(() => check([82000, 2, 3, 4]));
});
test('form review limits parallelism to independent tenants and recovers only after three clean readbacks', () => {
  const items = [
    item(1, { access: 'register' }),
    item(2),
    item(3, { tenant: 2 }),
    item(4),
    item(5, { access: 'session' }),
  ];
  const healthy = plan(items);
  assert.deepEqual(
    healthy.next.map((x) => x.id),
    [item(2).id, item(4).id]
  );
  assert.equal(healthy.authorized, false);
  assert.equal(plan(items, { order: 'given' }).next[0].id, item(1).id);
  assert.equal(plan([item(1, { tenant: undefined }), item(2)]).next.length, 1);
  assert.equal(plan([item(1, { access: 'unknown', phase: 'attachment' }), item(2)]).next.length, 1);

  for (const failure of ['timeout', 'busy', 'mismatch']) {
    const recent = ['read-back', failure];
    for (let i = 0; i < 3; i++) {
      const wave = plan(items, { recent });
      assert.equal(wave.next.length, 1);
      assert.equal(wave.constrained, true);
      recent.push('read-back');
    }
    assert.deepEqual(plan(items, { recent }), healthy);
  }
  assert.equal(plan(items, { transport: 'shared-focus', limit: 4 }).next.length, 1);
  for (const phase of ['attachment', 'review']) {
    const res = plan([item(1, { phase }), item(2)]);
    assert.equal(res.capacity, 1);
    assert.deepEqual(res.deferred, [item(2).id]);
  }
  assert.equal(plan([item(1, { access: 'sign-in' }), item(2, { access: 'register' })]).next.length, 1);
});
test('form review reconciles partial drafts, never retries ambiguous outcomes and does not collect raw values', () => {
  const base = [
    item(1, { phase: 'attempt', differences: ['timeout'] }),
    item(2, { differences: ['location', 'field-set'] }),
    item(3, { differences: ['references'] }),
    item(4),
    item(5, { phase: 'received' }),
    item(6, { differences: ['consent'] }),
  ];
  const result = plan(base);
  assert.deepEqual(result.next, [
    { id: item(2).id, action: 'read-back', differences: ['location', 'field-set'] },
  ]);
  assert.deepEqual(
    result.held.map((x) => x.reason),
    ['reconcile', 'references', 'received', 'consent']
  );
  assert.deepEqual(result.deferred, [item(4).id]);
  assert.equal(plan([item(1), item(2, { tab: 1 })]).held.length, 2);
  assert.equal(
    plan([item(1), item(2)], {}, { [item(2).id]: { state: 'verify-attempt' } }).held[0].reason,
    'reconcile'
  );
  for (const bad of [
    [item(1), item(1)],
    [item(2, { phase: 'submit' })],
    [item(3, { email: 'never-export-this' })],
    [item(1, { differences: ['private reply'] })],
    [],
  ])
    assert.throws(
      () => plan(bad),
      (err) => !err.message.includes('never-export-this')
    );
});
test('form review accounts for every job exactly once across 1,000 simulated independent forms', () => {
  for (let n = 0; n < 1000; n += 50) {
    const items = Array.from({ length: 50 }, (_, i) =>
      item(n + i + 1, {
        tenant: (i % 7) + 1,
        phase: ['inspect', 'draft', 'review', 'manual', 'received'][i % 5],
      })
    );
    const wave = plan(items, { limit: 4 });
    const listed = [...wave.next.map((x) => x.id), ...wave.held.map((x) => x.id), ...wave.deferred];
    assert.deepEqual(listed.sort(), items.map((x) => x.id).sort());
    assert.equal(wave.next.length, 4);
    assert.equal(wave.held.length, 20);
  }
});

test('all form access lanes share a stable priority and challenges never dispatch', () => {
  const items = ['handoff', 'register', 'verify', 'sign-in', 'unknown', 'session', 'public'].map((access, i) =>
    item(i + 1, { access }));
  const wave = plan(items, { transport: 'shared-focus' });
  assert.equal(wave.next[0].id, items[6].id);
  assert.deepEqual(wave.deferred, items.slice(1, 6).reverse().map(i => i.id));
  assert.deepEqual(wave.held, [{ id: items[0].id, reason: 'manual' }]);
  assert.equal(plan(items.slice(0, 3)).next[0].action, 'review-access');
  assert.equal(plan(items.slice(0, 3)).capacity, 1);
  assert.equal(plan(items, { order: 'given' }).next[0].id, items[1].id);
});
