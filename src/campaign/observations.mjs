import { z } from 'zod';
import { assert, hash, parse, now } from '../common/safety.mjs';
import { candidate } from '../profile/schema.mjs';
import { jobInput, normalize } from '../discovery/jobs.mjs';

// Reports from a separately authorized host are neither candidate attestations
// nor verified receipts. Keep raw artifacts, addresses, URLs, codes and text out.
const listingId = z.string().regex(/^[a-f0-9]{24}$/);
const preflightReason = z.enum([
  'candidate', 'conflict', 'eligibility', 'account', 'authentication', 'consent',
  'personal', 'duplicate', 'preference', 'source', 'restriction', 'document', 'references',
]);
const signal = z.strictObject({
  id: listingId,
  version: z.string().regex(/^[a-f0-9]{20}$/),
  document: z.string().regex(/^[a-f0-9]{64}$/),
  seq: z.number().int().min(1).max(100),
  observedAt: z.iso.datetime(),
  reason: preflightReason.optional(),
  kind: z.enum([
    'preflight-hold',
    'preflight-resolved',
    'attempt',
    'validation-blocked',
    'verification-required',
    'verification-code-required',
    'verification-dispatched',
    'portal-receipt',
    'email-receipt',
    'related-email',
    'follow-up',
    'follow-up-done',
  ]),
});
export const observationsSchema = z.strictObject({
  workspace: z.string().regex(/^[a-f0-9]{32}$/),
  events: z.array(signal).min(1).max(5000),
});

function advance(record, event) {
  const { kind, version, document, seq, observedAt } = event;
  const hold = kind === 'preflight-hold';
  const resolution = kind === 'preflight-resolved';
  assert((hold || resolution) === !!event.reason, 'Use a reason only for a preflight hold or resolution.');
  assert(record.phase !== 'held' || resolution, 'Resolve the specific preflight hold before proceeding.');
  const last = record.events.at(-1);
  assert(seq === record.events.length + 1, 'Missing or out-of-order host observation.');
  assert(
    !last || Date.parse(observedAt) >= Date.parse(last.observedAt),
    'Host observations must be chronological.'
  );
  const retry = last?.kind === 'validation-blocked' && kind === 'attempt';
  const reopened = last?.kind === 'preflight-resolved';
  if (last && !retry)
    assert(
      last.version === version && (last.document === document || (reopened && (hold || kind === 'attempt'))),
      'This posting version or document changed. Reconcile separately.'
    );
  switch (kind) {
    case 'preflight-hold':
      assert(!last || reopened, 'A preflight hold cannot mask an existing attempt or receipt.');
      record.phase = 'held';
      record.reason = event.reason;
      break;
    case 'preflight-resolved':
      assert(record.phase === 'held' && record.reason === event.reason, 'Resolve the exact preflight reason.');
      record.phase = 'resolved';
      delete record.reason;
      break;
    case 'attempt':
      assert(!last || retry || reopened, 'Do not repeat an unresolved or received application.');
      record.phase = 'pending';
      break;
    case 'validation-blocked':
      assert(last?.kind === 'attempt', 'A positive validation error must follow an attempt.');
      record.phase = 'blocked';
      break;
    case 'verification-code-required':
    case 'verification-required':
      assert(last?.kind === 'attempt', 'Verification must follow the pending attempt.');
      record.phase = 'verification';
      break;
    case 'verification-dispatched':
      assert(['verification-required', 'verification-code-required'].includes(last?.kind),
        'Never repeat an application verification.');
      // This is a dispatch lock, not evidence that the link succeeded.
      record.phase = 'pending';
      break;
    case 'portal-receipt':
    case 'email-receipt': {
      const channel = kind === 'portal-receipt' ? 'portal' : 'email';
      assert(!record[channel] && record.phase !== 'blocked', 'Duplicate or conflicting receipt.');
      record[channel] = true;
      record.phase = 'received';
      break;
    }
    case 'related-email':
      assert(
        record.portal && !record.related && !record.email,
        'An unattributed email cannot establish receipt.'
      );
      record.related = true;
      break;
    case 'follow-up':
      assert(record.phase === 'received' && !record.followUp, 'Follow-up requires a matching receipt.');
      record.followUp = true;
      break;
    case 'follow-up-done':
      assert(record.followUp, 'No open follow-up for this listing.');
      record.followUp = false;
      break;
  }
  record.events.push(event);
}

