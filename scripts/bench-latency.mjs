// Independent of live hosts. Percentiles describe whole three-pass batches,
// not per-job latency, model performance, or conversion into interviews.
import { measure } from './bench.mjs';
import assert from 'node:assert/strict';

const repetitions = Number(process.argv[2] ?? 20);
assert(Number.isInteger(repetitions) && repetitions >= 2 && repetitions <= 100);
const sizes = [1, 10, 50, 100, 300, 1000];
const rows = new Map(sizes.map(n => [n, []]));
measure(10); // Exclude the first module and font initialization.
for (let i = 0; i < repetitions; i++) {
  for (const size of (i % 2 ? sizes.toReversed() : sizes)) {
    const sample = measure(size);
    assert(sample.idempotent && !sample.after && !sample.externalWrites && !sample.submitted);
    const { wrongValues, listingMismatches, duplicatePlans, permissionErrors } = sample.checked;
    assert.deepEqual([wrongValues, listingMismatches, duplicatePlans, permissionErrors], [0, 0, 0, 0]);
    rows.get(size).push(sample);
  }
}
for (const [size, samples] of rows) {
  const times = samples.map(s => s.totalThreePassMs).sort((a, b) => a - b);
  const midpoint = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[midpoint] : (times[midpoint - 1] + times[midpoint]) / 2;
  const last = samples.at(-1);
  console.log(JSON.stringify({
    size, repetitions, times, medianMs: Number(median.toFixed(2)),
    p95Ms: times[Math.ceil(0.95 * repetitions) - 1],
    maxEndRssMiB: Math.max(...samples.map(s => s.memory.end.rssMiB)),
    last: { questions: last.before, groups: last.distinctQuestions, unresolved: last.after,
      checked: last.checked, status: last.status, submitted: last.submitted },
  }));
}
