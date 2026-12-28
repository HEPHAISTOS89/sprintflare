import { z } from 'zod';
import { hash, key, assert, parse, now } from '../common/safety.mjs';
import { campaign } from '../campaign/engine.mjs';
import { intact } from '../resume/packet.mjs';
import { registrationScope } from './journey.mjs';

// Disconnected final step: there is deliberately no provider, transport,
// destination URL, credential or document payload in this protocol.
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const target = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  listing: z.string().regex(/^[a-f0-9]{20}$/),
  version: z.number().int().positive(),
  packet: digest,
  account: digest,
  scope: digest,
  fingerprint: digest,
});
const exercise = z.enum(['receipt', 'delayed', 'interrupted', 'wrong-account', 'wrong-version']);
export const practiceMandate = z.strictObject({
  mode: z.literal('fictional-only'),
  expires: z.string().datetime(),
  items: z.array(target.extend({ exercise })).min(1).max(300),
});
export const practiceReceipt = target.extend({ mode: z.literal('fictional-receipt'), ticket: digest });
const scopeFor = (job) =>
  hash(job.requisition ? ['req', key(job.company), key(job.requisition)] : ['job', job.id]);
const fictional = (job) => job?.synthetic && new URL(job.url).hostname.endsWith('.invalid');
function eligible(state, job, row) {
  const packet = state.packets[job.id];
  if (
    !fictional(job) ||
    job.warnings.length ||
    !row ||
    row.status !== 'rehearsed' ||
    !row.journey?.completed.includes('review') ||
    row.packet.state !== 'current' ||
    row.packet.verdict !== 'ready-for-review' ||
    !packet ||
    packet.damaged ||
    state.checkpoints[job.id]?.state?.fingerprint !== row.journey.fingerprint ||
    state.checkpoints[job.id]?.state?.status !== 'rehearsed'
  )
    return null;
  return {
    id: job.id,
    listing: job.version,
    version: packet.version,
    packet: hash(packet.hashes),
    account: registrationScope(job, state.caps),
    scope: scopeFor(job),
    fingerprint: hash([row.journey.fingerprint, state.policy, hash(state.profile)]),
  };
}
function setup(db, state) {
  assert(state.policy?.level === 4, 'The fictional delivery exercise requires rehearsal permission.');
  const rows = campaign(state).results;
  const jobs = new Map(state.jobs.map((j) => [j.id, j]));
  const pending = db.values('practice-delivery');
  const ids = new Set(pending.map((p) => p.target.id)),
    scopes = new Set(pending.map((p) => p.target.scope));
  const ready = new Map();
  for (const row of rows) {
    const candidate = eligible(state, jobs.get(row.id), row);
    if (candidate && !ids.has(candidate.id) && !scopes.has(candidate.scope))
      ready.set(candidate.id, candidate);
  }
  return { ids, scopes, ready };
}
export function rehearsalPlan(db, state, limit = 10) {
  assert(Number.isInteger(limit) && limit > 0 && limit <= 300, 'Choose 1 to 300 fictional jobs.');
  const { ready } = setup(db, state);
  const items = [...ready.values()].slice(0, limit).map((item) => ({ ...item, exercise: 'receipt' }));
  assert(items.length, 'First rehearse and prepare an unblocked, current fictional packet.');
  return {
    mode: 'fictional-only',
    expires: new Date(Date.parse(state.at) + 15 * 60_000).toISOString(),
    items,
  };
}
function matches(record, receipt) {
  const { mode, ticket, ...fields } = receipt;
  return (
    mode === 'fictional-receipt' &&
    ticket === record.ticket &&
    Object.keys(record.target).every((k) => fields[k] === record.target[k])
  );
}
export function simulateDelivery(db, state, input) {
  const mandate = parse(practiceMandate, input, 'fictional mandate');
  const expires = Date.parse(mandate.expires);
  assert(
    expires > Date.parse(state.at) && expires <= Date.parse(state.at) + 15 * 60_000,
    'Use a fresh 15-minute fictional mandate.'
  );
  const { ids, scopes, ready } = setup(db, state);
  const results = [];
  return db.write(
    'practice.delivery',
    () => {
      assert(Date.now() < expires, 'Fictional mandate expired.');
      for (const { exercise, ...supplied } of mandate.items) {
        const { id, scope } = supplied;
        if (ids.has(id) || scopes.has(scope)) {
          results.push({ id, state: 'duplicate-held' });
          continue;
        }
        const target = ready.get(id);
        if (!target || hash(target) !== hash(supplied) || !intact(db.home, state.packets[id])) {
          results.push({ id, state: 'ineligible-or-stale' });
          continue;
        }
        // Correlate once. Even a simulated interruption leaves a durable hold.
        const ticket = hash(['practice', target, mandate.expires]);
        const record = { target, ticket, at: state.at, state: 'needs-reconciliation' };
        const receipt = { ...target, ticket, mode: 'fictional-receipt' };
        if (exercise === 'wrong-account') receipt.account = hash('other');
        if (exercise === 'wrong-version') receipt.version++;
        if (!['delayed', 'interrupted'].includes(exercise) && matches(record, receipt)) {
          record.state = 'fictional-receipt';
          record.receivedAt = state.at;
        }
        ids.add(id);
        scopes.add(scope);
        db.set('practice-delivery', id, record);
        results.push({ id, state: record.state, ticket });
      }
      return { simulated: true, submitted: false, externalWrites: 0, results };
    },
    state.revision
  );
}
export function reconcileDelivery(db, input) {
  const receipt = parse(practiceReceipt, input, 'fictional receipt');
  return db.write('practice.reconcile', () => {
    const record = db.get('practice-delivery', receipt.id);
    assert(record && matches(record, receipt), 'Receipt does not match the original fictional attempt.');
    const duplicate = record.state === 'fictional-receipt';
    if (!duplicate)
      db.set('practice-delivery', receipt.id, { ...record, state: 'fictional-receipt', receivedAt: now() });
    return {
      simulated: true,
      submitted: false,
      externalWrites: 0,
      duplicate,
      version: record.target.version,
    };
  });
}
export function deliveryReport(db) {
  const records = db.values('practice-delivery');
  const confirmed = records.filter((r) => r.state === 'fictional-receipt').length;
  return {
    simulated: true,
    submitted: false,
    externalWrites: 0,
    attempts: records.length,
    receipts: confirmed,
    unresolved: records.length - confirmed,
    records,
  };
}
