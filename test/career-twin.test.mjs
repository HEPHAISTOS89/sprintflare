import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createBridge,
  clientConfig,
  setupClient,
  normalize,
  sanitizeCareerText,
  detectLanguagePreference,
  extractAntiPreferences,
  discoverLocalSources,
  syncCareerTwin,
  suggestPersonas,
} from '../src/index.mjs';
import { demoPolicy, exampleJob } from '../src/simulation/fixtures.mjs';
import { setup, temp, write } from './support.mjs';

function initGitRepo(dir, commits, remoteUrl = null) {
  mkdirSync(dir, { recursive: true });
  const git = (args, env = {}) =>
    execFileSync('git', ['-c', 'init.defaultBranch=main', ...args], {
      cwd: dir,
      env: { ...process.env, ...env },
      stdio: 'pipe',
    });
  git(['init']);
  if (remoteUrl) git(['remote', 'add', 'origin', remoteUrl]);
  for (const c of commits) {
    for (const [file, content] of Object.entries(c.files || { 'README.md': '# repo\n' })) {
      write(join(dir, file), content);
    }
    git(['add', '-A']);
    git(['commit', '-m', c.message || 'init'], {
      GIT_AUTHOR_NAME: c.name,
      GIT_AUTHOR_EMAIL: c.email,
      GIT_COMMITTER_NAME: c.name,
      GIT_COMMITTER_EMAIL: c.email,
    });
  }
}

test('Confidentiality Firewall redacts secrets while Negative Memory and resume language extract accurately', () => {
  const dirty = [
    'I use Python, Rust, Docker.',
    'API key sk-proj-1234567890abcdefghijklmnop and token ghp_1234567890abcdefghij1234567890.',
    'DB: postgres://admin:supersecret@db.internal:5432/prod',
    'Je ne veux plus faire de PHP.',
    "Pas d'ESN.",
    'Remote only.',
    'Pas en dessous de 80000 € / an.',
    'Je préfère un CV en français.',
  ].join('\n');

  const { text, redactedSecrets } = sanitizeCareerText(dirty);
  assert.ok(redactedSecrets >= 3);
  assert.equal(text.includes('sk-proj-'), false);
  assert.equal(text.includes('ghp_'), false);
  assert.equal(text.includes('supersecret'), false);

  const anti = extractAntiPreferences(dirty);
  assert.ok(anti.avoidSkills.includes('PHP'));
  assert.ok(anti.avoidCompanies.includes('ESN'));
  assert.equal(anti.workMode, 'remote');
  assert.deepEqual(anti.payFloor, { value: 80000, currency: 'EUR', period: 'year' });
  assert.equal(detectLanguagePreference('Je préfère un CV en français.'), 'fr');
  assert.equal(detectLanguagePreference('I prefer a German resume.'), 'de');
});

