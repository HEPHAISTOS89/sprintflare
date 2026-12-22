import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { Workspace } from '../src/campaign/workspace.mjs';
import { sample, exampleJob, demoPolicy, basicFields } from '../src/simulation/fixtures.mjs';
import { hash, now, root, loadJson } from '../src/common/safety.mjs';
import { replayBoard } from '../src/discovery/boards.mjs';
import { importListings } from '../src/discovery/jobs.mjs';
import { setup, write } from './support.mjs';

const today = now().slice(0, 10);
const offset = (days) => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
const read = (path, name) => JSON.parse(readFileSync(join(dirname(path), name), 'utf8'));
const clear = (id = 0, changes = {}) => exampleJob(0, { id, questions: false, changes });

test('30-job control: 17 date prompts become two decisions; a correction changes only the 12 dependents and never edits earlier files', async (t) => {
  const profile = sample();
  delete profile.educationDate;
  const jobs = Array.from({ length: 30 }, (_, i) => {
    const fields = basicFields();
    if (i < 12)
      fields.push({
        type: 'date',
        label: i % 2 ? 'Expected graduation date' : 'What is your anticipated date of graduation?',
        required: true,
      });
    else if (i < 17)
      fields.push({
        type: 'date',
        label: i % 2 ? 'Earliest start date' : 'When can you start?',
        required: true,
      });
    return clear(i, { title: 'Backend Engineer · Summer 2027', company: 'Sample ' + i, fields });
  });
  const { home, w } = setup(t, { profile, policy: { ...demoPolicy(), period: 'Summer 2027' }, jobs });
  const first = w.run();
  assert.equal(first.stats.questionOccurrences, 17);
  assert.equal(first.stats.uniqueQuestions, 2);
  assert.equal(first.stats.byStatus.rehearsed, 13);
  const [grad, start] = first.questions;
  assert.deepEqual([grad.kind, start.kind], ['graduation', 'start']);
  assert.deepEqual(
    grad.jobIds.slice().sort(),
    jobs
      .slice(0, 12)
      .map((j) => j.id)
      .sort()
  );
  assert.equal(start.jobIds.length, 5);
  w.answer(
    [
      { key: grad.key, value: '2027-05-18' },
      { key: start.key, value: offset(95) },
    ],
    true
  );
  assert.equal(w.run().stats.byStatus.rehearsed, 30);
  const initial = await w.batchResumes(30);
  assert.equal(initial.length, 30);
  for (const v of initial) assert.ok(v.pages === 1 && v.version === 1 && !v.reused, v.error);
  assert.equal(w.run().stats.packets.current, 30);
  const changed = initial.find((f) => f.id === jobs[0].id);
  const prior = read(changed.path, 'Answers.json');
  assert.equal(prior.answers.at(-1).value, '2027-05-18');
  const bytes = hash(readFileSync(changed.path));
  const restart = new Workspace(home);
  t.after(() => restart.close());
  const changes = [{ key: grad.key, value: '2027-05-20' }];
  const snapshot = restart.db.revision();
  const predicted = restart.impact(changes);
  assert.equal(predicted.affected, 12);
  assert.equal(predicted.stale, 12);
  assert.equal(predicted.retained, 0);
  assert.deepEqual(predicted.items.map((i) => i.id).sort(), grad.jobIds.slice().sort());
  assert.doesNotMatch(JSON.stringify(predicted), /2027-05-18|2027-05-20|graduation|@example/);
  assert.equal(restart.db.revision(), snapshot);
  assert.equal(w.queue().counts.current, 30);
  restart.answer(changes, true, predicted.revision, predicted.day);
  const back = w.impact([{ key: grad.key, value: '2027-05-18' }]);
  assert.equal(back.restored, 12);
  const run = w.run();
  assert.deepEqual(run.stats.packets, { current: 18, stale: 12, retained: 0, missing: 0 });
  assert.ok(
    run.results
      .filter((r) => r.packet.state === 'stale')
      .every((r) => r.packet.changes.join(',') === 'answers')
  );
  const second = await restart.batchResumes(30);
  assert.equal(second.filter((r) => r.reused).length, 18);
  assert.equal(second.filter((r) => r.version === 2).length, 12);
  assert.equal(
    read(second.find((f) => f.id === jobs[0].id).path, 'Answers.json').answers.at(-1).value,
    '2027-05-20'
  );
  assert.equal(read(changed.path, 'Answers.json').answers.at(-1).value, '2027-05-18');
  assert.equal(hash(readFileSync(changed.path)), bytes);
  assert.equal(w.difference(jobs[26].id), null);
  const diff = w.difference(changed.id);
  assert.ok(diff.verified && !diff.listingChanged && !diff.styleChanged);
  assert.deepEqual(diff.answers, { changed: 1, added: 0, removed: 0 });
  assert.deepEqual(diff.facts, { added: [], removed: [], revised: [] });
  assert.doesNotMatch(JSON.stringify(diff), /2027-05-18|2027-05-20|graduation|@example/);
  assert.ok(w.versions(changed.id).every((v) => v.intact));
  const frozen = jobs[0];
  w.record(
    [
      { id: frozen.id, company: frozen.company, date: today, kind: 'attempted' },
      { id: frozen.id, company: frozen.company, date: today, kind: 'confirmed', source: 'portal' },
    ],
    true
  );
  const later = w.impact([{ key: grad.key, value: '2027-05-25' }]);
  assert.deepEqual([later.affected, later.stale, later.retained], [12, 11, 1]);
  assert.equal(later.items.find((i) => i.folder === 'retained').id, frozen.id);
  w.answer([{ key: grad.key, value: '2027-05-25' }], true);
  const final = w.run();
  assert.deepEqual(final.stats.packets, { current: 18, stale: 11, retained: 1, missing: 0 });
  assert.equal(final.stats.retainedWithChanges, 1);
  assert.equal(final.stats.submitted, 0);
  await assert.rejects(w.resume(frozen.id), /set aside/);
  assert.equal(w.versions(frozen.id).length, 2);
  assert.throws(() => w.track(frozen.id, 'active', true), /Reconcile/);
  assert.equal(w.progress().confirmed, 1);
});

