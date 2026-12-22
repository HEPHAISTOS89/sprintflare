import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Workspace } from '../src/campaign/workspace.mjs';
import { exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';
import { workLimits, guardPacket } from '../src/campaign/reservations.mjs';
import { hash, root } from '../src/common/safety.mjs';
import { setup, write } from './support.mjs';

const roles = (count) =>
  Array.from({ length: count }, (_, id) =>
    exampleJob(0, { id, questions: false, changes: { company: 'Studio ' + id } })
  );
function clients(t, n = 8) {
  const data = setup(t, { jobs: roles(n) });
  const b = new Workspace(data.home);
  t.after(() => b.close());
  return { ...data, a: data.w, b };
}
function assertOneEach(w, jobs) {
  for (const job of jobs) {
    const versions = w.versions(job.id);
    assert.equal(versions.length, 1);
    assert.equal(versions[0].version, 1);
    assert.ok(versions[0].intact);
  }
}
test('two concurrent ranked pages persist eight documents without unrelated revision collisions', async (t) => {
  const { a, b, jobs } = clients(t);
  const pages = await Promise.all([a.batchResumes(4), b.batchResumes(4, { offset: 4 })]);
  assert.equal(pages.flat().length, 8);
  assert.ok(pages.flat().every((x) => x.version === 1 && !x.error));
  assertOneEach(a, jobs);
  assert.ok(a.db.journal().verified);
});
test('one claim per job, four slots, no work stealing and recovery by another local client', async (t) => {
  const { a, b, jobs } = clients(t, 7);
  const workers = Array.from({ length: workLimits.parallel }, () => a.prepareNext(1));
  const busy = b.queue({ status: 'active' });
  assert.equal(busy.matched, 4);
  assert.doesNotMatch(JSON.stringify(busy), /owner|signature|leaseId|@/);
  assert.equal((await b.prepareNext(2)).stop, 'capacity');
  assert.throws(() => b.retryDraft(busy.items[0].id, true), /live/);
  await assert.rejects(b.resume(busy.items[0].id), /reserved|changed/);
  const completed = (await Promise.all(workers)).flatMap((r) => r.packets);
  assert.equal(completed.length, 4);
  assert.equal(new Set(completed.map((x) => x.id)).size, 4);
  assert.equal((await b.prepareNext(4)).packets.length, 3);
  assert.equal((await a.prepareNext(3)).attempts, 0);
  assert.deepEqual(b.queue().counts, {
    eligible: 7,
    current: 7,
    ready: 0,
    active: 0,
    blocked: 0,
    outside: 0,
  });
  assert.deepEqual(a.db.values('work'), []);
  assertOneEach(b, jobs);
});
test('a fresh process recovers a committed file after losing its response, never a second version', async (t) => {
  const { w, home, jobs } = clients(t, 1);
  const code =
    "import {Workspace} from './src/campaign/workspace.mjs';const w=new Workspace(process.argv[1]); const result=await w.prepareNext(1);process.exit(result.packets.length?86:1);";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, home], {
    cwd: root,
    timeout: 20000,
    encoding: 'utf8',
  });
  assert.equal(r.status, 86, r.stderr);
  assert.equal((await w.prepareNext()).attempts, 0);
  assertOneEach(w, jobs);
});
test('worker exit after claim leaves a recoverable lease, while the rest of the queue continues', async (t) => {
  const { w, home, jobs } = clients(t, 3);
  const code =
    "import {Workspace} from './src/campaign/workspace.mjs';const w=new Workspace(process.argv[1]);w.render=async()=>process.exit(w.db.values('work').length===1?86:1);await w.prepareNext(1);";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, home], {
    cwd: root,
    timeout: 20000,
    encoding: 'utf8',
  });
  assert.equal(r.status, 86, r.stderr);
  const busy = w.queue({ status: 'active' });
  assert.equal(busy.matched, 1);
  const id = busy.items[0].id;
  assert.equal((await w.prepareNext(10)).packets.length, 2);
  assert.equal(w.versions(id).length, 0);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(busy.items[0].until) + 1 });
  assert.equal(w.queue().counts.ready, 1);
  assert.equal((await w.prepareNext(1)).packets[0].id, id);
  assertOneEach(w, jobs);
});
test('an expired owner cannot commit after takeover; three abandoned leases become one human hold', async (t) => {
  const { a, b, jobs } = clients(t, 1);
  const first = a.prepareNext(1);
  const current = a.db.get('work', jobs[0].id);
  assert.ok(current.owner);
  t.mock.timers.enable({ apis: ['Date'], now: current.until + 1 });
  const second = b.prepareNext(1);
  const newer = a.db.get('work', jobs[0].id);
  assert.notEqual(newer.owner, current.owner);
  assert.throws(() => guardPacket(a.db, a.state(), jobs[0].id, current), /reserved/);
  t.mock.timers.tick(121000);
  const third = a.prepareNext(1);
  t.mock.timers.tick(121000);
  const pending = b.queue({ status: 'blocked' });
  assert.equal(pending.items[0].reason, 'interrupted');
  await Promise.all([first, second, third]);
  assert.equal(a.versions(jobs[0].id).length, 0);
  assert.equal((await a.prepareNext(1)).attempts, 0);
  assert.throws(() => b.retryDraft(jobs[0].id), /Confirm/);
  b.retryDraft(jobs[0].id, true);
  assert.equal((await b.prepareNext(1)).packets.length, 1);
});
test('a competing policy downgrade or revoked target stops an in-flight render before disk commit', async (t) => {
  const { a, b, home } = clients(t, 3);
  const p = a.prepareNext(3);
  b.policy({ ...demoPolicy(), level: 0 }, true);
  const first = await p;
  assert.equal(first.stop, 'refresh');
  assert.equal(first.packets.length, 0);
  assert.equal(first.issues.length, 0);
  assert.equal(existsSync(join(home, 'resumes')), false);
  assert.equal(b.queue().counts.eligible, 0);
  assert.equal((await b.prepareNext(1)).attempts, 0);
  b.policy(demoPolicy(), true);
  const next = a.prepareNext(3);
  const active = b.queue({ status: 'active' }).items[0].id;
  b.track(active, 'skip', true);
  assert.equal((await next).stop, 'refresh');
  assert.equal(a.versions(active).length, 0);
  assert.equal((await b.prepareNext(3)).packets.length, 2);
});
test('cancellation releases the in-flight row and never creates an approval or an error record', async (t) => {
  const { a, b } = clients(t, 3);
  const signal = new AbortController();
  const first = a.prepareNext(2, { signal: signal.signal });
  signal.abort();
  const out = await first;
  assert.equal(out.stop, 'cancelled');
  assert.equal(out.packets.length, 0);
  assert.deepEqual(b.db.values('work'), []);
  assert.equal(b.queue().counts.ready, 3);
  assert.equal((await b.prepareNext(2, { signal: signal.signal })).attempts, 0);
  assert.equal((await b.prepareNext(3)).packets.length, 3);
  assert.equal(b.progress().confirmed, 0);
});
test('one real disk obstruction is redacted, durable and isolated until an explicit retry', async (t) => {
  const { w, home, jobs } = clients(t, 3);
  const id = w.queue().items[0].id;
  const path = write(join(home, 'resumes', id), 'do not replace this file');
  const out = await w.prepareNext(3);
  assert.equal(out.issues[0].reason, 'storage');
  assert.equal(out.packets.length, 2);
  assert.equal(out.attempts, 3);
  assert.equal(readFileSync(path, 'utf8'), 'do not replace this file');
  const second = new Workspace(home);
  t.after(() => second.close());
  assert.equal(second.queue().counts.blocked, 1);
  assert.equal((await second.prepareNext(3)).attempts, 0);
  const saved = second.db.get('work', id);
  assert.deepEqual(Object.keys(saved).sort(), ['reason', 'signature', 'state']);
  assert.doesNotMatch(
    JSON.stringify([out, saved, second.queue()]),
    /Maya|@|\/Users|\/Volumes|\.sqlite|EEXIST|do not replace/
  );
  unlinkSync(path);
  second.retryDraft(id, true);
  assert.equal((await w.prepareNext(3)).packets.length, 1);
  assertOneEach(w, jobs);
});
test('the workset follows new ranks, damaged packets and candidate history instead of a stale offset', async (t) => {
  const { w, b, home } = clients(t, 4);
  const [old] = (await w.prepareNext(1)).packets;
  const path = join(home, old.localFile),
    digest = hash(readFileSync(path));
  b.track(old.id, 'already-applied', true);
  b.ingest([exampleJob(0, { id: 50, questions: false, changes: { company: 'New first choice' } })]);
  b.policy({ ...demoPolicy(), prefer: { companies: ['New first choice'] }, maxDrafts: 2 }, true);
  const next = await w.prepareNext(10);
  assert.equal(next.packets.length, 2);
  const id = next.packets[0].id;
  assert.equal(w.db.get('jobs', id).company, 'New first choice');
  assert.equal(w.queue().counts.outside, 3);
  writeFileSync(join(home, next.packets[0].localFile), 'edited copy');
  assert.equal(b.queue().counts.ready, 1);
  const repair = await b.prepareNext(3);
  assert.equal(repair.packets.length, 1);
  assert.equal(repair.packets[0].id, id);
  assert.equal(repair.packets[0].version, 2);
  assert.equal(hash(readFileSync(path)), digest);
  assert.equal(w.versions(old.id).length, 1);

  await assert.rejects(w.prepareNext(301));
  await assert.rejects(w.prepareNext(-1));
  assert.throws(() => w.queue({ limit: 0 }));
});
test('a matching simulated sign-in changes the saved review gate even with identical answers and evidence', async (t) => {
  const job = exampleJob(0, { id: 51, questions: false, changes: { login: 'existing' } });
  const { w } = setup(t, { jobs: [job] });
  const first = (await w.prepareNext(1)).packets[0];
  assert.equal(first.verdict, 'review');
  const { realm } = await import('../src/simulation/environment.mjs');
  w.capabilities(
    {
      browsers: ['chrome'],
      connectors: ['browser'],
      accounts: [
        {
          ...realm(job),
          browser: 'chrome',
          identity: 'applicant',
          session: 'active',
          expires: '2099-01-01T00:00:00Z',
        },
      ],
    },
    true
  );
  const entry = w.run().results[0];
  assert.equal(entry.status, 'rehearsed');
  assert.equal(entry.packet.state, 'stale');
  assert.deepEqual(entry.packet.changes, ['handoff']);
  const refreshed = (await w.prepareNext(1)).packets[0];
  assert.equal(refreshed.verdict, 'ready-for-review');
  assert.equal(refreshed.version, 2);
});
test('a frozen selection never fills its missing slots from another page after a lost reply, a skip or an edit', async (t) => {
  const { w, b } = clients(t, 8);
  const page = w.queue({ status: 'ready', limit: 3, offset: 2 });
  const selection = page.selection;
  assert.equal(selection.ids.length, 3);
  const [p, q] = await Promise.all([
    w.prepareNext(undefined, { selection }),
    b.prepareNext(undefined, { selection }),
  ]);
  assert.deepEqual([...p.packets, ...q.packets].map((v) => v.id).sort(), [...selection.ids].sort());
  assert.equal(w.queue().counts.current, 3);
  const replay = await b.prepareNext(undefined, { selection });
  assert.equal(replay.attempts, 0);
  assert.deepEqual(replay.selection, { requested: 3, notAttempted: 3 });
  const empty = await b.prepareNext(undefined, { selection: { ...selection, ids: [] } });
  assert.equal(empty.attempts, 0);
  await assert.rejects(w.prepareNext(2, { selection }), /different limit/);
  await assert.rejects(
    w.prepareNext(undefined, { selection: { ...selection, ids: [selection.ids[0], selection.ids[0]] } }),
    /distinct/
  );
  const later = b.queue({ limit: 2 }).selection;
  w.track(later.ids[0], 'skip', true);
  await assert.rejects(b.prepareNext(undefined, { selection: later }), /Refresh/);
  assert.equal(w.queue().counts.current, 3);
  const other = clients(t, 8);
  await assert.rejects(other.b.prepareNext(undefined, { selection }), /Refresh/);
  assert.equal(other.b.queue().counts.current, 0);
});
