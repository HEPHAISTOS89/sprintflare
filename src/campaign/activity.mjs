import { originTag } from '../common/agents.mjs';
import { live } from './reservations.mjs';

// A bounded read for Studio, independent of campaign size on the happy
// path. Never reopen job text, a packet, a profile or a secret to poll.
// A current lease is a reservation, not a heartbeat or a verified identity.
export function activity(db, time = Date.now()) {
  return db.read(() => readActivity(db, time));
}
export function readActivity(db, time = Date.now()) {
  const epoch = db.inputRevision();
  const active = Object.entries(db.map('work'))
    .filter(([, r]) => live(r, epoch, time))
    .map(([id, r]) => ({ id, via: originTag(r.via), until: r.until }));
  return {
    revision: db.revision(),
    day: new Date(time).toISOString().slice(0, 10),
    active,
    saved: db
      .recent('versions', 5)
      .map(({ id, version, created, via }) => ({ id, version, created, via: originTag(via) })),
  };
}
