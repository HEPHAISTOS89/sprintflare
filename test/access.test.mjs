import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { renameSync, symlinkSync } from 'node:fs';
import { setup, write } from './support.mjs';
import { Workspace } from '../src/campaign/workspace.mjs';
import { demoPolicy, exampleJob, sample } from '../src/simulation/fixtures.mjs';
import { resolveFields } from '../src/campaign/questions.mjs';

const repo = (parent, name = 'Service') => {
  const root = join(parent, name);
  write(join(root, 'package.json'), { name: 'exercise' });
  write(
    join(root, 'example.sql'),
    'BEGIN TRANSACTION; CREATE INDEX IF NOT EXISTS weekly ON events (day); ROLLBACK;'
  );
  write(join(root, 'router.ts'), "app.post('/road',()=>{});");
  write(join(root, 'architecture.md'), 'Our deployment is not proof of authorship.');
  return root;
};
test('strict only accepts explicit documents; discovery needs a bounded parent; continuous refresh is command-scoped across restarts', (t) => {
  const { home, w, dir } = setup(t);
  const base = join(dir, 'Engineering');
  const service = repo(base);
  repo(base, 'Restricted');
  repo(base, '.hidden');
  if (process.platform !== 'win32') symlinkSync(repo(join(dir, 'elsewhere')), join(base, 'alias'));
  assert.equal(w.access().mode, 'discovery');
  assert.equal(w.projects().length, 0);
  assert.throws(() => w.grant('parent', base), /Confirm/);
  w.access('strict', true);
  assert.throws(() => w.grant('parent', base, { confirm: true }), /Strict/);
  assert.throws(() => w.project('one', service, { confirm: true }), /Strict/);
  assert.throws(() => w.refresh(), /Strict/);
  w.access('discovery', true);
  assert.throws(() => w.grant('other', dir, { confirm: true }), /separate/);
  w.grant('parent', base, { confirm: true, excluded: ['Restricted'] });
  assert.equal(w.projects().length, 1);
  const id = w.projects()[0].id;
  repo(base, 'Analysis');
  assert.equal(w.run().stats.distinct, 1);
  assert.equal(w.projects().length, 1);
  w.refresh();
  assert.equal(w.projects().length, 2);
  w.forget('projects', id, true);
  assert.equal(w.projects().length, 1);
  w.access('continuous', true);
  const b = new Workspace(home);
  t.after(() => b.close());
  repo(base, 'Research');
  b.run({ persist: false });
  assert.equal(b.projects().length, 1);
  b.run({ autoRefresh: false });
  assert.equal(b.projects().length, 1);
  b.run();
  assert.equal(w.projects().length, 2);
  assert.ok(!w.projects().some((x) => x.id === id));
  w.access('strict', true);
  assert.ok(w.projects().every((p) => p.unavailable));
  assert.deepEqual(w.state().snapshots, {});
  w.revoke('parent', true);
  w.access('continuous', true);
  w.run();
  assert.equal(w.projects().length, 0);
  assert.equal(w.access().grants.length, 0);
});
test('replacing a granted parent at the same path does not silently extend access', (t) => {
  const { w, dir } = setup(t);
  const base = join(dir, 'Apps');
  repo(base);
  w.grant('apps', base, { confirm: true });
  renameSync(base, base + '-old');
  repo(base, 'Different');
  const reports = w.refresh();
  assert.ok(reports.some((r) => r.grant === 'apps' && !r.available));
  assert.equal(w.projects().length, 1);
  assert.ok(w.projects()[0].unavailable);
  assert.deepEqual(w.state().snapshots, {});
});
test('project card distinguishes mechanisms, candidate contribution, confidentiality, inference and measured samples', (t) => {
  const { w, dir, jobs } = setup(t);
  const { snapshot } = w.project('service', repo(dir), { confirm: true });
  const profile = sample();
  const unit = profile.entries.find((e) => e.kind === 'project');
  unit.facts.push({
    id: 'backend_service',
    project: 'service',
    snapshot,
    text: 'Designed the REST API endpoint for the service.',
    skills: ['REST APIs'],
    source: 'Reviewed implementation',
    topic: 'decision',
  });
  unit.facts.push({
    id: 'private_data',
    project: 'service',
    snapshot,
    text: 'Internal unpublished information.',
    source: 'Internal report',
    allowed: 'internal',
  });
  w.setup(profile, demoPolicy(), true);
  const measure = {
    id: 'timing',
    project: 'service',
    snapshot,
    environment: 'synthetic',
    unit: 'ms',
    date: '2022-01-02',
    name: 'Local query latency',
    source: 'Private exercise',
    samples: [10, 14, 6, 100],
  };
  const m = w.measure(measure, true);
  assert.equal(m.median, 12);
  assert.equal(m.p95, 100);
  assert.equal(m.publication, 'internal');
  assert.equal(m.samples, undefined);
  assert.throws(() => w.measure({ ...measure, samples: [500] }, true), /another measurement/);
  assert.throws(() => w.measure({ ...measure, unit: '%', samples: [110] }, true), /percentage/);
  const card = w.card('service', jobs[0].id);
  assert.equal(card.confirmed[0].id, 'backend_service');
  assert.equal(card.confidential.withheld, 1);
  assert.equal(card.verified.measurements, 1);
  assert.ok(card.unknown.includes('problem'));
  assert.ok(card.observed.patterns.some((s) => s.topic === 'Query indexes'));
  assert.ok(card.observed.documents.includes('architecture'));
  assert.match(card.interview.question, /storage/);
  assert.doesNotMatch(
    JSON.stringify(card),
    /unpublished|timing|example\.sql|CREATE INDEX|Private exercise|\/Users\//
  );
  assert.equal(w.card('service', jobs[0].id, true).verified.measurements[0].environment, 'synthetic');
  write(join(dir, 'Service', 'example.sql'), 'SELECT a FROM b;');
  w.refresh();
  const later = w.card('service', jobs[0].id);
  assert.equal(later.confirmed.length, 0);
  assert.equal(later.verified.measurements, 0);
  assert.throws(() => w.measure(measure, true), /current project/);
  w.forget('projects', 'service', true);
  assert.equal(w.db.values('metrics').length, 0);
});
test('role privacy and stale project bindings cover form groups too, not just PDF bullets', () => {
  const p = sample(),
    project = p.entries.find((e) => e.kind === 'project');
  const job = exampleJob(0, {
    changes: {
      fields: [
        { label: 'Project name', type: 'text', required: true, group: { kind: 'project', index: 0 } },
      ],
    },
  });
  const hidden = project.facts.map((f) => f.id);
  p.byRole.backend = { hide: hidden };
  assert.equal(resolveFields(job, p, demoPolicy())[0].state, 'manual');
  delete p.byRole.backend;
  for (const f of project.facts) {
    f.project = 'service';
    f.snapshot = '1'.repeat(64);
  }
  assert.equal(resolveFields(job, p, demoPolicy())[0].state, 'manual');
  assert.equal(
    resolveFields(job, p, demoPolicy(), { snapshots: { service: '1'.repeat(64) } })[0].value,
    project.title
  );
});
test('non-code evidence is explicit even in strict mode; a document mention is not a claim, and a replacement invalidates it', async (t) => {
  const person = sample('finance');
  const job = exampleJob(7, {
    changes: {
      description: 'Prepare budgeting reports. Required: Excel, Forecasting and GAAP. Preferred: SQL.',
    },
  });
  const { w, dir } = setup(t, { profile: person, jobs: [job] });
  w.access('strict', true);
  const path = write(
    join(dir, 'Review example.txt'),
    'Confidential file text. GAAP and forecasting are discussed in this quarterly report.'
  );
  await assert.rejects(w.document('memo', path), /Confirm/);
  const before = w.run().results[0];
  const s = await w.document('memo', path, { confirm: true });
  const after = w.run().results[0];
  assert.equal(after.score, before.score);
  assert.ok(after.evaluation.hints.some((h) => h.document === 'memo' && h.skill === 'GAAP'));
  assert.equal(w.context().professional.approvedDocumentSnapshots, 1);
  assert.doesNotMatch(JSON.stringify(w.memory()), /Confidential file text|Review example\.txt/);
  const proposed = w.propose({
    kind: 'fact',
    entry: 'lark',
    source: 'other',
    fact: {
      id: 'approvedMemo',
      document: 'memo',
      snapshot: s.snapshot,
      text: 'Checked quarterly GAAP adjustments against the accounting records before the planning review.',
      source: 'Reviewed report',
      skills: ['GAAP'],
    },
  });
  w.review(proposed.id, 'accept', true);
  assert.ok(
    w
      .run()
      .results[0].evaluation.requirements.find((x) => x.skill === 'GAAP')
      .evidence.includes('approvedMemo')
  );
  const folder = await w.resume(job.id);
  assert.ok(folder.report.shown.some((f) => f.id === 'approvedMemo'));
  write(path, 'The revised report contains no supporting details for the earlier statement.');
  assert.equal((await w.document('memo', path, { confirm: true })).changed, true);
  assert.equal(w.run().results[0].packet.state, 'stale');
  assert.ok(!w.writing(job.id).approvedExcerpts.some((e) => e.id === 'approvedMemo'));
  w.forget('documents', 'memo', true);
  assert.equal(w.memory().documents.length, 0);
  assert.equal(w.state().snapshots['document:memo'], undefined);
});
test('a manually indexed path does not follow replacement directories or reveal cached details when access narrows', (t) => {
  const { w, dir } = setup(t);
  const root = repo(dir);
  w.project('demo', root, { confirm: true });
  assert.equal(w.card('demo').available, true);
  renameSync(root, root + '-moved');
  repo(dir);
  assert.equal(w.refresh()[0].available, false);
  assert.equal(w.projects(true)[0].signals.length, 0);
  assert.throws(() => w.card('demo'), /unavailable/);
  w.project('demo', root, { confirm: true });
  assert.ok(w.card('demo').available);
  w.access('strict', true);
  assert.equal(w.memory().projects.length, 0);
  assert.throws(() => w.card('demo'), /unavailable/);
});
