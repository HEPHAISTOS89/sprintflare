import { routePlanner, executionOrder } from './routing.mjs';
import { assert, key, now, hash, distinct } from '../common/safety.mjs';
import { forProfession } from '../profile/schema.mjs';
import { evidenceHints } from '../profile/projects.mjs';
import { evaluate, staleSnapshot } from './evaluate.mjs';
import { groupQuestions, resolveFields, withConfirmedEducation } from './questions.mjs';
import { validateDecisions } from '../profile/memory.mjs';
import { uniqueListings } from '../discovery/jobs.mjs';
import { protectedRequisitions, requisitionKey as reference } from '../discovery/history.mjs';
import { packetState } from '../resume/packet.mjs';
import { journey, registrationScope } from '../simulation/journey.mjs';

const precedence = ['priority', 'consider', 'stretch', 'review', 'excluded', 'quarantine'];
export const skipBands = ['quarantine', 'excluded', 'review'];
const count = (out, k) => (out[k] = (out[k] || 0) + 1);
export function campaign({
  intent = false,
  profile,
  policy,
  jobs,
  decisions = [],
  caps = {},
  snapshots = {},
  projects = [],
  documents = [],
  scenarios = {},
  checkpoints = {},
  tracks = {},
  packets = {},
  analysis = {},
  previews = {},
  at = now(),
}) {
  assert(profile && policy, 'Import an approved candidate and campaign first.');
  const today = at.slice(0, 10);
  validateDecisions(decisions, today);
  const { jobs: unique, repeated } = uniqueListings(jobs);
  const effective = withConfirmedEducation(profile, decisions, today);
  const cache = {},
    reuse = { scored: 0, cached: 0, screenedOut: 0 };
  // Bound cached fits to the posting, date, actual policy and approved evidence.
  // No account, form or question state is served from this optimization.
  const epoch = hash([
    'fit-v18',
    today,
    effective,
    policy,
    snapshots,
    decisions.filter((d) => ['authorization', 'sponsorship'].includes(d.kind)),
  ]);
  const results = unique
    .map((job) => {
      const { seenAt, ...listing } = job;
      const signature = hash([epoch, listing, staleSnapshot(job, policy, today)]);
      const saved = analysis[job.id];
      const hit = saved?.signature === signature;
      const base = hit ? saved.fit : evaluate(job, effective, policy, { snapshots, today, decisions });
      if (hit) reuse.cached++;
      else reuse.scored++;
      if (base.depth === 'constraints' || base.band === 'quarantine') reuse.screenedOut++;
      cache[job.id] = { signature, fit: base };
      const evaluation = { ...base };
      const { band, score, review, blocks } = evaluation;
      const unsafe = band === 'quarantine';
      if ((projects.length || documents.length) && !unsafe && band !== 'excluded') {
        evaluation.hints = evidenceHints(
          evaluation,
          projects,
          forProfession(profile, evaluation.domain.code).preferences,
          documents
        );
      }
      const record = {
        id: job.id,
        version: job.version,
        provider: job.provider,
        requisitionKey:reference(job),
        synthetic: job.synthetic,
        title: unsafe ? 'Quarantined listing' : job.title,
        company: unsafe ? 'Withheld' : job.company,
        location: unsafe ? '' : job.location,
        evaluation,
        band,
        score,
        fields: [],
        status: band,
        reason: [...blocks, ...review].join('; ') || null,
      };
      const prior = tracks[job.id];
      if (!unsafe && prior && prior.state !== 'active') {
        record.status = prior.state;
        if (prior.source === 'archive') record.archive = prior.record;
        record.reason =
          prior.state === 'already-applied'
            ? 'Previously reported by the candidate'
            : prior.state === 'verify-attempt'
              ? 'Verify a reported attempt before taking any further step'
              : 'Set aside by the candidate';
        if (prior.source === 'form-review')
          record.reason = prior.reason === 'restricted-form'
            ? 'Restricted form detected. Do not proceed with this application.'
            : 'Form changed. Review an updated listing before resuming.';
        if (prior.source === 'host') {
          const changed = prior.version !== job.version;
          record.host = { phase: prior.phase, followUp: prior.followUp, changed,
            ...(prior.reason ? { reason: prior.reason } : {}) };
          if (changed) record.status = 'verify-attempt';
          record.reason = changed
            ? 'Host report for another listing version; reconcile before proceeding'
            : prior.followUp
              ? 'Host reported receipt; follow-up still open'
              : prior.phase === 'received'
                ? 'Host reported a receipt, not independently verified by Sprintflare'
                : prior.phase === 'verification'
                  ? 'Verification still required. No confirmed receipt'
                  : prior.phase === 'blocked'
                    ? 'Validation blocked the attempt. Review the specific error before another attempt'
                    : 'Host attempt unresolved. Do not repeat it';
          if (prior.phase === 'held') {
            record.status = 'skip';
            record.reason = 'Before submission: ' + prior.reason +
              (changed ? ' hold on a different posting version. Reconcile separately.' : ' hold. No attempt reported.');
          }
        }
      }
      return record;
    })
    .sort(
      (a, b) =>
        precedence.indexOf(a.band) - precedence.indexOf(b.band) ||
        (b.score || 0) - (a.score || 0) ||
        a.id.localeCompare(b.id)
    );
  const index = new Map(unique.map((j) => [j.id, j]));
  const stats = {
    received: jobs.length,
    distinct: results.length,
    duplicateRows: repeated.length,
    byStatus: {},
    byBand: {},
    prepared: 0,
    fieldsFilled: 0,
    optionalSkipped: 0,
    requiresPerson: 0,
    questionOccurrences: 0,
    uniqueQuestions: 0,
    repeatedQuestionsAvoided: 0,
    estimatedReviewMinutes: 0,
    budgetMinutes: policy.humanMinutes,
    externalWrites: 0,
    submitted: 0,
    modelCalls: 0,
    modelTokens: 0,
    providerChargesUSD: 0,
  };
  // A deterministic review-time allowance, not an observed human speed.
  const queue = new Set(),
    next = {},
    batch = protectedRequisitions(unique, tracks),
    registrations = new Map();
  for (const checkpoint of Object.values(checkpoints)) {
    const reg = checkpoint.state?.registration;
    if (reg && (!registrations.has(reg.scope) || reg.verifiedUntil)) registrations.set(reg.scope, reg);
  }
  const laneFor = routePlanner(caps, at),
    eligible = [];
  for (const item of results) {
    const job = index.get(item.id);
    count(stats.byBand, item.band);
    if (['quarantine', 'excluded'].includes(item.band) || item.status !== item.band) continue;
    const collision = reference(job);
    if (collision && batch.has(collision)) {
      item.status = 'review';
      item.reason = 'Same employer and requisition as another URL';
      item.possibleDuplicate = batch.get(collision);
      continue;
    }
    if (collision) batch.set(collision, item.id);
    item.lane = laneFor(job);
    eligible.push(item);
  }
  // Resolve holds and requisition collisions in match order, then allocate
  // the bounded preparation budget. A review preview cannot displace a fit.
  const agenda = executionOrder(eligible, policy);
  // Stable access order breaks ties only after quality and deadlines.
  agenda.sort(
    (a, b) =>
      precedence.indexOf(a.band) - precedence.indexOf(b.band) ||
      (b.score || 0) - (a.score || 0) ||
      (index.get(a.id).closes || '9999').localeCompare(index.get(b.id).closes || '9999')
  );
  for (const item of agenda) {
    const job = index.get(item.id);
    const preview =
      item.band === 'review' &&
      !item.evaluation.issueCodes.some(code =>
        ['requiredField','references','restrictedForm','personalSubmission'].includes(code)) &&
      previews[job.id] === job.version &&
      (intent || policy.level >= 2) &&
      !!job.fields.length;
    if (item.band === 'review' && !preview) continue;
    if (policy.level === 0) {
      item.status = 'researched';
      continue;
    }
    if(item.band==='stretch' && !policy.includeStretch) {
      item.status='deferred'; item.reason='Exploration only: inspect weak evidence before allocating a draft';
      continue;
    }
    const fields =
      (intent || policy.level >= 2) ? resolveFields(job, profile, policy, { decisions, today, snapshots }) : [];
    const pending = distinct(
      fields.filter((f) => f.state === 'ask' && !queue.has(f.question.key)).map((f) => f.question.key)
    );
    const reviewCost = 2 + pending.length + fields.filter((f) => f.state === 'manual').length;
    if (
      stats.prepared + (stats.previewed || 0) >= policy.maxDrafts ||
      stats.estimatedReviewMinutes + reviewCost > policy.humanMinutes
    ) {
      item.status = 'deferred';
      item.reason = 'Outside the configured draft or review budget';
      continue;
    }
    pending.forEach((q) => queue.add(q));
    stats.estimatedReviewMinutes += reviewCost;
    item.fields = fields;
    if (preview) {
      item.preview = true;
      stats.previewed = (stats.previewed || 0) + 1;
      for (const f of fields) {
        if (f.state === 'ask') stats.questionOccurrences++;
        if (f.state === 'manual') stats.requiresPerson++;
      }
      continue;
    }
    stats.prepared++;
    const signature = hash([job.version, profile, policy, fields, item.evaluation.matched]);
    const old = checkpoints[job.id];
    const prior = old?.signature === signature || old?.state.step === 'reconcile' ? old.state : null;
    const registered = registrations.get(registrationScope(job, caps));
    const run = journey(job, policy, fields, caps, scenarios[job.id] || {}, prior, { at, registered });
    item.status = run.status;
    item.reason = run.reason;
    item.journey = run;
    // Store no field values, verification events or user contact details in checkpoints.
    const { fingerprint, completed, step, status, registration } = run;
    if (registration) registrations.set(registration.scope, registration);
    next[job.id] = { signature, state: { fingerprint, completed, step, status, registration } };
    for (const f of fields) {
      if (f.state === 'filled') stats.fieldsFilled++;
      if (f.state === 'skipped') stats.optionalSkipped++;
      if (f.state === 'inactive') stats.inactiveFields = (stats.inactiveFields || 0) + 1;
      if (f.state === 'manual') stats.requiresPerson++;
      if (f.state === 'ask') stats.questionOccurrences++;
    }
  }
  stats.packets = { current: 0, stale: 0, retained: 0, missing: 0 };
  stats.retainedWithChanges = 0;
  for (const item of results) {
    count(stats.byStatus, item.status);
    item.packet = packetState(
      { profile, policy, decisions, at, snapshots, tracks, intent },
      item,
      index.get(item.id),
      packets[item.id]
    );
    stats.packets[item.packet.state]++;
    if (item.packet.state === 'retained' && item.packet.changes.length) stats.retainedWithChanges++;
  }
  const questions = groupQuestions(results);
  stats.uniqueQuestions = questions.length;
  stats.repeatedQuestionsAvoided = stats.questionOccurrences - questions.length;
  const output = { results, questions, stats, checkpoints: next, reuse };
  // A storage detail, not agent-visible output or an alternate API to raw text.
  Object.defineProperty(output,'epoch',{value:epoch,enumerable:false});
  Object.defineProperty(output, 'analysis', { value: cache, enumerable: false });
  return output;
}
export function safeOverview(batch, { limit = 50, offset = 0, status, band, query = '' } = {}) {
  assert(
    Number.isInteger(limit) && limit > 0 && limit <= 500 && Number.isInteger(offset) && offset >= 0,
    'Choose a page size from 1 to 500.'
  );
  const matched = batch.results.filter(
    (r) =>
      (!status || r.status === status) &&
      (!band || r.band === band) &&
      key(r.title + ' ' + r.company).includes(key(query))
  );
  return {
    stats: batch.stats,
    matched: matched.length,
    offset,
    items: matched
      .slice(offset, offset + limit)
      .map(
        ({
          id,
          title,
          company,
          location,
          provider,
          synthetic,
          band,
          score,
          lane,
          status,
          reason,
          host,
          evaluation,
          packet,
        }) => ({
          id,
          title,
          company,
          location,
          provider,
          synthetic,
          band,
          score,
          lane,
          status,
          reason,
          ...(host ? { host } : {}),
          packet,
          profession: evaluation.domain.name,
          missing: evaluation.missing,
          matched: evaluation.matched,
          pay: evaluation.pay,
        })
      ),
    mode: 'simulation-only',
    meaning:
      'Score measures evidence coverage, not interview odds. Prepared is a plan, not a sent application.',
  };
}
export function safeDetail(item) {
  const { evaluation, journey, fields, ...base } = item;
  const { requirements, checks, clauses, ...fit } = evaluation;
  if(clauses) fit.extraction={clauses:clauses.length,unresolved:clauses.filter(c=>c.unresolved).length,negated:clauses.filter(c=>c.status==='negated').length};
  const publicJourney = journey
    ? {
        status: journey.status,
        reason: journey.reason,
        step: journey.step,
        route: journey.route,
        trace: journey.trace,
        completed: journey.completed,
        simulated: true,
        submitted: false,
        staged: journey.staged,
      }
    : undefined;
  return {
    ...base,
    fit: {
      ...fit,
      checks: checks?.map(({ excerpt, ...c }) => c),
      requirements: requirements.map(({ excerpt, ...x }) => x),
    },
    journey: publicJourney,
    fields: fields.map(({ index, label, required, type, state, reason, source, question }) => ({
      index,
      label,
      required,
      type,
      state,
      reason,
      source,
      questionKey: question?.key,
    })),
  };
}
