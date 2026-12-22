import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { variants, comparisonCase, compare, sampleDate } from '../scripts/compare.mjs';
import { candidate, workHistory } from '../src/profile/schema.mjs';
import { evaluate } from '../src/campaign/evaluate.mjs';
import { sample, demoPolicy, exampleJob } from '../src/simulation/fixtures.mjs';
import { renderResume } from '../src/resume/pdf.mjs';
import { selectContent, structurePreview } from '../src/resume/editor.mjs';
import { intake } from '../src/profile/intake.mjs';
import { loadJson } from '../src/common/safety.mjs';
import { temp, setup } from './support.mjs';

const draft = (p, changes = {}) => {
  const job = exampleJob(4, { questions: false, changes });
  return selectContent(p, evaluate(job, p, demoPolicy(), { today: sampleDate.slice(0, 10) }), {
    at: sampleDate,
  });
};
const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16));
async function inspectPixels(bytes, accent) {
  const task = getDocument({
    data: Uint8Array.from(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1),
      viewport = page.getViewport({ scale: 1.7 });
    const w = Math.ceil(viewport.width),
      h = Math.ceil(viewport.height),
      canvas = createCanvas(w, h);
    const context = canvas.getContext('2d');
    await page.render({ canvasContext: context, viewport }).promise;
    const pixels = context.getImageData(0, 0, w, h).data,
      [r, g, b] = rgb(accent);
    let actual = 0,
      colored = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 240) continue;
      if (Math.max(Math.abs(pixels[i] - r), Math.abs(pixels[i + 1] - g), Math.abs(pixels[i + 2] - b)) <= 2)
        actual++;
      if (
        Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
          Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
        5
      )
        colored++;
    }
    return { actual, colored };
  } finally {
    await task.destroy();
  }
}

