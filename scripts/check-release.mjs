import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
  existsSync,
  statSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { root, hash } from '../src/common/safety.mjs';
import { checkReleasePath } from './agent-install.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Validate the distributable, not the developer checkout. Use a private
// temporary home and a fresh production-only dependency tree. Registry
// downloads are disabled: warm the npm cache with npm ci first.
const stage = mkdtempSync(join(tmpdir(), 'Sprintflare release test '));
const destination = join(stage, 'package'),
  home = join(stage, 'Example data'),
  scratch = join(stage, 'empty home');
mkdirSync(scratch);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const cache =
  process.env.npm_config_cache ||
  process.env.NPM_CONFIG_CACHE ||
  join(process.env.HOME || process.env.USERPROFILE || scratch, '.npm');
const env = {
  PATH: process.env.PATH,
  HOME: scratch,
  TMPDIR: stage,
  npm_config_cache: resolve(cache),
  npm_config_offline: 'true',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  NODE_NO_WARNINGS: '1',
  ...(process.platform === 'win32'
    ? { SystemRoot: process.env.SystemRoot, USERPROFILE: scratch, TEMP: stage, TMP: stage }
    : {}),
};
function exec(exe, args, dir = destination) {
  const r = spawnSync(exe, args, {
    cwd: dir,
    env,
    encoding: 'utf8',
    timeout: 150000,
    maxBuffer: 8_000_000,
    shell: process.platform === 'win32' && exe === npm,
  });
  if (r.error) throw r.error;
  if (r.status !== 0)
    throw new Error(
      'Release step ' +
        args[0] +
        ' failed. Check the npm cache, node version and archive tooling.\n' +
        r.stderr.slice(-700)
    );
  return r.stdout;
}
try {
  const record = JSON.parse(
    exec(npm, ['pack', '--ignore-scripts', '--json', '--pack-destination', stage], root)
  )[0];
  const names = record.files.map((f) => f.path);
  for (const required of [
    'bin/sprintflare.mjs',
    'src/index.mjs',
    'src/common/markets.mjs',
    'src/browser/host-bridge.mjs',
    'src/profile/career-twin.mjs',
    'vendor/registry/boards.json.gz',
    'vendor/registry/LICENSE',
    'vendor/registry/THIRD_PARTY_NOTICES.md',
    'vendor/manifest.json',
    'vendor/career-ops/LICENSE',
    'vendor/fonts/ibm-plex-sans.txt',
    'skills/sprintflare/SKILL.md',
    'skills/sprintflare/references/campaign.md',
    'skills/sprintflare/references/browser.md',
    'skills/sprintflare/references/onboarding.md',
    'src/profile/onboarding.mjs',
    'src/interfaces/first-use.mjs',
    'src/interfaces/review-pages.mjs',
    'src/interfaces/host.mjs',
    'skills/sprintflare/references/writing.md',
    'skills/sprintflare/references/exceptions.md',
    'src/campaign/queue.mjs',
    'src/interfaces/setup.mjs',
    'src/resume/gallery.mjs',
    'scripts/compare.mjs',
    'examples/comparison/student.json',
    'src/interfaces/posting.mjs',
    'src/campaign/activity.mjs',
    'src/campaign/screening.mjs',
    'src/discovery/plan.mjs',
    'public/index.html',
    'public/studio.js',
    'public/studio.css',
    'public/dom.js',
    'public/activity.js',
    'public/posting.js',
    'public/review.js',
    'docs/studio.md',
    'public/mark.svg',
    'examples/candidate.json',
    'docs/verification.md',
    'docs/readiness.md',
    'LICENSE',
    'README.md',
    'THIRD_PARTY_NOTICES.md',
  ])
    assert(names.includes(required), 'Missing runtime asset: ' + required);
  for (const name of names) checkReleasePath(name);
  // A tester follows the packaged guide, not a developer's working tree.
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  for (const [, link, image] of readme.matchAll(/\]\(([^)]+)\)|\bsrc(?:set)?="([^"]+)"/g)) {
    const path = (link || image).split('#')[0];
    if (path && !path.startsWith('https://')) assert(names.includes(path), 'Unpackaged README target: ' + path);
  }
  exec('tar', ['-xzf', join(stage, record.filename)], stage);
  copyFileSync(join(root, 'package-lock.json'), join(destination, 'package-lock.json'));
  exec(npm, ['ci', '--offline', '--ignore-scripts', '--omit=dev', '--no-fund', '--no-audit']);
  assert(existsSync(join(destination, 'node_modules/pdfkit')));
  assert(!existsSync(join(destination, 'node_modules/playwright-core')));
  const entry = join(destination, 'bin/sprintflare.mjs');
  const cli = (...args) => JSON.parse(exec(process.execPath, [entry, ...args, '--home', home], stage));
  const init = cli('demo');
  assert.equal(init.stats.distinct, 18);
  assert.equal(init.stats.submitted, 0);
  const question = cli('questions').find((q) => q.kind === 'authorization');
  const suggestions = join(stage, 'memory.json');
  writeFileSync(
    suggestions,
    JSON.stringify({ kind: 'answer', source: 'other', key: question.key, value: true })
  );
  const req = cli('suggest', suggestions);
  assert.equal(cli('memory').answers.length, 0);
  assert(req.pending);
  cli('review', req.id, 'accept', '--confirm');
  assert.equal(cli('memory').answers.length, 1);
  const approved = cli('list', '--status', 'rehearsed', '--limit', '1').items[0];
  const result = cli('resume', approved.id);
  assert.equal(result.report.pages, 1);
  assert(result.report.extracted && result.report.ordered);
  assert.equal(hash(readFileSync(result.path)), result.report.sha256);
  if (process.platform !== 'win32') assert.equal(statSync(result.path).mode & 0o777, 0o600);
  const previews = cli('designs', approved.id, '--monochrome');
  assert.equal(previews.pages.length, 6);
  assert.equal(previews.book.pages, 6);
  assert.equal(hash(readFileSync(join(home, previews.book.localFile))), previews.book.sha256);
  assert(previews.pages.every((p) => hash(readFileSync(join(home, p.localFile))) === p.sha256));
  const demo = JSON.parse(exec(process.execPath, [join(destination, 'scripts/compare.mjs'), stage]));
  assert.equal(demo.pages.length, 3);
  assert(statSync(join(demo.root, demo.comparison)).size > 0);
  assert.equal(new Set(demo.pages.map((r) => r.layout)).size, 3);
  const kit = cli('setup', 'codex', join(stage, 'Agent folder'), '--read-only');
  assert(kit.checked.readOnly && kit.checked.localWrites.length === 0 && kit.checked.example === true);
  assert(existsSync(join(kit.folder, kit.skill)));
  const snippet = cli('config', 'json', '--bind').mcpServers.sprintflare;
  assert.equal(realpathSync(snippet.args[0]), realpathSync(entry));
  const client = new Client({ name: 'fresh-install', version: '1.0.0' });
  const transport = new StdioClientTransport({ ...snippet, cwd: stage, env, stderr: 'pipe' });
  try {
    await client.connect(transport);
    const check = await client.callTool({ name: 'career_memory', arguments: {} });
    const result = JSON.parse(check.content[0].text);
    assert.equal(result.answers[0].key, question.key);
    const queue = await client.callTool({ name: 'career_queue', arguments: {} });
    assert.equal(JSON.parse(queue.content[0].text).counts.current, 1);
    const preview = await client.callTool({ name: 'career_rehearse', arguments: {} });
    assert.equal(JSON.parse(preview.content[0].text).stats.submitted, 0);
  } finally {
    await client.close();
  }
  console.log(
    'Clean install passed: ' +
      record.files.length +
      ' packaged files, offline npm ci, CLI approval, one-page PDF and MCP memory round-trip.'
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
