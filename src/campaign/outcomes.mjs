import { metrics } from './metrics.mjs';
import { protectedHost } from './observations.mjs';
import { z } from 'zod';
import { assert, parse, key, hash, isoDate, guardText, now } from '../common/safety.mjs';

// Events are attestations from the candidate, never portal receipts. This
// ledger deliberately has no free-text note, mailbox ID, attachment or link.
const day = z.string().refine(isoDate);
const ref = z.string().regex(/^[a-f0-9]{24}$/);
const stamp = { id: ref, date: day };
const handle = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,55}$/);
const phase = z.enum([
  'setup',
  'search',
  'selection',
  'questions',
  'review',
  'writing',
  'correction',
  'forms',
  'confirmation',
  'recovery',
]);
const company = z.string().trim().min(1).max(380);
const count = z.number().int().min(0).max(1000000);
export const eventSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('effort'),
    session: handle,
    date: day,
    phase,
    minutes: z.number().positive().max(1440),
  }),
  z.strictObject({
    kind: z.literal('audit'),
    date: day,
    scope: z.string().regex(/^[a-f0-9]{64}$/),
    relevant: count,
    found: count,
    annotated: count,
    extracted: count,
    correctGroups: count,
    firstDrafts: count.optional(),
    acceptedUnchanged: count.optional(),
    providerFees: z.number().nonnegative().optional(),
    auditedReuse: count,
    correctReuse: count,
    evaluated: count,
    correctStates: count,
    allTimeIncluded: z.boolean(),
  }),
  z.strictObject({
    ...stamp,
    kind: z.literal('selection'),
    wanted: z.boolean(),
    eligible: z.boolean().optional(),
    prelabelled: z.boolean().optional(),
    reason: z
      .enum(['role', 'location', 'pay', 'level', 'timing', 'duties', 'evidence', 'eligibility', 'other'])
      .optional(),
  }),
  z.strictObject({
    ...stamp,
    kind: z.literal('accepted'),
    firstPass: z.boolean().optional(),
    verified: z.boolean().optional(),
    onTime: z.boolean().optional(),
    version: z.number().int().positive(),
  }),
  z.strictObject({ ...stamp, kind: z.literal('attempted'), company }),
  z.strictObject({ ...stamp, kind: z.literal('not-sent'), company }),
  z.strictObject({ ...stamp, kind: z.literal('confirmed'), company, source: z.enum(['portal', 'email']) }),
  z.strictObject({
    ...stamp,
    kind: z.enum(['response', 'assessment', 'request', 'rejected', 'interview']),
  }),
]);
export const eventsSchema = z.array(eventSchema).min(1).max(500);
export function reportedState(events) {
  let attempt = null,
    confirmation = null;
  for (const e of events) {
    if (e.kind === 'attempted') attempt = e;
    if (e.kind === 'not-sent') attempt = null;
    if (e.kind === 'confirmed') confirmation = e;
  }
  return { attempt, confirmation };
}
export function recordEvents(db, state, batch, rows) {
  const today = state.at.slice(0, 10),
    events = parse(eventsSchema, rows, 'result events');
  assert(
    !guardText(JSON.stringify(events)).length,
    'Result events must not contain credentials or directives.'
  );
  const byId = new Map(batch.results.map((r) => [r.id, r]));
  const history = db.values('events');
  let saved = 0,
    duplicates = 0;
  return db.write(
    'results.report',
    () => {
      for (const event of events) {
        assert(event.date <= today, 'Do not report future outcomes.');
        const priorVote =
          event.kind === 'selection' && history.findLast((e) => e.kind === 'selection' && e.id === event.id);
        const listing = byId.get(event.id)?.version;
        const token =
          event.kind === 'selection'
            ? hash(['selection', event.id, listing, history.length, event])
            : hash(event.kind === 'effort' ? ['effort', event.session] : event);
        if (priorVote && priorVote.input === hash(event) && priorVote.listing === listing) {
          duplicates++;
          continue;
        }
        const existing = db.get('events', token);
        if (existing) {
          assert(existing.input === hash(event), 'Use a distinct session for a different effort record.');
          duplicates++;
          continue;
        }
        const entry = { ...event, input: hash(event), recordedAt: now() };
        if (event.kind === 'audit') {
          assert(event.scope === metrics(batch, history, null, 0).scope, 'Review the current audit scope.');
          assert(
            (event.firstDrafts == null && event.acceptedUnchanged == null) ||
              event.firstDrafts >= event.acceptedUnchanged,
            'Count every reviewed first draft including corrections and rejections.'
          );
          assert(
            event.found <= event.relevant &&
              event.correctGroups <= Math.min(event.annotated, event.extracted) &&
              event.correctReuse <= event.auditedReuse &&
              event.correctStates <= event.evaluated,
            'Inconsistent audit counts.'
          );
        } else if (event.kind !== 'effort') {
          const item = byId.get(event.id);
          assert(item && item.band !== 'quarantine', 'Choose a known, non-quarantined listing.');
          if (event.company)
            assert(key(event.company) === key(item.company), 'Company does not match this posting.');
          const past = history.filter((h) => h.id === item.id);
          const { attempt, confirmation } = reportedState(past);
          const last = past.findLast((h) => !['selection', 'accepted'].includes(h.kind));
          const track = db.get('tracks', item.id)?.state;
          if (event.kind !== 'selection')
            assert(!protectedHost(db, item.id), 'Keep host observations separate from candidate reports.');
          entry.listing = item.version;
          entry.synthetic = item.synthetic;
          entry.packet = item.packet.version;
          delete entry.company;
          if (event.kind === 'accepted') {
            assert(
              !attempt &&
                !confirmation &&
                track !== 'already-applied' &&
                item.packet.state === 'current' &&
                item.packet.version === event.version &&
                item.packet.verdict === 'ready-for-review',
              'Accept only a current, reviewed packet without open quality holds.'
            );
            assert(event.date >= item.packet.created.slice(0, 10), 'Acceptance cannot precede the packet.');
          } else if (event.kind !== 'selection') {
            assert(!last || event.date >= last.date, 'Record events in chronological order.');
            if (event.kind === 'attempted') {
              assert(
                !attempt && !confirmation && track !== 'already-applied' && !item.possibleDuplicate,
                'This application already has a pending or reported outcome.'
              );
              db.set('tracks', item.id, { state: 'verify-attempt' });
            } else if (event.kind === 'not-sent') {
              assert(attempt && !confirmation, 'Only reconcile an unresolved attempt.');
              db.set('tracks', item.id, { state: 'active' });
            } else if (event.kind === 'confirmed') {
              assert(!confirmation, 'Confirmation already recorded.');
              if (attempt) {
                assert(
                  attempt.listing === item.version,
                  'The posting changed after the attempt. Reconcile before attributing a receipt.'
                );
                entry.packet = attempt.packet;
              }
              assert(
                !item.possibleDuplicate,
                'Reconcile duplicate requisitions before recording a confirmation.'
              );
              db.set('tracks', item.id, { state: 'already-applied' });
            } else {
              assert(confirmation, 'Report a matching confirmation first.');
              entry.packet = confirmation.packet;
              entry.listing = confirmation.listing;
            }
          }
        }
        db.set('events', token, entry);
        history.push(entry);
        saved++;
      }
      return { saved, duplicates, source: 'candidate-reported', sentByEngine: 0 };
    },
    state.revision
  );
}
export function progress(batch, events, today = now().slice(0, 10), sources) {
  const byId = new Map(),
    minutesByPhase = {};
  let minutes = 0;
  for (const e of events) {
    if (e.kind === 'audit') continue;
    if (e.kind === 'effort') {
      minutesByPhase[e.phase] = (minutesByPhase[e.phase] || 0) + e.minutes;
      minutes += e.minutes;
      continue;
    }
    if (!byId.has(e.id)) byId.set(e.id, []);
    byId.get(e.id).push(e);
  }
  const top = batch.results
    .filter((i) => !['excluded', 'quarantine', 'review'].includes(i.band) && !i.possibleDuplicate)
    .slice(0, 10);
  const votes = top.map(
    (i) => byId.get(i.id)?.findLast((e) => e.kind === 'selection' && e.listing === i.version)?.wanted
  );
  let accepted = 0,
    activeAccepted = 0,
    confirmed = 0,
    unverified = 0,
    assessments = 0,
    responses = 0,
    interviews = 0,
    mature = 0,
    inWindow = 0;
  let falseExclusions = 0,
    desired = 0;
  for (const item of batch.results) {
    const past = byId.get(item.id) || [];
    const { confirmation, attempt } = reportedState(past);
    if (past.some((e) => e.kind === 'accepted')) accepted++;
    if (
      item.packet.state === 'current' &&
      past.some((e) => e.kind === 'accepted' && e.version === item.packet.version)
    )
      activeAccepted++;
    const label = past.findLast((e) => e.kind === 'selection' && e.listing === item.version);
    if (label?.wanted) {
      desired++;
      if (item.band === 'excluded') falseExclusions++;
    }
    if (!confirmation) {
      if (attempt) unverified++;
      continue;
    }
    confirmed++;
    if (past.some((e) => e.kind === 'assessment')) assessments++;
    if (past.some((e) => ['response', 'interview', 'rejected', 'request'].includes(e.kind))) responses++;
    const first = past.find((e) => e.kind === 'interview');
    if (first) interviews++;
    const end = Date.parse(confirmation.date) + 30 * 86400000;
    if (end <= Date.parse(today)) {
      mature++;
      if (first && Date.parse(first.date) <= end) inWindow++;
    }
  }
  const rate = (n, d) => (d ? Math.round((n / d) * 100) / 100 : null);
  const judged = votes.filter((x) => typeof x === 'boolean').length,
    wanted = votes.filter(Boolean).length;
  return {
    source: 'candidate-reported',
    observedByEngine: false,
    sentByEngine: 0,
    minutesByPhase,
    recordedMinutes: minutes,
    acceptedDistinct: accepted,
    currentlyAccepted: activeAccepted,
    acceptedPerRecordedHour: rate(60 * activeAccepted, minutes),
    pillars: metrics(batch, events, sources, minutes),
    selection: {
      top: top.length,
      judged,
      wanted,
      precisionAtTen: judged === 10 ? wanted / 10 : null,
      desired,
      falseExclusions,
    },
    unverifiedAttempts: unverified,
    confirmed,
    assessments,
    responses,
    interviews,
    confirmedPerRecordedHour: rate(60 * confirmed, minutes),
    interviewsPerRecordedHour: rate(60 * interviews, minutes),
    days30: { mature, firstInterviews: inWindow, interviewsPer100: rate(100 * inWindow, mature) },
    warning:
      'One workspace, one cohort. Counts rely on complete human logs and are not verified employer events. Missing denominators are unknown. No causal claims.',
  };
}
