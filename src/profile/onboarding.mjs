import { agentFamilies } from '../common/agents.mjs';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assert, hash, now, parse, root, within } from '../common/safety.mjs';
import { openStore } from '../common/store.mjs';
import { criteria } from '../campaign/evaluate.mjs';
import { candidate, identifier, profileSchema } from './schema.mjs';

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
    pending: true,
    note: 'An unapproved draft is not a profile. The person must review it in a trusted client. No applications were sent.',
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
  assert(!input.profile?.noCurrentConnections, 'Keep application-specific declarations separate from setup.');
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
    const draft = { ...next, intent:input.policy?.level == null, id: randomBytes(12).toString('hex'), created: now(), source };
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

export function decideProfile(db, id, action, confirmed, revision = null, reviewed = null) {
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
        assert(reviewed === null || hash({ profile, policy }) === reviewed, 'Profile changed. Start a new review.');
        if (draft.intent) db.set('intent','main',true);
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

// A check may be incomplete. It never saves a partial profile, returns private
// values or treats an optional preference as a reason to stop setup.
export function checkFirstProfile(db, input) {
  assert(isOnboarding(db), 'First use is closed.');
  if (db.get('intake')) return { saved: false, status: 'review-existing', missing: [] };
  const p = input.profile;
  assert(!p.noCurrentConnections, 'Keep application-specific declarations separate from setup.');
  const missing = [];
  const examples = [];
  const present = (v) => typeof v === 'string' && !!v.trim();
  if (!present(p.name)) {
    missing.push('name for the resume');
    examples.push('Use [my name] on the resume.');
  }
  if (!profileSchema.shape.email.safeParse(p.email).success) {
    missing.push('application email');
    examples.push('Use [my email address] for applications.');
  }
  if (!Array.isArray(p.entries) || !p.entries.length) {
    missing.push('one education, work or project entry (title and organization)');
    examples.push('My [degree, job or project] was [title] at [organization].');
  } else {
    assert(p.entries.length <= 120, 'Reduce the initial draft before review.');
    for (const [i, entry] of p.entries.entries()) {
      const parts = [];
      for (const [key, label] of [
        ['kind', 'type of experience'],
        ['title', 'title'],
        ['organization', 'organization'],
      ]) {
        if (present(entry?.[key])) continue;
        missing.push('entry ' + (i + 1) + ' ' + label);
        parts.push('[' + label + ']');
      }
      if (parts.length) examples.push('For entry ' + (i + 1) + ': ' + parts.join(', ') + '.');
    }
  }
  if (missing.length) return {
    saved: false, status: 'needs-details', missing,
    question: missing.length > 6
      ? 'Could you share the missing details together, or point me to a document I may use?'
      : 'Could you fill in just the missing details: ' + missing.join('; ') + '?',
    exampleReply: examples.slice(0, 3).join(' '),
    next: 'Check permitted material first. Group only unresolved details. Use the example in the person’s language, never as data.',
  };
  const { profile, policy } = draftInputs(p, input.policy);
  return {
    saved: false, status: 'ready-to-stage', missing: [],
    entries: profile.entries.length,
    next: 'Summarize the draft and its limits in plain language. Stage it once if requested.',
  };
}

// This is for the trusted personal review UI, not an agent patch endpoint.
// The UI builds a path from the reviewed snapshot. A change creates a new
// pending draft: it does not approve any part of the previous version.
export function editFirstDetail(db, snapshot, path, replacement) {
  assert(Array.isArray(path) && ['profile', 'policy'].includes(path[0]), 'Invalid review section.');
  return db.write('onboarding.edit', () => {
    const draft = db.get('intake');
    assert(isOnboarding(db) && draft && draft.id === snapshot.pending.id && !db.get('intake-date'),
      'Refresh the pending profile before editing.');
    const next = draftInputs(draft.profile, draft.policy);
    let target = next;
    for (const part of path.slice(0, -1)) {
      assert(target && typeof target === 'object' && Object.hasOwn(target, part), 'Unknown review field.');
      target = target[part];
    }
    const field = path.at(-1);
    assert(target && typeof target === 'object' && Object.hasOwn(target, field) &&
      !['id', 'source', 'reviewedOn', 'confirmed', 'allowed', 'noCurrentConnections'].some(k => path.includes(k)) &&
      typeof target[field] === 'string' && typeof replacement === 'string' && !!replacement.trim(),
      'Choose an editable text field.');
    target[field] = replacement;
    const updated = draftInputs(next.profile, next.policy);
    assert(hash(updated) !== hash(draftInputs(draft.profile, draft.policy)), 'Use a different value.');
    db.set('intake', 'main', { ...draft, ...updated, created: now(), id: randomBytes(12).toString('hex') });
    return { initialized: false, submitted: false, status: 'corrected' };
  }, snapshot.revision);
}
