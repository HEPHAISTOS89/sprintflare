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
