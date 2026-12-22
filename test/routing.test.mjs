import test from 'node:test';
import assert from 'node:assert/strict';
import { candidate, criteria, campaign, resolveFields, realm, safeOverview } from '../src/index.mjs';
import { queueView } from '../src/campaign/queue.mjs';
import { routePlanner, executionOrder } from '../src/campaign/routing.mjs';
import { sample, exampleJob } from '../src/simulation/fixtures.mjs';
import { contactLinks } from '../src/resume/links.mjs';

const profile = sample(),
  policy = criteria({ level: 1 });
const mk = (id, login, extra = {}) =>
  exampleJob(0, { id, questions: false, changes: { company: 'Studio ' + id, login, ...extra } });
const lanes = ['new', 'existing', 'email', 'unknown', 'none', 'captcha', 'mfa'];
const at = new Date().toISOString();
const state = {
  profile,
  policy,
  jobs: lanes.map((v, i) => mk(i, v)),
  work: {},
  workspaceId: 'ws',
  inputRevision: 7,
  at,
};
test('direct forms get the first draft budget without manipulating match scores or shortlist rank', () => {
  const baseline = campaign(state);
  const direct = state.jobs[4];
  const limited = campaign({ ...state, policy: criteria({ ...policy, maxDrafts: 1 }) });
  assert.equal(limited.stats.prepared, 1);
  assert.equal(limited.results.find((x) => x.id === direct.id).status, 'prepared');
  assert.deepEqual(
    limited.results.map((x) => [x.id, x.score]),
    baseline.results.map((x) => [x.id, x.score])
  );
  assert.equal(safeOverview(limited).items.find((x) => x.id === direct.id).lane, 'direct');
  assert.equal(queueView(state, {}, baseline).items[0].lane, 'direct');
  assert.equal(baseline.stats.externalWrites, 0);
});
test('opt-out keeps ranked execution, and a known login is not a verified session', () => {
  const ordered = executionOrder(
    ['register', 'session', 'direct', 'inspect', 'sign-in'].map((lane) => ({ lane })),
    policy
  );
  assert.deepEqual(
    ordered.map((r) => r.lane),
    ['direct', 'session', 'inspect', 'sign-in', 'register']
  );
  const policyByRank = criteria({ executionOrder: 'ranked' });
  const run = campaign({ ...state, policy: policyByRank });
  assert.deepEqual(
    queueView({ ...state, policy: policyByRank }, {}, run).items.map((q) => q.id),
    run.results.map((x) => x.id)
  );
  assert.throws(() => criteria({ executionOrder: 'ignore-gates' }));
  assert.equal(routePlanner()(state.jobs[1]), 'sign-in');
});
test('session priority is constrained to the current tenant, identity, expiration and nonconflicting state', () => {
  const job = state.jobs[1],
    a = {
      ...realm(job),
      browser: 'chrome',
      identity: 'applicant',
      session: 'active',
      expires: '2099-01-01T00:00:00Z',
    };
  const planner = (accounts) =>
    routePlanner({ browsers: ['chrome'], connectors: ['browser'], accounts }, at);
  assert.equal(planner([a])(job), 'session');
  assert.equal(planner([a])({ ...job, company: 'Another tenant' }), 'sign-in');
  assert.equal(planner([{ ...a, expires: '2000-01-01T00:00:00Z' }])(job), 'sign-in');
  assert.equal(planner([a, { ...a, identity: 'someone_else' }])(job), 'handoff');
  assert.equal(planner([a])({ ...job, login: 'mfa' }), 'handoff');
  assert.equal(planner([a])({ ...job, login: 'unknown' }), 'inspect');
});
test('neither priority nor duplicate URLs can revive a held or reported requisition', () => {
  const j = mk(321, 'none', { requisition: 'D-789' });
  const alt = mk(322, 'existing', { requisition: 'D-789', company: j.company });
  const batch = campaign({
    ...state,
    jobs: [j, alt],
    tracks: { [alt.id]: { state: 'verify-attempt' } },
  });
  assert.equal(batch.stats.prepared, 0);
  assert.equal(batch.results.find((x) => x.id === j.id).status, 'review');
  assert.equal(queueView(state, {}, batch).items.length, 0);
});
const links = {
  portfolio: 'https://work.example.org/',
  github: 'https://github.com/demo',
  linkedin: 'https://www.linkedin.com/in/demo',
};
const fields = (labels, pref = {}, custom = links) => {
  const p = candidate({
    ...profile,
    links: custom,
    preferences: { optionalFields: 'useful-links', ...pref },
  });
  return resolveFields(
    mk(11, 'none', {
      fields: labels.map((l) => ({
        type: 'text',
        required: false,
        ...(typeof l === 'string' ? { label: l } : l),
      })),
    }),
    p,
    policy
  );
};
test('generic links follow candidate preference then defaults, reserve typed fields and never duplicate', () => {
  const items = fields(['Relevant website', 'Website 2', 'Website 3', 'LinkedIn Profile']);
  assert.deepEqual(
    items.map((i) => i.value),
    [links.portfolio, links.github, undefined, links.linkedin]
  );
  assert.deepEqual(
    fields(['Relevant websites', 'Website or Github']).map((i) => i.value),
    [links.portfolio, links.github]
  );
  assert.equal(fields(['Github / Other Professional Sites'])[0].value, links.portfolio);
  assert.equal(fields(['Website/GitHub'], {}, { linkedin: links.linkedin })[0].state, 'skipped');
  const order = ['github', 'portfolio'];
  assert.deepEqual(
    fields(['Website', 'Additional website', 'Website'], { linkOrder: order }).map((i) => i.value),
    [links.github, links.portfolio, links.linkedin]
  );
  assert.equal(contactLinks(links, () => false, order)[0].href, links.github);
  assert.equal(fields(['GitHub or portfolio link', 'LinkedIn'])[0].value, links.portfolio);
  assert.equal(fields(['Website', 'Portfolio', 'LinkedIn'])[0].value, links.github);
  assert.equal(fields(['Website'], {}, { github: links.github })[0].value, links.github);
  assert.equal(fields(['LinkedIn'], { linkOrder: order })[0].value, links.linkedin);
});
test('active website allocation respects required slots, length, typed repeats and hidden controls', () => {
  const only = { portfolio: links.portfolio };
  const req = { label: 'Website', required: true };
  const mandatory = fields(['Website', req], {}, only);
  assert.deepEqual(mandatory.map((x) => x.state), ['skipped', 'filled']);
  assert.equal(mandatory[1].value, links.portfolio);
  const typed = fields(['Portfolio', 'Portfolio', { ...req, label: 'Portfolio' }]);
  assert.deepEqual(typed.map((x) => x.state), ['skipped', 'skipped', 'filled']);
  assert.deepEqual(fields([req, req], {}, only).map((x) => x.state), ['filled', 'manual']);
  const hidden = fields([req, { ...req, label: 'Name' },
    { ...req, label: 'Portfolio', when: { field: 1, equals: 'Different' } }]);
  assert.equal(hidden[0].value, links.portfolio);
  assert.equal(hidden[2].state, 'inactive');
  const conditional = fields([req, { ...req, label: 'GitHub', when: { field: 0, equals: links.portfolio } },
    { ...req, label: 'LinkedIn', when: { field: 1, equals: links.github } }]);
  assert.deepEqual(conditional.map((x) => x.value), [links.portfolio, links.github, links.linkedin]);
  const long = { ...links, portfolio: 'https://work.example.org/long-example' };
  assert.equal(fields([{ ...req, limit: links.github.length }], {}, long)[0].value, links.github);
  assert.equal(fields([{ ...req, type: 'checkbox', label: 'GitHub' }])[0].state, 'manual');
  const alias = { portfolio: links.portfolio, github: links.portfolio.slice(0, -1) };
  assert.equal(fields(['Website', 'GitHub'], {}, alias).filter((x) => x.value).length, 1);
  assert.equal(fields(Array(150).fill('Website')).filter((x) => x.value).length, 3);
});

