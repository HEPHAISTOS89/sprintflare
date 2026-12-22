import { assert, guardText, hash } from '../common/safety.mjs';
import { campaign } from '../campaign/engine.mjs';
import { registrationScope } from './journey.mjs';

// Inert exercises only. Subjects are fixed fixtures, not messages read from
// an inbox. No field accepts an actual address, verification URL or OTP.
const samples = {
  registration: 'Candidate account created',
  verification: 'Verify your candidate account',
  receipt: 'We received your application',
  assessment: 'Invitation to complete an assessment',
  interview: 'Invitation to interview',
  rejected: 'We will not move forward with your application',
  documents: 'Additional application documents requested',
};
export function classifySubject(subject) {
  if (typeof subject !== 'string' || subject.length > 160 || guardText(subject).length) return 'unknown';
  const rules = [
    ['registration', /\b(?:account created|account registration)\b/i],
    ['verification', /\b(?:verify|confirm) your (?:candidate account|email address)\b/i],
    ['receipt', /\b(?:received your application|application (?:received|confirmation))\b/i],
    ['assessment', /\b(?:assessment|coding challenge)\b/i],
    ['interview', /\b(?:invitation to interview|schedule an interview)\b/i],
    ['rejected', /\b(?:not move forward|not selected)\b/i],
    ['documents', /\badditional (?:application )?documents (?:requested|needed)\b/i],
  ];
  const hits = rules.filter(([, re]) => re.test(subject));
  return hits.length === 1 ? hits[0][0] : 'unknown';
}
export const sampleEvents = Object.keys(samples);
export function deliverPractice(db, state, id, kind) {
  const job = state.jobs.find((j) => j.id === id);
  assert(
    job?.synthetic && new URL(job.url).hostname.endsWith('.invalid') && !job.warnings.length,
    'Practice events require a fictional listing.'
  );
  assert(
    state.policy.level >= 2 &&
      state.policy.rehearsalGrants?.includes('mail') &&
      state.caps.connectors.includes('mail'),
    'Authorize the mail exercise and declare a mailbox capability.'
  );
  assert(
    Object.hasOwn(samples, kind) && classifySubject(samples[kind]) === kind,
    'Unknown exercise message.'
  );
  const scope = registrationScope(job, state.caps);
  const before = campaign(state).results.find((r) => r.id === id);
  const dedup = hash([
    id,
    job.version,
    scope,
    kind,
    kind === 'verification' ? before?.journey?.fingerprint : null,
  ]);
  if (db.get('practice-mail', dedup)) return { simulated: true, kind, duplicate: true, delivered: false };
  let next;
  if (kind === 'verification') {
    assert(
      before?.journey?.step === 'verification' && before.journey.status === 'handoff',
      'There is no matching pending verification.'
    );
    const scenarios = { ...state.scenarios, [id]: { ...state.scenarios[id], verification: 'valid' } };
    next = campaign({ ...state, scenarios });
    const resumed = next.results.find((r) => r.id === id);
    assert(
      resumed?.journey?.completed.includes('verification-consumed'),
      'Verification belongs to another account or challenge.'
    );
  }
  return db.write(
    'practice.receive',
    () => {
      if (next)
        for (const [key, checkpoint] of Object.entries(next.checkpoints))
          db.set('checkpoints', key, checkpoint);
      db.set('practice-mail', dedup, { id, kind, at: state.at, scope, simulated: true });
      return {
        simulated: true,
        kind,
        delivered: true,
        rehearsal: next?.results.find((r) => r.id === id)?.status,
        recordedAsHumanOutcome: false,
        submitted: false,
        externalWrites: 0,
      };
    },
    state.revision
  );
}