function asTrack(r) {
  const state = { held: 'skip', resolved: 'active', received: 'already-applied' }[r.phase] || 'verify-attempt';
  return {
    state,
    ...(r.reason ? { reason: r.reason } : {}),
    source: 'host',
    version: r.events.at(-1).version,
    phase: r.phase,
    followUp: r.followUp,
  };
}
function view(r) {
  if (!r) return null;
  const last = r.events.at(-1);
  return {
    id: last.id,
    phase: r.phase,
    ...(r.reason ? { reason: r.reason } : {}),
    sequence: last.seq,
    observedAt: last.observedAt,
    portal: r.portal,
    email: r.email,
    relatedEmail: r.related,
    followUp: r.followUp,
  };
}
export function hostSummary(records, id) {
  const data = Object.values(records).filter(Boolean);
  const count = (fn) => data.filter(fn).length;
  return {
    source: 'host-reported',
    verifiedByEngine: false,
    sentByEngine: 0,
    ...(id
      ? { item: view(records[id]) }
      : {
          distinct: data.length,
          held: count((r) => r.phase === 'held'),
          resolved: count((r) => r.phase === 'resolved'),
          holds: Object.fromEntries(preflightReason.options
            .map((key) => [key, count((r) => r.phase === 'held' && r.reason === key)])
            .filter(([, n]) => n)),
          received: count((r) => r.phase === 'received'),
          pending: count((r) => r.phase === 'pending'),
          awaitingVerification: count((r) => r.phase === 'verification'),
          validationBlocked: count((r) => r.phase === 'blocked'),
          portal: count((r) => r.portal),
          email: count((r) => r.email),
          relatedEmail: count((r) => r.related),
          followUp: count((r) => r.followUp),
        }),
  };
}

// A resolved preflight blocker is historical only. It is never a grant,
// and never permits an attempt or a receipt to be cleared.
export function protectedHost(db, id) {
  const prior = db.get('host', id);
  return !!prior && prior.phase !== 'resolved';
}

// A pure replay is useful to reconcile an external run before importing it.
// It never creates a profile, opens a workspace, changes a portal or grants rights.
function apply(events, jobs, load, at) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const records = Object.create(null);
  let saved = 0,
    duplicates = 0;
  for (const event of events) {
    const id = event.id,
      job = byId.get(id);
    assert(
      job && !job.synthetic && !job.warnings.length,
      'Use an existing non-fictional, non-quarantined listing.'
    );
    assert(Date.parse(event.observedAt) <= Date.parse(at), 'Future host observation.');
    const item = (records[id] ??= load(id) ?? {
      events: [],
      portal: false,
      email: false,
      related: false,
      followUp: false,
    });
    const existing = item.events[event.seq - 1];
    if (existing) {
      assert(hash(existing) === hash(event), 'Conflicting host observation at an existing sequence.');
      duplicates++;
      continue;
    }
    assert(
      job.version === event.version,
      'Match the current listing version before recording an observation.'
    );
    advance(item, event);
    saved++;
  }
  return { records, saved, duplicates };
}
export function replayObservations(jobs, events) {
  const parsed = parse(observationsSchema.shape.events, events, 'host events');
  const { records, saved, duplicates } = apply(parsed, jobs, () => null, now());
  const tracks = Object.fromEntries(Object.entries(records).map(([id, r]) => [id, asTrack(r)]));
  return { tracks, summary: hostSummary(records), saved, duplicates };
}
export function importObservations(db, state, input, reserve) {
  const batch = parse(observationsSchema, input, 'host observations');
  assert(
    batch.workspace === db.workspaceId && state.profile && !state.demo,
    'Choose the matching initialized non-demo workspace.'
  );
  return db.write(
    'host.reconcile',
    () => {
      reserve?.();
      const { records, saved, duplicates } = apply(
        batch.events,
        state.jobs,
        (id) => {
          const prior = state.tracks[id];
          assert(
            !prior || prior.source === 'host' || prior.state === 'active',
            'Existing candidate or historical decision. Reconcile first.'
          );
          return db.get('host', id);
        },
        state.at
      );
      for (const [id, r] of Object.entries(records)) {
        db.set('host', id, r);
        db.set('tracks', id, asTrack(r));
      }
      return { saved, duplicates, summary: hostSummary(db.map('host')) };
    },
    state.revision
  );
}