test('website optimum matches exhaustive assignment on three control forms, independently of field order', () => {
  const options = [
    ['Website', Object.keys(links)], ['LinkedIn', ['linkedin']], ['GitHub', ['github']],
    ['Portfolio', ['portfolio']], ['Website / GitHub', ['portfolio', 'github']],
  ].flatMap(([label, names]) => [false, true].map((required) => ({ label, names, required })));
  // Every admissible assignment, including blanks. Compare the four
  // priorities lexicographically, without using the implementation score.
  const tally = (inputs, chosen) => {
    const counts = [0, 0, 0, 0];
    inputs.forEach(({ required, names }, i) => {
      if (!chosen[i]) return;
      assert.ok(names.includes(chosen[i]));
      counts[required ? 0 : 2]++;
      if (names.length === 1) counts[required ? 1 : 3]++;
    });
    return counts.join('');
  };
  for (const a of options) for (const b of options) for (const c of options) {
    const inputs = [a, b, c];
    let best = '0000';
    function visit(chosen) {
      if (chosen.length === inputs.length) {
        const result = tally(inputs, chosen);
        if (result > best) best = result;
        return;
      }
      for (const value of [null, ...inputs[chosen.length].names])
        if (!value || !chosen.includes(value)) visit([...chosen, value]);
    }
    visit([]);
    const actual = fields(inputs.map(({ label, required }) => ({ label, required })));
    const names = actual.map((x) => x.source?.split('.').at(-1));
    assert.equal(new Set(names.filter(Boolean)).size, names.filter(Boolean).length);
    assert.equal(tally(inputs, names), best);
  }
});

