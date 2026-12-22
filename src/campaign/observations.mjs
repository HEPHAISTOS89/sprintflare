import { z } from 'zod';
import { assert, hash, parse, now } from '../common/safety.mjs';

// Reports from a separately authorized host are neither candidate attestations
// nor verified receipts. Keep raw artifacts, addresses, URLs, codes and text out.
const listingId = z.string().regex(/^[a-f0-9]{24}$/);
const signal = z.strictObject({
  id: listingId,
  version: z.string().regex(/^[a-f0-9]{20}$/),
  document: z.string().regex(/^[a-f0-9]{64}$/),
  seq: z.number().int().min(1).max(100),
  observedAt: z.iso.datetime(),
  kind: z.enum([
    'attempt',
    'validation-blocked',
    'verification-required',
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
  const last = record.events.at(-1);
  assert(seq === record.events.length + 1, 'Missing or out-of-order host observation.');
  assert(
    !last || Date.parse(observedAt) >= Date.parse(last.observedAt),
    'Host observations must be chronological.'
  );
  const retry = last?.kind === 'validation-blocked' && kind === 'attempt';
  if (last && !retry)
    assert(
      last.version === version && last.document === document,
      'This posting version or document changed. Reconcile separately.'
    );
  switch (kind) {
    case 'attempt':
      assert(!last || retry, 'Do not repeat an unresolved or received application.');
      record.phase = 'pending';
      break;
    case 'validation-blocked':
      assert(record.phase === 'pending', 'A positive validation error must follow an attempt.');
      record.phase = 'blocked';
      break;
    case 'verification-required':
      assert(record.phase === 'pending', 'Verification must follow the pending attempt.');
      record.phase = 'verification';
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
  return {
    state: r.phase === 'received' ? 'already-applied' : 'verify-attempt',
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
export function importObservations(db, state, input) {
  const batch = parse(observationsSchema, input, 'host observations');
  assert(
    batch.workspace === db.workspaceId && state.profile && !state.demo,
    'Choose the matching initialized non-demo workspace.'
  );
  return db.write(
    'host.reconcile',
    () => {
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
