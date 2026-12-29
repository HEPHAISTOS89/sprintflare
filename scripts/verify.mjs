import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { trace } from './readiness.mjs';
import { root } from '../src/common/safety.mjs';

const checks = {
  sources: ['sources', 'history', 'release-v1'],
  knowledge: ['knowledge', 'evidence', 'questions', 'access', 'background', 'career-twin'],
  campaign: ['evaluation', 'markets', 'form-wave', 'observations', 'routing', 'journey', 'environment', 'delivery', 'pilot'],
  resume: ['resume', 'links', 'adaptation', 'composition'],
  interfaces: ['cli', 'mcp', 'studio', 'execution', 'host-browser'],
  harness: ['harness', 'hosts', 'plugins', 'onboarding', 'first-use'],
  simulation: ['adversarial', 'browser-forms', 'scale'],
  verification: ['integration', 'privacy'],
};
const chosen = process.argv[2] || 'all';
const json = process.argv[3] === '--json';
assert(process.argv.length < 5 && (!process.argv[3] || json), 'Expected GROUP [--json].');
assert(chosen === 'all' || Object.hasOwn(checks, chosen), 'Choose all or a documented check group.');
const files = Object.values(checks)
  .flat()
  .map((x) => x + '.test.mjs');
assert.deepEqual(
  [...files].sort(),
  readdirSync(join(root, 'test'))
    .filter((f) => f.endsWith('.test.mjs'))
    .sort(),
  'The release matrix must cover every test suite exactly once.'
);
function run(args, name, executable = process.execPath, quiet = false) {
  const r = spawnSync(executable, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 8_000_000,
    timeout: 480000,
  });
  if (r.error?.code === 'ETIMEDOUT')
    throw new Error('Verification timed out in ' + name + '. No pass recorded; rerun that group in isolation.');
  if (r.error) throw r.error;
  if (!quiet && !json && r.status === 0) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) {
    process.stderr.write(r.stdout);
    throw new Error('Verification process failed. Resolve every failure before release.');
  }
  return r.stdout.trim();
}
const tests = chosen === 'all' ? files : checks[chosen].map((x) => x + '.test.mjs');
const temp = mkdtempSync(join(tmpdir(), 'Sprintflare release checks '));
try {
  // The browser and PDF suites can collectively exceed the process budget.
  // Keep the same hard limit per group and fail on every missing receipt.
  const cases = [];
  for (const name of chosen === 'all' ? Object.keys(checks) : [chosen]) {
    const report = join(temp, name + '.jsonl');
    const group = checks[name].map(file => join('test', file + '.test.mjs'));
    process.stderr.write('Checking ' + name + ' (' + group.length + ' suites)…\n');
    run([
      '--test',
      '--test-concurrency=3',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=./scripts/receipts.mjs',
      '--test-reporter-destination=' + report,
      ...group,
    ], name);
    cases.push(...readFileSync(report, 'utf8').trim().split('\n').map(line => JSON.parse(line)));
  }
  assert.deepEqual(
    [...new Set(cases.map((t) => t.file))].sort(),
    tests.sort(),
    'Every suite must report actual tests.'
  );
  for (const test of cases) {
    assert(
      test.name && !test.name.endsWith('.test.mjs') && test.state === 'passed',
      'No empty, cancelled, skipped, failed or pending tests: ' + test.name
    );
    test.group = Object.keys(checks).find((g) => checks[g].includes(test.file.replace(/\.test\.mjs$/, '')));
  }
  const requirements = chosen === 'all' ? trace(cases) : undefined;
  const release =
    chosen === 'all' || chosen === 'verification' ? run(['scripts/check-release.mjs'], 'package') : undefined;
  let installer;
  if (release) {
    const npm = (script, ...args) => {
      const cli = ['--silent', 'run', script, '--', ...args];
      const path = process.env.npm_execpath;
      return JSON.parse(run(path ? [path, ...cli] : cli, script, path ? process.execPath : 'npm', true));
    };
    const bundle = npm('bundle', temp);
    installer = npm('verify:installer', bundle.output, bundle.sha256);
    assert(installer.nativeCatalog && installer.crossClientResume && !installer.personalSettingsChanged);
    if (!json) console.log('Offline installer and native plugin verification passed.');
  }
  const scope =
    'Local tests and synthetic form exercises. No live application, account action or email sent.';
  if (json)
    console.log(
      JSON.stringify(
        { chosen, scope, release, installer, files: tests.length, passed: cases.length, requirements, cases },
        null,
        2
      )
    );
  else {
    if (requirements)
      console.log(
        'Release map: ' +
          requirements.length +
          ' rows linked to passing checks within their stated boundaries.'
      );
    console.log(
      'Verified: ' + chosen + ' · ' + cases.length + ' checks across ' + tests.length + ' files. ' + scope
    );
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
