import { agentFamilies } from '../common/agents.mjs';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assert, hash, now, parse, root, within } from '../common/safety.mjs';
import { openStore } from '../common/store.mjs';
import { criteria } from '../campaign/evaluate.mjs';
import { candidate, identifier } from './schema.mjs';

const size = 256_000;

// A local choice to open a first-use inbox, never a model-side grant.
// Do not even open a preexisting database unless it is already enrolled.
export function beginOnboarding(home) {
  assert(home && typeof home === 'string', 'Use --home with a new private directory.');
  const path = resolve(home);
  const parent = realpathSync(dirname(path));
  const dir = join(parent, basename(path));
  assert(!within(realpathSync(root), dir), 'Keep private career data outside the source tree.');
  for (let p = parent; ; p = dirname(p)) {
    assert(!existsSync(join(p, '.git')), 'Keep the private workspace outside version control.');
    if (p === dirname(p)) break;
  }
  if (existsSync(dir)) {
    const read = openStore(dir, { readOnly: true });
    try {
      assert(isOnboarding(read), 'Onboarding requires a new private workspace, not an existing profile.');
    } finally {
      read.close();
    }
    return;
  }
  mkdirSync(dir, { mode: 0o700 });
  const db = openStore(dir);
  try {
    db.write('onboarding.open', () => {
      assert(!db.revision() && !db.get('profile'), 'Choose a new directory.');
      db.set('onboarding', 'main', { open: true });
    });
  } finally {
    db.close();
  }
}

export function isOnboarding(db) {
  return db.get('onboarding')?.open === true && !db.get('profile') && !db.get('demo');
}

function summary(draft) {
  return {
    id: draft.id,
    source: draft.source,
    created: draft.created,
    entries: draft.profile.entries.length,
    statements: draft.profile.entries.reduce((n, e) => n + e.facts.length, 0),
    level: draft.policy.level,
    pending: true,
    note: 'An unapproved draft is not a profile. The person must review it locally. No applications were sent.',
  };
}

export function onboardingReview(db, includePrivate = false) {
  return db.read(() => {
    assert(isOnboarding(db), 'No first-use review is open.');
    const draft = db.get('intake');
    const correction = db.get('intake-date');
    return {
      onboarding: true,
      workspaceTag: db.workspaceId.slice(0, 12),
      revision: db.revision(),
      pending: draft ? summary(draft) : null,
      ...(correction ? { needsDateReview: true } : {}),
      ...(draft && includePrivate ? draftInputs(draft.profile, draft.policy) : {}),
      ...(correction && includePrivate ? { correction } : {}),
    };
  });
}

function draftInputs(profile, policy) {
  assert(
    Buffer.byteLength(JSON.stringify({ profile, policy })) <= size,
    'Use a smaller initial draft (up to 256 KB).'
  );
  const person = candidate(profile);
  const search = criteria(policy);
  assert(
    Buffer.byteLength(JSON.stringify({ profile: person, policy: search })) <= size,
    'Reduce the initial draft before review.'
  );
  const references = [...person.languages, ...person.entries.flatMap((e) => [e.recognition, ...e.facts])];
  assert(
    !references.some((r) => r?.document || r?.project || r?.snapshot),
    'Register project and document bindings locally after onboarding.'
  );
  return { profile: person, policy: search };
}

export function proposeProfile(db, input, source) {
  assert(agentFamilies.includes(source), 'Unknown source family.');
  assert(isOnboarding(db), 'This workspace does not accept new profile drafts.');
  const next = draftInputs(input.profile, input.policy);
  // A response lost on the wire must not create another draft. A different
  // draft, even from another host, cannot displace the one under review.
  return db.write('onboarding.stage', () => {
    assert(isOnboarding(db), 'This workspace no longer accepts profile drafts.');
    const prior = db.get('intake');
    if (prior) {
      assert(
        hash(next) === hash(draftInputs(prior.profile, prior.policy)),
        'A different first-use draft is pending. Let the person review it first.'
      );
      return summary(prior);
    }
    const draft = { ...next, id: randomBytes(12).toString('hex'), created: now(), source };
    db.set('intake', 'main', draft);
    return summary(draft);
  });
}

