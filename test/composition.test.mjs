import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { layouts } from '../src/resume/composition.mjs';
import { previewImage, variation } from '../src/resume/gallery.mjs';
import { planResume, renderResume, verifyDocument } from '../src/resume/pdf.mjs';
import { auditGeometry } from '../src/resume/layout.mjs';
import { candidate } from '../src/profile/schema.mjs';
import { sample, exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';
import { comparisonCase, sampleDate } from '../scripts/compare.mjs';
import { evaluate } from '../src/campaign/evaluate.mjs';
import { intake } from '../src/profile/intake.mjs';
import { hash } from '../src/common/safety.mjs';
import { temp, setup, write } from './support.mjs';

const run = () => comparisonCase('student');
const at = { at: sampleDate };
const set = (profile, preferences) =>
  candidate({ ...profile, preferences: { ...profile.preferences, ...preferences } });

async function silhouette(pdf) {
  const img = await loadImage(await previewImage(pdf));
  const canvas = createCanvas(306, 396),
    ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 306, 396);
  // Exclude all headers and ignore color: compare only actual body ink.
  const rgba = ctx.getImageData(0, 80, 306, 295).data;
  const mask = [];
  for (let i = 0; i < rgba.length; i += 4) {
    assert(Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) <= 4);
    mask.push(Number(rgba[i] < 178 && rgba[i + 3] >= 200));
  }
  return mask;
}
test('six monochrome bodies keep the exact same source, facts and destinations; their measured ink differs below the header', async (t) => {
  const { person, job } = run();
  const { w, home } = setup(t, { profile: person, jobs: [job] });
  const rev = w.db.revision();
  const gallery = await w.designs(job.id, { monochrome: true });
  assert.equal(gallery.pages.length, 6);
  assert.equal(gallery.matchingEvidence, true);
  assert.deepEqual(gallery.unavailable, []);
  assert.equal(w.db.revision(), rev);
  assert.deepEqual(w.versions(job.id), []);
  assert.equal(w.proposals().length, 0);
  assert.ok(existsSync(join(home, gallery.folder, 'index.json')));
  assert.doesNotMatch(JSON.stringify(gallery), /Nora|example.org|Stonebridge|\\Users\\|\/Users\//);
  const comparison = join(home, gallery.book.localFile);
  assert.equal(hash(readFileSync(comparison)), gallery.book.sha256);
  assert.equal(gallery.book.pages, gallery.pages.length);
  if (process.platform !== 'win32') assert.equal(statSync(comparison).mode & 0o777, 0o600);
  const book = await intake(comparison, { includeText: true });
  assert.equal(book.pages, 6);
  assert.equal(book.links.count, 12);
  assert.deepEqual(
    book.linkHints.map((l) => l.page),
    [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]
  );
  await assert.rejects(verifyDocument(readFileSync(comparison), ''), /exactly one page/);
  const silhouettes = [];
  for (const d of gallery.pages) {
    const file = join(home, d.localFile),
      pdf = readFileSync(file);
    assert.equal(hash(pdf), d.sha256);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(d.links, 2);
    assert.equal(d.cuts, 0);
    assert.equal(d.statements, 8);
    assert.ok(d.body >= 10);
    const read = await intake(file, { includeText: true });
    assert.equal(read.links.count, 2);
    assert.equal(read.background.recognition, 1);
    assert.deepEqual(
      read.linkHints.map((h) => h.label),
      ['Portfolio', 'Missed connections']
    );
    assert.equal(read.headings.length, 7);
    const mask = await silhouette(pdf);
    for (const old of silhouettes) {
      let overlap = 0,
        union = 0;
      for (let i = 0; i < old.length; i++) {
        union += old[i] | mask[i];
        overlap += old[i] & mask[i];
      }
      assert.ok(union > 2500 && overlap / union < 0.68, 'Only the color or header changed');
    }
    silhouettes.push(mask);
  }
});
test('automatic layout depends on the record and occupation, not a name, address, role ID, or a random seed', async () => {
  const actual = [];
  for (const name of ['student', 'experienced', 'transition']) {
    const { person, evaluation } = comparisonCase(name);
    const { report } = await renderResume(person, evaluation, at);
    const cloned = { ...person, name: 'Different Name', email: 'different@example.org' };
    const { report: other } = await renderResume(cloned, evaluation, at);
    assert.equal(report.style.layout, other.style.layout);
    assert.equal(report.composition.separateSections, true);
    assert.equal(report.composition.nonOverlapping, true);
    assert.equal(report.structure.visual.layout, report.style.layout);
    actual.push(report.style.layout);
  }
  assert.deepEqual(actual, ['margin', 'timeline', 'chapter']);
});
test('entry structure and rhythm are independent of palette, title typography and bullet preferences', async () => {
  const { person, evaluation } = run();
  const render = (changes) => renderResume(set(person, { layout: 'axis', ...changes }), evaluation, at);
  const stacked = await render({ entryStyle: 'stacked' });
  const inline = await render({ entryStyle: 'inline' });
  const byline = await render({ entryStyle: 'byline', spacing: 'compact' });
  const loose = await render({ entryStyle: 'byline', spacing: 'relaxed' });
  assert.ok(stacked.report.composition.entries.every((r) => r.affiliation === 'stacked'));
  assert.ok(inline.report.composition.entries.every((r) => r.affiliation === 'inline'));
  assert.ok(byline.report.composition.entries.every((r) => r.dates === 'byline'));
  assert.notDeepEqual(byline.report.composition.sections, loose.report.composition.sections);
  for (const result of [inline, byline, loose]) {
    assert.equal(result.report.style.accent, stacked.report.style.accent);
    assert.deepEqual(result.report.shown, stacked.report.shown);
    assert.deepEqual(result.report.structure.order, stacked.report.structure.order);
  }
});
test('a local PDF can suggest a layout, list style and paper size; it never transfers its identity or claims', async (t) => {
  const { w, dir, jobs } = setup(t);
  const { person, evaluation } = run();
  for (const layout of ['timeline', 'folio', 'margin', 'chapter']) {
    const { pdf } = await renderResume(set(person, { layout, list: 'dash', paper: 'a4' }), evaluation, at);
    const reference = write(join(dir, layout + '.pdf'), pdf);
    const hints = (await intake(reference)).designHint;
    assert.deepEqual(hints.changes, { layout, list: 'dash', paper: 'a4' });
    if (layout !== 'folio') continue;
    const request = await w.taste(reference, 'backend');
    assert.doesNotMatch(
      JSON.stringify([request, w.proposals()]),
      /Nora|example.org|Stonebridge|Campus|\.pdf/i
    );
    assert.equal(request.pending, true);
    assert.equal(w.state().profile.byRole.backend?.layout, undefined);
    const previous = w.state().profile;
    w.review(request.id, 'accept', true);
    const after = w.state().profile;
    assert.equal(after.byRole.backend.layout, 'folio');
    assert.deepEqual(after.entries, previous.entries);
    assert.equal(after.name, previous.name);
    const packet = await w.resume(jobs[0].id);
    assert.equal(packet.report.style.layout, 'folio');
    assert.equal(packet.report.style.list, 'dash');
    assert.equal(packet.report.style.paper, 'a4');
    assert.equal(after.preferences.layout, 'auto');
    assert.ok(!JSON.stringify(after).includes('Nora'));
  }
  const unknown = write(
    join(dir, 'other.txt'),
    'This text has no structure. It cannot prescribe a visual arrangement.'
  );
  await assert.rejects(w.taste(unknown), /text PDF/);
});
test('intake keeps publications, roles and programming skills out of the list of distinctions', async (t) => {
  const path = write(
    join(temp(t), 'mixed.md'),
    [
      '## Honors & Awards',
      'Coastal Fellowship',
      '## Publications',
      'An award for science: a historical review',
      '## Conference presentations',
      'Building better teams',
      '## Leadership',
      'Treasurer, Academic Council',
      '## Projects',
      'Volunteer data audit',
      '## Spoken Languages',
      'French (fluent)',
      '## Programming Languages',
      'TypeScript and SQL',
      '## Work Experience',
      'Experience sharing lab equipment with students',
    ].join('\n')
  );
  const report = await intake(path, { includeText: true });
  assert.deepEqual(report.backgroundHints, {
    recognition: ['Coastal Fellowship'],
    languages: ['French (fluent)'],
    leadership: ['Treasurer, Academic Council'],
  });
  assert.ok(report.headings.includes('## Publications'));
  assert.ok(!report.headings.some((h) => h.includes('equipment')));
});
test('every arrangement keeps long labels, dates and linked entry titles inside the page; altered geometry is detected', async () => {
  const p = sample();
  p.preferences.includeOptionalLinks = true;
  p.entries[0].title = 'Research Associate in Operational Planning and Public Transport Scheduling';
  p.entries[0].organization = 'Institute for the Study of Freight Transportation and City Logistics';
  p.entries[0].dates = 'September 2021 through November 2026';
  p.entries[0].url = 'https://reports.example.org/research/freight';
  const evaluation = evaluate(exampleJob(), p, demoPolicy());
  for (const layout of layouts) {
    const profile = set(p, { layout });
    const { report, text } = await renderResume(profile, evaluation);
    assert.ok(report.composition.nonOverlapping);
    assert.ok(report.composition.separateSections);
    assert.ok(report.insideMargins && report.verifiedLinks >= 1 && report.noVisibleUrls);
    assert.ok(text.replace(/\s+/g, ' ').includes(p.entries[0].title));
  }
  const { doc, layout } = planResume(p, evaluation);
  doc.end();
  assert.throws(() => auditGeometry({ ...layout, items: [...layout.items, layout.items[0]] }), /overlap/);
  const copy = structuredClone(layout);
  copy.blocks[0].bottom = copy.headings[1].top + 1;
  assert.throws(() => auditGeometry(copy), /separate/);
});
test('preview generation cannot bypass L0, a role hold, a duplicate, or a profile change during rendering', async (t) => {
  const jobs = [
    exampleJob(0, { changes: { requisition: 'X' } }),
    exampleJob(0, { id: 2, changes: { requisition: 'X' } }),
  ];
  const { w, home } = setup(t, { jobs });
  const rows = w.run().results;
  const blocked = rows.find((r) => r.possibleDuplicate),
    first = rows.find((r) => !r.possibleDuplicate);
  await assert.rejects(w.designs(blocked.id), /duplicate/);
  await assert.rejects(variation(w.state(), first, '../../unknown'), /Unknown body layout/);
  const pending = w.designs(first.id);
  w.policy({ level: 0 }, true);
  await assert.rejects(pending, /changed/);
  await assert.rejects(w.designs(first.id), /Research mode/);
  assert.ok(!existsSync(join(home, 'designs')));
  w.policy({ level: 1 }, true);
  w.track(first.id, 'skip', true);
  await assert.rejects(w.designs(first.id), /set aside/);
});
