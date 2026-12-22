import { key } from '../common/safety.mjs';

// These phrases can only reduce automation. They are not instructions to
// execute. Avoid mistaking a ban during an interview for a ban on applying.
export function personalApplication(text) {
  const s = key(text).replace(/[\u2010-\u2015-]/gu, ' ');
  return (
    /\b(?:not (?:an? )?automated (?:mass )?(?:submission|application)|i (?:have )?personally (?:completed|reviewed|wrote|prepared) (?:this|my|the) (?:form|application|responses?|answers?))\b/.test(
      s
    ) ||
    /\b(?:not (?:currently )?accept(?:ing)?|do not accept|will not accept|no) (?:applications? (?:through|from|via) )?(?:third party application services?|automated (?:submissions?|applications?))\b/.test(
      s
    ) ||
    /\b(?:do not|must not|may not|cannot|without) (?:use |using |the use of )?(?:generative )?(?:ai|artificial intelligence|chatgpt|automation|automated tools)\b[^.!?;]{0,85}\b(?:this (?:application|form)|application (?:answers?|questions?|responses?)|to apply|to submit (?:an?|your) application)\b/.test(
      s
    ) ||
    /\b(?:applications?|application responses?) must be (?:completed|submitted|written) (?:by (?:the applicant|you) (?:personally|directly)|without (?:the (?:use|help) of )?(?:generative )?ai)\b/.test(
      s
    )
  );
}
export function requiresPerson(job) {
  return (
    personalApplication(job.description) ||
    job.fields.some((f) => f.required !== false && personalApplication(f.label))
  );
}

// Only reduce access. Never collect the answer, identifiers or tax details.
// A later payroll step is not an application requirement. An uncertain or
// conditional requirement must not silently authorize a portal action either.
const restricted = /\b(?:w\s*o\s*t\s*c|work opportunity tax credit|s\s*s\s*n|social security (?:number|no|#)|num[eé]ro de s[eé]curit[eé] sociale)\b/i;
function privacyText(text) {
  return key(text || '').replace(/\bs\.\s*s\.\s*n\b\.?/g, 'ssn')
    .replace(/\bw\.\s*o\.\s*t\.\s*c\b\.?/g, 'wotc').replace(/[-\u2010-\u2015]/g, ' ');
}
const notApplication = /\b(?:optional|voluntary|not (?:required|mandatory)|do not (?:include|provide|enter|require)|never (?:provide|enter|request)|after (?:an? )?(?:hire|offer|acceptance)|once hired|upon hire|during onboarding|post hire|payroll only)\b/;
export function restrictedControl(field) {
  const s = privacyText(field.label);
  if (!restricted.test(s) && !/\bsocial security\s*#/.test(s)) return null;
  if (field.required === false) return 'skip';
  if (field.required !== true || field.when || notApplication.test(s) ||
      /^(?:do you|are you|will you|have you|can you|does|i acknowledge)\b/.test(s)) return 'review';
  return 'required';
}
// Every campaign has its own exact rules. No executable patterns, free-form
// instructions, answer values or permissions in a rule. A conditional or
// ambiguous control cannot by itself exclude a listing.
export function fieldGate(job, policy = {}) {
  let review = false;
  for (const rule of policy?.requiredFieldRules || []) {
    if (rule.employer && key(rule.employer) !== key(job.company)) continue;
    for (const f of job.fields) {
      if (f.required === false || key(f.label) !== key(rule.label)) continue;
      if (rule.action === 'exclude' && f.required === true && !f.when) return 'exclude';
      review = true;
    }
  }
  return review ? 'review' : null;
}
export function restrictedApplication(job) {
  let review = false;
  for (const field of job.fields) {
    const result = restrictedControl(field);
    if (result === 'required') return result;
    if (result === 'review') review = true;
  }
  for (const line of privacyText(job.description).split(/[.!?;•\n]/)) {
    if (!restricted.test(line) || notApplication.test(line)) continue;
    if (/\b(?:to apply|application|applicants?|candidates?)\b/.test(line) &&
        /\b(?:must|required|requires?|mandatory|needed)\b/.test(line) &&
        !/\b(?:may|might|if|no|not|without|notified)\b/.test(line)) return 'required';
    if (/\b(?:must|required|mandatory|submit|complete|provide|enter)\b/.test(line)) review = true;
  }
  return review ? 'review' : null;
}
