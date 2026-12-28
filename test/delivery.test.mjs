import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { Workspace } from '../src/campaign/workspace.mjs';
import { exampleJob } from '../src/simulation/fixtures.mjs';
import { setup } from './support.mjs';

function jobs(n = 1) {
  return Array.from({ length: n }, (_, i) =>
    exampleJob(0, { id: i, questions: false, changes: { requisition: 'SF-' + i } })
  );
}
function receipt(r) {
  return { mode: 'fictional-receipt', ticket: r.ticket, ...r.target };
}
async function prepared(t, n = 1) {
  const state = setup(t, { jobs: jobs(n) });
  const { w } = state;
  w.run();
  const packets = await w.batchResumes(n);
  assert.ok(packets.every((p) => p.verdict === 'ready-for-review'));
  return { ...state, packets, plan: w.practicePlan(n) };
}
test('fictional delegation binds exact current packets, performs no external writes and cannot inflate human outcomes', async (t) => {
  const { w, plan } = await prepared(t, 2);
  assert.throws(() => w.practiceDelivery(plan), /Confirm/);
  assert.throws(() => w.practiceDelivery({ ...plan, mode: 'real' }, true), /Invalid/);
  assert.throws(() => w.practiceDelivery({ ...plan, expires: new Date(0).toISOString() }, true), /fresh/);
  assert.throws(
    () => w.practiceDelivery({ ...plan, expires: new Date(Date.now() + 3600000).toISOString() }, true),
    /fresh/
  );
  assert.throws(
    () =>
      w.practiceDelivery(
        { ...plan, items: [{ ...plan.items[0], destination: 'https://example.org' }] },
        true
      ),
    /Invalid/
  );
  assert.equal(w.practiceReport().attempts, 0);
  const call = w.practiceDelivery({ ...plan, items: [...plan.items, plan.items[0]] }, true);
  assert.equal(call.externalWrites, 0);
  assert.equal(call.submitted, false);
  assert.deepEqual(
    call.results.map((x) => x.state),
    ['fictional-receipt', 'fictional-receipt', 'duplicate-held']
  );
  assert.equal(w.practiceReport().receipts, 2);
  assert.equal(w.progress().confirmed, 0);
  assert.equal(w.run().stats.submitted, 0);
  assert.throws(() => w.practicePlan(), /unblocked/);
  assert.doesNotMatch(JSON.stringify(w.practiceReport()), /@|https:|Maya|Chen|resume\.pdf|\.sqlite/i);
});
test('delays, interrupted practice, wrong identity and a mismatched version hold only their own row across restart', async (t) => {
  const { w, plan, home } = await prepared(t, 5);
  const cases = ['interrupted', 'wrong-account', 'delayed', 'wrong-version', 'receipt'];
  for (const [i, item] of plan.items.entries()) item.exercise = cases[i];
  const result = w.practiceDelivery(plan, true);
  assert.equal(result.results.filter((x) => x.state === 'needs-reconciliation').length, 4);
  const other = new Workspace(home);
  t.after(() => other.close());
  assert.ok(other.practiceDelivery(plan, true).results.every((r) => r.state === 'duplicate-held'));
  const before = other.practiceReport();
  assert.equal(before.unresolved, 4);
  const event = receipt(before.records[0]);
  for (const key of ['id', 'listing', 'packet', 'version', 'account', 'scope', 'ticket', 'fingerprint']) {
    assert.throws(
      () =>
        other.practiceReceipt(
          { ...event, [key]: key === 'version' ? event.version + 1 : '0'.repeat(event[key].length) },
          true
        ),
      /does not match/
    );
  }
  assert.equal(w.practiceReport().unresolved, 4);
  assert.equal(other.practiceReceipt(event, true).duplicate, false);
  assert.equal(w.practiceReceipt(event, true).duplicate, true);
  assert.equal(w.practiceReport().unresolved, 3);
  assert.equal(w.practiceReport().receipts, 2);
  assert.equal(w.progress().confirmed, 0);
});
test('stale files, changed decisions, revised policy and edited mandates cannot authorize a new practice action', async (t) => {
  const { w, plan, packets } = await prepared(t, 3);
  writeFileSync(packets[0].path, 'modified copy');
  plan.items[1].packet = '0'.repeat(64);
  assert.deepEqual(
    w.practiceDelivery(plan, true).results.map((r) => r.state),
    ['ineligible-or-stale', 'ineligible-or-stale', 'fictional-receipt']
  );
  await w.resume(plan.items[0].id);
  assert.equal(w.practiceDelivery(plan, true).results[0].state, 'ineligible-or-stale');
  w.policy({ ...w.state().policy, level: 3 }, true);
  assert.throws(() => w.practiceDelivery(plan, true), /requires rehearsal permission/);
  const d = setup(t);
  const input = d.w.run().questions.map((q) => ({ key: q.key, value: q.kind === 'authorization' }));
  d.w.answer(input, true);
  d.w.run();
  await d.w.batchResumes(1);
  const m = d.w.practicePlan();
  d.w.answer([{ ...input[0], value: !input[0].value }], true);
  assert.equal(d.w.practiceDelivery(m, true).results[0].state, 'ineligible-or-stale');
});
test('practice holds repeated requisitions even at a different URL and cannot target real or mislabelled job records', async (t) => {
  const {
    w,
    plan,
    jobs: [old],
  } = await prepared(t);
  w.practiceDelivery(plan, true);
  w.track(old.id, 'skip', true);
  const copy = exampleJob(0, { id: 80, questions: false, changes: { requisition: old.requisition } });
  w.ingest([copy]);
  w.run();
  await w.resume(copy.id);
  assert.throws(() => w.practicePlan(), /unblocked/);
  for (const job of [
    { ...old, synthetic: false },
    exampleJob(0, { id: 81, questions: false, changes: { url: 'https://example.org/81' } }),
  ]) {
    const real = setup(t, { jobs: [job] }).w;
    real.run();
    await real.resume(job.id);
    assert.throws(() => real.practicePlan(), /unblocked/);
    assert.equal(real.practiceDelivery(plan, true).results[0].state, 'ineligible-or-stale');
    assert.equal(real.practiceReport().attempts, 0);
  }
});
test('a range of ranked packets can be prepared in bounded pages without repeating the first page', async (t) => {
  const { w } = setup(t, { jobs: jobs(3) });
  const a = await w.batchResumes(2),
    b = await w.batchResumes(2, { offset: 2 });
  assert.equal(new Set([...a, ...b].map((p) => p.id)).size, 3);
  assert.equal(b.length, 1);
  await assert.rejects(w.batchResumes(1, { offset: -1 }), /Offset/);
});
