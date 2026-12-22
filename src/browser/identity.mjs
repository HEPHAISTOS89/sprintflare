import { z } from 'zod';
import { assert, hash } from '../common/safety.mjs';
import { resumeCampaign, browserReview } from '../campaign/execution.mjs';
import { bucket } from './requests.mjs';

const proof = z.string().regex(/^[a-f0-9]{64}$/).nullable();
const response = z.strictObject({ primary: proof, mailbox: proof, urlKey: proof, tag: z.string().regex(/^[a-f0-9]{8}$/).optional() });

// Profile membership, a visible mailbox and a portal login are distinct.
// The nonce expires with this connection. Never persist the address proofs.
export function identify(w, nonce, value) {
  const { primary, mailbox, urlKey, tag } = response.parse(value);
  assert(!tag || !urlKey, 'Invalid routing request.');
  const profile = w.db.get('profile');
  assert(!w.db.get('demo') && profile && nonce.length === 64, 'Review the profile first.');
  const expected = hash(nonce + '\n' + profile.email.trim().toLowerCase());
  const state = digest => !digest ? 'unknown' : digest === expected ? 'matched' : 'different';
  const route = { primary: state(primary), mailbox: state(mailbox) };
  const linked = route.mailbox === 'matched';
  // An explicitly selected secondary Gmail tab can route the user back to
  // a job. A conflicting primary profile still cannot authorize form writes.
  const usable = linked || (route.primary === 'matched' && route.mailbox !== 'different');
  const canWrite = usable && route.primary !== 'different';
  return { route, urlKey, usable, canWrite, tag };
}

// Opening a URL is never automatic. Offer only an already queued, current
// public posting in campaign order, never an arbitrary destination from mail.
export function nextPosting(w, tag, route) {
  const waiting = new Map(w.db.values(bucket).filter(r => r.status === 'waiting' &&
    Date.parse(r.expires) > Date.now()).map(r => [r.id, r]));
  if (!waiting.size) return null;
  let offset = 0;
  do {
    const page = resumeCampaign(w, { offset, limit: 100 });
    for (const { id } of page.items) {
      const item = waiting.get(id);
      if (!item) continue;
      try {
        const { job, stamp } = browserReview(w, id, item.action);
        if (stamp !== item.stamp || w.db.values('jobs').filter(j => j.url === job.url).length !== 1) continue;
        if (tag) {
          if (route.primary === 'different' && !['inspect', 'scan'].includes(item.action)) continue;
          // A historical sighting only, never a grant or a mailbox credential.
          const hints = item.sightings || [];
          if (hints.length < 8 && !hints.some(h => h.tag === tag)) {
            const hint = { tag, primary: route.primary, mailbox: route.mailbox, at: new Date().toISOString() };
            w.db.write('chrome.route', () => {
              const r = w.db.get(bucket, id);
              assert(r.request === item.request && r.status === 'waiting', 'Changed request.');
              const prior = r.sightings || [];
              if (prior.length < 8 && !prior.some(h => h.tag === tag))
                w.db.set(bucket, id, { ...r, sightings: [...prior, hint] });
            });
          }
        }
        return { url: job.url, title: job.title, company: job.company, expires: item.expires };
      } catch { /* Skip newly held or changed listings. */ }
    }
    offset = page.nextOffset;
  } while (offset !== null);
  return null;
}
