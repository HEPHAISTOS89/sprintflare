import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { catalog, searchPlan, readMap, collectMap } from '../src/discovery/sources.mjs';
import { rotation, collectBoards, sourceStats } from '../src/discovery/collection.mjs';
import { boardURL, replayBoard } from '../src/discovery/boards.mjs';
import { importListings, normalize, uniqueListings } from '../src/discovery/jobs.mjs';
import { criteria, evaluate, mandatoryBounds } from '../src/campaign/evaluate.mjs';
import { campaign, safeDetail } from '../src/campaign/engine.mjs';
import { exampleJob, sample } from '../src/simulation/fixtures.mjs';
import { setup, write, temp } from './support.mjs';
import { now } from '../src/common/safety.mjs';
const strong =
  'Build a reliable shipment service, review incidents and maintain data quality. Required: Python and SQL. Preferred: Docker.';
const weak =
  'Build a reliable shipment service, review incidents and maintain data quality. Preferred: Python, R, Rust, Machine learning, C++, Excel, Java.';
const job = (id, description = strong, login = 'none', title = 'Backend Engineer') =>
  exampleJob(0, { id, questions: false, changes: { company: 'Fiction ' + id, login, title, description } });
const profile = sample();
const decide = (description, title = 'Backend Engineer', policy = {}) =>
  evaluate(
    job(1, description, 'none', title),
    profile,
    criteria({ prefer: { titles: ['Backend Engineer'] }, references: 'exclude-required', ...policy })
  );
