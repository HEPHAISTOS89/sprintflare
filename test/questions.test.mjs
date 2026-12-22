import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';
import { resolveFields, decisionFor, groupQuestions } from '../src/campaign/questions.mjs';
import { criteria } from '../src/campaign/evaluate.mjs';
import { reviewAnnualBasePay } from '../src/campaign/pay.mjs';
const p = sample(),
  policy = demoPolicy();
const f = (label, obj = {}) => ({ type: 'radio', options: ['Yes', 'No'], label, required: true, ...obj });
const one = (label, options = {}, overrides = {}, ctx = {}, rules = policy) => {
  const j = exampleJob(0, { changes: { fields: [f(label, options)], ...overrides } });
  return resolveFields(j, p, rules, ctx)[0];
};
const ask = (...args) => one(...args).question;
const reuse = (label, decision, options = {}, overrides = {}, rules) =>
  one(label, options, overrides, { decisions: [decision] }, rules);
const auth = 'Are you legally authorized to work in the United States?';
const both = 'Will you now or in the future require visa sponsorship?';

test('meaning: equivalent authorization predicates consolidate across case, punctuation and field types', () => {
  const agreed = decisionFor(ask(auth), true);
  for (const label of [
    auth,
    'Are you authorised to work in the U.S.?',
    'Do you currently have permission to work in the US?',
    'Are you currently permitted to work in the United States of America?',
    'Do you have the legal right to work in the USA?',
    'Are you legally eligible to work? *',
  ]) {
    const out = reuse(label, agreed, { type: 'select', options: ['NO', 'YES'] });
    assert.equal(out.value, 'YES', label + ' ' + out.reason);
  }
});
test('a different country, season or ambiguous place cannot inherit a decision', () => {
  const agreed = decisionFor(ask(auth), true);
  assert.equal(
    reuse('Do you have permission to work in Canada?', agreed, {}, { country: 'CA', location: 'Toronto' })
      .state,
    'ask'
  );
  assert.equal(reuse('Do you have permission to work in Canada?', agreed).state, 'manual');
  assert.equal(reuse(auth, agreed, {}, {}, criteria({ period: 'Summer 2028' })).state, 'ask');
  assert.equal(
    reuse('Are you eligible to work?', agreed, {}, { country: '', location: 'Unknown' }).state,
    'manual'
  );
});
test('sponsorship time horizons and affirmative work eligibility are not interchangeable', () => {
  const q = ask(both),
    accepted = decisionFor(q, false);
  assert.equal(q.horizon, 'both');
  for (const s of [
    'Do you need sponsorship now or in the future?',
    'Will you, now or in the future, require sponsorship for employment visa status?',
    'Will you require employer sponsorship now or in the future?',
  ])
    assert.equal(reuse(s, accepted).value, 'No', s);
  assert.equal(ask('Do you currently need sponsorship?').horizon, 'now');
  assert.equal(ask('Will you need sponsorship in the future?').horizon, 'future');
  assert.equal(ask('Do you need sponsorship?').horizon, 'unspecified');
  for (const q of [
    'Do you currently need sponsorship?',
    'Will you require sponsorship?',
    'Do you need sponsorship?',
    auth,
  ])
    assert.equal(reuse(q, accepted).state, 'ask');
});
test('negations, qualifications, compounds, legal and optional questions are never reflexively filled', () => {
  const answer = decisionFor(ask(auth), true);
  for (const label of [
    'Are you authorized to work without sponsorship?',
    'Are you NOT authorized to work in the United States?',
    'Are you authorized to work and willing to move?',
    'Will you be able to work for us without a visa?',
    'Are you a US citizen?',
    'Do you require a visa extension?',
    'I agree to terms and conditions',
    'I certify that all statements are correct',
    'What is your race?',
    'What is your gender?',
    'Enter your SSN',
    'Are you willing to disclose a disability?',
    'What is your nationality?',
  ]) {
    assert.equal(reuse(label, answer).state, 'manual', label);
    assert.equal(reuse(label, answer, { required: false }).state, 'skipped');
  }
  assert.equal(one('I agree', { type: 'checkbox' }).state, 'manual');
  assert.equal(one('Subscribe to new jobs', { type: 'checkbox', required: false }).state, 'skipped');
  assert.equal(one('Full name', { type: 'text', required: null }).state, 'manual');
});
test('employer history and relocation are scoped by company and destination', () => {
  const moved = decisionFor(ask('Are you willing to relocate to Austin?'), true);
  assert.equal(reuse('Would you be willing to relocate to Austin?', moved).value, 'Yes');
  assert.equal(reuse('Are you willing to relocate to Chicago?', moved).state, 'ask');
  assert.equal(reuse('Are you able to relocate to Austin?', moved).state, 'ask');
  const prior = decisionFor(ask('Have you previously worked for us?'), false);
  assert.equal(reuse('Have you ever worked at our company?', prior).value, 'No');
  assert.equal(
    reuse('Have you ever worked at our company?', prior, {}, { company: 'Elsewhere' }).state,
    'ask'
  );
});
test('relocation paraphrases share scope, not permanency, expenses or different work types', () => {
  const yes = decisionFor(ask('Are you willing to relocate?'), true);
  for (const label of [
    'Would you consider relocation?',
    'Are you open to moving for this position?',
    'Would you be willing to move to another city?',
  ])
    assert.equal(reuse(label, yes).value, 'Yes');
  for (const label of [
    'Are you willing to relocate permanently to Germany at your own expense?',
    'Are you willing to relocate to Austin at your own expense?',
  ])
    assert.notEqual(reuse(label, yes).state, 'filled');
  assert.equal(reuse('Are you willing to relocate?', yes, {}, { employment: 'internship' }).state, 'ask');
});
test('compensation never silently converts values, periods, employers or currencies', () => {
  const pay = { type: 'number', options: [], unit: 'hour', currency: 'USD' },
    label = 'Desired hourly rate';
  const d = decisionFor(ask(label, pay), 42);
  assert.equal(reuse(label, d, pay).value, '42');
  assert.equal(reuse(label, d, { ...pay, currency: 'EUR' }).state, 'ask');
  assert.equal(reuse(label, d, { ...pay, unit: 'year' }).state, 'manual');
  assert.equal(reuse(label, d, { type: 'number', options: [] }).state, 'manual');
  assert.equal(reuse(label, d, pay, { company: 'Other' }).state, 'ask');
  assert.equal(reuse('Expected compensation', d, pay).state, 'ask');
  assert.equal(reuse('Expected salary (GBP)', d, pay).state, 'manual');
});
test('annual pay labels check the stated period, options and basis before matching memory', () => {
  const field = { type: 'number', options: [], unit: 'year', currency: 'USD' };
  const label = 'Expected annual base salary (USD)';
  const answer = decisionFor(ask(label, field), 50000);
  assert.equal(answer.kind, 'compensation');
  assert.equal(reuse('Desired annualised salary', answer, field).value, '50000');
  assert.equal(reuse('Desired annualized compensation', answer, field).state, 'ask');
  assert.equal(reuse('Expected annual base compensation', answer, field).value, '50000');
  assert.equal(reuse(label, answer, { ...field, unit: 'hour' }).state, 'manual');
  assert.equal(reuse(label, answer, { ...field, type: 'checkbox' }).state, 'manual');
  assert.equal(reuse(label, answer, { ...field, options: ['One', 'Two'] }).state, 'manual');
  assert.equal(reuse('Expected monthly salary', answer, field).state, 'manual');
  assert.equal(reuse('Expected total internship pay', answer, field).state, 'ask');
  assert.equal(reuse(label, answer, { ...field, required: false }).state, 'skipped');
});
test('annual pay review is scoped, refuses ranges and never silently rounds or grants authority', () => {
  const scope = { country: 'US', currency: 'USD', employment: 'internship' };
  const agreement = { ...scope, approved: true, hoursPerYear: 2000, purpose: 'required-annual-base-equivalent' };
  const field = { ...scope, type: 'number', required: true, unit: 'year', basis: 'base', decimals: 0 };
  const input = { hourly: '42', observed: '84000', agreement, field };
  const check = (change) => reviewAnnualBasePay({ ...input, ...change });
  assert.deepEqual(check({}), {
    advisoryOnly: true, authorized: false, basis: 'annual-base-equivalent', result: 'matched',
  });
  assert.equal(check({ observed: null }).result, 'unread');
  for (const observed of ['4248', '42-48', '84,000', '8400', '84000 USD', '8.4e4', ''])
    assert.equal(check({ observed }).result, 'mismatch');
  for (const value of ['42 to 48', '0', '1,240', '34.111', '1e2', 42, -5])
    assert.throws(() => check({ hourly: value }));
  for (const change of [{ approved: false }, { hoursPerYear: 0 }, { country: 'CA' },
    { employment: 'full_time' }, { currency: 'CAD' }, { purpose: 'total' }])
    assert.throws(() => check({ agreement: { ...agreement, ...change } }));
  for (const change of [{ unit: 'hour' }, { basis: 'total' }, { required: false }, { type: 'text' }])
    assert.throws(() => check({ field: { ...field, ...change } }));
  assert.throws(() => check({ agreement: undefined }));
  const adjusted = { ...input, hourly: '42.01', agreement: { ...agreement, hoursPerYear: 2010 } };
  assert.throws(() => reviewAnnualBasePay(adjusted), /rounding/);
  const precise = { ...adjusted, field: { ...field, decimals: 2 }, observed: '84440.1' };
  assert.equal(reviewAnnualBasePay(precise).result, 'matched');
  assert.equal(reviewAnnualBasePay(precise, true).expected, '84440.10');
});
test('profile data fills only explicit fields; file attachment is not a path or upload', () => {
  const fields = [
    'Name',
    'Email address',
    'Your phone number',
    'City of residence',
    'Graduation date',
    'GitHub URL',
    'Resume',
  ].map((label, i) => ({
    label,
    type: ['text', 'email', 'text', 'text', 'date', 'text', 'file'][i],
    required: true,
  }));
  const rows = resolveFields(exampleJob(0, { changes: { fields } }), p, policy);
  assert.deepEqual(
    rows.slice(0, -1).map((f) => f.value),
    [p.name, p.email, p.phone, p.city, p.educationDate, p.links.github]
  );
  assert.equal(rows[6].state, 'attachment');
  assert.equal(rows[6].value, undefined);
  for (const [name, type] of [
    ['Legal name', 'text'],
    ['First name', 'text'],
    ['Last name', 'text'],
    ['Work email for your manager', 'email'],
  ])
    assert.notEqual(one(name, { type, options: [] }).state, 'filled');
  assert.equal(one('Email address', { type: 'text', limit: 3, options: [] }).state, 'manual');
  assert.equal(one('Email address', { type: 'number', options: [] }).state, 'manual');
  assert.equal(one('Resume', { type: 'text' }).state, 'manual');
});
test('field constraints, select options and scope collisions remain explicit exceptions', () => {
  const agreed = decisionFor(ask(auth), true);
  assert.equal(reuse(auth, agreed, { options: ['Yes', 'No', 'Maybe'] }).state, 'manual');
  assert.equal(reuse(auth, agreed, { options: [] }).state, 'manual');
  assert.equal(reuse(auth, agreed, { limit: 2 }).state, 'manual');
  assert.equal(one(auth, {}, {}, { decisions: [agreed, { ...agreed, value: false }] }).state, 'manual');
});
test('unknown free text is reusable only for that exact job and version', () => {
  const opts = { type: 'long', options: [] };
  const label = 'Why do you want to join the team?';
  const d = decisionFor(ask(label, opts), 'I enjoy developing scheduling tools.');
  assert.equal(reuse(label, d, opts).value, d.value);
  assert.equal(reuse(label, d, opts, { title: 'Different job' }).state, 'ask');
  assert.equal(
    reuse(label, d, opts, { description: 'Responsibilities changed. Required: SQL and Python.' }).state,
    'ask'
  );
  assert.equal(reuse('Why do you want to join us?', d, opts).state, 'ask');
});
test('an expired start date becomes a new open question even before the answer TTL', () => {
  const opts = { type: 'date', options: [] };
  const label = 'When can you start?';
  const d = decisionFor(ask(label, opts), '2027-01-03', { today: '2027-01-01' });
  assert.equal(one(label, opts, {}, { today: '2027-01-02', decisions: [d] }).value, '2027-01-03');
  assert.equal(one(label, opts, {}, { today: '2027-01-04', decisions: [d] }).state, 'ask');
});
test('smart optional fields never grant a newsletter, demographic, checkbox or tracking permission', () => {
  const person = sample();
  person.preferences.optionalFields = 'useful-links';
  const fields = [
    'GitHub profile',
    'Website',
    'LinkedIn',
    'Gender',
    'Terms',
    'Send me updates',
    'Phone number',
  ].map((label, i) => ({ type: i === 4 || i === 5 ? 'checkbox' : 'text', required: false, label }));
  const rows = resolveFields(exampleJob(0, { changes: { fields } }), person, policy);
  assert.deepEqual(
    rows.map((f) => f.state),
    ['filled', 'filled', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']
  );
});
test('clustering reports true job count separately from duplicated form occurrences', () => {
  const rows = [1, 2, 3].map((id) => ({ id, fields: [one(auth), one(auth), one(both)] }));
  const grouping = groupQuestions(rows);
  assert.equal(grouping.length, 2);
  assert.equal(grouping[0].occurrences, 6);
  assert.equal(grouping[0].jobIds.length, 3);
});
test('only confirmed, mandatory, non-consent factual checkboxes can be checked', () => {
  const label = 'Are you willing to relocate to Austin?';
  const yes = decisionFor(ask(label), true);
  const box = { type: 'checkbox', options: [] };
  assert.equal(reuse(label, yes, box).value, true);
  assert.equal(reuse(label, yes, { ...box, required: false }).state, 'skipped');
  assert.equal(reuse(label, decisionFor(ask(label), false), box).state, 'manual');
  assert.equal(reuse('I consent to relocation terms', yes, box).state, 'manual');
  assert.equal(reuse(auth, decisionFor(ask(auth), true), box).state, 'manual');
});
test('repeatable sections bind by approved kind and position, never by whatever appeared on a resume', () => {
  const fields = [
    ['employment', 0, 'Employer name'],
    ['employment', 1, 'Job title'],
    ['employment', 2, 'Company'],
    ['education', 0, 'Degree'],
    ['project', 0, 'Project name'],
    ['employment', 0, 'First name'],
    ['education', 0, 'Grade point average'],
  ].map(([kind, index, label]) => ({ group: { kind, index }, type: 'text', required: true, label }));
  const rows = resolveFields(exampleJob(0, { changes: { fields } }), p, policy);
  assert.equal(rows[0].value, 'Lumen Ferry');
  assert.equal(rows[1].value, 'Student Developer');
  assert.equal(rows[2].state, 'manual');
  assert.equal(rows[3].value, 'B.S. in Computer Science');
  assert.equal(rows[4].value, 'Switchyard');
  assert.equal(rows[5].state, 'manual');
  assert.equal(rows[6].state, 'manual');
});
test('month precision is not converted into an invented day', () => {
  const partial = { ...p, educationDate: undefined, educationMonth: '2028-05' };
  const job = exampleJob(0, {
    changes: { fields: [{ label: 'Graduation date', type: 'date', required: true }] },
  });
  const f = resolveFields(job, partial, policy)[0];
  assert.equal(f.state, 'ask');
  assert.equal(f.value, undefined);
  assert.throws(() => decisionFor(f.question, '2028-06-01'), /graduation month/);
  const d = decisionFor(f.question, '2028-05-21');
  assert.equal(resolveFields(job, partial, policy, { decisions: [d] })[0].value, '2028-05-21');
  const other = structuredClone(partial);
  other.entries.find((e) => e.kind === 'education').title = 'Another program';
  assert.equal(resolveFields(job, other, policy, { decisions: [d] })[0].state, 'ask');
});
test('seasonal answers are bound to the actual season and program dates even without a campaign period', () => {
  const summer = { title: 'Backend Intern · Summer 2027', employment: 'internship' };
  const winter = { ...summer, title: 'Backend Intern · Winter 2027' };
  const yes = decisionFor(ask(auth, {}, summer), true);
  assert.equal(reuse(auth, yes, {}, summer).state, 'filled');
  assert.equal(reuse(auth, yes, {}, winter).state, 'ask');
  assert.equal(reuse(auth, yes, {}, { ...summer, starts: '2027-06-02' }).state, 'ask');
  const incomplete = exampleJob(0, { id: 29, changes: { employment: 'internship', fields: [f(auth)] } });
  const blank = one(auth, {}, { employment: 'internship' });
  assert.equal(
    resolveFields(incomplete, p, policy, { decisions: [decisionFor(blank.question, true)] })[0].state,
    'ask'
  );
  const other = { country: 'CA', location: 'Toronto, Canada' };
  const permitted = decisionFor(ask('Are you legally authorized to work in Canada?', {}, other), true);
  assert.equal(reuse('Are you legally authorized to work in us?', permitted, {}, other).state, 'manual');
});
test('a missing name is asked once across forms; no inference from a full name, optional field or unconfirmed suggestion', () => {
  const name = f('First Name', { type: 'text', options: [] });
  const jobs = Array.from({ length: 38 }, (_, i) =>
    exampleJob(0, { id: i, changes: { fields: [{ ...name, label: i % 2 ? 'Given name' : 'First Name' }] } })
  );
  const forms = (decisions) =>
    jobs.map((j) => ({ id: j.id, fields: resolveFields(j, p, policy, { decisions }) }));
  const [group] = groupQuestions(forms([]));
  assert.equal(group.occurrences, 38);
  assert.equal(group.kind, 'identity');
  assert.throws(() => decisionFor(group, 'Not a name 123'), /contact/);
  const decision = decisionFor(group, 'Maya');
  assert.ok(forms([decision]).every((j) => j.fields[0].value === 'Maya'));
  assert.equal(reuse('Family name', decision, { type: 'text', options: [] }).state, 'ask');
  assert.equal(
    reuse('First Name', decision, { type: 'text', options: [], required: false }).state,
    'skipped'
  );
  assert.equal(reuse('Legal first name', decision, { type: 'text', options: [] }).state, 'ask');
});
test('summer workload questions match only within the same season and number of hours, not an office requirement', () => {
  const label = 'Are you available to work full time during summer 2027?';
  const decision = decisionFor(ask(label), true);
  assert.equal(decision.kind, 'availability');
  for (const text of [
    'Can you work full-time in Summer 2027?',
    'Will you be available to work full time for summer 2027?',
  ]) {
    assert.equal(reuse(text, decision).value, 'Yes');
  }
  for (const text of [
    'Can you work full-time in Summer 2028?',
    'Can you work part time during summer 2027?',
    'Can you work full time in our Chicago office during summer 2027?',
    'Can you work 40 hours per week during summer 2027?',
  ]) {
    assert.notEqual(reuse(text, decision).state, 'filled');
  }
  assert.equal(reuse(label, decision, {}, { country: 'FR', location: 'Paris, France' }).state, 'ask');
});

test('a normal full-time job, a full-time internship, a part-time internship and a conflicting country do not share an authorization', () => {
  const summer = { title: 'Backend Intern Summer 2027', employment: 'FullTime' };
  const yes = decisionFor(ask(auth, {}, summer), true);
  assert.equal(yes.employment, 'internship');
  assert.equal(reuse(auth, yes, {}, { ...summer, employment: 'Full-time' }).value, 'Yes');
  assert.equal(reuse(auth, yes, {}, { ...summer, employment: 'Part-time' }).state, 'ask');
  assert.equal(reuse(auth, yes, {}, { ...summer, title: 'Backend Summer 2027' }).state, 'ask');
  assert.equal(
    reuse(auth, yes, {}, { ...summer, location: 'Vancouver, Canada', country: 'US' }).state,
    'manual'
  );
});

test('seasonal decisions follow unambiguous start terms, not graduating cohorts or alternative tracks', () => {
  const summer = { title: 'Engineer Intern • Summer 2027', employment: 'internship' };
  const agreed = decisionFor(ask(auth, {}, summer), true);
  for (const title of ['2027 Summer Internship', 'Summer Intern 2027']) {
    const matched = reuse(
      auth,
      agreed,
      {},
      { ...summer, title, description: 'Graduating in Fall 2027 or later.' }
    );
    assert.equal(matched.state, 'filled', title);
  }
  for (const change of [
    { title: 'Intern', description: 'Graduation date: Summer 2027.' },
    { title: 'Summer/Fall 2027 Intern' },
    { title: 'Fall Intern 2027' },
    { description: 'Other hiring period: Summer 2028.' },
  ]) {
    assert.equal(reuse(auth, agreed, {}, { ...summer, ...change }).state, 'ask');
  }
  const label = 'Can you work full time during Summer 2027?';
  const can = decisionFor(ask(label, {}, summer), true);
  assert.notEqual(
    reuse(label, can, {}, { ...summer, title: 'Summer and Fall 2027 Intern' }).state,
    'filled'
  );
  const autumn = { ...summer, title: '2027 Autumn Internship' };
  const fall = decisionFor(ask('Can you work full time during Autumn 2027?', {}, autumn), true);
  assert.equal(
    reuse('Can you work full time during Fall 2027?', fall, {}, { ...summer, title: '2027 Fall Intern' })
      .state,
    'filled'
  );
});

test('general work permission and sponsorship never answer unrestricted authorization or the age threshold', () => {
  for (const label of ['Do you have the unrestricted legal authorization to work in the country for which you are applying?',
    'Do you meet the minimum age requirement for unrestricted employment in the country for which you are applying?']) {
    for (const decision of [decisionFor(ask(auth), true), decisionFor(ask(both), false)])
      assert.equal(reuse(label, decision).value, undefined);
  }
});

test('defined sponsorship terms, employer support and ordinary sponsorship have independent memories', () => {
  const role = { employment: 'internship', title: 'Software Engineer Intern, Summer 2027' };
  const spec = label => ask(label, {}, role);
  const apply = (label, decision, options = {}, changes = {}) =>
    reuse(label, decision, options, { ...role, ...changes });
  const basic = decisionFor(spec(both), false);
  assert.equal(one('Will you need sponsorship (including CPT)?').state, 'manual');
  const asks = [
    'Will you now or in the future require visa sponsorship (including CPT/OPT)?',
    'Will you now or in the future require visa sponsorship (e.g. STEM OPT and H-1B)?',
    'Will you now or in the future require visa sponsorship (including OPT)?',
    'Will you now or in the future require visa sponsorship (including F-1 CPT)?',
    'Will you require employer support to obtain or maintain authorization to work in that country? e.g. (work permit)',
  ];
  const scopes = asks.map(label => spec(label));
  assert.deepEqual(scopes.map(q => q?.kind), [...Array(4).fill('defined-sponsorship'), 'employer-support']);
  assert.equal(new Set(scopes.map(q => q.key)).size, 5);
  for (const [i, label] of asks.entries()) {
    assert.equal(apply(label, basic).state, 'ask');
    const answered = decisionFor(scopes[i], i === 0);
    assert.equal(apply(label, answered).value, i === 0 ? 'Yes' : 'No');
    assert.equal(apply(label, answered, {}, { company: 'Other' }).value, undefined);
    assert.equal(apply(label, answered, {}, { country: 'CA', location: 'Montreal' }).value, undefined);
    assert.equal(apply(both, answered).state, 'ask');
    for (const other of asks.filter(x => x !== label)) assert.equal(apply(other, answered).value, undefined);
    for (const variant of ['Has CPT been issued for this employer?', label + ' and do you agree to our policy?',
      'Do you require sponsorship (not including CPT)?', 'Do you require sponsorship without CPT?',
      'Do you need an employer verification letter for CPT?']) assert.equal(apply(variant, answered).value, undefined);
  }
});

test('country-relative permission and sponsorship paraphrases retain the exact country, scope and time horizon', () => {
  const eligible = decisionFor(ask(auth), true);
  const generic = decisionFor(ask(both), false);
  for (const label of [
    'Are you legally authorized to work in the country where this job is located?',
    'Do you have the right to work in the country where the position is based?',
    'Are you currently authorised to work in the country of employment?',
  ]) {
    assert.equal(reuse(label, eligible).value, 'Yes', label);
    assert.equal(reuse(label, eligible, {}, { country: 'CA', location: 'Vancouver, BC' }).state, 'ask');
    assert.equal(
      reuse(label, eligible, {}, { country: 'US', location: 'New York or Toronto, Canada' }).state,
      'manual'
    );
    assert.equal(
      reuse(label, eligible, { country: 'US' }, { country: '', location: 'Remote' }).state,
      'manual'
    );
  }
  for (const label of [
    'Will you now, or at any point in the future, require visa sponsorship?',
    'Do you now, or will you in the future, require sponsorship for employment visa status?',
    'Will you need sponsorship now or at any time in the future?',
  ])
    assert.equal(reuse(label, generic).value, 'No', label);
  for (const label of [
    'Do you have the unrestricted right to work in the country where this role is located?',
    'Are you authorized to work in the country where the job is located without sponsorship?',
    'Are you authorized to work in @?',
    'Do you need sponsorship if we convert your internship to full-time employment?',
  ]) {
    assert.equal(reuse(label, eligible).value, undefined);
    assert.equal(reuse(label, generic).value, undefined);
  }
  const canada = decisionFor(
    ask('Are you legally authorized to work in Canada?', {}, { country: 'CA', location: 'Toronto' }),
    true
  );
  assert.equal(
    reuse('Are you authorized to work in the U.S?', canada, {}, { country: 'CA', location: 'Toronto' }).state,
    'manual'
  );
  const role = { employment: 'internship', title: 'Backend Intern Summer 2027' };
  const example =
    'Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa)?';
  const first = ask(example, {}, role);
  assert.equal(first.kind, 'defined-sponsorship');
  const answer = decisionFor(first, false);
  assert.equal(reuse(example, answer, {}, role).value, 'No');
  assert.equal(reuse(both, answer, {}, role).state, 'ask');
  assert.equal(reuse(example, answer, {}, { ...role, company: 'Other employer' }).state, 'ask');
  assert.equal(reuse(example.replace('H-1B visa', 'CPT/OPT'), answer, {}, role).state, 'ask');
});
test('qualified links, multilingual contacts and project sections use only the matching reviewed values', () => {
  const person = structuredClone(p);
  person.links.linkedin = 'https://network.example.org/profile';
  person.preferences.optionalFields = 'useful-links';
  const project = person.entries.find((x) => x.kind === 'project');
  project.url = 'https://project.example.org/overview';
  const group = { kind: 'project', index: 0 };
  const labels = [
    ['What is your GitHub URL?', 'url'],
    ['Relevant Websites', 'url'],
    ['Lien vers votre profil LinkedIn', 'url'],
    ['Prénom'],
    ['Nom de famille'],
    ['Adresse e-mail', 'email'],
    ['Please enter your email address', 'email'],
    ['Project URL', 'url', group],
    ['Project description', 'long', group],
    ['Project description', 'long', group, 4],
    ['Your manager email', 'email'],
    ['Phone number', 'number'],
    ['Email', 'url'],
    ['What is your GitHub password?'],
  ];
  const fields = labels.map(([label, type = 'text', group, limit], i) => ({
    label,
    type,
    group,
    limit,
    required: i > 2,
  }));
  const job = exampleJob(0, { changes: { fields } });
  const rows = resolveFields(job, person, policy);
  assert.deepEqual(
    rows.slice(0, 8).map((r) => r.value),
    [
      person.links.github,
      person.links.portfolio,
      person.links.linkedin,
      person.givenName,
      person.familyName,
      person.email,
      person.email,
      project.url,
    ]
  );
  assert.ok(project.facts.some((f) => f.text === rows[8].value));
  assert.notEqual(rows[8].value, project.organization);
  for (const r of rows.slice(9)) assert.equal(r.state, 'manual', r.label);
  person.preferences.hide = project.facts.map((f) => f.id);
  assert.equal(resolveFields(job, person, policy)[8].state, 'manual');
});
test('a conditional field activates against the actual boolean choice, never a merely pending answer', () => {
  const fields = [
    f(auth),
    ...['Yes', true, false].map((equals) => ({
      label: 'Availability explanation',
      required: true,
      when: { field: 0, equals },
    })),
  ];
  const job = exampleJob(0, { changes: { fields } });
  const run = (decisions) => resolveFields(job, p, policy, { decisions });
  const pending = run([]);
  assert.deepEqual(
    pending.map((r) => r.state),
    ['ask', 'inactive', 'inactive', 'inactive']
  );
  const yes = run([decisionFor(pending[0].question, true)]);
  assert.deepEqual(
    yes.map((r) => r.state),
    ['filled', 'ask', 'ask', 'inactive']
  );
  const no = run([decisionFor(pending[0].question, false)]);
  assert.deepEqual(
    no.map((r) => r.state),
    ['filled', 'inactive', 'inactive', 'ask']
  );
  assert.notEqual(yes[2].question.key, no[3].question.key);
});
