import { basename } from 'node:path';

// Machine-readable test events. No test bodies, source strings, diagnostic
// objects, absolute file names, clock timestamps or candidate fixtures.
export default async function* receipts(source) {
  for await (const { type, data } of source) {
    if (!['test:pass', 'test:fail'].includes(type)) continue;
    const { name, file, details, skip, todo } = data;
    const state = skip ? 'skipped' : todo ? 'todo' : type === 'test:pass' ? 'passed' : 'failed';
    yield (
      JSON.stringify({
        file: basename(file || ''),
        name,
        state,
        ms: Math.round(100 * details.duration_ms) / 100,
      }) + '\n'
    );
  }
}