test('no optional permission, no URL guess, no sensitive substitutes or external actions', () => {
  assert.equal(fields(['Website'], { optionalFields: 'required-only' })[0].state, 'skipped');
  assert.equal(fields(['GitHub or portfolio link'], {}, { linkedin: links.linkedin })[0].state, 'skipped');
  assert.equal(fields(['Portfolio'], {}, { github: links.github })[0].state, 'skipped');
  assert.equal(fields(['Website'], { avoid: ['work.example.org'] })[0].value, links.github);
  assert.equal(fields([{ label: 'Relevant website', required: true }], {}, {})[0].state, 'manual');
  assert.equal(fields([{ label: 'Website', protection: 'personal' }])[0].state, 'skipped');
  assert.equal(fields(['Your current employer website'])[0].state, 'skipped');
  assert.throws(() => fields(['Website'], { linkOrder: ['github', 'github'] }));
});

test('required references exclude even a high fit before allocation, preview or account work', () => {
  for (const label of [
    'Reference 1: email',
    'Please supply two professional references',
    'Academic referee name',
    'Letter of recommendation',
    'Coordonnées de deux références',
    'References',
    'Recommender phone',
  ]) {
    const job = mk(21, 'new', {
      fields: [
        { label, required: true },
        { label: 'Email', required: true },
      ],
    });
    const result = campaign({
      ...state,
      jobs: [job],
      policy: criteria({ level: 4, references: 'exclude-required' }),
      previews: { [job.id]: job.version },
    });
    const [r] = result.results;
    assert.equal(r.status, 'excluded', label);
    assert.match(r.reason, /References required/);
    assert.deepEqual(r.fields, []);
    assert.equal(result.stats.prepared, 0);
    assert.equal(result.stats.questionOccurrences, 0);
    assert.equal(r.journey, undefined);
    const review = campaign({ ...state, jobs: [job], policy: criteria({ references: 'review' }) });
    assert.equal(review.results[0].band, 'review');
    assert.ok(review.results[0].evaluation.issueCodes.includes('references'));
  }
  assert.throws(() => criteria({ references: 'auto-share' }));
});
test('posting-level requirements are binding, not future checks, legal notices or software references', () => {
  for (const [text, block] of [
    ['To apply, submit two references with your CV.', true],
    ['Two reference letters are required to apply.', true],
    ['Please include the names and emails of three referees.', true],
    ['Pour postuler, joindre deux lettres de recommandation.', true],
    ['No references are required to apply.', false],
    ['At the offer stage, three reference checks are required.', false],
    ['You must provide references after an offer.', false],
    ['You must include a job reference code on the application.', false],
    ['You must build and provide a reference implementation.', false],
    ['Please provide a resume. References are optional.', false],
  ]) {
    const job = mk(22, 'none', { description: mk(22, 'none').description + ' ' + text });
    const item = campaign({ ...state, policy: criteria({ references: 'exclude-required' }), jobs: [job] }).results[0];
    assert.equal(
      item.evaluation.blocks.some((b) => b.startsWith('References required')),
      block,
      text
    );
  }
});
test('no third party auto-answer and no reusable approval for verification or signature', () => {
  const role = mk(23, 'none', {
    fields: [
      { label: 'Reference email', required: false },
      {
        label: 'I authorize verification of this information and contact of any provided references.',
        required: true,
      },
      { label: 'Are you able to provide references?', required: true },
      { label: 'Referee', required: true, when: { field: 2, equals: 'Yes' } },
      { label: 'Reference #1', required: null },
    ],
  });
  const batch = campaign({ ...state, policy: criteria({ level: 2 }), jobs: [role] });
  assert.equal(batch.results[0].band, 'review');
  const controls = resolveFields(role, profile, policy);
  assert.deepEqual(
    controls.map((f) => f.state),
    ['skipped', 'manual', 'manual', 'inactive', 'manual']
  );
  assert.ok(controls.every((f) => !f.value && !f.question));
  const j = mk(24, 'none', { fields: role.fields.slice(0, 2) });
  assert.ok(!campaign({ ...state, jobs: [j] }).results[0].evaluation.issueCodes.includes('references'));
});
