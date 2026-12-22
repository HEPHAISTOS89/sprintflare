import { z } from 'zod';
import { assert, parse } from '../common/safety.mjs';
import { archiveMatches, protectedRequisitions, requisitionKey } from '../discovery/history.mjs';
import { requiresPerson } from './participation.mjs';
import { referenceRequirement } from './references.mjs';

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
  'portal',
  'challenge',
  'school',
  'employment',
  'skills',
  'links',
  'authorization',
  'pay',
  'signature',
  'opt-in',
]);
// Aliases only live in the host's current review, never in the profile.
// The host assigns the same positive number to matching values within a
// category. No text, URLs, digests of personal data, credentials or codes.
const binding = z.strictObject({ portal: slot, tenant: slot, identity: slot });
const purpose = z.enum(['application', 'login', 'registration', 'mfa', 'reset', 'unknown']);
const method = z.enum(['code', 'link']);
const challenge = z.strictObject({
  purpose,
  allowed: purpose.optional(),
  method: method.optional(),
  allowedMethod: method.optional(),
  delivery: z.enum(['single-fresh-match', 'missing', 'ambiguous', 'expired', 'unknown']).optional(),
});
const account = z.strictObject({
  stage: z.enum([
    'lookup',
    'registration-requested',
    'activation-pending',
    'activation-opened',
    'activated',
    'authenticated',
    'signed-out',
  ]),
  vault: z.enum(['unavailable', 'no-match', 'matched', 'mismatch', 'domain-warning', 'stale']).optional(),
  listing: z.enum(['match', 'unknown', 'other']).default('unknown'),
});
const inFlight = new Set(['registration-requested', 'activation-pending', 'activation-opened']);
function accountHold(item) {
  const { account, challenge, target } = item;
  if (!account) return;
  if (!target) return 'identity';
  if (account.listing === 'other') return 'posting';
  if (account.vault === 'domain-warning') return 'domain-warning';
  if (['mismatch', 'stale'].includes(account.vault)) return 'vault-mismatch';
  if (account.stage === 'registration-requested') return 'reconcile-registration';
  if (account.stage === 'activation-opened') return 'verify-activation';
  if (account.stage === 'activation-pending') {
    if (!challenge) return 'await-activation';
    if (challenge.purpose !== 'registration' || !challenge.method) return 'challenge';
    return;
  }
  if (item.access === 'register' && (account.vault === 'matched' ||
    ['activated', 'authenticated', 'signed-out'].includes(account.stage))) return 'check-existing-account';
}
const comparison = z.strictObject({
  field: z.enum([
    'contact',
    'location',
    'document',
    'school',
    'employment',
    'skills',
    'links',
    'authorization',
    'pay',
    'answer',
    'field-set',
    'consent',
    'opt-in',
    'signature',
    'posting',
  ]),
  expected: z.array(slot).max(64),
  // [] means an observed empty control. null means the host could not
  // read the settled control; never treat it as an empty match.
  observed: z.array(slot).max(64).nullable(),
});
function matchesReadback({ field, expected, observed }) {
  if (observed === null || expected.length !== observed.length) return false;
  // Pay is a fixed tuple: amount, currency, period, basis. Empty or
  // underspecified comparisons must not pass even if both sides agree.
  if (field === 'pay' && expected.length !== 4) return false;
  // Unranked skill chips may be sorted by a portal. Compare multiplicity,
  // not just membership: a duplicate chip must not hide a missing skill.
  if (field === 'skills') {
    const left = [...expected].sort((a, b) => a - b);
    const right = [...observed].sort((a, b) => a - b);
    return left.every((v, i) => v === right[i]);
  }
  return expected.every((v, i) => v === observed[i]);
}
function differencesFor(item) {
  const out = new Set(item.differences);
  const { challenge, target, presented } = item;
  if (target && (target.tenant !== item.tenant || target.portal !== item.portal)) out.add('portal');
  if (presented) {
    if (!target || presented.portal !== target.portal) out.add('portal');
    if (!target || presented.tenant !== target.tenant) out.add('employer');
    if (!target || presented.identity !== target.identity) out.add('identity');
  }
  if (
    challenge &&
    (!presented ||
      !target ||
      challenge.purpose !== challenge.allowed ||
      (challenge.purpose !== 'application' && !challenge.method) ||
      challenge.method !== challenge.allowedMethod ||
      ((challenge.method || challenge.delivery) &&
        (!challenge.method || challenge.delivery !== 'single-fresh-match')) ||
      !['application', 'login', 'registration'].includes(challenge.purpose))
  )
    out.add('challenge');
  for (const entry of item.readback) if (!matchesReadback(entry)) out.add(entry.field);
  return [...out];
}
const health = z.enum(['read-back', 'timeout', 'mismatch', 'busy']);
export const formWave = z.strictObject({
  transport: z.enum(['independent-tabs', 'shared-focus']),
  order: z.enum(['public-first', 'given']).default('public-first'),
  limit: z.number().int().min(1).max(4).default(2),
  recent: z.array(health).max(12).default([]),
  items: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[0-9a-f]{24}$/),
        tab: slot,
        // Tenants can differ on a shared portal. Never interchange credentials
        // and never run two stateful reviews on a shared session surface.
        tenant: slot.optional(),
        portal: slot.optional(),
        target: binding.optional(),
        presented: binding.optional(),
        challenge: challenge.optional(),
        account: account.optional(),
        readback: z.array(comparison).max(32).default([]),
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
  'challenge',
  'portal',
  'authorization',
  'opt-in',
  'signature',
]);

