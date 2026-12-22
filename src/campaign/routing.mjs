import { selectRoute, surfaces } from '../simulation/environment.mjs';
import { now } from '../common/safety.mjs';

// Execution order is independent of match rank. A hint is not a login grant
// or a reason to promote an unverified, duplicate or ineligible application.
const lanes = ['direct', 'session', 'inspect', 'sign-in', 'verify', 'register', 'handoff'];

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
  return [...ranked].sort((a, b) => lanes.indexOf(a.lane) - lanes.indexOf(b.lane));
}
