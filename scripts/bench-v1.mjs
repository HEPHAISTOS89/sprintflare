// Offline, qualified control plus mixed cases; idempotence and expected
// answers are checked by measure(), not inferred from timing.
import { measure } from './bench.mjs';
import assert from 'node:assert/strict';
const runs = Number(process.argv[2] || 5);
assert(Number.isInteger(runs) && runs >= 3 && runs <= 30);
for (const n of [1, 10, 50, 100, 300, 1000])
  for (const mode of ['qualified', 'mixed']) {
    const observations = Array.from({ length: runs }, () => measure(n, mode));
    const first = observations[0];
    for (const row of observations) {
      assert.deepEqual(row.status, first.status);
      assert.equal(
        Object.values(row.status).reduce((n, x) => n + x, 0),
        n
      );
      assert.equal(row.idempotent, true);
      assert.equal(row.externalWrites + row.submitted + row.modelCalls, 0);
    }
    const ms = observations.map((r) => r.totalThreePassMs).sort((a, b) => a - b);
    const quantile = (q) => ms[Math.ceil(ms.length * q) - 1];
    console.log(
      JSON.stringify({
        n,
        mode,
        runs,
        threePassMs: ms,
        p50: quantile(0.5),
        p95: quantile(0.95),
        peakMiB: Math.max(...observations.map((row) => row.memory.end.processPeakMiB)),
        correct: first.checked,
        finalStates: first.status,
        recovery: first.idempotent,
        duplicates: first.checked.duplicatePlans,
        questions: first.distinctQuestions,
        interventions: null,
        remoteRequests: 0,
        modelUSD: 0,
      })
    );
  }
