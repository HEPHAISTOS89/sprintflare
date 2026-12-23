// Run against a trusted checkout, using the SAME capture directory for both arms.
// SHA-256 values are verified before replay. No live requests or applicant data.
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const [checkout, source] = process.argv.slice(2);
const load = (rel) => import(pathToFileURL(resolve(checkout, 'src', rel)));
const { replayBoard } = await load('discovery/boards.mjs');
const { campaign } = await load('campaign/engine.mjs');
const { criteria } = await load('campaign/evaluate.mjs');
const { sample, exampleJob } = await load('simulation/fixtures.mjs');
const at = '2026-12-23T15:00:00.000Z',
  profile = sample();
const manifest = JSON.parse(readFileSync(join(source, 'receipt.json')));
const jobs = [],
  captures = [];
for (const provider of ['greenhouse', 'lever', 'ashby', 'smartrecruiters']) {
  const { board, company, time, status, sha256, rows } = manifest.find((r) => r.provider === provider);
  const bytes = readFileSync(join(source, provider + '.json'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256);
  const batch = await replayBoard({ provider, board, company }, JSON.parse(bytes), {
    listed: true,
    seenAt: at,
  });
  captures.push({
    provider,
    board,
    time,
    status,
    sha256,
    rows,
    accepted: batch.jobs.length,
    rejected: batch.failures.length,
  });
  jobs.push(...batch.jobs);
}
assert.equal(jobs.length, 214);
const plan = (jobs, options) =>
  campaign({ jobs, at, profile, policy: criteria({ level: 1, references: 'exclude-required', ...options }) })
    .results;
const titles = ['Backend Engineer', 'Software Engineer'];
const policies = {};
for (const [name, options] of Object.entries({
  open: {},
  soft: { prefer: { titles } },
  strict: { titles },
})) {
  const rows = plan(jobs, options);
  const chosen = rows.filter((r) => r.status === 'prepared');
  const counts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  policies[name] = {
    counts,
    chosen: chosen.map((r) => r.id),
    weak: chosen.filter((r) => r.band === 'stretch').length,
    withoutRequired: chosen.filter((r) => !r.evaluation.scoring?.breakdown.required.groups).length,
    ranks: rows.map(({ id, status, score, band, evaluation }, i) => [
      i + 1,
      id,
      status,
      score,
      band,
      evaluation.issueCodes,
    ]),
  };
}
const duels = [];
const lanes = ['none', 'unknown', 'existing', 'email', 'new', 'mfa', 'captcha'];
for (const a of lanes)
  for (const b of lanes) {
    const pair = [a, b].map((login, i) =>
      exampleJob(0, {
        id: i + 3,
        questions: false,
        changes: {
          login,
          title: 'Backend Engineer',
          company: 'Fiction ' + (3 + i),
          description:
            'Build a reliable shipment service, review incidents and maintain data quality. ' +
            (i
              ? 'Preferred: Python, R, Rust, Machine learning, C++, Excel, Java.'
              : 'Required: Python and SQL. Preferred: Docker.'),
        },
      })
    );
    const winner = plan(pair, { maxDrafts: 1 }).filter((r) => r.status === 'prepared');
    assert.equal(winner.length, 1);
    duels.push([a, b, winner[0].id === pair[0].id ? 'strong' : 'weak']);
  }
console.log(
  JSON.stringify({ at, captures, policies, weakWins: duels.filter((d) => d[2] === 'weak').length, duels })
);