// A sidecar, not a replacement. Only an existing date can be corrected,
// never business rules, titles, completion claims or linked evidence.
const dateRequest = z.strictObject({
  draft: z.string().regex(/^[a-f0-9]{24}$/),
  entry: identifier,
  before: z.string().min(1).max(45),
  after: z.string().min(1).max(45),
});
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function timeline(text) {
  const parts = text.split(/\s*[-–—]\s*/);
  if (parts.length > 2) return false;
  function position(value) {
    const match = /^(?:([A-Z][a-z]{2}) )?((?:19|20)\d{2})$/.exec(value);
    if (!match || (match[1] && !months.includes(match[1]))) return;
    return Number(match[2]) * 12 + months.indexOf(match[1]) + 1;
  }
  const start = position(parts[0]);
  if (!start) return false;
  if (parts.length === 1) return true;
  const end = position(parts[1]);
  return !!end && end >= start;
}
function corrected(draft, change) {
  assert(draft && draft.id === change.draft, 'Refresh the pending draft before correcting dates.');
  const copy = structuredClone(draft.profile);
  const entry = copy.entries.find((e) => e.id === change.entry);
  assert(entry && entry.dates === change.before, 'The original entry and dates must match exactly.');
  assert(timeline(change.after) && change.after !== change.before, 'Use a different, ordered year or date range.');
  entry.dates = change.after;
  return draftInputs(copy, draft.policy);
}

export function suggestDates(db, input) {
  const change = parse(dateRequest, input, 'draft date suggestion');
  return db.write('onboarding.suggest-dates', () => {
    assert(isOnboarding(db), 'No first-use review is open.');
    corrected(db.get('intake'), change);
    const prior = db.get('intake-date');
    if (prior) {
      assert(Object.entries(change).every(([k, v]) => prior[k] === v),
        'A different date suggestion needs personal review first.');
      return { pending: true, initialized: false };
    }
    db.set('intake-date', 'main', { ...change, id: randomBytes(12).toString('hex') });
    return { pending: true, initialized: false };
  });
}
export function reviewDates(db, id, action, confirmed, revision = null) {
  assert(confirmed === true && ['apply', 'dismiss'].includes(action), 'Personally confirm apply or dismiss.');
  return db.write('onboarding.' + action + '-dates', () => {
    const draft = db.get('intake'), change = db.get('intake-date');
    assert(isOnboarding(db) && draft && change && change.id === id && change.draft === draft.id,
      'Refresh the pending date review.');
    const values = action === 'apply' ? corrected(draft, change) : draftInputs(draft.profile, draft.policy);
    const updated = { ...draft, ...values, created: now(), id: randomBytes(12).toString('hex') };
    db.set('intake', 'main', updated);
    db.remove('intake-date', 'main');
    return { ...summary(updated), initialized: false, action };
  }, revision);
}

export function decideProfile(db, id, action, confirmed, revision = null) {
  assert(
    confirmed === true && ['accept', 'reject'].includes(action),
    'Review locally and explicitly confirm accept or reject.'
  );
  return db.write(
    'onboarding.' + action,
    () => {
      const draft = db.get('intake');
      assert(
        isOnboarding(db) && draft && id === draft.id,
        'Refresh your first-use review before deciding.'
      );
      if (action === 'accept') {
        assert(!db.get('intake-date'), 'Review the pending date correction before activating this draft.');
        const { profile, policy } = draftInputs(draft.profile, draft.policy);
        db.set('profile', 'main', profile);
        db.set('policy', 'main', policy);
        db.remove('onboarding', 'main');
      }
      db.remove('intake-date', 'main');
      db.remove('intake', 'main');
      return { id, action, initialized: action === 'accept', submitted: false };
    },
    revision
  );
}
