// Build a reviewable, deterministic *data* snapshot from a local registry checkout.
// No downloads. Replace only after reviewing the diff, license, removals and tests.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { boardURL } from '../src/discovery/boards.mjs';

const [root, destination, ...remove] = process.argv.slice(2);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
if (git('status', '--porcelain', '--', 'employers')) throw Error('Use a clean employer registry.');
const entries = [],
  counts = {},
  skipped = {};
for (const provider of [
  'greenhouse',
  'lever',
  'ashby',
  'smartrecruiters',
  'workable',
  'workday',
  'personio',
]) {
  const folder = join(root, 'employers', 'boards', provider);
  for (const f of readdirSync(folder)
    .filter((n) => n.endsWith('.ndjson'))
    .sort()) {
    for (const line of readFileSync(join(folder, f), 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(line);
      const [board, shard, site, ...extra] = r.board.split('/');
      const spec = {
        provider,
        board,
        company: r.name,
        ...(provider === 'workday' && { shard, site }),
        ...(provider === 'personio' && { region: r.region || 'de' }),
      };
      try {
        if (r.retired || remove.includes(provider + ':' + r.board)) throw Error('Withdrawn');
        if (
          r.ats !== provider ||
          extra.length ||
          (provider !== 'workday' && shard) ||
          (r.region && provider !== 'personio' && r.region !== 'us') ||
          (r.workday_host && r.workday_host !== 'jobs')
        )
          throw Error('Unsupported routing');
        const domain = new URL(boardURL(spec)).hostname;
        entries.push({
          spec,
          domain,
          region: r.region || null,
          source: r.source,
          contribution: r.contribution,
          added: r.added,
          validatedAt: null,
          withdrawn: false,
        });
        counts[provider] = (counts[provider] || 0) + 1;
      } catch (e) {
        const key = provider + ':' + e.message;
        skipped[key] = (skipped[key] || 0) + 1;
      }
    }
  }
}
if (!entries.length) throw Error('Empty catalog.');
const meta = {
  revision,
  license: 'CC BY 4.0',
  attribution: 'Santiago Fernández de Valderrama, Career-Ops employer registry',
  counts,
  skipped,
};
writeFileSync(destination, gzipSync(JSON.stringify({ meta, entries }), { level: 9 }), { flag: 'wx' });
console.log(meta);