// First import only. Parse an operator-selected file once; the browser gets
// a preview, never the file, document hashes, profile hash, or a writable path.
const lead = jobInput.pick({
  company: true, title: true, url: true, location: true, employment: true, pay: true,
}).extend({ status: z.literal('unknown') });
const handoffSchema = observationsSchema.extend({
  profileHash: z.string().regex(/^[a-f0-9]{64}$/),
  listings: z.array(lead).min(1).max(1000),
});
const approval = z.strictObject({
  approved: z.literal(true),
  noCurrentConnections: z.literal(true).optional(),
  revision: z.number().int().nonnegative(),
  stamp: z.string().regex(/^[a-f0-9]{64}$/),
});
export function stageHistory(db, input) {
  const file = parse(handoffSchema, input, 'local campaign history');
  assert(file.workspace === db.workspaceId && !db.get('demo'), 'Choose the original personal workspace.');
  const at = now();
  const jobs = file.listings.map((row) => normalize(row, { seenAt: at }));
  assert(new Set(jobs.map((job) => job.id)).size === jobs.length, 'Duplicate posting in campaign history.');
  const { records, duplicates } = apply(file.events, jobs, () => null, at);
  const summary = hostSummary(records);
  assert(!duplicates && !summary.resolved && summary.distinct === jobs.length,
    'Every listing needs its own non-active history without duplicates.');
  const stamp = hash(file);
  const rows = jobs.map(({ id, company, title, location, url }) => ({
    id, company, title, location, site: new URL(url).hostname, ...view(records[id]),
  }));
  function available() {
    const profile = db.get('profile');
    return profile && !db.get('demo') && !db.get('onboarding') &&
      hash(profile) === file.profileHash &&
      ['jobs', 'tracks', 'host', 'archive', 'origins'].every((bucket) => !db.recent(bucket, 1).length);
  }
  return {
    preview: () => available() ? { stamp, summary, rows,
      canConfirmConnections: !db.get('profile').noCurrentConnections } : null,
    accept(request) {
      const decision = parse(approval, request, 'history approval');
      assert(decision.stamp === stamp, 'Refresh the campaign history before importing.');
      return db.write('host.handoff', () => {
        assert(available(), 'Use an empty personal campaign with the exact reviewed profile.');
        // Never accept a candidate answer from a history file. Only an explicit
        // interactive decision may bind this fact to the reviewed import.
        if (decision.noCurrentConnections) {
          const profile = db.get('profile');
          assert(!profile.noCurrentConnections, 'Review the existing connection rule separately.');
          db.set('profile', 'main', candidate({ ...profile, noCurrentConnections: {
            confirmed: now().slice(0, 10), postings: Object.fromEntries(jobs.map((j) => [j.id, j.company])),
          } }));
        }
        for (const job of jobs) {
          const { id, provider, version, url, seenAt } = job;
          db.set('jobs', id, job);
          db.set('origins', hash([id, provider, version, url]), {
            id, provider, version, url, firstSeen: seenAt, lastSeen: seenAt,
          });
          db.set('host', id, records[id]);
          db.set('tracks', id, asTrack(records[id]));
        }
        return summary;
      }, decision.revision);
    },
  };
}
