import { z } from 'zod';
import { parse as csv } from 'csv-parse/sync';
import { normalize } from './jobs.mjs';
import { assert, key, parse, hash, readSmall } from '../common/safety.mjs';

const text = z.string().trim().min(1).max(380);
export const historySchema = z
  .array(
    z.strictObject({
      url: z.string().max(3072),
      company: text,
      title: text,
      requisition: text.optional(),
      state: z.enum(['already-applied', 'verify-attempt', 'skip']),
    })
  )
  .min(1)
  .max(10000);
export function readHistory(file) {
  const raw = readSmall(file, 16000000)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  try {
    const rows = file.toLowerCase().endsWith('.csv')
      ? csv(raw, { columns: true, trim: true, skip_empty_lines: true, max_record_size: 6000 })
      : JSON.parse(raw);
    return parse(historySchema, rows, 'application history');
  } catch {
    throw new Error(
      'Use a reviewed JSON or CSV history with url, company, title, state and optional requisition only.'
    );
  }
}
const identity = (job) => hash([key(job.company), key(job.title)]);
const reference = (job) => (job.requisition ? hash([key(job.company), key(job.requisition)]) : null);
export { reference as requisitionKey };
export function protectedRequisitions(jobs, tracks) {
  const owners = new Map();
  for (const job of jobs) {
    const prior = tracks[job.id];
    if (job.requisition && (['already-applied', 'verify-attempt'].includes(prior?.state) ||
      prior?.phase === 'held')) owners.set(reference(job), job.id);
  }
  return owners;
}
export function archiveRecords(rows) {
  return parse(historySchema, rows, 'application history').map(({ state, ...raw }) => {
    const job = normalize(raw);
    assert(!job.warnings.length, 'Do not archive unsafe listing data.');
    return { id: job.id, identity: identity(job), reference: reference(job), state };
  });
}
export function archiveMatches(jobs, records, tracked) {
  const effects = { ...tracked };
  const refs = new Map(records.filter((r) => r.reference).map((r) => [r.reference, r]));
  const exact = new Map(records.map((r) => [r.id, r]));
  for (const job of jobs) {
    const matched = exact.get(job.id) || refs.get(reference(job));
    if (!matched) continue;
    const existing = effects[job.id];
    if (existing && ['already-applied', 'verify-attempt'].includes(existing.state)) continue;
    const consistent =
      matched.identity === identity(job) &&
      (!matched.reference || !reference(job) || reference(job) === matched.reference);
    effects[job.id] = {
      state: consistent ? matched.state : 'verify-attempt',
      source: 'archive',
      record: matched.id,
    };
  }
  return effects;
}
