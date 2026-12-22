import { selectRoute, surfaces } from '../simulation/environment.mjs';
import { now } from '../common/safety.mjs';

// Execution order is independent of match rank. A hint is not a login grant
// or a reason to promote an unverified, duplicate or ineligible application.
export const lanes = Object.freeze(['direct', 'session', 'inspect', 'sign-in', 'verify', 'register', 'handoff']);
export const formAccess = Object.freeze(lanes.map(l =>
  l === 'direct' ? 'public' : l === 'inspect' ? 'unknown' : l));

function priority(row) {
  const index = row.access === undefined ? lanes.indexOf(row.lane) : formAccess.indexOf(row.access);
  return index === -1 ? lanes.length : index;
}

export function routePlanner(input = {}, at = now()) {
  const caps = surfaces(input);
  return (job) => {
    if (job.login === 'none') return 'direct';
    if (['captcha', 'mfa'].includes(job.login)) return 'handoff';
    if (!job.login || job.login === 'unknown') return 'inspect';
    const route = selectRoute(job, caps, { at });
    if (route.conflict) return 'handoff';
    if (route.session === 'active') return 'session';
    if (job.login === 'email') return 'verify';
    if (job.login === 'new') return 'register';
    return 'sign-in';
  };
}

export function executionOrder(ranked, policy) {
  if (policy.executionOrder === 'ranked') return ranked;
  // Stable within a lane. Never change the caller's ranked list.
  return [...ranked].sort((a, b) => priority(a) - priority(b));
}
