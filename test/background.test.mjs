import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Workspace } from '../src/campaign/workspace.mjs';
import { candidate, workHistory } from '../src/profile/schema.mjs';
import { intake } from '../src/profile/intake.mjs';
import { renderResume } from '../src/resume/pdf.mjs';
import { writingBrief } from '../src/resume/editor.mjs';
import { sample, exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';
import { evaluate } from '../src/campaign/evaluate.mjs';
import { resolveFields } from '../src/campaign/questions.mjs';
import { setup, temp, write } from './support.mjs';
import { comparisonCase, sampleDate } from '../scripts/compare.mjs';

const date = sampleDate.slice(0, 10);
const french = {
  allowed: 'resume',
  id: 'fr',
  name: 'French',
  speaking: 'fluent',
  reading: 'advanced',
  source: 'Self assessment',
};
const award = {
  kind: 'award',
  id: 'award1',
  title: 'Applied Mathematics Scholarship',
  organization: 'Cedar College',
  dates: '2026',
  recognition: { category: 'scholarship', status: 'received', source: 'Award notice' },
};
const student = () => comparisonCase('student').person;
const review = (person, description) =>
  evaluate(
    exampleJob(4, { changes: { description: 'Required: SQL and Python. ' + description } }),
    person,
    demoPolicy(),
    { today: date }
  );
const fields = (profile, rows, opts = {}) => {
  const job = exampleJob(0, {
    questions: false,
    changes: {
      fields: rows.map((x) => ({ required: true, ...(typeof x === 'string' ? { label: x } : x) })),
    },
  });
  return resolveFields(job, candidate(profile), demoPolicy(), { today: date, ...opts });
};
const choice = (label, options = ['Yes', 'No']) => ({ label, type: 'select', options });
const levelCheck = (fit) => fit.checks.find((c) => c.kind === 'language');

test('language mentions, programming languages, awards and submitted scholarships become private intake hints, never new claims', async (t) => {
  const file = write(
    join(temp(t), 'sample.md'),
    [
      '## Leadership & Awards',
      'Student club president',
      'Applied for the Coastal Scholarship',
      'Winner, Applied Computing Challenge',
      'Technical skills',
      'Programming languages: Python, Java',
      '## Languages',
      'English (fluent) and French (intermediate)',
    ].join('\n')
  );
  const report = await intake(file);
  assert.deepEqual(report.background, { recognition: 2, languages: 1, leadership: 1 });
  assert.doesNotMatch(JSON.stringify(report), /Coastal|English|French|Winner|president/);
  const full = await intake(file, { includeText: true });
  assert.equal(full.status, 'unreviewed');
  assert.deepEqual(full.backgroundHints.languages, ['English (fluent) and French (intermediate)']);
  const { w } = setup(t);
  const doc = await w.document('cv', file, { kind: 'resume', confirm: true });
  assert.equal(doc.background.recognition, 2);
  assert.equal(w.memory().background.received, 0);
  assert.doesNotMatch(JSON.stringify(w.memory()), /Coastal|fluent|president/);
});
test('recognition, leadership, research and publications never become professional employment', async () => {
  const p = student();
  p.entries.push(
    award,
    {
      ...award,
      id: 'denied',
      title: 'Unawarded Prize',
      recognition: { ...award.recognition, status: 'applied' },
    },
    {
      ...award,
      id: 'final',
      title: 'Coastal Challenge',
      recognition: { ...award.recognition, status: 'finalist' },
    },
    {
      ...award,
      id: 'nominated',
      title: 'City Medal',
      recognition: { ...award.recognition, status: 'nominated' },
    },
    { ...award, id: 'unapproved', title: 'Unreviewed Recognition', recognition: undefined },
    {
      id: 'paper',
      kind: 'publication',
      title: 'Travel diaries',
      organization: 'Example Journal',
      facts: [],
    }
  );
  p.preferences.prioritize = ['final', 'nominated', 'award1'];
  const person = candidate(p),
    fit = review(person, '');
  const { report, text } = await renderResume(person, fit, { at: sampleDate });
  const visible = text.replace(/\s+/g, ' ');
  assert.ok(visible.includes('Finalist: Coastal Challenge') && visible.includes('Nominee: City Medal'));
  assert.doesNotMatch(visible, /Unawarded|Unreviewed/);
  assert.match(visible, /Applied Mathematics Scholarship/);
  assert.ok(report.distinctions.find((d) => d.id === 'final' && d.status === 'finalist'));
  assert.deepEqual(workHistory(person), []);
  const result = fields(person, [
    'Honors & Awards',
    'Scholarships received',
    { label: 'Employer', group: { kind: 'employment', index: 0 } },
    { label: 'Award title', group: { kind: 'award', index: 1 } },
  ]);
  assert.match(result[0].value, /poster prize/);
  assert.doesNotMatch(result[0].value, /Coastal|City Medal|Unawarded/);
  assert.equal(result[1].value, 'Applied Mathematics Scholarship — Cedar College — 2026');
  assert.equal(result[2].state, 'manual');
  assert.equal(result[3].value, award.title);
  assert.throws(
    () =>
      candidate({
        ...p,
        entries: [
          ...p.entries.filter((e) => e.id !== 'award1'),
          { ...award, title: 'Finalist for City Medal' },
        ],
      }),
    /pending/
  );
  assert.throws(
    () =>
      candidate({
        ...p,
        entries: [
          ...p.entries.filter((e) => e.id !== 'award1'),
          { ...award, title: 'Won a prize', recognition: { ...award.recognition, status: 'nominated' } },
        ],
      }),
    /precise stage/
  );
});
test('spoken fluency, writing, CEFR and native-level statements stay distinct across jobs and required fields', () => {
  const p = student();
  p.languages.push({ ...french });
  const positive = review(p, 'Fluency in spoken French required.');
  assert.equal(levelCheck(positive).state, 'satisfied');
  assert.equal(levelCheck(review(p, 'French preferred.')).state, 'satisfied');
  assert.equal(levelCheck(review(p, 'Serve the French market.')), undefined);
  assert.equal(levelCheck(review(p, 'Fluent French is not required.')), undefined);
  for (const text of [
    'Fluent written French required.',
    'Fluent French required.',
    'French (B2) required.',
    'French and English bilingual required.',
    'Native French required.',
    'Proof of French C1 is required.',
    'You must be fluent in spoken and written French.',
  ]) {
    const result = review(p, text);
    assert.equal(result.band, 'review', text);
    assert.equal(levelCheck(result).state, 'verify');
  }
  p.languages.at(-1).cefr = 'C1';
  assert.equal(levelCheck(review(p, 'French B2 or higher is required.')).state, 'verify');
  assert.equal(levelCheck(review(p, 'French B2 required.')).state, 'satisfied');
  assert.equal(levelCheck(review(p, 'Certified French B2 required.')).state, 'verify');
  const results = fields(p, [
    'Which languages do you speak?',
    choice('Do you speak French?'),
    choice('Are you fluent in written French?'),
    choice('Are you fluent in French?'),
    choice('What is your spoken proficiency in French?', ['B2', 'C1']),
    choice('CEFR level in French', ['B2', 'C1']),
    choice('What is your spoken proficiency in French?', ['Fluent', 'Native']),
    { label: 'Speaking', group: { kind: 'language', index: 2 } },
    { label: 'Writing', group: { kind: 'language', index: 2 } },
    choice('Do you speak German?'),
    choice('Is French your native language?'),
    { label: 'I certify that I speak French', type: 'checkbox' },
  ]);
  assert.equal(results[0].value, 'Spanish, English, French');
  assert.equal(results[1].value, 'Yes');
  for (const i of [2, 3, 4, 8, 9, 10, 11]) assert.equal(results[i].value, undefined, results[i].label);
  assert.equal(results[5].value, 'C1');
  assert.equal(results[6].value, 'Fluent');
  assert.equal(results[7].value, 'Fluent');
});
test('the required language takes priority on the page, without inferring proficiency from location or legacy display copy', async () => {
  const person = student();
  person.languages.push({ ...french, level: 'fluent' });
  const fit = review(person, 'Fluent French required.');
  const { report, text } = await renderResume(person, fit, { at: sampleDate });
  assert.equal(report.languages[0].id, 'fr');
  assert.equal(report.structure.order[1], 'languages');
  assert.equal(report.gaps.length, 0);
  assert.ok(text.indexOf('French') < text.indexOf('Spanish'));
  person.languages = ['French (fluent)'];
  person.city = 'Paris, France';
  const unconfirmed = review(person, 'Fluent French required.');
  assert.ok(unconfirmed.missing.includes('French proficiency'));
  assert.ok(fit.score > unconfirmed.score);
  assert.equal(fields(person, ['Do you speak French?'])[0].state, 'manual');
  assert.throws(
    () => candidate({ ...person, languages: [french, { ...french, id: 'other', name: 'FRENCH' }] }),
    /conflicting/
  );
  assert.throws(() => candidate({ ...person, languages: [{ ...french, name: 'Python' }] }), /programming/);
});
test('private, hidden, expired and superseded proof cannot help the rank, writing brief, PDF or any repeatable form section', async () => {
  for (const variant of ['internal', 'hidden', 'expired', 'stale']) {
    const p = sample();
    const patch =
      variant === 'internal'
        ? { allowed: 'internal' }
        : variant === 'stale'
          ? { document: 'd', snapshot: 'a'.repeat(64) }
          : {};
    p.languages = [{ ...french, ...patch, ...(variant === 'expired' ? { expires: '2025-02-01' } : {}) }];
    p.entries.push({
      ...award,
      recognition: {
        ...award.recognition,
        ...patch,
        ...(variant === 'expired' ? { status: 'pending' } : {}),
      },
      facts: [
        {
          id: 'privateFact',
          source: 'memo',
          skills: ['Rust'],
          text: 'Developed a Rust application for the challenge.',
        },
      ],
    });
    if (variant === 'hidden') p.preferences.hide = ['fr', 'award1'];
    const person = candidate(p);
    const fit = review(person, 'Fluent spoken French required. Rust required.');
    assert.ok(fit.missing.includes('Rust'));
    assert.equal(levelCheck(fit).state, 'verify');
    const brief = writingBrief(person, fit, { at: sampleDate });
    assert.equal(brief.languages.length, 0);
    assert.equal(brief.recognitions.length, 0);
    const { text } = await renderResume(person, fit, { at: sampleDate });
    assert.doesNotMatch(text, /French|Applied Mathematics|Rust/);
    assert.ok(fields(person, ['Languages spoken', 'Awards received']).every((r) => r.state === 'manual'));
  }
});
test('only explicit evidence opt-in permits an optional factual list, never a checkmark, consent or a partial answer', () => {
  const p = student();
  const rows = ['Spoken languages', 'Awards', 'Subscribe to the newsletter'].map((label, i) => ({
    label,
    required: false,
    type: i === 2 ? 'checkbox' : 'text',
  }));
  assert.ok(fields(p, rows).every((f) => f.state === 'skipped'));
  p.preferences.optionalFields = 'useful-links';
  assert.ok(fields(p, rows).every((f) => f.state === 'skipped'));
  p.preferences.optionalFields = 'useful-evidence';
  assert.deepEqual(
    fields(p, rows).map((f) => f.state),
    ['filled', 'filled', 'skipped']
  );
  rows[1].limit = 5;
  assert.equal(fields(p, rows)[1].state, 'skipped');
  rows[1].required = true;
  assert.equal(fields(p, rows)[1].state, 'manual');
});
test('two host suggestions require personal review, survive a restart and expire with their document snapshot', async (t) => {
  const { w, dir } = setup(t);
  const file = write(
    join(dir, 'source.md'),
    'Reported scholarship and explicit French language assessment.'
  );
  const doc = await w.document('doc', file, { kind: 'reference', confirm: true });
  const proof = { document: doc.id, snapshot: doc.snapshot };
  const lang = w.propose({ kind: 'language', source: 'codex', language: { ...french, ...proof } });
  const honor = w.propose({
    kind: 'recognition',
    source: 'claude',
    entry: { ...award, recognition: { ...award.recognition, ...proof } },
  });
  assert.equal(w.memory().background.structured, 0);
  w.reviewSet([lang.id, honor.id], true);
  const reopened = new Workspace(w.db.home);
  t.after(() => reopened.close());
  assert.equal(reopened.memory().background.structured, 1);
  assert.equal(reopened.context().professional.background.received, 1);
  const fix = w.propose({
    kind: 'language',
    source: 'cursor',
    language: { ...french, ...proof, speaking: 'advanced' },
  });
  assert.equal(w.proposals()[0].context.previous.speaking, 'fluent');
  w.review(fix.id, 'accept', true);
  assert.equal(w.state().profile.languages[0].speaking, 'advanced');
  write(file, 'This is an updated, unrelated version of the original record.');
  await w.document('doc', file, { kind: 'reference', confirm: true });
  assert.equal(w.memory().background.received, 0);
  assert.equal(w.memory().background.structured, 0);
});