test('precise education decision re-evaluates a second role with a graduation window and blocks a changed cutoff', (t) => {
  const profile = sample();
  delete profile.educationDate;
  const first = clear(3, { fields: [{ label: 'Graduation date', required: true, type: 'date' }] });
  const other = clear(4, {
    description: 'Required: Python. Graduation date between January 2027 and August 2027.',
  });
  const { w } = setup(t, { profile, jobs: [first, other] });
  const run = w.run(),
    q = run.questions[0];
  assert.equal(run.stats.byStatus.review, 1);
  w.answer([{ key: q.key, value: '2027-05-18' }], true);
  assert.equal(w.run().stats.byStatus.rehearsed, 2);
  w.answer([{ key: q.key, value: '2028-05-18' }], true);
  assert.equal(w.run().stats.byStatus.excluded, 1);
});

test('a requested letter and editable source reuse actual PDF facts, not job prose; changes, disk edits and stale writes are detected', async (t) => {
  const a = clear(11, { letter: 'required' }),
    b = clear(12, { letter: 'optional' }),
    c = clear(13, { description: 'Required: Python. Please include a cover letter.' });
  const { w, jobs } = setup(t, { jobs: [a, b, c] });
  for (const job of jobs) {
    const { path } = await w.resume(job.id);
    const meta = read(path, 'review.json'),
      letter = join(dirname(path), 'Cover-letter.md');
    assert.equal(meta.listing, job.id);
    assert.equal(meta.link, job.url);
    assert.equal(meta.version, job.version);
    assert.equal(meta.sha256, hash(readFileSync(path)));
    const md = readFileSync(join(dirname(path), 'Resume.md'), 'utf8');
    assert.match(md, /## Experience/);
    assert.match(md, /## Education/);
    assert.equal(existsSync(letter), job !== b);
    if (job !== b) {
      assert.ok(
        meta.letterEvidence.length > 0 &&
          meta.letterEvidence.every((id) => meta.shown.some((f) => f.id === id))
      );
      const content = readFileSync(letter, 'utf8');
      assert.ok(content.includes(job.company) && content.includes(job.title));
      assert.doesNotMatch(content, /Please include|my passion|I have always/);
    }
  }
  const old = await w.resume(a.id);
  assert.equal(old.reused, true);
  writeFileSync(join(dirname(old.path), 'Resume.md'), 'A reviewed change');
  assert.equal(w.run().results.find((r) => r.id === a.id).packet.state, 'stale');
  const revised = await w.resume(a.id);
  assert.equal(revised.version, 2);
  assert.deepEqual(revised.changes, ['local-files']);
  assert.equal(w.difference(a.id).verified, false);
  assert.equal(readFileSync(join(dirname(old.path), 'Resume.md'), 'utf8'), 'A reviewed change');
  const previous = w.state(),
    item = w.run({ persist: false }).results.find((r) => r.id === c.id);
  w.ingest([clear(13, { title: 'New listing title' })], { replace: true });
  await assert.rejects(w.render(previous, item, true), /changed/);
  assert.equal(w.run().results.find((r) => r.id === c.id).packet.state, 'stale');
  assert.equal(w.origins(c.id).length, 2);
});

test('human reports count distinct jobs, use complete time, separate tests, and require a mature equal window', async (t) => {
  const jobs = Array.from({ length: 11 }, (_, i) => clear(i)),
    { w } = setup(t, { jobs });
  const [first, second, third] = w.run().results;
  const p = w.progress();
  assert.equal(p.acceptedPerRecordedHour, null);
  assert.equal(p.days30.interviewsPer100, null);
  assert.equal(p.selection.precisionAtTen, null);
  const file = await w.resume(first.id);
  assert.equal(file.verdict, 'ready-for-review');
  const records = w
    .run()
    .results.slice(0, 10)
    .map((r, i) => ({ id: r.id, date: today, kind: 'selection', wanted: i < 8 }));
  records.push({ kind: 'accepted', date: today, id: first.id, version: file.version });
  records.push(
    { kind: 'effort', phase: 'setup', date: today, minutes: 10, session: 'setup' },
    { kind: 'effort', phase: 'correction', date: today, minutes: 20, session: 'second' }
  );
  assert.throws(() => w.record(records), /Confirm/);
  w.record(records, true);
  assert.equal(w.record(records, true).duplicates, records.length);
  assert.equal(w.progress().selection.precisionAtTen, 0.8);
  assert.equal(w.progress().acceptedPerRecordedHour, 2);
  const receipt = (item, days) => ({
    id: item.id,
    company: item.company,
    date: offset(days),
    kind: 'confirmed',
    source: 'email',
  });
  const next = (item, kind, days) => ({ id: item.id, kind, date: offset(days) });
  assert.throws(() => w.record([next(second, 'interview', -1)], true), /confirmation/);
  assert.throws(
    () => w.record([receipt(second, -45), { ...receipt(third, -50), company: 'Inconsistent' }], true),
    /match/
  );
  assert.equal(w.progress().confirmed, 0);
  w.record(
    [
      receipt(second, -45),
      next(second, 'assessment', -44),
      next(second, 'interview', -30),
      next(second, 'interview', -29),
      receipt(third, -1),
    ],
    true
  );
  const r = w.progress();
  assert.equal(r.confirmed, 2);
  assert.equal(r.responses, 1);
  assert.equal(r.assessments, 1);
  assert.equal(r.interviews, 1);
  assert.deepEqual(r.days30, { mature: 1, firstInterviews: 1, interviewsPer100: 100 });
  assert.equal(r.sentByEngine, 0);
  assert.throws(() => w.record([{ ...receipt(third, -1), source: 'portal' }], true), /already/);
  assert.throws(() => w.record([{ ...receipt(first, 0), rawEmail: 'private' }], true));
  assert.throws(() => w.record([receipt(first, 2)], true), /future/);
  assert.throws(() => w.record([{ ...records.at(-1), minutes: 55 }], true), /distinct session/);
});

test('a candidate-reported attempt freezes preparation without calling it a confirmation; unresolved attempts cannot be retried', async (t) => {
  const job = clear(),
    { w } = setup(t, { jobs: [job] });
  const attempt = { kind: 'attempted', id: job.id, company: job.company, date: today };
  w.record([attempt], true);
  assert.equal(w.progress().unverifiedAttempts, 1);
  assert.equal(w.progress().confirmed, 0);
  assert.equal(w.run().results[0].status, 'verify-attempt');
  await assert.rejects(w.resume(job.id));
  assert.throws(() => w.track(job.id, 'active', true));
  w.record([{ ...attempt, kind: 'not-sent' }], true);
  assert.equal(w.run().results[0].status, 'rehearsed');
  assert.equal(w.progress().unverifiedAttempts, 0);
});

test('one public URL may have more than one origin; TXT links are inert, not evidence of an opening', async (t) => {
  const { w, dir } = setup(t, { jobs: [] });
  const [board, document] = loadJson(join(root, 'fixtures/boards/public-shapes.json'))[0];
  const { jobs } = await replayBoard(board, document);
  const j = jobs[0];
  w.ingest(jobs);
  w.ingest([{ ...j, provider: 'mirror' }]);
  assert.equal(w.origins(j.id).length, 2);
  assert.equal(w.run().stats.distinct, 1);
  const links = importListings(
    write(join(dir, 'links.txt'), 'https://example.org/listing/12\nhttps://example.org/listing/13')
  );
  assert.equal(links.length, 2);
  assert.ok(links.every((j) => j.status === 'unknown'));
  assert.throws(() => importListings(write(join(dir, 'bad.txt'), 'file:///not-allowed')));
  w.ingest(links);
  const selected = w.run().results.filter((r) => links.some((l) => l.id === r.id));
  assert.equal(selected.length, 2);
  assert.ok(
    selected.every((r) => r.status === 'review' && r.evaluation.review.includes('Opening not confirmed'))
  );
  w.forget('jobs', j.id, true);
  assert.equal(w.db.values('origins').filter((o) => o.id === j.id).length, 0);
});
test('a disconnected campaign runs approval, resume, browser upload, interruptions, replay and receipts across all fixture layouts', async () => {
  const { fullExercise } = await import('../scripts/rehearsal.mjs');
  const result = await fullExercise(11, 4, { batchSize: 4 });
  assert.deepEqual(result.batches, [4, 4, 3]);
  assert.equal(result.heldOnReplay, 11);
  await assert.rejects(fullExercise(11, 4, { batchSize: 301 }), /4 to 300/);
  await assert.rejects(fullExercise(1001, 4), /4 to 1000/);
  assert.equal(result.forms.waves, 3);
  assert.equal(result.forms.verified, 11);
  assert(result.forms.peakContexts > 1 && result.forms.peakContexts <= 4);
  await assert.rejects(fullExercise(11, 5), /1 to 4/);
  assert.equal(result.submitted, 0);
  assert.equal(result.layouts, 11);
  assert.equal(result.fictionalReceipts, 11);
  assert.equal(result.counts.attachments, 11);
  assert.equal(result.unresolved, 0);
  assert.equal(result.externalWrites, 0);
});