test('Auto-Discovery scans Claude/Codex/Cursor memories, multi-email Git repos and local CVs with org confidentiality tagging', (t) => {
  const fakeHome = temp(t);
  write(
    join(fakeHome, '.claude/CLAUDE.md'),
    'I use TypeScript, Rust, PostgreSQL.\nJe préfère un CV en français.\nToken: ghp_1234567890abcdefghij1234567890\n'
  );
  write(
    join(fakeHome, '.codex/memories/career.md'),
    '- Je ne veux plus faire de PHP.\n- Remote only.\n- Minimum 90000 EUR / year.\n'
  );
  write(join(fakeHome, '.cursor/rules/prefs.mdc'), 'I work with Docker and Redis.\n');
  write(join(fakeHome, '.ssh/id_rsa'), 'PRIVATE SECRET SHOULD NEVER BE SCANNED');
  write(join(fakeHome, 'Documents/Jordan_CV_2026.pdf'), '%PDF-1.4 fake');

  const profile = {
    name: 'Jordan Rivera',
    email: 'jordan@personal.dev',
    links: { github: 'https://github.com/jordanr' },
    skills: ['Python'],
    entries: [],
    languages: [{ name: 'French', level: 'fluent' }],
    preferences: { avoid: [] },
  };

  // Repo 1: Personal repo committed with a SECONDARY school email (not primary profile email!)
  initGitRepo(
    join(fakeHome, 'Developer/personal-api'),
    [
      {
        name: 'Jordan Rivera',
        email: 'j.rivera@university.edu',
        files: {
          'src/index.ts': 'export const ok = true;\n',
          'Dockerfile': 'FROM node:24\n',
          'package.json': JSON.stringify({ dependencies: { pg: '^8.0.0' } }),
        },
      },
    ],
    'https://github.com/jordanr/personal-api.git'
  );

  // Repo 2: Corporate org repo where candidate committed with a work email + colleague also committed
  initGitRepo(
    join(fakeHome, 'Developer/corp-platform'),
    [
      {
        name: 'Colleague Dev',
        email: 'colleague@bigcorp.com',
        files: { 'main.py': 'print(1)\n' },
      },
      {
        name: 'Jordan Rivera',
        email: 'jrivera@bigcorp.com',
        files: { 'worker.py': 'print(2)\n' },
      },
    ],
    'git@github.com:bigcorp-internal/platform.git'
  );

  // Repo 3: Someone else's cloned repo -> must NOT be attributed to the candidate!
  initGitRepo(
    join(fakeHome, 'Developer/other-oss'),
    [{ name: 'Linus Other', email: 'other@example.org', files: { 'app.go': 'package main\n' } }],
    'https://github.com/someoneelse/other-oss.git'
  );

  const disc = discoverLocalSources({
    homeDir: fakeHome,
    extraEmails: ['j.rivera@university.edu'],
    profile,
  });

  assert.equal(disc.memories.length, 3);
  assert.equal(disc.firewall.redactedSecrets, 1);
  assert.equal(disc.resumes.length, 1);
  assert.equal(disc.resumes[0].name, 'Jordan_CV_2026.pdf');

  // Multi-email + name matching attributed personal-api AND corp-platform, and skipped other-oss!
  assert.equal(disc.projects.length, 2);
  const personal = disc.projects.find((p) => p.name === 'personal-api');
  const corp = disc.projects.find((p) => p.name === 'corp-platform');
  assert.ok(personal);
  assert.ok(personal.matchedEmails.includes('j.rivera@university.edu'));
  assert.equal(personal.confidentiality, 'personal-public-candidate');
  assert.ok(personal.skills.includes('TypeScript'));
  assert.ok(personal.skills.includes('Docker'));

  assert.ok(corp);
  assert.equal(corp.candidateCommits, 1);
  assert.equal(corp.totalSampledCommits, 2);
  assert.equal(corp.confidentiality, 'internal-org');
  assert.equal(disc.firewall.internalOrgRepos, 1);

  assert.ok(disc.signals.skills.includes('Rust'));
  assert.ok(disc.signals.avoidSkills.includes('PHP'));
  assert.equal(disc.signals.workMode, 'remote');
  assert.deepEqual(disc.signals.languages, ['fr']);

  const personas = suggestPersonas({ profile, policy: { countries: ['FR'] }, discovery: disc });
  assert.ok(personas.some((p) => p.language === 'fr' && p.paper === 'a4'));
  assert.ok(personas.some((p) => p.role === 'backend'));
});

test('Delta Watch tracks only new or modified local sources and stages Career Twin proposals on consent', (t) => {
  const { w } = setup(t);
  const fakeHome = temp(t);
  const claudeFile = write(
    join(fakeHome, '.claude/CLAUDE.md'),
    'I use Rust and Redis.\nJe préfère un CV en français.\nJe ne veux plus faire de PHP.\n'
  );
  const repoDir = join(fakeHome, 'Developer/mini-service');
  initGitRepo(repoDir, [
    {
      name: w.db.get('profile').name,
      email: 'alt@school.edu',
      files: { 'main.rs': 'fn main() {}\n' },
    },
  ]);

  // 1. Preview without consent writes nothing and flags consentRequired: true
  const preview = syncCareerTwin(w, {
    homeDir: fakeHome,
    extraEmails: ['alt@school.edu'],
    applyConsent: false,
  });
  assert.equal(preview.status, 'consent-required');
  assert.equal(preview.consentRequired, true);
  assert.equal(preview.read,false);
  assert.equal(preview.delta,undefined);
  assert(!JSON.stringify(preview).includes('mini-service'));
  assert.equal(Object.keys(w.db.map('twin-watch')).length, 0);

  // 2. First consented sync saves watermarks and stages proposals
  const first = syncCareerTwin(w, {
    homeDir: fakeHome,
    extraEmails: ['alt@school.edu'],
    applyConsent: true,
    stageProposals: true,
  });
  assert.equal(first.status, 'synced');
  assert.ok(first.stagedProposals >= 2);
  assert.equal(Object.keys(w.db.map('twin-watch')).length, 2);

  // 3. Re-sync with no changes reports 0 new/changed and 2 unchanged
  const second = syncCareerTwin(w, {
    homeDir: fakeHome,
    extraEmails: ['alt@school.edu'],
    applyConsent: true,
  });
  assert.equal(second.delta.newSources.length, 0);
  assert.equal(second.delta.changedSources.length, 0);
  assert.equal(second.delta.unchangedCount, 2);

  // 4. Modify the Claude memory file -> Delta Watch reports ONLY that 1 changed source!
  writeFileSync(claudeFile, 'I use Rust, Redis and Go.\nJe préfère un CV en français.\n');
  const third = syncCareerTwin(w, {
    homeDir: fakeHome,
    extraEmails: ['alt@school.edu'],
    applyConsent: true,
  });
  assert.equal(third.delta.changedSources.length, 1);
  assert.equal(third.delta.unchangedCount, 1);
  assert.ok(third.delta.newSkills.includes('Go'));
});

