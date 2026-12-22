/**
 * Reproduce the read-only source selection from a local checkout, never its
 * installers, authentication, commands, filesystem discovery or HTTP stack.
 * Run only when deliberately upgrading and review the new manifest.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { createHash } from 'node:crypto';

const revision = '6a45bb60e8911c4016c1dd09c970db76ad9e910c';
const source = process.argv[2];
const check = process.argv[3] === '--check';
if (process.argv[3] && !check) throw new Error('Only --check is supported.');
if (!source) throw new Error('Specify the path to the local career-ops checkout.');
const load = (name) => execFileSync('git', ['-C', source, 'show', revision + ':' + name]);
const providers =
  'ashby greenhouse lever workday icims smartrecruiters successfactors bamboohr ultipro workable'.split(
    ' '
  );
const files = new Set([
  'LICENSE',
  'url-key.mjs',
  'providers/_types.js',
  ...providers.map((p) => 'providers/' + p + '.mjs'),
]);
const local = new Set([
  'providers/_http.mjs',
  'providers/_connection-scope.mjs',
  'providers/successfactors-classic.mjs',
]);
const manifest = { source: 'https://github.com/career-ops-hq/career-ops', revision, providers, files: {} };
for (const file of files) {
  const data = load(file);
  const path = join('vendor/career-ops', file);
  if (check) {
    if (!readFileSync(path).equals(data)) throw new Error('Different source bytes: ' + file);
  } else {
    mkdirSync(posix.dirname('vendor/career-ops/' + file), { recursive: true });
    writeFileSync(path, data);
  }
  manifest.files[file] = createHash('sha256').update(data).digest('hex');
  for (const [, rel] of data
    .toString()
    .matchAll(/(?:\bfrom\s+|\bimport\s+|\bimport\s*\(\s*)['"](\.[./][^'"]+)['"]/g)) {
    const dep = posix.normalize(posix.join(posix.dirname(file), rel));
    if (!local.has(dep) && !dep.startsWith('../')) files.add(dep);
  }
}
const json = JSON.stringify(manifest, null, 2) + '\n';
if (check) {
  if (readFileSync('vendor/manifest.json', 'utf8') !== json)
    throw new Error('The manifest differs from the pinned reference.');
} else writeFileSync('vendor/manifest.json', json);
console.log(files.size, 'files including upstream license');
