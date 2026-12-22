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
