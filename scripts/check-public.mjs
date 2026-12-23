// Opt-in, seven bounded reader checks. Do not retain job bodies.
import { scanBoards } from '../src/discovery/boards.mjs';
if (process.argv[2] !== '--allow-public') throw Error('Explicit public read approval required.');
const specs = [
  ['greenhouse', 'vercel', 'Vercel'],
  ['lever', 'palantir', 'Palantir'],
  ['ashby', 'linear', 'Linear'],
  ['smartrecruiters', 'ServiceNow', 'ServiceNow'],
  ['workable', 'h2-health', 'H2 Health'],
  ['workday', 'nvidia', 'NVIDIA', { shard: 'wd5', site: 'NVIDIAExternalCareerSite' }],
  ['personio', 'personio', 'Personio', { region: 'com', language: 'en' }],
].map(([provider, board, company, extra]) => ({ provider, board, company, ...extra }));
for (const spec of specs) {
  const start = Date.now();
  const { boards, enrichment, jobs } = await scanBoards([spec], {
    pages: 1,
    details: spec.provider === 'workday' ? 1 : 0,
    limit: 10,
  });
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      elapsed: Date.now() - start,
      ...boards[0],
      samples: jobs.length,
      enrichment,
    })
  );
}
