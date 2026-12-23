import { hash } from '../common/safety.mjs';
import { selected } from './queue.mjs';

// These metrics are evidence views, not optimization weights. A missing
// denominator is different from an observed failure. Never infer a vote.
export function metrics(batch, events, sources, minutes) {
  const decisions = new Map(),
    accepted = new Map(),
    reasons = {};
  for (const e of events) {
    if (e.kind === 'selection') decisions.set(e.id, e);
    if (e.kind === 'accepted') accepted.set(e.id, e);
  }
  const labelled = [],
    matches = [],
    useful = new Set();
  let reviews = 0,
    first = 0,
    eligible = 0,
    wrong = 0,
    held = 0,
    falsePass = 0;
  const sets = { ranked: [], chosen: [], deferred: [], delivered: [], independentlyEligible: [] };
  for (const item of batch.results) {
    const pick = selected(item);
    const label = decisions.get(item.id);
    const vote = label?.listing === item.version ? label : null;
    const acceptedEvent = accepted.get(item.id);
    const delivered = item.packet.state === 'current';
    const valid =
      delivered &&
      !!acceptedEvent &&
      acceptedEvent.listing === item.version &&
      acceptedEvent.version === item.packet.version;
    if (vote?.reason) reasons[vote.reason] = (reasons[vote.reason] || 0) + 1;
    if (vote?.eligible === true) sets.independentlyEligible.push(item.id);
    if (vote?.eligible != null) {
      labelled.push(item);
      if (vote.wanted && vote.eligible) {
        eligible++;
        if (item.band === 'excluded') wrong++;
      }
      if (!vote.eligible && pick) falsePass++;
    }
    if (item.band === 'review') held++;
    if (!['review', 'excluded', 'quarantine'].includes(item.band) && !item.possibleDuplicate) {
      sets.ranked.push(item.id);
      matches.push(vote?.eligible == null ? null : vote.eligible && vote.wanted);
    }
    if (pick) sets.chosen.push(item.id);
    if (item.status === 'deferred') sets.deferred.push(item.id);
    if (delivered) sets.delivered.push(item.id);
    if (valid && acceptedEvent.firstPass != null) {
      reviews++;
      if (acceptedEvent.firstPass && acceptedEvent.version === 1) first++;
    }
    if (
      valid &&
      pick &&
      vote?.wanted &&
      vote.eligible &&
      vote.prelabelled &&
      acceptedEvent.verified &&
      acceptedEvent.firstPass &&
      acceptedEvent.onTime &&
      acceptedEvent.version === 1
    )
      useful.add(item.requisitionKey || item.id);
  }
  const scope = hash([
    'audit-v1',
    batch.epoch,
    batch.results.map((i) => [i.id, i.version, i.status, i.packet.version, i.score, i.packet.state]),
    events.filter((e) => e.kind !== 'audit').map((e) => e.input),
  ]);
  const audit = events.findLast((e) => e.kind === 'audit' && e.scope === scope);
  const rate = (n, d, unknown = null) => ({
    numerator: n ?? null,
    denominator: d ?? null,
    unknown,
    value: d && n != null ? n / d : null,
  });
  const top = matches.slice(0, 10);
  const missing = batch.results.length - labelled.length;
  const dense = eligible >= 10 && top.length === 10 && !top.includes(null);
  const metrics = {
    discovery: rate(audit?.found, audit?.relevant),
    understanding: {
      ...rate(audit?.correctGroups, audit?.annotated),
      precision: rate(audit?.correctGroups, audit?.extracted),
    },
    eligibility: { ...rate(wrong, eligible, missing), falsePass, held },
    matching: rate(top.filter(Boolean).length, dense ? 10 : null, top.filter((v) => v == null).length),
    // Acceptances alone omit rejected first drafts, so never use them as the denominator.
    resume: {
      ...rate(
        audit?.acceptedUnchanged,
        audit?.firstDrafts,
        audit?.firstDrafts != null ? Math.max(0, sets.delivered.length - audit.firstDrafts) : null
      ),
      reportedFirstPass: first,
      acceptedWithReview: reviews,
    },
    memory: rate(audit?.correctReuse, audit?.auditedReuse),
    execution: rate(audit?.correctStates, audit?.evaluated),
    productivity: rate(useful.size, minutes && audit?.allTimeIncluded ? minutes / 60 : null, missing),
  };
  return {
    scope,
    metrics,
    reasons,
    providerFees: audit?.providerFees ?? null,
    sources: sources?.bySource || [],
    lastRead: sources?.measuredAt || null,
    partial: sources?.partial ?? null,
    counts: Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, v.length])),
    estimatedReviewMinutes: batch.stats.estimatedReviewMinutes,
    observedMinutes: minutes || null,
    next: missing
      ? 'Review unlabelled roles, including exclusions.'
      : !audit
        ? 'Supply an independent audit.'
        : 'Inspect unresolved cases.',
    evidence: 'Local candidate reports, not a blind trial or proof of submission.',
    sets,
  };
}
