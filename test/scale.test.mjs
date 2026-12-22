import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, syntheticBatch, pdfBatch } from '../scripts/bench.mjs';
import { campaign } from '../src/campaign/engine.mjs';

for (const n of [1, 10, 50, 100, 300, 1000])
  test('mixed synthetic campaign of ' + n + ' roles remains isolated and resumable', (t) => {
    const row = measure(n);
    assert.equal(row.after, 0);
    assert.ok(row.before >= row.distinctQuestions);
    assert.equal(row.submitted, 0);
    assert.equal(row.externalWrites, 0);
    if (n >= 100)
      for (const k of ['rehearsed', 'handoff', 'review', 'excluded', 'quarantine'])
        assert.ok(row.status[k] > 0, k);
    assert.equal(row.checked.verifiedAnswers, row.fieldsFilled);
    assert.equal(row.checked.permissionErrors, 0);
    assert.equal(row.checked.checkedOptional, row.optionalSkipped);
    assert.ok(row.memory.end.rssMiB > 0);
    t.diagnostic(JSON.stringify(row));
  });
test('300 deliberately equivalent fictional jobs collapse 600 occurrences to two distinct scopes', (t) => {
  const r = measure(300, 'qualified');
  assert.equal(r.distinctQuestions, 2);
  assert.equal(r.before, 600);
  assert.equal(r.status.rehearsed, 300);
  t.diagnostic(JSON.stringify(r));
});
test('11 profession-specific PDF exercises use supported facts, correct contacts and no unexpected text or unresolved required skill', async () => {
  const result = await pdfBatch(11);
  assert.equal(result.domains.length, 11);
  assert.equal(result.pages, 11);
  assert.ok(result.links > 0);
  assert.equal(Object.keys(result.layoutCounts).length, 6);
  assert.ok(result.distinctGeometries >= 6);
});
test('adding an unrelated listing or duplicating a URL does not change another fit', () => {
  const b = { ...syntheticBatch(20), at: '2027-01-02T13:00:00.000Z' };
  const a = campaign(b);
  const more = campaign({ ...b, jobs: [...b.jobs, b.jobs[0], ...b.jobs.slice(4, 9)] });
  assert.deepEqual(a.results, more.results);
  assert.equal(more.stats.duplicateRows, 6);
  const only = campaign({ ...b, jobs: [b.jobs[0]] });
  assert.deepEqual(only.results[0].evaluation, a.results.find((r) => r.id === b.jobs[0].id).evaluation);
});
