import { hash } from '../common/safety.mjs';
import { readPacketFile } from './packet.mjs';

const files = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
function changed(previous = [], next = []) {
  const before = new Map(previous.map((x) => [x.id, x]));
  const after = new Map(next.map((x) => [x.id, x]));
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    revised: [...before.keys()].filter(
      (id) => after.has(id) && hash(before.get(id)) !== hash(after.get(id))
    ),
  };
}
// Process private files locally. Expose only evidence handles, changes to the
// order, and field counts, never the old/new answers or text from a prior CV.
export function recentDifference(db, id) {
  const records = db
    .values('versions')
    .filter((r) => r.id === id)
    .sort((a, b) => b.version - a.version);
  if (records.length < 2) return null;
  const [after, before] = records;
  const pair = { from: before.version, to: after.version };
  const json = (version, name) => JSON.parse(readPacketFile(db.home, version, name).bytes);
  try {
    const a = json(before, 'review'),
      b = json(after, 'review');
    const left = json(before, 'answers').answers,
      right = json(after, 'answers').answers;
    const counters = { added: 0, removed: 0, changed: 0 };
    const labels = (list) => new Map(list.map((f) => [hash([f.index, f.label]), f]));
    const first = labels(left),
      second = labels(right);
    for (const [k, f] of first) {
      if (!second.has(k)) counters.removed++;
      else if (hash(f) !== hash(second.get(k))) counters.changed++;
    }
    for (const k of second.keys()) if (!first.has(k)) counters.added++;
    return {
      ...pair,
      verified: true,
      files: files(before.hashes, after.hashes),
      dependencies: after.changes,
      listingChanged: a.version !== b.version,
      styleChanged: hash(a.style) !== hash(b.style),
      sectionsChanged: hash(a.structure?.order || []) !== hash(b.structure?.order || []),
      facts: changed(a.shown, b.shown),
      distinctions: changed(a.distinctions, b.distinctions),
      languages: changed(a.languages, b.languages),
      answers: counters,
    };
  } catch {
    return {
      ...pair,
      verified: false,
      reason: 'A version cannot be verified. Inspect the original files locally.',
    };
  }
}
