import { assert } from '../common/safety.mjs';

// Triage work, not answers. Codes come from the evaluator, not from the job.
// A shared reason never means that the underlying decisions are equivalent.
const needsSource = {
  opening: 'Confirm the opening and date on the employer listing',
  stale: 'Refresh the stale posting',
  description: 'Find the full job description',
  location: 'Verify the location or work arrangement',
  missingDuration: 'Confirm the duration',
  missingSchedule: 'Find the exact start and end dates',
  employment: 'Confirm the employment type',
  period: 'Check the hiring period',
  pay: 'Verify the pay range, currency and unit',
};
const checks = {
  restrictedForm: 'Review restricted field requirements without disclosing protected data',
  requiredField: 'Review the required field against the selected campaign rules',
  personalSubmission: 'Leave a restricted application or personal authorship declaration to the candidate',
  references: 'Check which references are required before proceeding',
  duplicate: 'Compare URLs and requisitions before taking any step',
  chooseLocation: 'Review the location choices',
  return: 'Check return-to-study or post-internship availability',
  track: 'Review the selected discipline, not every track combined',
  graduation: 'Compare the graduation window',
  grade: 'Check the stated GPA, scale and program',
  education: 'Check enrollment and degree level',
  schedule: 'Compare the stated dates with availability',
  duration: 'Check availability for the stated duration',
  discipline: 'Check the required field of study',
  internship: 'Verify previous internship experience',
  experience: 'Check the stated experience threshold',
  license: 'Check the required credential',
  language: 'Review the language and proficiency required',
  restriction: 'Review restricted eligibility wording for this role',
  authorization: 'Check work eligibility for this role',
  sponsorship: 'Review this employer’s sponsorship restriction',
  alternatives: 'Read alternative requirements in context',
  evidence: 'Review the supporting work examples',
  manual: 'Read the requirements individually',
};
const labels = { ...needsSource, ...checks };
export const screeningLanes = Object.freeze(['check', 'source', 'duplicate']);

export function screening(batch, { limit = 20, offset = 0, lane } = {}) {
  assert(
    Number.isSafeInteger(limit) &&
      limit >= 1 &&
      limit <= 100 &&
      Number.isSafeInteger(offset) &&
      offset >= 0,
    'Choose 1 to 100 holds and a non-negative offset.'
  );
  assert(lane === undefined || screeningLanes.includes(lane), 'Choose check, source or duplicate.');
  const counts = { check: 0, source: 0, duplicate: 0 };
  const rows = [];
  for (const row of batch.results) {
    if (row.status !== 'review' || ['excluded', 'quarantine'].includes(row.band)) continue;
    const issues = new Set(
      (row.evaluation.issueCodes || []).map((code) => (Object.hasOwn(labels, code) ? code : 'manual'))
    );
    if (row.possibleDuplicate) issues.add('duplicate');
    if (!issues.size) issues.add('manual');
    const codes = [...issues];
    const bucket = row.possibleDuplicate
      ? 'duplicate'
      : codes.some((code) => Object.hasOwn(needsSource, code))
        ? 'source'
        : 'check';
    counts[bucket]++;
    if (lane && bucket !== lane) continue;
    rows.push({ id: row.id, lane: bucket, score: row.score, codes });
  }
  rows.sort(
    (a, b) =>
      screeningLanes.indexOf(a.lane) - screeningLanes.indexOf(b.lane) ||
      (b.score ?? -1) - (a.score ?? -1) ||
      a.codes.length - b.codes.length ||
      a.id.localeCompare(b.id)
  );
  const issues = new Map();
  for (const row of rows)
    for (const code of row.codes) {
      if (!issues.has(code)) issues.set(code, { code, task: labels[code], affected: 0, firstJobIds: [] });
      const group = issues.get(code);
      group.affected++;
      if (group.firstJobIds.length < 5) group.firstJobIds.push(row.id);
    }
  return {
    counts,
    total: rows.length,
    offset,
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    groups: [...issues.values()].sort((a, b) => b.affected - a.affected || a.code.localeCompare(b.code)),
    items: rows.slice(offset, offset + limit),
    note: 'Check each role individually. Source gaps need listing evidence, not a candidate answer. Group counts overlap. All listed roles remain on hold.',
  };
}
