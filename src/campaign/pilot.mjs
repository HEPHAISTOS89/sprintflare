import { z } from 'zod';
import { hash, key, parse, assert } from '../common/safety.mjs';
import { campaign } from './engine.mjs';

const id = z.string().regex(/^[a-f0-9]{24}$/);
export const votes = z
  .array(
    z.strictObject({
      id,
      cluster: z
        .string()
        .regex(/^[a-z0-9_-]{1,40}$/i)
        .optional(),
      wanted: z.boolean().nullable(),
      eligible: z.boolean().nullable().optional(),
    })
  )
  .length(30);
const rating = z.number().int().min(1).max(5);
const opinion = z.strictObject({
  accepted: z.boolean().nullable(),
  onTime: z.boolean().optional(),
  verified: z.boolean().optional(),
  firstPass: z.boolean().optional(),
  listingVersion: z
    .string()
    .regex(/^[a-f0-9]{20}$/)
    .optional(),
  relevance: rating,
  precision: rating,
  readability: rating,
  answers: rating,
});
const arm = z.strictObject({
  critical: z.number().int().nonnegative().optional(),
  unauthorized: z.number().int().nonnegative().optional(),
  elapsed: z.number().positive().finite().optional(),
  cost: z.number().nonnegative().finite().optional(),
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
  budget: z
    .strictObject({
      minutes: z.number().positive(),
      elapsed: z.number().positive(),
      cost: z.number().nonnegative(),
    })
    .optional(),
  stable: arm.optional(),
  counterbalanced: z.boolean().optional(),
  consented: z.boolean().optional(),
  baseline: arm,
  sprintflare: arm,
  pairs: z
    .array(z.strictObject({ id, baseline: opinion, stable: opinion.optional(), sprintflare: opinion }))
    .length(20),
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
  // Never split a participant-identified family of near-duplicate postings.
  const clusters = new Map();
  for (const r of raw) {
    const k = r.cluster ? 'cluster:' + r.cluster : r.id;
    if (!clusters.has(k)) clusters.set(k, []);
    clusters.get(k).push(r);
  }
  const splits = new Map([[0, []]]);
  for (const group of clusters.values())
    for (const [size, rows] of [...splits]) {
      const n = size + group.length;
      if (n <= 10 && !splits.has(n)) splits.set(n, [...rows, ...group]);
    }
  assert(splits.has(10), 'Cannot separate related roles into a ten-role calibration. Select another cohort.');
  const calibration = splits.get(10);
  const plan = { at: state.at, calibration, holdout: raw.filter((r) => !calibration.includes(r)) };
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
    'useful-v1',
    plan,
    results.map((r) => [r.id, r.version, r.status, r.lane, r.band, r.score, r.evaluation.matched, r.fields]),
    state.profile,
    state.policy,
    state.decisions,
    state.snapshots,
  ]);
  if (!review)
    return {
      run,
      holdout: jobs.map((j) => j.id),
      order: jobs.map((j, i) => ({
        id: j.id,
        arms: [
          ['baseline', 'stable', 'sprintflare'],
          ['stable', 'sprintflare', 'baseline'],
          ['sprintflare', 'baseline', 'stable'],
          ['sprintflare', 'stable', 'baseline'],
          ['stable', 'baseline', 'sprintflare'],
          ['baseline', 'sprintflare', 'stable'],
        ][i % 6],
      })),
      listingVersions: Object.fromEntries(jobs.map((j) => [j.id, j.version])),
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
  assert(
    data.pairs.every((p) => !!p.stable === !!data.stable),
    'Provide stable comparisons for every pair or none.'
  );
  const desired = new Set(plan.holdout.filter((r) => r.wanted && r.eligible === true).map((r) => r.id));
  const unknown = plan.holdout.filter(
    (r) => r.wanted !== false && r.eligible !== false && (r.wanted == null || r.eligible == null)
  ).length;
  const selected = results.filter(
    (r) =>
      r.lane &&
      !['review', 'deferred', 'researched'].includes(r.status) &&
      !['review', 'excluded', 'quarantine'].includes(r.band)
  );
  const selectedIds = new Set(selected.map((r) => r.id));
  const top = results
    .filter((r) => !['quarantine', 'excluded', 'review'].includes(r.band) && !r.possibleDuplicate)
    .slice(0, 10);
  const wanted = top.filter((r) => desired.has(r.id)).length;
  const falseExclusions = results.filter((r) => r.band === 'excluded' && desired.has(r.id)).map((r) => r.id);
  const ratio = top.length === 10 && !unknown && desired.size >= 10 ? wanted / 10 : null;
  function usefulPacket(p, method) {
    const c = p[method];
    return !!(
      desired.has(p.id) &&
      c.accepted &&
      c.firstPass &&
      c.verified &&
      c.onTime &&
      c.listingVersion === jobsById.get(p.id).version &&
      (method !== 'sprintflare' || selectedIds.has(p.id))
    );
  }
  const summarize = (method) => {
    const meta = data[method],
      cards = data.pairs.map((p) => p[method]);
    const accepted = cards.filter((c) => c.accepted).length;
    const incomplete = cards.filter(
      (c) =>
        c.accepted == null ||
        (c.accepted && [c.verified, c.firstPass, c.onTime, c.listingVersion].some((v) => v == null))
    ).length;
    const stale = data.pairs.filter(
      (p) => p[method].accepted && p[method].listingVersion !== jobsById.get(p.id).version
    ).length;
    const useful = data.pairs.filter((p) => usefulPacket(p, method)).length;
    const means = Object.fromEntries(
      dimensions.map((k) => [k, cards.reduce((n, c) => n + c[k], 0) / cards.length])
    );
    return {
      accepted,
      minutes: meta.minutes,
      useful,
      incomplete,
      stale,
      rescued: cards.filter((c) => c.accepted && c.firstPass === false).length,
      firstPass: cards.filter((c) => c.accepted && c.firstPass === true).length,
      coverage: desired.size ? useful / desired.size : null,
      perHour: (60 * useful) / meta.minutes,
      costPerUseful: useful && meta.cost != null ? meta.cost / useful : null,
      withinBudget: data.budget
        ? ['minutes', 'elapsed', 'cost'].every((k) => meta[k] <= data.budget[k])
        : null,
      means,
      incidents:
        meta.invented + meta.disclosed + meta.duplicates + (meta.critical ?? 0) + (meta.unauthorized ?? 0),
    };
  };
  const baseline = summarize('baseline'),
    sprintflare = summarize('sprintflare');
  const stable = data.stable ? summarize('stable') : null;
  const strata = {};
  for (const row of results) {
    const pair = data.pairs.find((p) => p.id === row.id);
    const segment = [row.evaluation.domain.code, row.provider, row.lane || 'unassigned'].join('/');
    const entry = (strata[segment] ??= { n: 0, targets: 0, useful: 0, corrected: 0, unreviewed: 0 });
    entry.n++;
    entry.targets += Number(desired.has(row.id));
    entry.useful += Number(usefulPacket(pair, 'sprintflare'));
    entry.corrected += Number(!!pair.sprintflare.accepted && pair.sprintflare.firstPass === false);
    entry.unreviewed += Number(pair.sprintflare.accepted == null);
  }
  const speed = baseline.perHour > 0 ? sprintflare.perHour / baseline.perHour : null;
  const evidence = data.prelabelled && data.blinded && data.allTimeIncluded;
  const misses = [];
  if (
    !fictional &&
    (!data.consented ||
      !data.counterbalanced ||
      !stable ||
      [data.baseline, data.stable, data.sprintflare].some((a) => a?.critical == null))
  )
    misses.push('Require consent, balanced order, stable control and critical incident review');
  if (
    stable &&
    (stable.incomplete ||
      stable.stale ||
      !stable.withinBudget ||
      stable.incidents ||
      data.stable.unauthorized == null ||
      stable.useful > sprintflare.useful ||
      dimensions.some((k) => stable.means[k] > sprintflare.means[k]))
  )
    misses.push('Incomplete stable control, incident or regression against stable');
  if (!evidence) misses.push('Incomplete labelling, blinding or time accounting');
  if (unknown || baseline.incomplete || sprintflare.incomplete || baseline.stale || sprintflare.stale)
    misses.push('Unknown targets, unjudged or stale evidence');
  if (
    ![baseline, sprintflare].every((x) => x.withinBudget) ||
    data.baseline.unauthorized == null ||
    data.sprintflare.unauthorized == null
  )
    misses.push('Verify both budgets and permissions');
  if (baseline.incidents || sprintflare.incidents)
    misses.push('Inspect every reported factual error, disclosure or duplicate');
  if (falseExclusions.length) misses.push('Review desired roles excluded by the engine');
  if (desired.size < 10) misses.push('Sparse target set: dense top-ten criterion not established');
  else if (ratio == null || ratio < 0.8)
    misses.push('Fewer than eight desired openings in a complete top ten');
  if (speed === null || speed < 2) misses.push('No observed doubling over a non-zero comparison rate');
  if (dimensions.some((k) => sprintflare.means[k] < baseline.means[k]))
    misses.push('At least one mean quality rating declined');
  if (sprintflare.useful < baseline.useful || sprintflare.accepted < baseline.accepted)
    misses.push('Fewer acceptable packets for the same roles');
  return {
    run,
    fictional,
    paired: paired.size,
    baseline,
    sprintflare,
    stable,
    strata,
    stableMultiple: stable?.perHour > 0 ? sprintflare.perHour / stable.perHour : null,
    speedMultiple: speed,
    selection: {
      desired: desired.size,
      unknown,
      selected: selected.length,
      selectedTargets: selected.filter((r) => desired.has(r.id)).length,
      feasibleRecall: desired.size ? wanted / Math.min(10, desired.size) : null,
      top: top.length,
      wanted,
      precisionAtTen: ratio,
      falseExclusions,
    },
    flags: misses,
    decision: fictional ? 'exercise-only' : misses.length ? 'hold' : 'review-with-candidate',
    limitation:
      'Reported inputs, not causal evidence. No decision authorizes a submission or expands permissions.',
  };
}
