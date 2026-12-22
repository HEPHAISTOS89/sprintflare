import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setup, write } from './support.mjs';
import { Workspace, normalize, campaign, criteria, interpret, replayObservations } from '../src/index.mjs';
import { sample } from '../src/simulation/fixtures.mjs';
import { root, hash } from '../src/common/safety.mjs';
import { stageHistory } from '../src/campaign/observations.mjs';
import { guardPacket } from '../src/campaign/reservations.mjs';
import { screening } from '../src/campaign/screening.mjs';

const description = 'Build software in Python for our databases and work with teams on API design.';
const job = (n = 1, overrides = {}) =>
  normalize({
    title: 'Software Engineer',
    company: 'Record Lab',
    location: 'Austin, TX, United States',
    description,
    status: 'open',
    url: 'https://careers.example.org/listing/' + n,
    ...overrides,
  });
const e = (j, seq, kind, change = {}) => ({
  id: j.id,
  version: j.version,
  document: 'a'.repeat(64),
  seq,
  kind,
  observedAt: '2024-01-01T00:00:00.000Z',
  ...change,
});
const body = (w, ...events) => ({ workspace: w.db.workspaceId, events });
const record = (w, ...events) => w.observe(body(w, ...events), true);
test('host handoff binds an immutable file to a reviewed profile, empty workspace and a fresh decision', (t) => {
  const { w, home } = setup(t, { jobs: [] });
  const listings = [1, 2, 3].map((n) => ({
    company: 'Lab', title: 'Role ' + n, url: 'https://careers.example.org/listing/' + n, status: 'unknown',
  }));
  const [a, b, c] = listings.map((row) => normalize(row));
  const events = [e(a, 1, 'attempt'), e(b, 1, 'portal-receipt'), e(c, 1, 'preflight-hold', { reason: 'candidate' })];
  const file = { ...body(w, ...events), listings, profileHash: hash(w.db.get('profile')) };
  const rev = w.db.revision();
  const setupFile = (changes) => stageHistory(w.db, { ...file, ...changes });
  const staged = setupFile();
  const { stamp, rows, summary } = staged.preview();
  assert.equal(rows.length, 3);
  assert.equal(summary.pending, 1);
  assert.equal(summary.received, 1);
  assert.equal(summary.held, 1);
  for (const value of [file.profileHash, file.workspace, events[0].document, listings[0].url])
    assert.ok(!JSON.stringify(staged.preview()).includes(value));
  assert.throws(() => setupFile({ workspace: 'c'.repeat(32) }));
  assert.throws(() => setupFile({ noCurrentConnections: true }));
  assert.throws(() => setupFile({ events: events.slice(0, 2) }));
  assert.throws(() => setupFile({ events: [...events, ...events] }));
  assert.throws(() => setupFile({ listings: [...listings, listings[0]] }));
  assert.throws(() => setupFile({ listings: [{ ...listings[0], description: 'anything' }, ...listings.slice(1)] }));
  assert.throws(() => setupFile({ events: [...events, e(c, 2, 'preflight-resolved', { reason: 'candidate' })] }));
  assert.throws(() => setupFile({ events: [e(a, 1, 'attempt', { version: 'd'.repeat(20) }), ...events.slice(1)] }));
  const mismatch = setupFile({ profileHash: 'f'.repeat(64) });
  assert.equal(mismatch.preview(), null);
  const ok = { stamp, approved: true, revision: rev };
  for (const patch of [{ approved: false }, { revision: rev - 1 }, { stamp: 'c'.repeat(64) }, { listings }])
    assert.throws(() => staged.accept({ ...ok, ...patch }));
  assert.throws(() => mismatch.accept(ok));
  assert.equal(w.db.revision(), rev);
  assert.equal(w.db.values('jobs').length, 0);
  const set = w.db.set;
  try {
    w.db.set = (...args) => {
      if (args[1] === c.id) throw new Error('interrupted');
      set(...args);
    };
    assert.throws(() => staged.accept(ok), /interrupted/);
    for (const k of ['jobs', 'origins', 'tracks', 'host']) assert.equal(w.db.values(k).length, 0);
  } finally {
    w.db.set = set;
  }
  listings[0].title = 'Changed outside';
  assert.deepEqual(staged.accept(ok), summary);
  assert.equal(w.db.revision(), rev + 1);
  assert.equal(staged.preview(), null);
  assert.throws(() => staged.accept({ ...ok, revision: rev + 1 }));
  const next = new Workspace(home, { readOnly: true });
  try {
    assert.equal(next.db.get('jobs', a.id).title, 'Role 1');
    assert.equal(next.state().profile.noCurrentConnections, undefined);
    assert.equal(next.origins(a.id).length, 1);
    assert.deepEqual(campaign(next.state()).results.map((x) => x.status).sort(),
      ['already-applied', 'skip', 'verify-attempt']);
    assert.equal(next.db.values('events').length, 0);
  } finally {
    next.close();
  }
});
test('host replay distinguishes exact receipts, generic mail, requests and unresolved attempts without sending', () => {
  const jobs = Array.from({ length: 6 }, (_, n) => job(n));
  const [a, b, c, d, f, g] = jobs;
  const rows = [
    e(a, 1, 'attempt'),
    e(a, 2, 'verification-required'),
    e(b, 1, 'portal-receipt'),
    e(b, 2, 'related-email'),
    e(c, 1, 'email-receipt'),
    e(b, 3, 'follow-up'),
    e(d, 1, 'attempt'),
    e(f, 1, 'attempt'),
    e(f, 2, 'validation-blocked'),
  ];
  const { tracks, summary, saved, duplicates } = replayObservations(jobs, [...rows, rows[0]]);
  assert.equal(saved, 9);
  assert.equal(duplicates, 1);
  assert.deepEqual(summary, {
    source: 'host-reported',
    verifiedByEngine: false,
    sentByEngine: 0,
    distinct: 5,
    held: 0,
    resolved: 0,
    holds: {},
    received: 2,
    pending: 1,
    awaitingVerification: 1,
    validationBlocked: 1,
    portal: 1,
    email: 1,
    relatedEmail: 1,
    followUp: 1,
  });
  const result = campaign({ profile: sample(), policy: criteria({}), jobs, tracks });
  assert.equal(result.stats.submitted, 0);
  assert.equal(result.stats.externalWrites, 0);
  const find = (i) => result.results.find((r) => r.id === i.id);
  assert.equal(find(b).status, 'already-applied');
  assert.equal(find(c).host.phase, 'received');
  for (const j of [a, d, f]) assert.equal(find(j).status, 'verify-attempt');
  assert.equal(find(g).host, undefined);
  assert.equal(replayObservations(jobs, [...rows, e(b, 4, 'follow-up-done')]).summary.followUp, 0);
});
test('host preflight holds persist before any attempt and only resume after a matching local resolution', async (t) => {
  const a = job(8, { requisition: 'BUS-3' }), b = job(9, { requisition: 'BUS-3' });
  const { w, home } = setup(t, { jobs: [a, b], policy: {} });
  const second = new Workspace(home);
  t.after(() => second.close());
  const hold = e(a, 1, 'preflight-hold', { reason: 'consent' });
  const clear = e(a, 2, 'preflight-resolved', { reason: 'consent' });
  const before = w.state();
  assert.equal(record(w, hold).summary.held, 1);
  assert.equal(record(second, hold).duplicates, 1);
  assert.deepEqual(second.observed().holds, { consent: 1 });
  assert.equal(second.observed().pending, 0);
  assert.equal(second.observed().received, 0);
  assert.equal(second.observed(a.id).item.reason, 'consent');
  const list = second.run({ persist: false }).results;
  assert.equal(list.find((r) => r.id === a.id).status, 'skip');
  assert.equal(list.find((r) => r.id === b.id).possibleDuplicate, a.id);
  assert.throws(() => guardPacket(second.db, before, a.id), /changed/);
  assert.equal(second.queue().counts.eligible, 0);
  await assert.rejects(w.resume(a.id));
  assert.throws(() => w.track(a.id, 'active', true), /protected/);
  for (const bad of [{ ...clear, reason: 'candidate' }, { ...clear, document: 'c'.repeat(64) },
    { ...clear, reason: undefined }, e(a, 2, 'attempt'), e(a, 2, 'portal-receipt')]) {
    assert.throws(() => record(second, bad));
    assert.equal(w.observed(a.id).item.sequence, 1);
  }
  const rev = w.db.revision();
  const { summary } = record(w, clear);
  assert.equal(summary.resolved, 1);
  assert.deepEqual(summary.holds, {});
  assert.equal(summary.received, 0);
  assert.equal(second.state().tracks[a.id].state, 'active');
  assert.throws(() => second.observe(body(second, clear), true, rev), /changed/);
  const correction = { document: 'c'.repeat(64) };
  record(second, e(a, 3, 'attempt', correction));
  assert.equal(w.observed().pending, 1);
  assert.throws(() => record(w, { ...hold, ...correction, seq: 4 }));
  record(w, e(a, 4, 'portal-receipt', correction));
  assert.throws(() => record(w, { ...clear, ...correction, seq: 5 }));
  assert.equal(second.observed().received, 1);
  assert.equal(second.progress().confirmed, 0);
});
test('host preflight resolutions never override an archive or revive a candidate skip', (t) => {
  const a = job(1), b = job(2), c = job(3);
  for (const bad of [e(a, 1, 'preflight-resolved', { reason: 'personal' }),
    e(a, 1, 'attempt', { reason: 'authentication' }), e(a, 1, 'preflight-hold', { reason: 'private text' }),
    e(a, 1, 'preflight-hold')]) assert.throws(() => replayObservations([a], [bad]));
  const { w } = setup(t, { jobs: [a, b, c] });
  const hold = (j) => e(j, 1, 'preflight-hold', { reason: 'authentication' });
  const clear = (j) => e(j, 2, 'preflight-resolved', { reason: 'authentication' });
  w.track(a.id, 'skip', true);
  record(w, hold(b));
  w.archive([{ url: b.url, title: b.title, company: b.company, state: 'already-applied' }], true);
  assert.throws(() => record(w, hold(a), clear(a)), /Reconcile/);
  assert.throws(() => record(w, clear(b)), /Reconcile/);
  record(w, hold(c), clear(c));
  w.track(c.id, 'skip', true);
  assert.throws(() => record(w, hold(c), clear(c)), /Reconcile/);
  assert.equal(w.state().tracks[c.id].state, 'skip');
});
test('a host signal round trip is bound, append-only, durable across connections and protects a shared requisition', (t) => {
  const a = job(1, { requisition: 'A-42' }),
    b = job(2, { requisition: 'A-42' });
  const { w, home } = setup(t, { jobs: [a, b], policy: {} });
  const second = new Workspace(home);
  t.after(() => second.close());
  const before = w.state(),
    attempt = e(a, 1, 'attempt');
  assert.throws(() => w.observe(body(w, attempt)), /Confirm/);
  assert.throws(() => w.observe({ workspace: '0'.repeat(32), events: [attempt] }, true), /matching/);
  assert.equal(record(w, attempt).saved, 1);
  const rev = w.db.revision();
  assert.throws(() => guardPacket(second.db, before, a.id), /changed/);
  assert.equal(record(second, attempt).duplicates, 1);
  assert.equal(rev, w.db.revision());
  assert.throws(() => w.observe(body(w, attempt), true, before.revision), /changed/);
  assert.throws(() => record(second, e(a, 2, 'attempt')), /repeat/);
  assert.throws(() => w.track(a.id, 'active', true), /protected/);
  assert.throws(
    () =>
      w.record(
        [{ kind: 'confirmed', source: 'portal', company: a.company, date: '2024-02-01', id: a.id }],
        true
      ),
    /separate/
  );
  assert.equal(w.observed(a.id).item.phase, 'pending');
  assert.equal(second.observed(job(3).id).item, null);
  const pending = second.run().results;
  assert.equal(pending.find((r) => r.id === b.id).possibleDuplicate, a.id);
  assert.equal(w.queue().counts.eligible, 0);
  record(w, e(a, 2, 'verification-required'), e(a, 3, 'portal-receipt'), e(a, 4, 'email-receipt'));
  assert.equal(second.observed().received, 1);
  assert.equal(second.progress().confirmed, 0);
  assert.equal(second.observed(a.id).item.sequence, 4);
  assert.ok(!JSON.stringify(second.observed(a.id)).includes(attempt.document));
  assert.throws(() => record(second, e(a, 5, 'attempt')));
  assert.throws(() => record(w, e(a, 5, 'validation-blocked')));
  assert.throws(() => record(w, e(a, 5, 'portal-receipt')));
  w.ingest([job(1, { requisition: 'A-42', description: description + ' New version.' })], {
    replace: true,
  });
  const changed = w.run().results.find((r) => r.id === a.id);
  assert.equal(changed.status, 'verify-attempt');
  assert.equal(changed.host.changed, true);
  w.forget('jobs', a.id, true);
  assert.equal(w.observed().distinct, 0);
});
test('validation alone permits recording a reviewed new attempt; edited digests, stale input, reordered and unknown events fail atomically', (t) => {
  const j = job(),
    k = job(2),
    { w } = setup(t, { jobs: [j, k] });
  const start = e(j, 1, 'attempt'),
    bad = e(j, 2, 'validation-blocked'),
    correction = e(j, 3, 'attempt', { document: 'b'.repeat(64) });
  for (const x of [
    e(j, 3, 'portal-receipt'),
    e(j, 2, 'portal-receipt', { document: 'c'.repeat(64) }),
    e(j, 2, 'email-receipt', { version: 'c'.repeat(20) }),
    e(j, 2, 'related-email'),
    e(j, 2, 'follow-up'),
    e(j, 2, 'follow-up-done'),
    e(j, 2, 'portal-receipt', { token: 'do-not-store' }),
    e(j, 2, 'portal-receipt', { observedAt: '2100-01-01T02:00:00Z' }),
    e(j, 2, 'portal-receipt', { observedAt: '2023-12-31T23:59:00Z' }),
    e(job(3), 1, 'attempt'),
    e(j, 1, 'email-receipt'),
  ]) {
    assert.throws(() => record(w, start, x));
    assert.equal(w.observed().distinct, 0);
  }
  assert.equal(record(w, start, bad).summary.validationBlocked, 1);
  assert.throws(() => record(w, e(j, 3, 'portal-receipt')));
  record(w, correction, e(j, 4, 'portal-receipt', { document: correction.document }));
  assert.equal(w.observed().received, 1);
  w.track(k.id, 'skip', true);
  assert.throws(() => record(w, e(k, 1, 'attempt')), /Reconcile/);
  assert.throws(() => replayObservations([{ ...j, synthetic: true }], [start]));
  assert.throws(() => replayObservations([{ ...j, warnings: ['manual'] }], [start]));
  assert.throws(() => replayObservations([j], [{ ...start, kind: 'submitted' }]));
});
test('host import is local only with an explicit reviewed CLI file, no accidental access from an uninitialized workspace', (t) => {
  const j = job(),
    { w, home, dir } = setup(t, { jobs: [j] });
  const cli = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [join(root, 'bin/sprintflare.mjs'), '--home', home, ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
      })
    );
  const batch = body(w, e(j, 1, 'portal-receipt'));
  const file = write(join(dir, 'review.json'), batch);
  assert.throws(() => cli('observe', file));
  assert.equal(cli('observed').distinct, 0);
  assert.equal(cli('observe', file, '--confirm').saved, 1);
  assert.equal(cli('observed', j.id).item.phase, 'received');
  assert.equal(cli('observed').workspace, batch.workspace);
  const other = new Workspace(join(dir, 'empty'));
  t.after(() => other.close());
  assert.throws(() => other.observed(), /initialized/);
  assert.throws(() => record(other, e(j, 1, 'attempt')), /initialized/);
  other.demo();
  assert.throws(() => other.observed(), /initialized/);
});
test('personal submission and AI restrictions stop automatic preparation without inventing bans on interview tools', () => {
  const label = 'I personally reviewed this application. It is not an automated mass submission.';
  const field = { label, type: 'checkbox', required: true, options: [] };
  const jobs = [
    job(1, { fields: [field] }),
    job(2, {
      description:
        description +
        ' We are not currently accepting applications from third-party application services.',
    }),
    job(3, { description: description + ' Do not use AI to submit your application.' }),
    job(4, { description: description + ' Do not use AI during the technical interview.' }),
    job(5, { description: description + ' Our product reviews automated application logs.' }),
  ];
  const policy = criteria({});
  const r = campaign({ jobs, profile: sample(), policy });
  const held = r.results.filter((x) => x.evaluation.issueCodes.includes('personalSubmission'));
  assert.deepEqual(new Set(held.map((x) => x.id)), new Set(jobs.slice(0, 3).map((x) => x.id)));
  assert.ok(held.every((x) => x.status === 'review' && !x.journey));
  assert.equal(screening(r).groups.find((x) => x.code === 'personalSubmission').affected, 3);
  assert.ok(interpret(field, jobs[0], policy).manual);
  assert.ok(interpret({ ...field, required: false }, jobs[0], policy).skip);
});
