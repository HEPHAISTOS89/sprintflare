import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkFile, checkHistory } from '../scripts/privacy.mjs';

test('Privacy guards reject private data without printing it', () => {
  const address = 'fictional@' + 'gmail.com';
  for (const [file, content] of [
    ['docs/notes.md', address],
    ['examples/new.json', 'name@employer.invalid'],
    ['examples/new.json', '/Users/' + 'example/profile'],
    ['docs/.env.production', 'value'],
    ['my-data/candidate.json', '{}'],
    ['docs/candidate.pdf', 'private'],
    ['docs/new.png', 'new picture'],
    ['docs/media/resumes/backend.webp', 'edited'],
    ['docs/cache', 'data\0more'],
  ]) {
    assert.throws(() => checkFile(file, Buffer.from(content)),
      e => e.message.startsWith('Privacy check failed:') && !e.message.includes(address) && !e.message.includes(file));
  }
  assert.throws(() => checkHistory(['--help']), /invalid revision/);
});

test('Reviewed sample files are bound to their exact content', () => {
  for (const path of ['examples/candidate.json', 'docs/media/resumes/backend.webp', 'plugins/assets/03-resume.png']) {
    const content = readFileSync(new URL('../' + path, import.meta.url));
    checkFile(path, content);
    assert.throws(() => checkFile(path, Buffer.concat([content, Buffer.from(' ')])), /review/);
  }
});
