import { z } from 'zod';
import { assert, parse, hash, now } from '../common/safety.mjs';
import { selectRoute, surfaces, realm, browser } from './environment.mjs';

const faultSchema = z
  .object({
    unavailable: z.array(browser).max(6).default([]),
    stopAfter: z
      .enum([
        'opened',
        'session-reused',
        'account-created',
        'verification-consumed',
        'sign-in',
        'fields-staged',
        'review',
      ])
      .optional(),
    verification: z
      .enum([
        'valid',
        'missing',
        'expired',
        'mismatched-sender',
        'wrong-account',
        'wrong-challenge',
        'untrusted-link',
        'duplicated',
        'already-used',
      ])
      .default('missing'),
    error: z
      .enum(['none', 'transient', 'persistent', 'uncertain', 'closed', 'layout-changed', 'missing-answer'])
      .default('none'),
    humanGate: z.enum(['none', 'captcha', 'mfa', 'terms']).default('none'),
  })
  .strict();
// Synthetic verification only: there is no IPC, inbox or credential API here.
// A challenge is a non-secret correlation id; no real token or link is accepted.
export function simulateVerification(scenario, id) {
  const expected = {
    sender: 'accounts@portal.invalid',
    subject: 'verify-account',
    recipient: 'candidate@local.invalid',
    challenge: id,
    host: 'portal.invalid',
    fresh: true,
    used: false,
  };
  const patches = {
    'mismatched-sender': { sender: 'other@external.invalid' },
    'wrong-account': { recipient: 'different@local.invalid' },
    'wrong-challenge': { challenge: 'unrelated' },
    'untrusted-link': { host: 'portal.invalid.attacker.invalid' },
    expired: { fresh: false },
    'already-used': { used: true },
  };
  const event = { ...expected, ...patches[scenario] };
  const messages = scenario === 'missing' ? [] : scenario === 'duplicated' ? [event, event] : [event];
  if (!['valid', ...Object.keys(patches), 'missing', 'duplicated'].includes(scenario)) return false;
  return messages.length === 1 && Object.entries(expected).every(([k, v]) => messages[0][k] === v);
}
export function registrationScope(job, caps = {}) {
  return hash([realm(job), caps.identity || 'applicant']);
}
export function journey(
  job,
  policy,
  fields,
  capabilities = {},
  scenario = {},
  previous = null,
  { at = now(), registered = null } = {}
) {
  const caps = surfaces(capabilities),
    fault = parse(faultSchema, scenario, 'simulation scenario');
  const route = selectRoute(job, caps, { at, unavailable: fault.unavailable });
  const grants = new Set(policy.rehearsalGrants || []);
  // Changing the input invalidates the old checkpoint, including the persona,
  // the portal version or any of the decisions already applied.
  const fingerprint = hash([
    job.id,
    job.version,
    policy.level,
    policy.allowSyntheticAccounts,
    [...grants],
    fields,
    route,
    caps.identity,
    caps.connectors,
  ]);
  const scope = registrationScope(job, caps);
  const saved = registered || previous?.registration;
  let registration = job.login !== 'none' && saved?.scope === scope ? saved : null;
  const usable =
    Date.parse(registration?.verifiedUntil) > Date.parse(at) &&
    registration.browser === route.browser &&
    route.session !== 'signed-out';
  const changedGate =
    fault.humanGate !== 'none' || fault.error !== 'none' || (registration?.verifiedUntil && !usable);
  const prior = previous?.fingerprint === fingerprint && !changedGate ? previous : null;
  const completed = prior?.completed.slice() || [],
    trace = [],
    staged = fields.filter((f) => f.state === 'filled' || f.state === 'attachment').length;
  const result = (status, reason, step) => ({
    status,
    reason,
    step,
    trace,
    route,
    fingerprint,
    completed,
    registration,
    simulated: true,
    externalWrites: 0,
    submitted: false,
    staged: completed.includes('fields-staged') ? staged : 0,
  });
  const hold = (reason, step) => result('handoff', reason, step);
  const done = (step) => {
    if (completed.includes(step)) return false;
    completed.push(step);
    trace.push(step);
    return fault.stopAfter === step;
  };
  const pause = () =>
    result('paused', 'Local run interrupted; resume from this checkpoint', completed.at(-1));
  if (job.warnings.length) return result('quarantine', 'Untrusted content', 'entry');
  if (job.status !== 'open' || (job.closes && job.closes < at.slice(0, 10)))
    return result('review', 'Listing is not confirmed open', 'entry');
  if (policy.level < 2)
    return result(
      policy.level ? 'prepared' : 'researched',
      'No form rehearsal at this autonomy level',
      'entry'
    );
  if (previous?.status === 'handoff' && previous.step === 'reconcile')
    return hold('Ambiguous outcome; reconcile manually before retrying', 'reconcile');
  if (prior?.status === 'rehearsed')
    return result('rehearsed', 'Already checked; no duplicate rehearsal', 'review');
  if (fault.error === 'closed') return result('excluded', 'Portal closed', 'entry');
  if (fault.error === 'uncertain')
    return hold('Ambiguous outcome; reconcile manually before retrying', 'reconcile');
  if (fault.error === 'transient' || fault.error === 'persistent') {
    trace.push('retry-read-1');
    if (fault.error === 'persistent') {
      trace.push('retry-read-2');
      return hold('Read retry budget reached', 'read');
    }
  }
  if (done('opened')) return pause();
  if (fault.error === 'layout-changed') return hold('Form changed; compare a fresh snapshot', 'structure');
  if (job.login === 'unknown') return hold('Account requirement unknown', 'authentication');
  if (job.login === 'captcha' || fault.humanGate === 'captcha')
    return hold('CAPTCHA requires a person', 'captcha');
  if (job.login === 'mfa' || fault.humanGate === 'mfa')
    return hold('Complete authentication personally', 'mfa');
  if (fault.humanGate === 'terms') return hold('Review the agreement personally', 'terms');
  if (job.login !== 'none') {
    if (
      fault.unavailable.length &&
      !caps.browsers.some(
        (b) => !fault.unavailable.includes(b) && (b === 'sandbox' || caps.connectors.includes('browser'))
      )
    )
      return hold('No other authorized browser is available', 'browser');
    if (route.conflict) return hold('Resolve conflicting account or session claims', 'identity');
    if (route.session === 'active' || usable) {
      if (!grants.has('session'))
        return hold('Session reuse needs its own rehearsal permission', 'session');
      if (!completed.includes('verification-consumed') && done('session-reused')) return pause();
    } else if (['google', 'microsoft'].includes(job.login)) {
      if (!grants.has('federated') || !caps.connectors.includes(job.login + '-sso'))
        return hold('Use the official identity provider personally', 'federated');
      // A provider being available never proves consent to select an account.
      return hold(
        'Choose and authorize the account in the official sign-in flow',
        'federated-confirmation'
      );
    } else if (registration?.verifiedUntil && !route.saved) {
      return hold('Existing practice account; sign in to refresh the session', 'sign-in');
    } else if (job.login === 'existing' || route.saved) {
      if (!grants.has('broker')) return hold('Credential broker permission missing', 'sign-in');
      if (!route.saved || !route.vault)
        return hold('Sign in personally or connect a credential broker', 'sign-in');
      if (done('sign-in')) return pause();
    } else {
      if (job.login === 'new') {
        if (policy.level < 4 || !policy.allowSyntheticAccounts)
          return hold('New accounts require separate delegation', 'registration');
        if (!job.synthetic || !new URL(job.url).hostname.endsWith('.invalid'))
          return hold('Only disconnected fixtures can create a practice account', 'registration');
        if (!route.vault || !grants.has('broker'))
          return hold('Credential broker unavailable or not authorized', 'registration');
        // Form edits and another job at the same employer must not cause
        // a second registration. A pending challenge has exactly one owner.
        if (registration && registration.owner !== job.id)
          return hold('An earlier verification is still pending for this account', 'verification');
        if (!registration) {
          registration = { scope, owner: job.id, browser: route.browser };
          if (done('account-created')) return pause();
        } else if (registration.browser !== route.browser)
          return hold('Continue verification in the original browser', 'verification');
      }
      if (!route.mail || !grants.has('mail'))
        return hold('Mailbox capability unavailable or not authorized', 'verification');
      if (!job.synthetic || !new URL(job.url).hostname.endsWith('.invalid'))
        return hold('Verification events are for local practice only', 'verification');
      if (!completed.includes('verification-consumed')) {
        if (!simulateVerification(fault.verification, fingerprint))
          return hold('No single matching, fresh verification event', 'verification');
        if (registration)
          registration = {
            ...registration,
            verifiedUntil: new Date(Date.parse(at) + 3600000).toISOString(),
          };
        if (done('verification-consumed')) return pause();
      }
    }
  }
  if (!fields.length) return hold('No field snapshot; cannot verify form coverage', 'structure');
  if (done('fields-staged')) return pause();
  if (fault.error === 'missing-answer' || fields.some((f) => ['manual', 'ask'].includes(f.state)))
    return hold('Required answers or personal decisions remain', 'fields');
  if (done('review')) return pause();
  if (policy.level === 2) return result('assisted', 'Rehearsed fields; review together', 'review');
  if (policy.level === 3) return result('supervised', 'Review and confirm personally', 'review');
  assert(policy.level === 4, 'Unsupported level');
  return result('rehearsed', 'Local rehearsal complete. No application sent.', 'review');
}
