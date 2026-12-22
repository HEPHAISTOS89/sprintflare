import { agentFamilies } from '../common/agents.mjs';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assert, hash, now, root, within } from '../common/safety.mjs';
import { openStore } from '../common/store.mjs';
import { criteria } from '../campaign/evaluate.mjs';
import { candidate } from './schema.mjs';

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
    return {
      onboarding: true,
      workspaceTag: db.workspaceId.slice(0, 12),
      revision: db.revision(),
      pending: draft ? summary(draft) : null,
      ...(draft && includePrivate ? { profile: draft.profile, policy: draft.policy } : {}),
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
        hash(next) === hash({ profile: prior.profile, policy: prior.policy }),
        'A different first-use draft is pending. Let the person review it first.'
      );
      return summary(prior);
    }
    const draft = { ...next, id: randomBytes(12).toString('hex'), created: now(), source };
    db.set('intake', 'main', draft);
    return summary(draft);
  });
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
        const { profile, policy } = draftInputs(draft.profile, draft.policy);
        db.set('profile', 'main', profile);
        db.set('policy', 'main', policy);
        db.remove('onboarding', 'main');
      }
      db.remove('intake', 'main');
      return { id, action, initialized: action === 'accept', submitted: false };
    },
    revision
  );
}
