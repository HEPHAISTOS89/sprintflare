// The agent can propose a single action, never sign it. No values, selectors,
// cookies, receipt assertions or bearer capabilities travel through this queue.
import { randomUUID } from 'node:crypto';
import { assert, cleanPublicUrl, now } from '../common/safety.mjs';
import { browserReview } from '../campaign/execution.mjs';

export const actions = ['inspect', 'scan', 'fill_form', 'validate_application', 'submit_application'];
export const bucket = 'chrome-review';
const live = r => Date.parse(r.expires) > Date.now();

export function browserStatus(w, id) {
  const r = w.db.get(bucket, id);
  if (!r) return { id, status: 'none' };
  const phase = w.db.get('host', id)?.phase;
  const status = phase === 'received' ? 'received' :
    ['pending', 'verification'].includes(phase) ? 'reconcile' :
    ['waiting', 'filled', 'validated'].includes(r.status) && !live(r) ? 'expired' :
    r.status === 'claimed' && !live(r) ? 'inspect-before-retry' : r.status;
  return { id, action: r.action, status, at: r.at, expires: r.expires,
    ...(status === 'waiting' && r.sightings ? { sightings: r.sightings } : {}),
    ...(r.coverage ? { coverage: r.coverage } : {}) };
}

export function requestBrowser(w, id, action) {
  assert(actions.includes(action), 'Unknown browser action.');
  const { job, stamp, revision } = browserReview(w, id, action);
  assert(cleanPublicUrl(job.url) === job.url, 'Review the exact public URL first.');
  const prior = w.db.get(bucket, id);
  if (prior && live(prior) && ['waiting', 'claimed'].includes(prior.status)) {
    assert(prior.stamp === stamp && prior.action === action, 'Finish or cancel the pending request.');
    return browserStatus(w, id);
  }
  const ticket = { id, action, stamp, request: randomUUID(), status: 'waiting',
    at: now(), expires: new Date(Date.now() + 10 * 60_000).toISOString() };
  if (action === 'submit_application') {
    const prev = prior && prior.status === 'validated' && live(prior) && prior.seal;
    assert(prev && prior.stamp === browserReview(w, id, prior.action).stamp,
      'Validate this version and document in Chrome first.');
    ticket.requiredSeal = prior.seal;
  }
  w.db.write('chrome.queue', () => w.db.set(bucket, id, ticket), revision);
  return browserStatus(w, id);
}

export function cancelBrowser(w, id) {
  w.db.write('chrome.cancel', () => {
    const r = w.db.get(bucket, id);
    assert(r?.status === 'waiting', 'Only a waiting request can be cancelled.');
    w.db.set(bucket, id, { ...r, status: 'cancelled' });
  });
  return browserStatus(w, id);
}