test('Post-Apply Learning Loop captures reusable live answers from host-browser, promotes them via MCP and surfaces drafts on future roles', async (t) => {
  const j1 = normalize({
    url: 'https://boards.greenhouse.io/exampleco/jobs/500001',
    company: 'ExampleCo',
    title: 'Backend Software Engineer',
    location: 'Berlin, Germany',
    country: 'DE',
    workplace: 'hybrid',
    employment: 'full_time',
    status: 'open',
    login: 'none',
    description: 'Build APIs with Python, PostgreSQL, Docker and REST APIs. Testing preferred.',
    fields: [
      { label: 'Full name', type: 'text', required: true },
      { label: 'Email address', type: 'email', required: true },
      { label: 'Resume', type: 'file', required: true },
    ],
  });
  const j2 = normalize({
    url: 'https://boards.greenhouse.io/otherco/jobs/500002',
    company: 'OtherCo',
    title: 'Backend Software Engineer',
    location: 'Munich, Germany',
    country: 'DE',
    workplace: 'hybrid',
    employment: 'full_time',
    status: 'open',
    login: 'none',
    description: 'Build APIs with Python, PostgreSQL, Docker and REST APIs. Testing preferred.',
    fields: [
      { label: 'Full name', type: 'text', required: true },
      { label: 'Email address', type: 'email', required: true },
      { label: 'Resume', type: 'file', required: true },
    ],
  });

  const { w } = setup(t, {
    jobs: [j1, j2],
    policy: { ...demoPolicy(), level: 4, countries: ['DE'], employment: 'any', period: undefined },
  });
  await w.resume(j1.id);
  await w.resume(j2.id);

  const server = createBridge(w, { bound: true, hostBrowser: true, careerTwin: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'claude-host', version: '1.0' },{capabilities:{elicitation:{form:{}}}});
  client.setRequestHandler(ElicitRequestSchema, async ({params}) => ({
    action:'accept',content:{decision:params.requestedSchema.properties.decision.enum[1]}
  }));
  await server.connect(b);
  await client.connect(a);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = async (name, args = {}) => {
    const res = await client.callTool({ name: 'career_' + name, arguments: args });
    assert.notEqual(res.isError, true, name + ' failed: ' + res.content[0].text);
    return JSON.parse(res.content[0].text);
  };

  const caps = await call('capabilities');
  assert.equal(caps.execution.careerTwin, true);

  // Apply to Job 1 with 1 reusable live question (notice period) + 1 one-off essay question
  const prep1 = await call('browser_prepare', { id: j1.id });
  const plan1 = await call('browser_plan', {
    id: j1.id,
    stamp: prep1.stamp,
    observedUrl: prep1.target.url,
    identity: { browser: 'chrome', profileEmailStatus: 'matched', sessionSource: 'active-chrome-profile' },
    authState: 'public',
    fields: [
      {key:'name',label:'Full name',type:'text',required:true},
      {key:'cv',label:'Resume',type:'file',required:true},
      { key: 'email', label: 'Email address', type: 'email', required: true },
      { key: 'notice', label: 'What is your notice period?', type: 'text', required: true },
      { key: 'why', label: 'Why do you want to work at ExampleCo?', type: 'long', required: true },
    ],
    candidateAnswers: [
      { key: 'notice', value: '1 month' },
      { key: 'why', value: 'Strong distributed systems team' },
    ],
  });
  const verify1 = await call('browser_verify', {
    id: j1.id,
    stamp: prep1.stamp,
    planDigest: plan1.planDigest,
    observedUrl: plan1.observedUrl,
    attachmentVerified: true,
    formValid: true,
    settledFields: [
      {key:'name',value:w.db.get('profile').name},
      {key:'cv',value:'attached',filename:'Resume.pdf',sha256:prep1.document.sha256},
      { key: 'email', value: w.db.get('profile').email },
      { key: 'notice', value: '1 month' },
      { key: 'why', value: 'Strong distributed systems team' },
    ],
  });
  await call('browser_commit', {
    id: j1.id,
    submitToken: verify1.submitToken,
    phase: 'lock',
    confirmedByCandidate: true,
  });
  const finished = await call('browser_commit', {
    id: j1.id,
    submitToken: verify1.submitToken,
    phase: 'finish',
    outcome: 'portal-receipt',
  });

  // Only the reusable notice period is proposed for promotion (NOT the one-off essay!)
  assert.equal(finished.learnings.length, 1);
  assert.equal(finished.learnings[0].kind, 'start');
  assert.equal(finished.learnings[0].value, '1 month');

  // Promote it via career_twin_promote
  const promoted = await call('twin_promote', { ids: [finished.learnings[0].id] });
  assert.equal(promoted.promoted.length, 1);
  assert.equal(promoted.remainingPending, 0);

  // On Job 2, the same live question surfaces the promoted value as a draft suggestion!
  const prep2 = await call('browser_prepare', { id: j2.id });
  const plan2 = await call('browser_plan', {
    id: j2.id,
    stamp: prep2.stamp,
    observedUrl: prep2.target.url,
    identity: { browser: 'chrome', profileEmailStatus: 'matched', sessionSource: 'active-chrome-profile' },
    authState: 'public',
    fields: [{ key: 'notice', label: 'What is your notice period?', type: 'text', required: true }],
  });
  assert.equal(plan2.ask.length, 1);
  assert.deepEqual(plan2.ask[0].draft, { value: '1 month', source: 'twin-memory' });  const old=w.db.values('twin-memory')[0];  w.db.write('test.expire',()=>w.db.set('twin-memory',old.id,{...old,validUntil:'2020-01-01T00:00:00Z'}));  const expired=await call('browser_plan',{id:j2.id,stamp:prep2.stamp,observedUrl:prep2.target.url,    identity:{browser:'edge',profileEmailStatus:'matched',sessionSource:'active-profile'},    fields:[{key:'notice',label:'What is your notice period?',type:'text',required:true}]});  assert(!expired.ask[0].draft);
});

