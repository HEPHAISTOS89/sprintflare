import { hash } from '../common/safety.mjs';

// Read an already matched, authenticated message through a trusted host. Never
// accept a destination, proof, grant, or mailbox identifier from an MCP client.
function linkHost(portal) {
  return typeof portal?.inspectApplicationMail === 'function' &&
    typeof portal?.openApplicationLink === 'function';
}

function codeHost(portal) {
  return typeof portal?.inspectApplicationCode === 'function' &&
    typeof portal?.confirmApplicationCode === 'function';
}

export function verificationHost(portal) {
  return linkHost(portal) || codeHost(portal);
}

export function matchedProof(proof, target, document) {
  return proof?.posting === target.id && proof.version === target.version &&
    proof.document === document && proof.identityMatched === true;
}

function destination(raw, target, rule) {
  if (typeof raw !== 'string' || raw.length > 2048 || hash(raw) !== rule.linkDigest) return false;
  const origin = new URL(target.url).origin;
  // Intentionally narrow. Only an independently pinned, same-origin, direct
  // validation endpoint with a single opaque token. No tracking wrappers.
  if (!origin.startsWith('https://') || typeof rule.path !== 'string' ||
      !/^\/(?:[a-zA-Z0-9_-]+\/)*(?:verify|confirm)(?:-application)?$/.test(rule.path) ||
      !/^token=[A-Za-z0-9_-]{12,1024}$/.test(raw.split('?')[1])) return false;
  return raw === origin + rule.path + '?' + raw.split('?')[1];
}

export async function verifyApplication({ portal, state, target, last, attempt, signal, current, lock }) {
  const { id } = target;
  const wait = { id, status: 'reconcile' };
  const code = last?.kind === 'verification-code-required';
  if (attempt?.kind !== 'attempt' || (!code && last?.kind !== 'verification-required') ||
      last.version !== target.version || (code ? !codeHost(portal) : !linkHost(portal))) return wait;
  const rule = portal.grant(id, 'verify_email')?.application;
  if (state.policy.level !== 4 || !rule || rule.purpose !== 'application-confirmation' ||
      !rule.sender || rule.document !== last.document || rule.sequence !== last.seq ||
      rule.recipient !== state.profile.email || rule.employer !== target.company)
    return { id, status: 'not-authorized' };
  // A code is NEVER an MCP parameter, a journal value or an application link.
  // Bind a non-secret host challenge ID, not a digest of a short code.
  if (code ? (rule.method !== 'application-code' || typeof rule.challengeId !== 'string' ||
      !/^[a-zA-Z0-9_-]{16,120}$/.test(rule.challengeId) || 'linkDigest' in rule || 'path' in rule) :
      (rule.method !== undefined && rule.method !== 'link'))
    return { id, status: 'not-authorized' };
  const pin = hash(rule);
  const messages = code ? await portal.inspectApplicationCode(target, signal) :
    await portal.inspectApplicationMail(target, signal);
  if (Array.isArray(messages) && !messages.length) return { id, status: 'awaiting-verification' };
  if (!Array.isArray(messages) || messages.length !== 1) return { id, status: 'manual' };
  const [m] = messages;
  const received = Date.parse(m?.receivedAt);
  if (!matchedProof(m, target, last.document) || m.employer !== rule.employer ||
      m.recipient !== rule.recipient || m.sender !== rule.sender || m.senderAuthenticated !== true ||
      m.purpose !== rule.purpose || m.actionCount !== 1 ||
      !(received >= Date.parse(attempt.observedAt) && received <= Date.now() &&
        Date.now() - received <= 15 * 60000 && Date.parse(m.expires) > Date.now()) ||
      (code ? m.method !== rule.method || m.challengeId !== rule.challengeId ||
        m.origin !== new URL(target.url).origin || !m.origin.startsWith('https://') ||
        m.formUnchanged !== true || m.applicationOnly !== true || 'code' in m || 'href' in m :
        !destination(m.href, target, rule))) return { id, status: 'manual' };
  const href = m.href;
  if (!current() || hash(portal.grant(id, 'verify_email')?.application ?? null) !== pin)
    return { id, status: 'refresh' };
  // Atomic compare-and-write before any navigation. After a crash only the
  // separate read-only receipt check can establish the application outcome.
  lock();
  const stillAuthorized = () =>
    current(true) &&
    Date.parse(m.expires) > Date.now() &&
    hash(portal.grant(id, 'verify_email')?.application ?? null) === pin;
  if (!stillAuthorized()) return wait;
  const result = code
    ? await portal.confirmApplicationCode(target, rule.challengeId, signal, stillAuthorized)
    : await portal.openApplicationLink(target, href, signal, stillAuthorized);
  if (signal?.aborted || !matchedProof(result, target, last.document) ||
      result.origin !== new URL(target.url).origin || result.purpose !== rule.purpose ||
      (code && result.challengeId !== rule.challengeId) ||
      result.confirmed !== true || result.redirected !== false) return wait;
  return { id, status: 'verified', next: 'verify_submission' };
}
