import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Workspace } from '../src/campaign/workspace.mjs';
import { workLimits } from '../src/campaign/reservations.mjs';
import { clientConfig } from '../src/interfaces/config.mjs';
import { syntheticBatch } from './bench.mjs';

// This is an integration benchmark. Real processes and files, fictional
// inputs. The parent never connects to a configured host or a live board.
const size = Number(process.argv[2] ?? 300),
  workers = Number(process.argv[3] ?? 4);
assert(
  Number.isInteger(workers) && workers > 0 && workers <= workLimits.parallel,
  'Choose 1 to 4 clients.'
);
assert(Number.isInteger(size) && size >= 1 && size <= 1000, 'Choose 1 to 1000 synthetic roles.');
const home = mkdtempSync(join(tmpdir(), 'Sprintflare concurrent '));
const start = performance.now();
const w = new Workspace(home);
const batchLimit = Math.min(25, Math.max(1, Math.floor(size / (2 * workers))));
const seen = new Set();
const pages = [];
let calls = 0,
  starts = 0,
  confirmed = 0;
async function connect() {
  const client = new Client({ name: 'sprintflare-bench', version: '0.1.0' });
  const config = JSON.parse(clientConfig('json', home, { bind: true })).mcpServers.sprintflare;
  const transport = new StdioClientTransport({ ...config, stderr: 'pipe', env: { NODE_NO_WARNINGS: '1' } });
  try {
    await client.connect(transport);
    starts++;
    const { tools } = await client.listTools();
    assert(tools.every((t) => !t.annotations.openWorldHint));
    const call = async (name, args = {}) => {
      const before = performance.now();
      const r = await client.callTool({ name: 'career_' + name, arguments: args }, undefined, {
        timeout: 120000,
      });
      assert(!r.isError, name + ' failed');
      calls++;
      const result = JSON.parse(r.content[0].text);
      if (name === 'prepare') pages.push(Math.round(performance.now() - before));
      return result;
    };
    return { call, close: () => client.close() };
  } catch (e) {
    await client.close();
    throw e;
  }
}
async function worker(index) {
  let client = await connect(),
    n = 0;
  try {
    for (let call = 0; call <= Math.ceil(size / batchLimit) + 1; call++) {
      const page = await client.call('prepare', { limit: batchLimit });
      assert.equal(page.submitted, false);
      assert.equal(page.externalWrites, 0);
      assert.deepEqual(page.issues, []);
      assert(!['cancelled', 'refresh'].includes(page.stop));
      for (const packet of page.packets) {
        assert(!seen.has(packet.id), 'Duplicate packet in independent clients');
        assert.equal(packet.pages, 1);
        assert.equal(packet.version, 1);
        assert.equal(packet.verdict, 'ready-for-review');
        assert.equal(packet.localFile, 'resumes/' + packet.id + '/v0001/Resume.pdf');
        seen.add(packet.id);
        n++;
      }
      if (!page.packets.length) break;
      if (index === 0 && call === 0) {
        await client.close();
        client = await connect();
      }
    }
    return n;
  } finally {
    await client.close();
  }
}
try {
  const { jobs, profile, policy } = syntheticBatch(size, 'qualified');
  w.setup(profile, policy, true);
  w.ingest(jobs);
  const first = w.run();
  assert.equal(first.stats.questionOccurrences, 2 * size);
  assert.equal(first.questions.length, 2);
  w.answer(
    first.questions.map((q) => ({ key: q.key, value: q.kind === 'authorization' })),
    true
  );
  const ready = w.run();
  assert.equal(ready.stats.byStatus.rehearsed, size);
  const initMs = Math.round(performance.now() - start);
  const completed = await Promise.allSettled(Array.from({ length: workers }, (_, i) => worker(i)));
  for (const row of completed) if (row.status === 'rejected') throw row.reason;
  const distribution = completed.map((r) => r.value);
  const preparedMs = Math.round(performance.now() - start);
  const queue = w.queue();
  assert.equal(queue.counts.current, size);
  assert.equal(queue.matched, 0);
  assert.equal(seen.size, size);
  assert.equal(w.db.values('versions').length, size);
  for (const { id, version } of jobs) {
    assert(seen.has(id));
    const folder = join(home, 'resumes', id, 'v0001');
    const review = JSON.parse(readFileSync(join(folder, 'review.json')));
    const { answers } = JSON.parse(readFileSync(join(folder, 'Answers.json')));
    assert.equal(review.listing, id);
    assert.equal(review.version, version);
    assert.equal(review.pages, 1);
    assert(review.ordered && review.extracted && review.insideMargins);
    assert.equal(answers[0].value, profile.name);
    assert.equal(answers[1].value, profile.email);
    assert.equal(answers[2].state, 'attachment');
    assert(answers.slice(3, 6).every((a) => a.state === 'skipped' && a.value === undefined));
    assert.deepEqual(
      answers.slice(-2).map((a) => a.value),
      ['Yes', 'No']
    );
    confirmed++;
  }
  const final = await connect();
  try {
    const replay = await final.call('prepare', { limit: batchLimit });
    assert.equal(replay.attempts, 0);
    assert.equal((await final.call('queue')).counts.current, size);
  } finally {
    await final.close();
  }
  assert.deepEqual(w.db.values('work'), []);
  assert(w.db.journal().verified);
  assert.equal(w.db.values('events').length, 0);
  pages.sort((a, b) => a - b);
  const percentile = (f) => pages[Math.max(0, Math.ceil(pages.length * f) - 1)];
  console.log(
    JSON.stringify({
      mode: 'qualified-synthetic',
      size,
      workers,
      batchLimit,
      starts,
      calls,
      distribution,
      initMs,
      preparedMs,
      totalMs: Math.round(performance.now() - start),
      callMs: { p50: percentile(0.5), p95: percentile(0.95), max: pages.at(-1) },
      verified: confirmed,
      distinct: seen.size,
      versions: w.db.values('versions').length,
      checkedValues: confirmed * 4,
      skippedOptional: confirmed * 3,
      decisions: first.questions.length,
      emptyReplay: true,
      duplicateVersions: 0,
      remainingLeases: 0,
      submitted: 0,
      modelCalls: 0,
      externalWrites: 0,
    })
  );
} finally {
  w.close();
  rmSync(home, { recursive: true, force: true });
}
