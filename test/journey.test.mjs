import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleJob, demoPolicy, sample, demoData } from '../src/simulation/fixtures.mjs';
import { journey, simulateVerification } from '../src/simulation/journey.mjs';
import { selectRoute, surfaces, environment, realm } from '../src/simulation/environment.mjs';
import { resolveFields } from '../src/campaign/questions.mjs';
import { campaign } from '../src/campaign/engine.mjs';
import { temp } from './support.mjs';
import { Workspace } from '../src/campaign/workspace.mjs';

const job = (login = 'none', changes = {}) =>
  exampleJob(0, { questions: false, changes: { login, ...changes } });
const profile = sample(),
  policy = demoPolicy();
const full = {
  agent: 'codex',
  browsers: ['chrome', 'edge', 'in-app'],
  connectors: ['mail', 'browser', 'os-keychain', 'host-memory'],
};
const route = (target, changes = {}) => ({
  browser: 'edge',
  identity: 'applicant',
  ...realm(target),
  session: 'active',
  expires: '2099-01-01T00:00:00Z',
  saved: false,
  ...changes,
});
function run(target, scenario = {}, capabilities = full, prev = null, cfg = policy) {
  return journey(target, cfg, resolveFields(target, profile, cfg), capabilities, scenario, prev);
}

test('installation, connector, account scope and available browser are distinct predicates', () => {
  const checked = [];
  const r = environment(
    full,
    (f) => {
      checked.push(f);
      return f.includes('Chrome');
    },
    'darwin'
  );
  assert.deepEqual(r.installed, ['chrome']);
  assert.equal(r.sessionClaims, 0);
  assert.ok(checked.every((f) => f.startsWith('/Applications/')));
  assert.ok(!checked.some((f) => /Cookies|profile|Library/.test(f)));
  const j = job('existing');
  const acct = route(j);
  const current = surfaces({ ...full, accounts: [acct] });
  assert.equal(selectRoute(j, current).browser, 'edge');
  assert.equal(selectRoute(j, current).session, 'active');
  assert.equal(selectRoute(job('existing', { company: 'Another employer' }), current).session, 'unknown');
  for (const settings of [
    { host: 'different.invalid' },
    { tenant: 'another' },
    { identity: 'colleague' },
    { expires: '2000-01-01T00:00:00Z' },
  ]) {
    assert.notEqual(
      selectRoute(j, surfaces({ ...full, accounts: [{ ...acct, ...settings }] })).session,
      'active'
    );
  }
  assert.equal(selectRoute(j, surfaces({ ...full, accounts: [acct], connectors: [] })).session, 'unknown');
});
test('no auth, signed-in, saved and missing accounts lead to different checkpoints', () => {
  const existing = job('existing');
  const active = { ...full, accounts: [route(existing)] };
  assert.deepEqual(run(job()).trace, ['opened', 'fields-staged', 'review']);
  assert.deepEqual(run(existing, {}, active).trace, [
    'opened',
    'session-reused',
    'fields-staged',
    'review',
  ]);
  const signedOut = { ...full, accounts: [route(existing, { session: 'signed-out', saved: true })] };
  assert.ok(run(existing, {}, signedOut).trace.includes('sign-in'));
  assert.equal(run(existing, {}, signedOut).route.vault, 'os-keychain');
  assert.equal(run(existing, {}, signedOut).route.browser, 'edge');
  assert.equal(run(existing).step, 'sign-in');
  assert.equal(run(existing, {}, { ...signedOut, connectors: ['mail', 'browser'] }).status, 'handoff');
  assert.equal(run(job('unknown')).step, 'authentication');
});
test('conflicting users or sessions cannot cause fallback to account creation', () => {
  const j = job('new');
  for (const alt of [{ identity: 'different' }, { session: 'signed-out' }]) {
    const r = run(j, { verification: 'valid' }, { ...full, accounts: [route(j), route(j, alt)] });
    assert.equal(r.step, 'identity');
    assert.ok(!r.trace.includes('account-created'));
  }
  const foreign = run(
    j,
    { verification: 'valid' },
    { ...full, accounts: [route(j, { identity: 'different' })] }
  );
  assert.equal(foreign.step, 'identity');
});
test('account creation requires explicit opt-in, a broker, a matching verification and simulation level four', () => {
  const j = job('new');
  assert.equal(run(j, { verification: 'valid' }, full, null, { ...policy, level: 3 }).step, 'registration');
  assert.equal(
    run(j, { verification: 'valid' }, full, null, { ...policy, allowSyntheticAccounts: false }).step,
    'registration'
  );
  assert.equal(run(j, { verification: 'valid' }, { ...full, connectors: ['mail'] }).step, 'registration');
  const ok = run(j, { verification: 'valid' });
  assert.deepEqual(ok.trace, [
    'opened',
    'account-created',
    'verification-consumed',
    'fields-staged',
    'review',
  ]);
  assert.equal(ok.status, 'rehearsed');
  assert.equal(ok.submitted, false);
  assert.equal(ok.externalWrites, 0);
  const saved = run(j, {}, { ...full, accounts: [route(j, { saved: true, session: 'signed-out' })] });
  assert.ok(!saved.trace.includes('account-created'));
  assert.ok(saved.trace.includes('sign-in'));
});
test('a missing or ambiguous verification does not block unrelated jobs and never replays the message', () => {
  const j = job('email');
  for (const kind of [
    'missing',
    'expired',
    'mismatched-sender',
    'wrong-account',
    'wrong-challenge',
    'untrusted-link',
    'duplicated',
    'already-used',
  ]) {
    const rr = run(j, { verification: kind });
    assert.equal(rr.step, 'verification');
    assert.ok(!rr.trace.includes('verification-consumed'));
    assert.equal(simulateVerification(kind, 'x'), false);
  }
  const missing = run(j, { verification: 'valid' }, { ...full, connectors: [] });
  assert.equal(missing.step, 'verification');
  const valid = run(j, { verification: 'valid' });
  assert.equal(valid.status, 'rehearsed');
  assert.deepEqual(run(j, { verification: 'valid' }, full, valid).trace, []);
  const r = campaign(demoData());
  assert.ok(r.stats.byStatus.handoff > 0 && r.stats.byStatus.rehearsed > 0);
});
test('authorization barriers, CAPTCHA, MFA and terms remain personal at all levels', () => {
  for (const humanGate of ['terms', 'captcha', 'mfa']) {
    const r = run(job(), { humanGate });
    assert.equal(r.status, 'handoff');
    assert.equal(r.step, humanGate);
    assert.equal(r.staged, 0);
  }
  for (const login of ['captcha', 'mfa']) {
    const j = job(login);
    assert.equal(run(j, {}, { ...full, accounts: [route(j)] }).step, login);
  }
});
test('recovery resumes after each checkpoint without replaying a local effect', () => {
  for (const stopAfter of [
    'opened',
    'account-created',
    'verification-consumed',
    'fields-staged',
    'review',
  ]) {
    const target = job('new');
    const interrupted = run(target, { stopAfter, verification: 'valid' });
    assert.equal(interrupted.status, 'paused');
    assert.equal(interrupted.step, stopAfter);
    const finished = run(target, { verification: 'valid' }, full, interrupted);
    assert.equal(finished.status, 'rehearsed');
    assert.ok(!finished.trace.includes(stopAfter));
    assert.equal(new Set(finished.completed).size, finished.completed.length);
    assert.equal(finished.completed.filter((x) => x === 'account-created').length, 1);
  }
  const prev = run(job('new'), { stopAfter: 'opened', verification: 'valid' });
  assert.ok(
    run(job('new', { title: 'Changed role' }), { verification: 'valid' }, full, prev).trace.includes(
      'opened'
    )
  );
});
test('failed reads have a budget; uncertain outcomes cannot silently retry', () => {
  const j = job();
  assert.equal(run(j, { error: 'transient' }).status, 'rehearsed');
  const stop = run(j, { error: 'persistent' });
  assert.equal(stop.status, 'handoff');
  assert.equal(stop.trace.length, 2);
  const uncertain = run(j, { error: 'uncertain' });
  assert.equal(uncertain.step, 'reconcile');
  assert.equal(run(j, {}, full, uncertain).step, 'reconcile');
  assert.equal(run(j, { error: 'layout-changed' }).step, 'structure');
  assert.equal(run(j, { error: 'closed' }).status, 'excluded');
  assert.equal(run(j, { error: 'missing-answer' }).step, 'fields');
  assert.equal(run(job('none', { fields: [] })).step, 'structure');
});
test('research, preparation, assistance, supervision and delegation are not synonyms', () => {
  const states = ['researched', 'prepared', 'assisted', 'supervised', 'rehearsed'];
  for (let level = 0; level <= 4; level++) {
    const r = run(job(), {}, full, null, { ...policy, level });
    assert.equal(r.status, states[level]);
    assert.equal(r.submitted, false);
    assert.equal(r.externalWrites, 0);
  }
});
test('workspace checkpoint reuse survives restart, with no contact or field values in saved state', (t) => {
  const home = temp(t),
    listing = job();
  const firstClient = new Workspace(home);
  let first;
  try {
    firstClient.setup(profile, policy, true);
    firstClient.ingest([listing]);
    first = firstClient.run();
  } finally {
    firstClient.close();
  }
  const w = new Workspace(home);
  t.after(() => w.close());
  const again = w.run();
  assert.equal(first.revision, again.revision);
  assert.deepEqual(again.results[0].journey.trace, []);
  const checkpoints = w.db.map('checkpoints');
  // A hexadecimal signature may contain 555 by chance. Constrain every
  // key and value instead of treating three digits as a phone number.
  const {
    signature,
    state: { fingerprint },
  } = checkpoints[listing.id];
  for (const digest of [signature, fingerprint]) assert.match(digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(checkpoints, {
    [listing.id]: {
      signature,
      state: {
        fingerprint,
        completed: ['opened', 'fields-staged', 'review'],
        step: 'review',
        status: 'rehearsed',
        registration: null,
      },
    },
  });
  for (const value of [profile.name, profile.email, profile.phone])
    assert.ok(!JSON.stringify(checkpoints).includes(value));
  assert.throws(() => surfaces({ ...full, password: 'secret' }));
  assert.throws(() => surfaces({ ...full, accounts: [{ ...route(job()), otp: '000000' }] }));
  assert.throws(() => run(job(), { messages: ['private'] }));
});
test('answer changes and two openings at one employer do not repeat registration or verification', () => {
  const jobs = [
    exampleJob(0, { id: 820, changes: { login: 'new' } }),
    exampleJob(0, { id: 821, changes: { login: 'new' } }),
  ];
  const scenarios = Object.fromEntries(jobs.map((j) => [j.id, { verification: 'valid' }]));
  const input = { profile, policy, jobs, caps: full, scenarios, at: '2027-01-02T13:00:00.000Z' };
  const first = campaign(input);
  const all = first.results.flatMap((r) => r.journey.trace);
  assert.equal(all.filter((x) => x === 'account-created').length, 1);
  assert.equal(all.filter((x) => x === 'verification-consumed').length, 1);
  assert.equal(all.filter((x) => x === 'session-reused').length, 1);
  const decisions = first.questions.map((q) => ({
    ...q,
    value: q.kind === 'authorization',
    confirmed: '2027-01-01',
    expires: '2027-01-31',
  }));
  const next = campaign({ ...input, decisions, checkpoints: first.checkpoints });
  assert.equal(next.stats.byStatus.rehearsed, 2);
  assert.ok(
    next.results.every(
      (r) => r.journey.trace.includes('session-reused') && !r.journey.trace.includes('account-created')
    )
  );
  const expired = campaign({
    ...input,
    at: '2027-01-02T15:00:00.000Z',
    decisions,
    checkpoints: next.checkpoints,
  });
  assert.ok(expired.results.every((r) => r.journey.step === 'sign-in'));
  const pending = campaign({ ...input, scenarios: {} });
  assert.equal(
    pending.results.flatMap((r) => r.journey.trace).filter((x) => x === 'account-created').length,
    1
  );
  assert.equal(pending.stats.byStatus.handoff, 2);
});
test('a new portal barrier supersedes a previously finished practice run', () => {
  const j = job(),
    prior = run(j);
  assert.equal(run(j, { humanGate: 'mfa' }, full, prior).step, 'mfa');
  assert.equal(run(j, { error: 'closed' }, full, prior).status, 'excluded');
});
