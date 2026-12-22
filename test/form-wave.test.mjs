import test from 'node:test';
import assert from 'node:assert/strict';
import { planFormWave } from '../src/campaign/form-wave.mjs';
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