// Preserve the same cross-URL and preflight protections in an agent's
// advisory review as in the drafting queue. Do not expose archived metadata.
export function formTracks(items, jobs, archive, tracked) {
  const tracks = archiveMatches(jobs, archive, tracked);
  const owners = protectedRequisitions(jobs, tracks);
  const ids = new Set(items.map((item) => item.id));
  const inWave = new Map();
  for (const job of jobs) {
    if (!ids.has(job.id)) continue;
    const ref = requisitionKey(job);
    const prior = tracks[job.id];
    if (prior && prior.state !== 'active') continue;
    if (job.warnings.length || job.status === 'closed' || requiresPerson(job) ||
        referenceRequirement(job) || (ref && owners.has(ref))) {
      tracks[job.id] = { state: 'skip' };
    }
    if (ref) {
      const peer = inWave.get(ref);
      if (peer) tracks[peer] = tracks[job.id] = { state: 'skip' };
      inWave.set(ref, job.id);
    }
  }
  return tracks;
}

export function planFormWave(input, tracks = {}) {
  const { transport, order, limit, recent, items } = parse(formWave, input, 'form wave');
  assert(new Set(items.map((i) => i.id)).size === items.length, 'Use one row per listing.');
  const trouble = recent.findLastIndex((x) => x !== 'read-back');
  const constrained = trouble >= 0 && recent.length - trouble <= 3;
  const capacity = transport === 'shared-focus' || constrained ? 1 : limit;
  const next = [],
    held = [],
    deferred = [],
    occupied = new Set(),
    portals = new Set();
  const duplicates = new Set(
    items.filter((x, i) => items.findIndex((y) => x.tab === y.tab) !== i).map((x) => x.tab)
  );
  let exclusive = false;
  // A registration belongs to one employer account. A second owner may
  // not claim that tenant even if the first is waiting and occupies no slot.
  const pending = items.filter((i) => inFlight.has(i.account?.stage));
  const ranked =
    order === 'given' ? items : [...items].sort((a, b) => lane.indexOf(a.access) - lane.indexOf(b.access));
  for (const item of ranked) {
    const { id, phase, tab, tenant = 0, access, portal } = item;
    const differences = differencesFor(item);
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
    else reason = differences.find((d) => stop.has(d)) || accountHold(item);
    if (!reason && tenant && pending.some((other) => other.id !== id &&
      (other.tenant === tenant || other.target?.tenant === tenant)))
      reason = 'account-in-progress';
    if (reason) {
      held.push({ id, reason });
      continue;
    }
    // A matching account alias is not proof of a completed sign-in. Missing
    // session evidence and even a matching challenge require an isolated check.
    const checkAccess = item.challenge ||
      (access === 'session' && (!item.target || !item.presented)) ||
      (item.account && (access !== 'session' || item.account.stage !== 'authenticated' ||
        item.account.listing !== 'match'));
    let action;
    if (checkAccess) action = 'review-access';
    else if (differences.length) action = 'read-back';
    else if (phase === 'inspect' || (phase === 'draft' && access === 'unknown')) action = 'inspect';
    else if (access === 'register' || access === 'sign-in') action = 'review-access';
    else if (phase === 'attachment') action = 'review-attachment';
    else if (phase === 'review') action = 'review-only';
    else action = 'review-draft';
    // Only independent inspections or independent draft reviews may overlap.
    // Picker, focus, session transitions and final checks are exclusive.
    const single = !tenant || !['inspect', 'review-draft'].includes(action);
    if (
      exclusive ||
      next.length >= capacity ||
      (next.length && single) ||
      occupied.has(tenant) ||
      (portal && portals.has(portal))
    ) {
      deferred.push(id);
      continue;
    }
    next.push({ id, action, ...(differences.length ? { differences: [...new Set(differences)] } : {}) });
    occupied.add(tenant);
    if (portal) portals.add(portal);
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

// Optional local host adapter. Dispatch ONLY observations. No callback is
// exposed over MCP. Never detach a timed-out reader and start another wave
// while it could still be reading the same tab.
export function createFormReviewer(read) {
  assert(typeof read === 'function', 'Provide a host-owned reader.');
  let busy = false;
  let recent = [];
  return async function review(input, tracks = {}) {
    assert(!busy, 'Wait for the current form readers to settle.');
    busy = true;
    try {
      const spec = parse(formWave, input, 'form wave');
      // Carry the instance's own failures forward. A second caller cannot
      // reset the slowdown just by declaring a clean history.
      const previous = recent.length ? recent : spec.recent;
      const externalIssue = spec.recent.findLast((x) => x !== 'read-back');
      const baseline = recent.length && externalIssue ? [...previous, externalIssue].slice(-12) : previous;
      const plan = planFormWave({ ...spec, recent: baseline }, tracks);
      const inspect = new Set(['inspect', 'review-draft', 'read-back']);
      const rows = plan.next.filter((x) => inspect.has(x.action));
      const readings = await Promise.all(rows.map(async ({ id, action }) => {
        try {
          const result = await read({ id, action });
          if (health.safeParse(result).success) return { id, result };
        } catch {
          // Never echo provider error text, page contents or personal data.
        }
        return { id, result: 'mismatch' };
      }));
      // Parallel completions have no authority ordering. Failures win the
      // whole wave, even if siblings finish with clean readbacks later.
      const clean = readings.filter((x) => x.result === 'read-back');
      const problems = readings.filter((x) => x.result !== 'read-back');
      recent = [...baseline, ...clean.map((x) => x.result), ...problems.map((x) => x.result)].slice(-12);
      return { plan, readings, recent: [...recent] };
    } finally {
      busy = false;
    }
  };
}
