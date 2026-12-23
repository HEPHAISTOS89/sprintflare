// Bind every row to a passing executable witness without upgrading partial gates.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { cases, chosen, release, passed } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert(
  chosen === 'all' && release && cases.length === passed && cases.every((t) => t.state === 'passed'),
  'Use a complete successful verification run.'
);
const rows = readFileSync(new URL('../docs/release-v1.md', import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => /^\| [A-I]\d\d /.test(line));
const ids = [5, 11, 6, 6, 5, 6, 6, 4, 2].flatMap((n, i) =>
  Array.from({ length: n }, (_, j) => 'ABCDEFGHI'[i] + String(j + 1).padStart(2, '0'))
);
assert.equal(rows.length, 51);
const gates = rows.map((row, i) => {
  const [, id, state, boundary, keys] = row.split('|').map((s) => s.trim());
  assert.equal(id, ids[i]);
  assert(['PASS', 'PARTIAL', 'OPEN'].includes(state) && boundary && keys);
  const evidence = keys.split('; ').map((key) => {
    const t = cases.find((t) => t.name.startsWith(key));
    assert(t, 'Missing witness: ' + id + ': ' + key);
    return { file: t.file, test: t.name };
  });
  return { id, state, boundary, evidence };
});
const open = gates.filter((g) => g.state !== 'PASS').map((g) => g.id);
console.log(JSON.stringify({ passed, release, closed: 51 - open.length, open, gates }, null, 2));
if (open.length && process.argv.includes('--require-all')) process.exitCode = 1;
