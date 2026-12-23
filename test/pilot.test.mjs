import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.mjs';
import { Workspace } from '../src/campaign/workspace.mjs';
import { exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';

const exercises = (changes = () => ({})) =>
  Array.from({ length: 30 }, (_, i) => exampleJob(0, { id: i, questions: false, changes: changes(i) }));
const labels = (jobs) => jobs.map(({ id }) => ({ id, wanted: true, eligible: true }));
const quality = {
  verified: true,
  firstPass: true,
  onTime: true,
  accepted: true,
  relevance: 5,
  precision: 4,
  readability: 4,
  answers: 4,
};
const arm = { elapsed: 90, cost: 0, unauthorized: 0, minutes: 40, invented: 0, disclosed: 0, duplicates: 0 };
const paired = ({ run, holdout, listingVersions }) => ({
  budget: { minutes: 90, elapsed: 90, cost: 0 },
  run,
  prelabelled: true,
  blinded: true,
  allTimeIncluded: true,
  baseline: { ...arm, minutes: 80 },
  sprintflare: { ...arm },
  pairs: holdout.map((id) => ({
    id,
    baseline: { ...quality, listingVersion: listingVersions[id] },
    sprintflare: { ...quality, listingVersion: listingVersions[id] },
  })),
});

test('neutral pilot view, locked calibration split and independent paired arithmetic survive a new client', (t) => {
  const jobs = exercises(),
    { w, home } = setup(t, { jobs });
  const pool = w.pilotPool();
  assert.equal(pool.length, 30);
  assert.equal(w.pilotProgress().available, 0);
  assert.ok(pool.every((j) => !('score' in j || 'band' in j || 'evaluation' in j)));
  assert.throws(() => w.planPilot(labels(jobs)), /Confirm/);
  const frozen = w.planPilot(labels(jobs), true);
  assert.equal(w.pilotProgress().stage, 'practice-only');
  assert.equal(frozen.calibration.length, 10);
  assert.equal(frozen.holdout.length, 20);
  assert.equal(new Set([...frozen.calibration.map((v) => v.id), ...frozen.holdout]).size, 30);
  assert.throws(() => w.planPilot(labels(jobs), true), /already/);
  const other = setup(t, { jobs }).w;
  assert.deepEqual(other.planPilot(labels(jobs).reverse(), true).holdout, frozen.holdout);
  const second = new Workspace(home);
  t.after(() => second.close());
  const evaluation = second.pilot();
  assert.equal(evaluation.run, w.pilot().run);
  assert.equal(evaluation.decision, undefined);
  const result = w.pilot(paired(evaluation));
  assert.equal(result.selection.precisionAtTen, 1);
  assert.equal(result.sprintflare.perHour, 30);
  assert.equal(result.speedMultiple, 2);
  assert.equal(result.decision, 'exercise-only');
  assert.deepEqual(result.flags, []);
  w.forget('jobs', frozen.holdout[0], true);
  assert.throws(() => second.pilot(), /Freeze/);
});
test('never silently reselect duplicates, attempted roles, changed versions, invalid pairs or a different policy', (t) => {
  const jobs = exercises(),
    { w } = setup(t, { jobs });
  assert.throws(() => w.planPilot(labels(jobs.slice(1)), true), /labels/);
  assert.throws(() => w.planPilot(labels([...jobs.slice(1), jobs[2]]), true), /distinct/);
  const copied = exercises(() => ({ requisition: 'K-1' }));
  assert.throws(() => setup(t, { jobs: copied }).w.planPilot(labels(copied), true), /requisitions/);
  w.track(jobs[0].id, 'already-applied', true);
  assert.equal(w.pilotPool().length, 29);
  assert.throws(() => w.planPilot(labels(jobs), true), /known attempt/);
  w.track(jobs[0].id, 'active', true);
  const plan = w.planPilot(labels(jobs), true);
  const r = paired(w.pilot());
  r.pairs[0].id = plan.calibration[0].id;
  assert.throws(() => w.pilot(r), /exactly/);
  w.policy({ ...demoPolicy(), level: 0 }, true);
  assert.throws(() => w.pilot(r), /changed/);
  const id = jobs.findIndex((j) => j.id === plan.holdout[0]);
  w.ingest([exampleJob(0, { id, changes: { company: 'Revised role' } })], { replace: true });
  assert.throws(() => w.pilot(), /changed/);
});
test('missing baseline, declines, unblinded scores, exclusions and incidents stay visible, including empty top tens', (t) => {
  const jobs = exercises(() => ({ status: 'closed' })),
    { w } = setup(t, { jobs });
  w.planPilot(labels(jobs), true);
  const sample = paired(w.pilot());
  for (const p of sample.pairs) p.baseline.accepted = false;
  sample.sprintflare.invented = 1;
  sample.blinded = false;
  sample.pairs[2].sprintflare.precision = 1;
  const result = w.pilot(sample);
  assert.equal(result.selection.falseExclusions.length, 20);
  assert.equal(result.selection.precisionAtTen, null);
  assert.equal(result.speedMultiple, null);
  assert.equal(result.flags.length, 6);
  sample.pairs[2].sprintflare.answers = 6;
  assert.throws(() => w.pilot(sample), /paired pilot review/);
});

test('useful throughput joins interest, eligibility and current first-pass receipts for every overlap', (t) => {
  const jobs = exercises();
  const seed = setup(t, { jobs }).w;
  const { holdout } = seed.planPilot(labels(jobs), true);
  const desired = new Set(holdout.slice(0, 10));
  const w = setup(t, { jobs }).w;
  w.planPilot(
    jobs.map((j) => ({ id: j.id, wanted: desired.has(j.id), eligible: true })),
    true
  );
  const r = paired(w.pilot());
  for (let n = 0; n <= 10; n++) {
    r.pairs.forEach((p, i) => {
      p.baseline.accepted = desired.has(p.id);
      p.sprintflare.accepted = i < n || (i >= 10 && i < 20 - n);
    });
    const result = w.pilot(r);
    assert.equal(result.sprintflare.useful, n);
    assert.equal(result.speedMultiple, n / 5);
    assert.equal(result.decision, 'exercise-only');
  }
  r.pairs[0].sprintflare.listingVersion = '0'.repeat(20);
  r.pairs[1].sprintflare.firstPass = false;
  r.pairs[2].sprintflare.verified = false;
  r.pairs[3].sprintflare.onTime = false;
  r.sprintflare.cost = 1;
  assert.equal(w.pilot(r).sprintflare.useful, 6);
  assert.equal(w.pilot(r).sprintflare.withinBudget, false);
  const legacy = setup(t, { jobs }).w;
  legacy.planPilot(
    jobs.map(({ id }) => ({ id, wanted: true })),
    true
  );
  const old = legacy.pilot(paired(legacy.pilot()));
  assert.equal(old.speedMultiple, null);
  assert.equal(old.selection.unknown, 20);
});

test('I01 I02 grouped holdout, stable control, counterbalanced assignments, critical incident veto and strata', (t) => {
  const jobs = exercises(),
    w = setup(t, { jobs }).w;
  const plan = w.planPilot(
    labels(jobs).map((r, i) => ({ ...r, cluster: 'pair' + Math.floor(i / 2) })),
    true
  );
  for (let i = 0; i < jobs.length; i += 2)
    assert.equal(plan.holdout.includes(jobs[i].id), plan.holdout.includes(jobs[i + 1].id));
  const request = w.pilot();
  assert.equal(new Set(request.order.map((r) => r.arms.join(','))).size, 6);
  const sample = paired(request);
  sample.stable = { ...arm, critical: 1 };
  assert.throws(() => w.pilot(sample), /stable comparisons/);
  sample.pairs.forEach((p) => (p.stable = { ...p.baseline }));
  const result = w.pilot(sample);
  assert.equal(result.stable.useful, 20);
  assert(result.flags.some((r) => r.includes('stable')));
  assert.equal(
    Object.values(result.strata).reduce((s, r) => s + r.n, 0),
    20
  );
  assert.equal(result.decision, 'exercise-only');
});
