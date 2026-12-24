import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { root, within } from '../src/common/safety.mjs';

// A contract row names implementation files and actual passing tests, not
// a hand-maintained green check. Never run a command taken from Markdown.
export function trace(cases) {
  const dir = join(root, 'docs');
  const lines = readFileSync(join(dir, 'readiness.md'), 'utf8')
    .split('\n')
    .filter((line) => /^\| R\d/.test(line));
  const map = lines.map((line, index) => {
    const columns = line
      .slice(1, -1)
      .split('|')
      .map((s) => s.trim());
    assert.equal(columns.length, 5, 'Expected five columns in the release map.');
    const [id, boundary, claim, links, proof] = columns;
    assert.equal(
      id,
      'R' + String(index + 1).padStart(2, '0'),
      'A release requirement is missing, duplicated or out of order.'
    );
    assert(
      ['Local', 'Reader', 'Import', 'Host', 'Exercise', 'Measure'].includes(boundary) && claim,
      id + ' has no valid scope.'
    );
    const files = [...links.matchAll(/\]\(([^)]+)\)/g)].map(([, link]) => {
      const file = resolve(dir, link);
      assert(
        within(root, file) && statSync(file).isFile(),
        id + ' has an invalid implementation reference.'
      );
      return relative(root, file).replaceAll('\\', '/');
    });
    assert(files.length, id + ' must point at the implementation.');
    const witnesses = [...proof.matchAll(/\x60([a-z0-9-]+):([^\x60]+)\x60/g)].flatMap(([, suite, prefix]) => {
      const matching = cases.filter((r) => r.file === suite + '.test.mjs' && r.name.startsWith(prefix));
      assert(
        matching.length && matching.every((c) => c.state === 'passed'),
        id + ' missing proof: ' + suite + ':' + prefix
      );
      return matching.map((c) => ({ file: c.file, name: c.name }));
    });
    assert(witnesses.length, id + ' has no executable witness.');
    return { id, boundary, claim, files, witnesses };
  });
  assert.equal(map.length, 72, 'The reviewed requirement set changed. Reconcile it before release.');
  assert.deepEqual(
    [...new Set(map.flatMap((r) => r.witnesses.map((w) => w.file)))].sort(),
    [...new Set(cases.map((c) => c.file))].sort(),
    'Each registered suite needs at least one release witness.'
  );
  return map;
}
