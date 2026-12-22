import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { Workspace } from '../src/campaign/workspace.mjs';
import { sample, exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';

export function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'Sprintflare checks '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
export function write(file, contents) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    typeof contents === 'string' || Buffer.isBuffer(contents) ? contents : JSON.stringify(contents),
    { mode: 0o600 }
  );
  return file;
}
export function setup(t, opts = {}) {
  const dir = temp(t),
    home = join(dir, 'private');
  const w = new Workspace(home);
  t.after(() => w.close());
  w.setup(opts.profile || sample(), opts.policy || demoPolicy(), true);
  const jobs = opts.jobs || [exampleJob()];
  w.ingest(jobs);
  return { w, dir, home, jobs };
}