test('Career Twin CLI config and setup kit probe verify --career-twin and refuse read-only or onboarding', async (t) => {
  const { home } = setup(t, { jobs: [exampleJob()] });
  assert.throws(() => clientConfig('codex', home, { bind: true, 'read-only': true, 'career-twin': true }));
  assert.throws(() => clientConfig('codex', home, { bind: true, onboard: true, 'career-twin': true }));
  assert.throws(() => clientConfig('codex', home, { 'career-twin': true }));

  const cfg = clientConfig('codex', home, { bind: true, 'career-twin': true });
  assert.match(cfg, /"--career-twin"/);

  const out = join(temp(t), 'CareerTwinKit');
  const kit = await setupClient('codex', out, home, { 'career-twin': true });
  assert.equal(kit.checked.sampleRead, true);
  assert.ok(kit.checked.localWrites.includes('career_twin_sync'));
  assert.ok(kit.checked.localWrites.includes('career_twin_promote'));
});

import { twinScope, extractPromotableLearnings } from '../src/profile/career-twin.mjs';

test('Twin draft scope separates contract, employer, country, pay basis, revisions and temporal meaning',t=>{
  const {w}=setup(t);
  const state=w.state();
  const job={id:'a',version:'1',title:'Product Analyst',company:'A',country:'US',employment:'internship'};
  const field={label:'Annual compensation',unit:'year',currency:'USD',type:'number'};
  const stamp=twinScope(state,job,field);
  assert(stamp);
  for(const patch of [{employment:'contract'},{company:'B'},{country:'DE'},{version:'2'}])
    assert.notEqual(twinScope(state,{...job,...patch},field),stamp);
  for(const patch of [{unit:'hour'},{currency:'EUR'}])
    assert.notEqual(twinScope(state,job,{...field,...patch}),stamp);
  assert.equal(twinScope(state,job,{...field,unit:undefined}),null);
  assert.notEqual(twinScope({...state, decisions:[{corrected:true}]},job,field),stamp);
  assert.notEqual(twinScope({...state,workspaceId:'other'},job,field),stamp);
  const facts=extractPromotableLearnings(['Do you need sponsorship now?','Do you need sponsorship in the future?']
    .map(label=>({label,scope:stamp,value:'No'})),job);
  assert.equal(facts.length,2);
  assert.notEqual(facts[0].id,facts[1].id);
  assert.equal(extractPromotableLearnings([{label:'Annual compensation',value:'50000'}],job).length,0);
});
