import { z } from 'zod';
import { hash, key, parse, assert } from '../common/safety.mjs';
import { campaign } from './engine.mjs';

const id = z.string().regex(/^[a-f0-9]{24}$/);
export const votes = z.array(z.strictObject({ id, wanted: z.boolean() })).length(30);
const rating = z.number().int().min(1).max(5);
const opinion = z.strictObject({
  accepted: z.boolean(),
  relevance: rating,
  precision: rating,
  readability: rating,
  answers: rating,
});
const arm = z.strictObject({
  minutes: z.number().min(0.01).max(1000000),
  invented: z.number().int().nonnegative(),
  disclosed: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
});
export const comparison = z.strictObject({
  run: z.string().regex(/^[a-f0-9]{64}$/),
  prelabelled: z.boolean(),
  blinded: z.boolean(),
  allTimeIncluded: z.boolean(),
  baseline: arm,
  sprintflare: arm,
  pairs: z.array(z.strictObject({ id, baseline: opinion, sprintflare: opinion })).length(20),
});
const dimensions = ['relevance', 'precision', 'readability', 'answers'];

// A neutral view for collecting votes before exposing any fit scores.
export function practiceRole(job) {
  const host = new URL(job.url).hostname.replace(/\.$/, '');
  return (
    !!job.synthetic || /(?:^|\.)(?:invalid|test|example|localhost|example\.(?:org|com|net))$/i.test(host)
  );
}
export function pilotPool({ jobs, tracks }) {
  return jobs
    .filter((j) => !j.warnings.length && (!tracks[j.id] || tracks[j.id].state === 'active'))
    .map(({ id, title, company, location, url, synthetic, status }) => ({
      id,
      title,
      company,
      location,
      url,
      synthetic,
      status,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

// Lock the candidate's decisions and offer versions before scoring. The
// deterministic split depends on identities, not input order or votes.
export function planPilot(db, state, input) {
  assert(!db.get('pilot'), 'This workspace already has a pilot. Use another workspace for a new trial.');
  const labels = parse(votes, input, 'pilot labels');
  const jobs = new Map(state.jobs.map((j) => [j.id, j]));
  const raw = labels.map((v) => {
    const job = jobs.get(v.id);
    assert(job && !job.warnings.length, 'Use known, non-quarantined postings.');
    assert(
      !state.tracks[job.id] || state.tracks[job.id].state === 'active',
      'Do not judge a known attempt or set-aside listing as a new opportunity.'
    );
    return { ...v, version: job.version };
  });
  assert(new Set(raw.map((r) => r.id)).size === 30, 'Choose 30 distinct listings.');
  const refs = raw
    .map((r) => jobs.get(r.id))
    .filter((j) => j.requisition)
    .map((j) => key(j.company) + '|' + key(j.requisition));
  assert(new Set(refs).size === refs.length, 'Review repeated requisitions before splitting the trial.');
  raw.sort((a, b) => hash(a.id).localeCompare(hash(b.id)));
  const plan = { at: state.at, calibration: raw.slice(0, 10), holdout: raw.slice(10) };
  db.write('pilot.freeze', () => db.set('pilot', 'main', plan), state.revision);
  return {
    calibration: plan.calibration,
    holdout: plan.holdout.map((x) => x.id),
    sealed: hash(plan),
    note: 'Keep the 20 holdout roles out of tuning. Labels and blinding are candidate reports, not independent observations.',
  };
}

export function scorePilot(plan, state, review) {
  assert(plan, 'Freeze a labelled pilot before scoring.');
  const jobsById = new Map(state.jobs.map((j) => [j.id, j]));
  const check = ({ id, version }) => {
    const j = jobsById.get(id);
    assert(
      j && j.version === version && !j.warnings.length,
      'One of the frozen listings changed or is unavailable. Do not mix versions.'
    );
    return j;
  };
  const jobs = plan.holdout.map(check);
  const calibration = plan.calibration.map(check);
  // Selection is tested independently of the candidate's own manual tracking.
  const { results } = campaign({
    ...state,
    jobs,
    tracks: {},
    previews: {},
    analysis: {},
    packets: {},
    checkpoints: {},
  });
  const fictional = [...calibration, ...jobs].some(practiceRole);
  const run = hash([
    plan,
    results.map((r) => [r.id, r.version, r.band, r.score, r.evaluation.matched, r.fields]),
    state.profile,
    state.policy,
    state.decisions,
    state.snapshots,
  ]);
  if (!review)
    return {
      run,
      holdout: jobs.map((j) => j.id),
      fictional,
      note: 'No blind ratings or time records yet. Do not claim a quality or speed advantage.',
    };
  const data = parse(comparison, review, 'paired pilot review');
  assert(data.run === run, 'Ranking or inputs changed; recheck the pilot.');
  const paired = new Set(data.pairs.map((p) => p.id));
  assert(
    paired.size === 20 && jobs.every((j) => paired.has(j.id)),
    'Rate exactly the 20 held-out postings once per method.'
  );
  const desired = new Set(plan.holdout.filter((r) => r.wanted).map((r) => r.id));
  const top = results
    .filter((r) => !['quarantine', 'excluded', 'review'].includes(r.band) && !r.possibleDuplicate)
    .slice(0, 10);
  const wanted = top.filter((r) => desired.has(r.id)).length;
  const falseExclusions = results
    .filter((r) => r.band === 'excluded' && desired.has(r.id))
    .map((r) => r.id);
  const ratio = top.length === 10 ? wanted / 10 : null;
  const summarize = (method) => {
    const meta = data[method],
      cards = data.pairs.map((p) => p[method]);
    const accepted = cards.filter((c) => c.accepted).length;
    const means = Object.fromEntries(
      dimensions.map((k) => [k, cards.reduce((n, c) => n + c[k], 0) / cards.length])
    );
    return {
      accepted,
      minutes: meta.minutes,
      perHour: (60 * accepted) / meta.minutes,
      means,
      incidents: meta.invented + meta.disclosed + meta.duplicates,
    };
  };
  const baseline = summarize('baseline'),
    sprintflare = summarize('sprintflare');
  const speed = baseline.perHour > 0 ? sprintflare.perHour / baseline.perHour : null;
  const evidence = data.prelabelled && data.blinded && data.allTimeIncluded;
  const misses = [];
  if (!evidence) misses.push('Incomplete labelling, blinding or time accounting');
  if (sprintflare.incidents) misses.push('Inspect every reported factual error, disclosure or duplicate');
  if (falseExclusions.length) misses.push('Review desired roles excluded by the engine');
  if (ratio == null || ratio < 0.8) misses.push('Fewer than eight desired openings in a complete top ten');
  if (speed === null || speed < 2) misses.push('No observed doubling over a non-zero comparison rate');
  if (dimensions.some((k) => sprintflare.means[k] < baseline.means[k]))
    misses.push('At least one mean quality rating declined');
  if (sprintflare.accepted < baseline.accepted) misses.push('Fewer acceptable packets for the same roles');
  return {
    run,
    fictional,
    paired: paired.size,
    baseline,
    sprintflare,
    speedMultiple: speed,
    selection: { desired: desired.size, top: top.length, wanted, precisionAtTen: ratio, falseExclusions },
    flags: misses,
    decision: fictional ? 'exercise-only' : misses.length ? 'hold' : 'review-with-candidate',
    limitation:
      'Reported inputs, not causal evidence. No decision authorizes a submission or expands permissions.',
  };
}
