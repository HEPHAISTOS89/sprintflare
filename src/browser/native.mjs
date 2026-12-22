import { randomBytes } from 'node:crypto';
import { identify, nextPosting } from './identity.mjs';
import { endianness } from 'node:os';
import { Workspace } from '../campaign/workspace.mjs';
import { assert, hash } from '../common/safety.mjs';
import { chromeSession } from './session.mjs';

const little = endianness() === 'LE';
const limit = 960000;
export function frame(value) {
  const data = Buffer.from(JSON.stringify(value));
  assert(data.length <= limit, 'Oversized local message.');
  const hdr = Buffer.alloc(4);
  if (little) hdr.writeUInt32LE(data.length);
  else hdr.writeUInt32BE(data.length);
  return Buffer.concat([hdr, data]);
}
export async function* messages(stream) {
  let data = Buffer.alloc(0);
  for await (const buf of stream) {
    data = Buffer.concat([data, buf]);
    while (data.length >= 4) {
      const n = little ? data.readUInt32LE() : data.readUInt32BE();
      assert(n > 0 && n <= limit, 'Unexpected local frame.');
      if (data.length < n + 4) break;
      const value = JSON.parse(data.subarray(4, n + 4).toString('utf8'));
      data = data.subarray(n + 4);
      yield value;
    }
  }
  assert(!data.length, 'Incomplete local frame.');
}

// Invoked only by the dedicated launcher. Never emit arbitrary exception
// strings, stdout logging or user content into the native messaging channel.
async function main() {
  const [home, workspace, allowed, origin, ...extra] = process.argv.slice(2);
  assert(!extra.length && /^[a-p]{32}$/.test(allowed) && /^[a-f0-9]{32}$/.test(workspace) &&
    origin === 'chrome-extension://' + allowed + '/', 'Unexpected host origin.');
  const read = messages(process.stdin);
  const stop = new AbortController();
  const timer = setTimeout(() => process.exit(1), 180000);
  process.stdin.on('end', () => stop.abort());
  process.stdout.on('error', () => process.exit(1));
  const send = msg => process.stdout.write(frame(msg));
  let w;
  try {
    const nonce = randomBytes(32).toString('hex');
    send({ kind: 'identity', nonce });
    const { value } = await read.next();
    w = new Workspace(home, { expectedWorkspace: workspace });
    const { route, urlKey, usable, canWrite, tag } = identify(w, nonce, value);
    if (!urlKey || !usable || !w.db.values('jobs').some(job => hash(job.url) === urlKey &&
        w.db.get('chrome-review', job.id)?.status === 'waiting')) {
      const next = !urlKey && usable && tag ? nextPosting(w, tag, route) : null;
      return send({ kind: 'route', ...route, matched: usable, next });
    }
    const done = await chromeSession(w, urlKey, async msg => {
      send(msg);
      const item = await read.next();
      assert(!item.done, 'Window closed.');
      return item.value;
    }, stop.signal, { route, canWrite, check: () => {
      const current = identify(w, nonce, value);
      return current.usable && current.canWrite === canWrite;
    } });
    send(done);
  } catch {
    send({ kind: 'refused' });
  } finally {
    clearTimeout(timer);
    w?.close();
    process.stdin.destroy();
  }
}
if (process.argv[1] && process.argv[1] === import.meta.filename)
  main().catch(() => { process.exitCode = 1; });
