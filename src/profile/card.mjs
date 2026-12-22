import { projectPhrases } from './phrases.mjs';
import { z } from 'zod';
import { assert, hash, isoDate, guardText, now, parse } from '../common/safety.mjs';
import { eligibleFacts, identifier, forProfession } from './schema.mjs';
import { canonical, withheld } from '../campaign/domains.mjs';

// Measurements can be recomputed without executing a candidate repository.
// The source, environment and attribution are still supplied by a person.
export const metricSchema = z.strictObject({
  id: identifier,
  project: identifier,
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
  date: z.string().refine(isoDate),
  name: z.string().trim().min(1).max(90),
  source: z.string().trim().min(1).max(140),
  environment: z.enum(['synthetic', 'local', 'staging', 'production', 'study']),
  unit: z.enum(['ms', 's', 'MB', 'requests/s', 'items/s', 'count', '%', 'points']),
  samples: z.array(z.number().finite().min(0).max(1e14)).min(1).max(10000),
});
export function measurement(input, snapshots) {
  const m = parse(metricSchema, input, 'measurement');
  assert(
    m.date <= now().slice(0, 10) && snapshots[m.project] === m.snapshot,
    'The measurement needs a current project snapshot and a non-future date.'
  );
  assert(m.unit !== '%' || m.samples.every((n) => n <= 100), 'Out-of-range percentage.');
  assert(!guardText(JSON.stringify(m)).length, 'Unsafe measurement.');
  const { samples, ...description } = m;
  const values = samples.slice().sort((a, b) => a - b),
    n = values.length;
  const median = n % 2 ? values[(n - 1) / 2] : (values[n / 2 - 1] + values[n / 2]) / 2;
  const p95 = values[Math.ceil(0.95 * n) - 1];
  return {
    ...description,
    n,
    median,
    p95,
    min: values[0],
    max: values[n - 1],
    digest: hash(m),
    confidence: 'verified',
    verified:
      'Arithmetic on supplied samples only. The experiment, provenance, environment and authorship are not independently verified.',
    publication: 'internal',
  };
}
const topics = [
  'problem',
  'contribution',
  'decision',
  'challenge',
  'validation',
  'deployment',
  'metric',
  'learning',
];
const hints = {
  mobile: 'Describe a device constraint, the affected screen and a check you performed.',
  platform: 'Explain a rollout or recovery decision. What did you actually operate?',
  backend: 'Trace one request through the service and storage layers. How did you verify the failure case?',
  data: 'Describe a data quality check and one decision it informed.',
  product: 'Which user problem led to a change, and what evidence influenced the decision?',
  machine: 'What was the evaluation setup, baseline and limitation?',
  research: 'What was the question, method, limitation and your own contribution?',
};
export function projectCard(state, id, { item, privateView = false, metrics = [] } = {}) {
  const evaluation = item?.evaluation;
  const p = state.projects.find((p) => p.id === id);
  assert(p && !p.unavailable, 'Project is unavailable; check access before consulting evidence.');
  const role = evaluation?.domain.code,
    profile = forProfession(state.profile, role);
  assert(
    !profile.preferences.hide.includes(id) && !withheld(id, profile.preferences.avoid),
    'Project hidden by candidate.'
  );
  const evidence = eligibleFacts(profile, state.snapshots).filter((f) => f.project === id);
  const required = new Set(evaluation?.requirements.map((r) => canonical(r.skill)) || []);
  const matched = (f) => f.skills.filter((s) => required.has(canonical(s)));
  const ranked = evidence
    .map((f) => ({
      id: f.id,
      topic: f.topic || 'contribution',
      relevance: matched(f),
      confidence: 'user-confirmed',
      ...(privateView
        ? { wording: f.text, source: f.source, period: f.period, reviewedOn: f.reviewedOn }
        : {}),
    }))
    .sort((a, b) => b.relevance.length - a.relevance.length);
  const internal = profile.entries
    .flatMap((e) => e.facts)
    .filter((f) => f.project === id && f.allowed === 'internal').length;
  const visibleMetrics = metrics.filter((m) => m.project === id && state.snapshots[id] === m.snapshot);
  const patterns = p.signals
    .filter((s) => s.signal !== 'supporting' && !withheld(s.label, profile.preferences.avoid))
    .map((s) => ({
      topic: s.label,
      files: s.files,
      touchedFiles: s.touched,
      matched: required.has(canonical(s.label)),
      ...(privateView ? { examples: s.examples } : {}),
    }))
    .sort((a, b) => Number(b.matched) - Number(a.matched));
  const missing = topics.filter((t) => !ranked.some((r) => r.topic === t));
  return {
    id,
    snapshot: p.snapshot,
    available: !p.unavailable,
    incomplete: p.incomplete,
    observed: {
      files: p.fileCount,
      testFiles: p.testFiles,
      documents: p.documents?.map((d) => d.kind) || [],
      history: p.history,
      localImportEdges: p.structure.resolvedImports,
      filesImportedByTests: p.structure.filesImportedByTests,
      patterns,
    },
    inferred: {
      layers: p.structure.layers.map((l) => l.name),
      possiblePaths: p.structure.connections,
      warning: 'Static indicators, not validated ownership, test results, deployment or impact.',
    },
    verified: {
      measurements: privateView ? visibleMetrics : visibleMetrics.length,
      scope: 'Only the arithmetic of supplied records.',
    },
    confirmed: ranked,
    phrases: projectPhrases(state, item, { project: id, privateView }),
    unknown: missing,
    confidential: { withheld: internal },
    interview: {
      question:
        hints[role] || 'What was the constraint, what did you change, and how was the result checked?',
      facts: ranked.slice(0, 3).map((f) => f.id),
      followUp: missing.length ? 'Confirm the ' + missing[0] + ' before presenting it.' : null,
    },
    policy:
      'Only approved, disclosable snapshot-bound facts may become claims. Confirm limitations in your own words.',
  };
}