test('B01 B02 local index reconciles counts, rights, routing, paging and snapshot immutability', () => {
  const a = catalog();
  assert.equal(a.total - a.counts.personio, 24133);
  assert.equal(a.counts.personio, 4341);
  assert.equal(a.license, 'CC BY 4.0');
  assert.equal(a.revision, 'bbbdcc62ebb025d089e1a3fcf8dc863130cc201d');
  assert.equal(a.rows[0].validatedAt, null);
  a.rows[0].spec.company = 'tampered';
  assert.notEqual(catalog().rows[0].spec.company, 'tampered');
  assert.notDeepEqual(catalog().rows, catalog({ offset: a.next }).rows);
  const n = catalog({ query: 'nvidia', provider: 'workday' }).rows.find((r) => r.spec.board === 'nvidia');
  assert.equal(new URL(boardURL(n.spec)).hostname, n.domain);
  assert.throws(() => boardURL({ ...n.spec, region: 'eu' }));
});
test('B04 Map bounded operator plan only, throttle, unreachable, identity, no inferred closure', async (t) => {
  const { w } = setup(t);
  const id = 'jc_' + '1'.repeat(24);
  const card = {
    id,
    title: 'Sample',
    employer: { name: 'Employer' },
    url: 'https://jobs.lever.co/company/123',
  };
  const respond = (rows) => async (url, init) => {
    assert.equal(new URL(url).hostname, 'mcp.career-ops.org');
    const args = JSON.parse(init.body).params.arguments;
    assert.deepEqual(args, args.ids ? { ids: [id] } : { query: 'accountant', limit: 10 });
    return Response.json({ id: 1, result: { structuredContent: { results: rows } } });
  };
  const plan = { query: 'accountant' };
  await assert.rejects(readMap({ ...plan, context: 'Notes' }));
  await assert.rejects(readMap({ ids: [id] }));
  assert.equal((await readMap(plan, {}, async () => new Response('', { status: 429 }))).state, 'throttled');
  assert.equal(
    (
      await readMap(plan, {}, () => {
        throw Error('offline');
      })
    ).state,
    'unavailable'
  );
  const a = await collectMap(w, plan, respond([card]));
  assert.equal(a.imported.added, 1);
  const b = await collectMap(w, { ids: [id] }, respond([{ ...card, url: card.url + '4' }]));
  assert.equal(b.rejected, 1);
  assert.equal(b.missing.length, 1);
  assert.equal(w.db.get('jobs', w.db.get('mapIds')[id]).status, 'unknown');
});
test('B05 Personio language variants, visibility, stable IDs, malformed XML and entity refusal', async () => {
  const spec = { board: 'unit', provider: 'personio', company: 'Unit' };
  const doc =
    '<workzag-jobs><position><id>43</id><name>Tester</name><jobDescriptions><jobDescription><value><![CDATA[Build dashboards]]></value></jobDescription></jobDescriptions></position><position><id>44</id><name>Closed</name><status>closed</status></position><position><id>4</id></position></workzag-jobs>';
  const en = await replayBoard({ ...spec, language: 'en' }, doc, { listed: true });
  const de = await replayBoard({ ...spec, language: 'de' }, doc.replace('Tester', 'Prüfer'));
  assert.equal(en.jobs.length, 1);
  assert.equal(en.failures.length, 1);
  assert.equal(en.jobs[0].id, de.jobs[0].id);
  assert.equal(en.jobs[0].description, 'Build dashboards');
  assert.equal(en.jobs[0].status, 'open');
  assert.equal(de.jobs[0].status, 'unknown');
  for (const invalid of ['<jobs>', '<!DOCTYPE jobs><jobs/>', '<html/>'])
    await assert.rejects(replayBoard(spec, invalid));
});
test('B06 B07 local employer imports pin origins, preserve ambiguity, expiry and link identity', (t) => {
  const dir = temp(t),
    origin = 'https://work.example.org',
    url = origin + '/jobs/7';
  const ingest = (body, ext = 'xml') => importListings(write(join(dir, 'feed.' + ext), body), origin);
  const xml = ingest('<urlset><url><loc>' + url + '</loc></url></urlset>');
  const atom = ingest('<feed><entry><link href="' + url + '"/><title>Role</title></entry></feed>', 'atom');
  const rss = ingest(
    '<rss><channel><item><title>Role</title><link>' + url + '</link></item></channel></rss>',
    'rss'
  );
  assert.equal(uniqueListings([...xml, ...atom, ...rss]).jobs.length, 1);
  assert.throws(() => ingest('<urlset><url><loc>https://elsewhere.example.org/</loc></url></urlset>'));
  const html = (data) =>
    '<script type="application/ld+json">' +
    JSON.stringify({ '@type': 'JobPosting', title: 'Role', url, ...data }) +
    '</script>';
  assert.throws(() => ingest(html({}), 'html'));
  const [j] = ingest(
    html({
      hiringOrganization: { name: 'Company' },
      description: strong,
      validThrough: '2020-01-01',
      jobLocation: ['US', 'CA'].map((addressCountry) => ({ address: { addressCountry } })),
    }),
    'html'
  );
  assert.equal(j.country, '');
  assert.equal(j.status, 'unknown');
  assert.equal(evaluate(j, profile, criteria({})).band, 'excluded');
  for (const rows of [
    ingest(url, 'txt'),
    ingest('url,title,company\n' + url + ',Role,Unit', 'csv'),
    ingest([{ title: 'Role', company: 'Unit', url }], 'json'),
  ])
    assert.equal(rows[0].id, j.id);
});
test('B08 search hints preserve constraints and isolate adjacent tracks without GitHub', () => {
  for (const [title, term] of [
    ['Software Engineer', 'Backend Engineer'],
    ['Product Manager', 'Associate Product Manager'],
    ['Accountant', 'Accounting Associate'],
  ]) {
    const p = criteria({
      titles: [title],
      locations: ['Berlin'],
      searchLanguage: 'de',
      searchLevel: 'graduate',
      period: 'Summer 2027',
    });
    const a = searchPlan(p);
    assert.deepEqual(a.strict, [title]);
    assert(a.groups[0].terms.includes(term));
    assert.equal(a.language, 'de');
    assert.equal(a.level, 'graduate');
    assert.equal(a.groups[0].explore.length, 0);
    assert(searchPlan(p, { adjacent: true }).groups[0].explore.length);
  }
});
const board = (i) => ({ provider: 'greenhouse', company: 'Sample ' + i, board: 'unit' + i });
const fake = async (url) => {
  const slug = url.split('/boards/')[1].split('/')[0];
  return {
    jobs: Array.from({ length: slug === 'unit0' ? 12 : 1 }, (_, i) => ({
      title: 'Engineer',
      id: 1000 * Number(slug.slice(4)) + i + 1,
      absolute_url:
        'https://job-boards.greenhouse.io/' + slug + '/jobs/' + (1000 * Number(slug.slice(4)) + i + 1),
      content: strong,
    })),
  };
};
test('B09 B10 fair waves persist across restart, omit duplicates, rotate after failure, no audit writes', async (t) => {
  const { w, home } = setup(t, { jobs: [] }),
    specs = Array.from({ length: 30 }, (_, i) => board(i));
  assert.equal(rotation(specs, ['Sample 29'])[0].board, 'unit29');
  const first = await collectBoards(w, specs, { limit: 25 }, fake);
  assert.equal(first.nextBoard, 25);
  assert(first.truncated);
  assert.equal(first.imported.added, 25);
  assert.equal(first.bySource[0].uniqueRelevantPerRequest, null);
  assert.equal(w.db.values('jobs').filter((j) => j.company === 'Sample 0').length, 1);
  const resumed = new w.constructor(home);
  t.after(() => resumed.close());
  const second = await collectBoards(resumed, specs, { limit: 25 }, fake);
  assert.equal(second.boards[0].board, 'unit25');
  assert.equal(second.imported.added, 6);
  const before = resumed.db.revision();
  await collectBoards(resumed, specs, { limit: 25, auditOnly: true }, fake);
  assert.equal(resumed.db.revision(), before);
  let calls = 0;
  const paused = await collectBoards(resumed, specs, { limit: 25 }, () => {
    calls++;
    throw Error('HTTP 429');
  });
  assert.equal(calls, 1);
  assert.equal(paused.partial, true);
  assert(paused.paused.includes('greenhouse'));
  assert.equal(resumed.db.values('jobs').length, 31);
  await assert.rejects(
    collectBoards(resumed, specs, { limit: 25 }, async (url) => {
      if (calls++ === 1) resumed.policy({ level: 0 }, true);
      return fake(url);
    })
  );
  assert.equal(resumed.db.values('jobs').length, 31);
});
test('B10 Lever page cursor advances only with successful import', async (t) => {
  const { w } = setup(t, { jobs: [] });
  const urls = [];
  const read = async (url) => {
    urls.push(url);
    return urls.length > 1
      ? []
      : Array.from({ length: 100 }, (_, i) => ({
          text: 'Engineer',
          hostedUrl: 'https://jobs.lever.co/sample/' + i,
          id: String(i),
          descriptionPlain: strong,
        }));
  };
  const scan = () =>
    collectBoards(w, [{ provider: 'lever', board: 'sample', company: 'Sample' }], { pages: 1 }, read);
  assert((await scan()).partial);
  await scan();
  assert.match(urls[1], /skip=100/);
});
test('B11 unknown labels are not negative, overlap is not incremental yield', () => {
  const rows = [
    { id: 'a', new: true, open: true, ms: 12 },
    { id: 'b', open: true, overlap: true, ms: 15 },
  ];
  assert.equal(sourceStats(rows, new Map(), 2).uniqueRelevantPerRequest, null);
  const s = sourceStats(
    rows,
    new Map([
      ['a', true],
      ['b', true],
    ]),
    2
  );
  assert.equal(s.uniqueRelevantPerRequest, 0.5);
  assert.equal(s.firstRelevantMs, 12);
  assert.equal(s.overlap, 1);
});
test('C01 native IDs override stray Greenhouse IDs and legacy holds cannot reopen', (t) => {
  const { w } = setup(t, { jobs: [] });
  const row = (i) => ({
    title: 'Role',
    company: 'Example',
    url: 'https://jobs.lever.co/example/00000000-1111-4000-8000-00000000000' + i,
  });
  const tagged = (i) => normalize({ ...row(i), url: row(i).url + '?gh_jid=42' });
  assert.equal(uniqueListings([tagged(1), tagged(2), normalize(row(1))]).jobs.length, 2);
  assert(tagged(1).previousRoute);
  w.db.write('legacy.fixture', () =>
    w.db.set('tracks', tagged(1).previousRoute, { state: 'verify-attempt' })
  );
  w.ingest([tagged(1)]);
  w.ingest([normalize(row(1))]);
  assert.equal(w.run({ persist: false }).results[0].band, 'quarantine');
  assert.equal(w.db.get('tracks', tagged(1).previousRoute).state, 'verify-attempt');
});
test('C05 references at application, ambiguous timing, later, and differing policy', () => {
  for (const [phrase, band] of [
    ['Three professional references are required.', 'review'],
    ['References required with your application.', 'excluded'],
    ['References required after an interview.', 'priority'],
    ['References are optional.', 'priority'],
  ])
    assert.equal(decide(strong + ' ' + phrase).band, band, phrase);
  assert.equal(
    decide(strong + ' References required to apply.', undefined, { references: 'review' }).band,
    'review'
  );
});
test('D01 D02 D04 unseen conjunctions survive mapping and OR keeps the proven choice', () => {
  const x = decide('Required: Python, QlikView and Teradata. Manage reporting for our new project.');
  assert.equal(x.score, 33);
  assert.equal(x.scoring.mandatory.lower, 1 / 3);
  assert.equal(x.band, 'review');
  assert.equal(
    decide('Required: Python or Teradata. Manage reporting in our project.').scoring.mandatory.lower,
    1
  );
  assert.equal(decide('Our team uses Python. Required: Xylobase and Teradata.').scoring.mandatory.lower, 0);
  assert.equal(decide('We work in Python. No Java is required.').scoring.mandatory, null);
  assert.equal(decide('Our team uses Python. Required: robust incident decision making.').score, null);
  assert.deepEqual(mandatoryBounds(10, 6, 2), {
    groups: 10,
    confirmed: 6,
    contradicted: 2,
    unresolved: 2,
    lower: 0.6,
    upper: 0.8,
  });
  const row = campaign({ jobs: [job(1)], profile, policy: criteria({}) }).results[0];
  assert(!JSON.stringify(safeDetail(row)).includes('reliable shipment'));
});
test('D03 shared technical text cannot wash out conflicting duties or level', () => {
  for (const title of ['Account Executive', 'Product Manager', 'Engineering Manager'])
    assert.equal(decide(strong, title).band, 'review');
  assert.equal(decide(strong, 'Software Engineer').band, 'priority');
  assert.equal(decide(strong, 'Senior Backend Engineer', { searchLevel: 'junior' }).band, 'review');
});
test('D05 E01 E02 quality before access in 49 one-slot duels and retain exploration', () => {
  const routes = ['none', 'unknown', 'existing', 'email', 'new', 'mfa', 'captcha'];
  for (const a of routes)
    for (const b of routes) {
      const jobs = [job(1, strong, a), job(2, weak, b)];
      const results = campaign({
        profile,
        jobs,
        policy: criteria({ level: 1, maxDrafts: 1, includeStretch: true }),
      }).results;
      assert.equal(results.find((r) => r.status === 'prepared').id, jobs[0].id);
    }
  const result = campaign({ profile, jobs: [job(2, weak)], policy: criteria({ level: 1 }) }).results[0];
  assert.equal(result.band, 'stretch');
  assert.equal(result.status, 'deferred');
});
test('F05 G04 independent audit scoped to current evidence and no labels from silence', (t) => {
  const {
    w,
    jobs: [j],
  } = setup(t);
  const first = w.progress().pillars;
  assert.equal(Object.keys(first.metrics).length, 8);
  assert.equal(first.metrics.eligibility.unknown, 1);
  const date = now().slice(0, 10);
  const audit = {
    kind: 'audit',
    scope: first.scope,
    date,
    relevant: 20,
    found: 18,
    annotated: 20,
    extracted: 19,
    correctGroups: 17,
    auditedReuse: 30,
    correctReuse: 29,
    evaluated: 10,
    correctStates: 9,
    allTimeIncluded: true,
  };
  w.record([audit], true);
  assert.equal(w.progress().pillars.metrics.discovery.value, 0.9);
  assert.throws(() => w.record([{ ...audit, found: 21 }], true));
  w.record([{ kind: 'selection', id: j.id, wanted: false, date, reason: 'timing' }], true);
  assert.equal(w.progress().pillars.reasons.timing, 1);
  assert.equal(w.progress().pillars.metrics.discovery.value, null);
  assert.equal(w.progress().pillars.metrics.productivity.value, null);
});
test('D04 only explicit reviewed negative evidence narrows upper bound; ambiguous remainder blocks full coverage', () => {
  const d = decide('Required: Python, XanaduDB and Teradata. Build analytics.', undefined, {
    confirmedGaps: ['Teradata'],
  });
  assert.equal(d.scoring.mandatory.upper, 2 / 3);
  assert.equal(d.requirements.find((r) => r.skill === 'Teradata').proof, 'contradicted');
  assert.equal(decide('Required: Python and complex analytical reasoning.').scoring.mandatory, null);
});
test('B11 F05 new verified yield becomes measurable only after independent labels; correcting a correction works', async (t) => {
  const { w } = setup(t, { jobs: [] });
  await collectBoards(w, [board(1)], {}, fake);
  const [{ id }] = w.db.values('jobs');
  assert.equal(w.sources().metrics.uniqueRelevantPerRequest, null);
  const event = {
    id,
    date: now().slice(0, 10),
    kind: 'selection',
    wanted: true,
    eligible: true,
    prelabelled: true,
  };
  for (const wanted of [true, false, true]) {
    w.record([{ ...event, wanted }], true);
    assert.equal(w.sources().metrics.uniqueRelevantPerRequest, Number(wanted));
  }
  assert.equal(w.record([event], true).duplicates, 1);
  assert.equal(
    sourceStats([{ id, open: true, new: true, ms: 20 }], new Map([[id, true]]), 2, 4).costPerRelevant,
    4
  );
});
