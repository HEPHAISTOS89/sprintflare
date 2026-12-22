import { z } from 'zod';
import { assert, parse } from '../common/safety.mjs';

// The host owns the UI. Only opaque campaign IDs, temporary slot numbers and
// bounded classifications cross this boundary. Nothing here executes a step.
const slot = z.number().int().min(1).max(1000);
const discrepancy = z.enum([
  'identity',
  'employer',
  'posting',
  'document',
  'focus',
  'contact',
  'location',
  'answer',
  'consent',
  'field-set',
  'timeout',
  'duplicate',
  'references',
  'restriction',
]);
export const formWave = z.strictObject({
  transport: z.enum(['independent-tabs', 'shared-focus']),
  order: z.enum(['public-first', 'given']).default('public-first'),
  limit: z.number().int().min(1).max(4).default(2),
  recent: z
    .array(z.enum(['read-back', 'timeout', 'mismatch', 'busy']))
    .max(12)
    .default([]),
  items: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[0-9a-f]{24}$/),
        tab: slot,
        // Equal tenant slots mean shared account/session state. Omission is
        // conservative: unidentified portals share one serialization lane.
        tenant: slot.optional(),
        access: z.enum(['public', 'session', 'sign-in', 'register', 'unknown']).default('unknown'),
        phase: z.enum(['inspect', 'draft', 'attachment', 'review', 'attempt', 'received', 'manual']),
        differences: z.array(discrepancy).max(20).default([]),
      })
    )
    .min(1)
    .max(50),
});
const lane = ['public', 'session', 'unknown', 'sign-in', 'register'];
const stop = new Set([
  'identity',
  'employer',
  'posting',
  'duplicate',
  'references',
  'restriction',
  'consent',
]);

export function planFormWave(input, tracks = {}) {
  const { transport, order, limit, recent, items } = parse(formWave, input, 'form wave');
  assert(new Set(items.map((i) => i.id)).size === items.length, 'Use one row per listing.');
  const trouble = recent.findLastIndex((x) => x !== 'read-back');
  const constrained = trouble >= 0 && recent.length - trouble <= 3;
  const capacity = transport === 'shared-focus' || constrained ? 1 : limit;
  const next = [],
    held = [],
    deferred = [],
    occupied = new Set();
  const duplicates = new Set(
    items.filter((x, i) => items.findIndex((y) => x.tab === y.tab) !== i).map((x) => x.tab)
  );
  let exclusive = false;
  const ranked =
    order === 'given' ? items : [...items].sort((a, b) => lane.indexOf(a.access) - lane.indexOf(b.access));
  for (const item of ranked) {
    const { id, phase, differences, tab, tenant = 0, access } = item;
    const prior = tracks[id];
    let reason;
    // A timeout or a changed draft must never cancel a recorded attempt.
    if (prior && prior.state !== 'active')
      reason =
        prior.state === 'already-applied'
          ? 'received'
          : prior.state === 'verify-attempt'
            ? 'reconcile'
            : 'prior-hold';
    else if (phase === 'received') reason = 'received';
    else if (phase === 'attempt') reason = 'reconcile';
    else if (phase === 'manual') reason = 'manual';
    else if (duplicates.has(tab)) reason = 'ambiguous-tab';
    else reason = differences.find((d) => stop.has(d));
    if (reason) {
      held.push({ id, reason });
      continue;
    }
    const action = differences.length
      ? 'read-back'
      : phase === 'inspect' || (phase === 'draft' && access === 'unknown')
        ? 'inspect'
        : access === 'register' || access === 'sign-in'
          ? 'review-access'
          : phase === 'attachment'
            ? 'review-attachment'
            : phase === 'review'
              ? 'review-only'
              : 'review-draft';
    // Only independent inspections or independent draft reviews may overlap.
    // Picker, focus, session transitions and final checks are exclusive.
    const single = !tenant || !['inspect', 'review-draft'].includes(action);
    if (exclusive || next.length >= capacity || (next.length && single) || occupied.has(tenant)) {
      deferred.push(id);
      continue;
    }
    next.push({ id, action, ...(differences.length ? { differences: [...new Set(differences)] } : {}) });
    occupied.add(tenant);
    exclusive = single;
  }
  return {
    advisoryOnly: true,
    authorized: false,
    constrained,
    capacity: exclusive ? 1 : capacity,
    next,
    held,
    deferred,
  };
}
