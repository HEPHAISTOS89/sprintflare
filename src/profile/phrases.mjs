import { z } from 'zod';
import { assert, hash } from '../common/safety.mjs';
import { canonical, withheld } from '../campaign/domains.mjs';
import { forProfession, identifier, visibleEntry } from './schema.mjs';

const digest = z.string().regex(/^[a-f0-9]{24}$/);
export const newProject = z.strictObject({
  title: z.string().trim().min(1).max(110),
  organization: z.string().trim().min(1).max(115),
  dates: z.string().trim().min(1).max(45).optional(),
});
export const phraseInput = z.strictObject({
  kind: z.literal('project_phrase'),
  posting: digest,
  project: identifier,
  phrase: digest,
  entry: identifier.optional(),
  newProject: newProject.optional(),
});

// A proof ID addresses a template + project snapshot + effective profile and
// role. The host cannot supply words, technologies, authorship or a source.
export function projectPhrases(state, item, { project, privateView = false, all = false } = {}) {
  const evaluation = item?.evaluation;
  const prior = state.tracks?.[item?.id];
  if (
    !evaluation ||
    !state.projects.length ||
    ['quarantine', 'excluded'].includes(evaluation.band) ||
    state.policy?.level === 0 ||
    item.possibleDuplicate ||
    (prior && prior.state !== 'active')
  )
    return [];
  const profile = forProfession(state.profile, evaluation.domain.code);
  const { hide, avoid } = profile.preferences;
  const wanted = new Map(evaluation.requirements.map((r) => [canonical(r.skill), r]));
  const candidates = [];
  const basis = hash(profile);
  for (const p of state.projects) {
    if (p.unavailable || (project && p.id !== project) || hide.includes(p.id) || withheld(p.id, avoid))
      continue;
    const existing = profile.entries.find((e) => e.id === p.id);
    const related = profile.entries.filter((e) => e.id === p.id || e.facts.some((f) => f.project === p.id));
    const linked = related.filter((e) => e.kind === 'project');
    if (related.some((e) => !visibleEntry(e, profile)) || (existing && existing.kind !== 'project')) continue;
    for (const op of p.actions || []) {
      const ref = 'action-' + hash([p.id, p.snapshot, op.key]).slice(0, 24);
      if (
        state.dismissedActions?.[ref] ||
        hide.includes(ref) ||
        related.some((e) =>
          e.facts.some(
            (f) =>
              f.id === ref ||
              (f.project === p.id &&
                (f.allowed === 'internal' || hide.includes(f.id)) &&
                (!f.skills.length || f.skills.some((s) => op.skills.includes(canonical(s)))))
          )
        )
      )
        continue;
      if (withheld([op.text, ...op.skills].join(' '), avoid)) continue;
      const matches = op.skills.map((s) => wanted.get(canonical(s))).filter(Boolean);
      if (!matches.length) continue;
      const score =
        matches.reduce(
          (total, r) =>
            total +
            ({ required: 12, preferred: 6, mentioned: 2 }[r.status] || 0) +
            (r.support === 'example' ? 0 : 3),
          0
        ) + Number(op.authorTouched);
      const phrase = hash([
        basis,
        ref,
        op.text,
        op.skills,
        item.id,
        item.version,
        evaluation.requirements,
      ]).slice(0, 24);
      candidates.push({
        phrase,
        project: p.id,
        text: op.text,
        skills: op.skills,
        matches: matches.map((r) => ({ skill: r.skill, status: r.status })),
        evidence: {
          source: p.remote ? 'github' : 'local',
          snapshot: p.snapshot,
          operation: op.key,
          line: op.line,
          fileTouchedByMatchedAuthor: op.authorTouched,
          incomplete: p.incomplete,
          ...(privateView && { path: op.path, commit: p.remote?.commit }),
        },
        attribution: 'Confirm your own contribution and permission to disclose before use.',
        requiresConfirmation: true,
        needsProject: !linked.length,
        ...(linked.length > 1 && !existing && { chooseEntry: linked.map((e) => e.id) }),
        score,
      });
    }
  }
  return candidates
    .sort((a, b) => b.score - a.score || a.phrase.localeCompare(b.phrase))
    .slice(0, all ? undefined : 12)
    .map(({ score, ...result }) => result);
}

// A single review can unlock many roles. The reference must still name one
// current posting, not an invented cross-job requirement.
export function groupPhrases(state, items, proposals, { limit = 20, offset = 0 } = {}) {
  const groups = new Map();
  const basis = hash(state.profile);
  const pending = new Set(
    proposals.filter((p) => p.request.fact?.action && p.basis === basis).map((p) => p.request.fact.id)
  );
  for (const item of items) {
    for (const row of projectPhrases(state, item, { all: true })) {
      const ref = 'action-' + hash([row.project, row.evidence.snapshot, row.evidence.operation]).slice(0, 24);
      let group = groups.get(ref);
      if (!group) {
        group = {
          ...row,
          posting: item.id,
          pending: pending.has(ref),
          affected: 0,
          requiredBy: 0,
          firstJobIds: [],
        };
        groups.set(ref, group);
      }
      group.affected++;
      if (row.matches.some((m) => m.status === 'required')) group.requiredBy++;
      if (group.firstJobIds.length < 10) group.firstJobIds.push(item.id);
    }
  }
  const rows = [...groups.values()].sort(
    (a, b) =>
      Number(a.pending) - Number(b.pending) ||
      b.requiredBy - a.requiredBy ||
      b.affected - a.affected ||
      a.phrase.localeCompare(b.phrase)
  );
  return {
    total: rows.length,
    items: rows.slice(offset, offset + limit),
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    note: 'One review per project action. Matches refer to the representative posting; counts are potential uses, not guarantees of inclusion.',
  };
}

export function phraseFact(state, item, input, via) {
  assert(
    item && !item.possibleDuplicate && item.id === input.posting,
    'Use a reviewed, distinct posting for this draft.'
  );
  const proposal = projectPhrases(state, item, { project: input.project, all: true }).find(
    (row) => row.phrase === input.phrase
  );
  assert(proposal, 'No current supporting action. Review the offer and project again.');
  const linked = state.profile.entries.filter(
    (e) => e.kind === 'project' && e.facts.some((f) => f.project === input.project)
  );
  const existing =
    state.profile.entries.find((e) => e.id === (input.entry || input.project)) ||
    (!input.entry && linked.length === 1 ? linked[0] : null);
  assert(
    existing
      ? !input.newProject &&
          existing.kind === 'project' &&
          (existing.id === input.project || existing.facts.some((f) => f.project === input.project))
      : !input.entry && !linked.length && input.newProject,
    'Use the linked project or supply its title and organization for review.'
  );
  const evidence = proposal.evidence;
  return {
    kind: 'fact',
    entry: existing?.id || input.project,
    source: via,
    ...(input.newProject && { newProject: input.newProject }),
    note: 'Check that you did this work, that this project is correct and that you can disclose it. Code alone does not prove authorship.',
    fact: {
      id: 'action-' + hash([input.project, evidence.snapshot, evidence.operation]).slice(0, 24),
      text: proposal.text,
      skills: proposal.skills,
      source:
        (evidence.source === 'github' ? 'GitHub' : 'Local') +
        ' project · ' +
        input.project +
        ' · line ' +
        evidence.line,
      project: input.project,
      snapshot: evidence.snapshot,
      action: evidence.operation,
      allowed: 'resume',
      topic: evidence.operation.startsWith('test-') ? 'validation' : 'contribution',
    },
  };
}