test('one listing, three people: actual PDF reading order follows their evidence; distinct accents and sections survive extraction', async (t) => {
  const { root } = await compare(temp(t)),
    results = loadJson(join(root, 'review.json'));
  assert.equal(new Set(results.map((r) => r.listing)).size, 1);
  assert.deepEqual(
    results.map((r) => r.structure.lead),
    ['education', 'employment', 'project']
  );
  assert.deepEqual(
    results.map((r) => r.style.inspiration),
    ['school', 'employer', 'personal']
  );
  assert.deepEqual(
    results.map((r) => r.style.style),
    ['technical', 'classic', 'editorial']
  );
  assert.equal(new Set(results.map((r) => r.sha256)).size, 3);
  for (const r of results) {
    assert.equal(r.pages, 1);
    assert.equal(r.structure.explicit, false);
    assert.ok(
      r.ordered && r.insideMargins && r.style.contrast >= 6 && r.bodySize >= 10 && r.fillPercent >= 80
    );
    assert.deepEqual(r.omissions, []);
    assert.deepEqual(r.gaps, []);
    const file = join(root, r.example + '.pdf'),
      read = await intake(file, { includeText: true });
    const body = read.lines.join(' ').toLowerCase();
    assert.ok((await inspectPixels(readFileSync(file), r.style.accent)).actual >= 50);
    assert.doesNotMatch(body, /\bhttps?:|example\.org\/|linden transit/);
    const md = readFileSync(join(root, r.example + '.md'), 'utf8');
    assert.deepEqual(
      md
        .split('\n')
        .filter((l) => l.startsWith('## '))
        .map((l) => l.slice(3)),
      r.structure.headings
    );
    assert.equal(new Set(r.structure.order).size, r.structure.order.length);
    const { person } = comparisonCase(r.example);
    for (const who of variants.filter((n) => n !== r.example))
      assert.ok(!body.includes(comparisonCase(who).person.name.toLowerCase()));
    for (const entry of person.entries) {
      const start = r.structure.order.indexOf(entry.kind);
      const group = md.split('\n## ')[start + 1];
      assert.ok(group.includes(entry.title), entry.title);
    }
    assert.ok(!r.structure.order.includes('languages') || md.includes('## Languages\n'));
  }
});
test('the same person can lead with paid experience on one role and independent projects on another', () => {
  const { person } = comparisonCase('transition');
  const before = structuredClone(person);
  const data = draft(person);
  const communications = draft(person, {
    title: 'Marketing Coordinator',
    description: 'Required: Marketing, Campaigns and Copywriting. Preferred: SEO.',
  });
  assert.equal(data.plan.order[0], 'project');
  assert.equal(communications.plan.order[0], 'employment');
  assert.ok(data.headline !== communications.headline);
  assert.deepEqual(
    workHistory(person).map((e) => e.title),
    ['Marketing Coordinator']
  );
  assert.notDeepEqual(data.skills, communications.skills);
  assert.deepEqual(person, before);
});
test('exact employer cues take precedence over one visible school, never over personal color or publication limits', () => {
  const { person } = comparisonCase('student');
  person.themes.push({
    scope: 'employer',
    company: 'Linden Transit',
    style: 'editorial',
    accent: '#FFF099',
  });
  const style = (company = 'Linden Transit') => draft(candidate(person), { company }).style;
  const acme = style('  LINDEN   transit  ');
  assert.equal(acme.inspiration, 'employer');
  assert.equal(acme.style, 'editorial');
  assert.equal(acme.darkened, true);
  assert.ok(acme.contrast >= 6);
  assert.notEqual(acme.accent, acme.sourceColor);
  assert.equal(style('Linden Transit Partners').inspiration, 'school');
  assert.equal(style('Linden Transit Partners').style, 'technical');
  assert.equal(style('Another firm').sourceColor, '#B93A22');
  person.preferences.color = 'plum';
  person.preferences.style = 'classic';
  assert.equal(style().accent, '#6B355D');
  assert.equal(style().typography, 'personal');
  person.preferences.color = 'auto';
  person.preferences.inspiration = 'school';
  assert.equal(style().inspiration, 'school');
  person.preferences.hide = ['studies'];
  assert.equal(style().inspiration, 'profession');
  person.preferences.inspiration = 'employer';
  assert.equal(style('Not Linden Transit').inspiration, 'profession');
  person.themes.push({ ...person.themes[1], company: 'linden transit' });
  assert.throws(() => candidate(person), /single design rule/);
});
test('a school is never guessed between two degrees; the selected order and a print-only treatment survive rasterization', async () => {
  const { person, job } = comparisonCase('student');
  person.entries.push({
    id: 'second',
    kind: 'education',
    title: 'B.A. in Literature',
    organization: 'Sample University',
    facts: [],
  });
  delete person.primaryEducation;
  assert.equal(draft(person).style.inspiration, 'profession');
  person.byRole.data = {
    sectionOrder: ['languages', 'skills', 'leadership', 'education'],
    inspiration: 'monochrome',
  };
  const evaluation = evaluate(job, person, demoPolicy());
  const { pdf, report } = await renderResume(candidate(person), evaluation, { at: sampleDate });
  assert.deepEqual(report.structure.order.slice(0, 4), person.byRole.data.sectionOrder);
  assert.equal(report.style.inspiration, 'monochrome');
  assert.equal((await inspectPixels(pdf, '#222222')).colored, 0);
  person.preferences.sectionOrder = ['education', 'education'];
  assert.throws(() => candidate(person));
});
test('stored theme proposals do not affect ranking or source copy; only the exact employer’s existing packet is marked stale', async (t) => {
  const jobs = ['Civic Transit', 'Civic Transit North'].map((company, id) =>
    exampleJob(0, { id, questions: false, changes: { company } })
  );
  const { w } = setup(t, { jobs });
  const prior = w.run();
  await w.batchResumes(2);
  const proposal = w.propose({
    kind: 'theme',
    source: 'codex',
    rule: { scope: 'employer', company: jobs[0].company, accent: '#117243', style: 'classic' },
  });
  assert.equal(w.run().stats.packets.current, 2);
  w.review(proposal.id, 'accept', true);
  const updated = w.run();
  assert.deepEqual(
    prior.results.map((r) => r.score),
    updated.results.map((r) => r.score)
  );
  const target = updated.results.find((r) => r.id === jobs[0].id),
    other = updated.results.find((r) => r.id === jobs[1].id);
  assert.deepEqual(target.packet.changes, ['content']);
  assert.equal(other.packet.state, 'current');
  assert.equal(w.outline(target.id).visual.inspiration, 'employer');
  assert.equal(w.outline(other.id).visual.inspiration, 'profession');
  assert.equal((await w.resume(jobs[0].id)).version, 2);
  assert.equal((await w.resume(jobs[1].id)).reused, true);
  assert.equal(w.difference(jobs[0].id).styleChanged, true);
  assert.equal(w.difference(jobs[0].id).listingChanged, false);
  assert.throws(() =>
    w.propose({
      kind: 'theme',
      source: 'claude',
      rule: { scope: 'school', entry: 'unknown', accent: '#123456' },
    })
  );
});
test('names, addresses and email never choose which sections or colors an applicant gets', () => {
  const a = sample(),
    b = { ...a, name: 'Case B', email: 'case-b@example.org', city: 'Lyon' };
  const role = exampleJob(0, {
    questions: false,
    changes: { description: 'Required: Python and PostgreSQL. Our site color is #FFF111.' },
  });
  const plan = (p) => structurePreview(p, evaluate(role, p, demoPolicy()));
  assert.deepEqual(plan(a), plan(b));
  assert.equal(plan(a).visual.inspiration, 'profession');
});
