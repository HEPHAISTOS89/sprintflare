import { originTag } from '../common/agents.mjs';
import { randomUUID } from 'node:crypto';
import { assert, now } from '../common/safety.mjs';

// Local workers never hold a database transaction while typesetting. A new
// worker can reclaim an expired lease, but the old owner can no longer save.
export const workLimits = Object.freeze({ leaseSeconds: 120, parallel: 4, abandoned: 3 });
const day = () => now().slice(0, 10);
export const live = (v, epoch, time = Date.now()) =>
  v?.state === 'active' && v.epoch === epoch && v.until > time && v.since <= time;
export const fresh = (db, s) =>
  db.workspaceId === s.workspaceId && db.inputRevision() === s.inputRevision && s.at.slice(0, 10) === day();
const sameVersion = (db, state, id) => db.get('packets', id)?.version === state.packets[id]?.version;
export function guardPacket(db, state, id, lease) {
  assert(fresh(db, state) && sameVersion(db, state, id), 'Workspace or packet changed. Review and retry.');
  const entry = db.get('work', id);
  const busy = live(entry, state.inputRevision);
  assert(
    lease ? busy && entry.owner === lease.owner : !busy,
    'Packet reserved by another worker or lease expired.'
  );
}
export function obstruction(entry, epoch, signature) {
  if (live(entry, epoch)) return 'active';
  if (entry?.signature === signature) {
    if (entry.state === 'blocked') return entry.reason;
    if (entry.attempt >= workLimits.abandoned) return 'interrupted';
  }
  return null;
}
export function claim(db, state, id, signature, via = 'local') {
  return db.write('draft.claim', () => {
    if (!fresh(db, state)) return { result: 'refresh' };
    if (!sameVersion(db, state, id)) return { result: 'skip' };
    const entry = db.get('work', id),
      epoch = state.inputRevision;
    if (obstruction(entry, epoch, signature)) return { result: 'skip' };
    if (db.values('work').filter((v) => live(v, epoch)).length >= workLimits.parallel)
      return { result: 'capacity' };
    const since = Date.now();
    const lease = {
      state: 'active',
      signature,
      epoch,
      owner: randomUUID(),
      via: originTag(via),
      since,
      until: since + workLimits.leaseSeconds * 1000,
      attempt: entry?.signature === signature ? entry.attempt + 1 : 1,
    };
    db.set('work', id, lease);
    return { result: 'claimed', lease };
  });
}
// Only these coarse codes are durable. Never record an exception string,
// applicant text, a document path, a model's name or an authentication value.
export function stopWork(db, state, id, lease, error, aborted) {
  return db.write('draft.stop', () => {
    const entry = db.get('work', id);
    if (entry?.owner !== lease.owner) return 'lost';
    if (!fresh(db, state) || aborted) {
      db.remove('work', id);
      return aborted ? 'cancelled' : 'refresh';
    }
    if (!live(entry, state.inputRevision)) return 'lost';
    const message = String(error?.message || '');
    const reason = /disclosable|evidence/i.test(message)
      ? 'evidence'
      : /font|readable|glyph|fit essential|too long|width/i.test(message)
        ? 'layout'
        : /^(?:EACCES|EPERM|ENOSPC|EROFS|EIO|ENOTDIR|EEXIST)$/.test(error?.code) ||
            /directory|folder|file system/i.test(message)
          ? 'storage'
          : 'verification';
    db.set('work', id, { state: 'blocked', signature: lease.signature, reason });
    return reason;
  });
}
export function retryDraft(db, id, revision = null) {
  return db.write(
    'draft.retry',
    () => {
      const entry = db.get('work', id);
      assert(
        entry && !live(entry, db.inputRevision()),
        'Select a failed or expired draft, not a live worker.'
      );
      db.remove('work', id);
      return { id, released: true };
    },
    revision
  );
}
