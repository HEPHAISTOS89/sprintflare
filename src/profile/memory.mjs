import { newProject } from './phrases.mjs';
import { agentFamilies } from '../common/agents.mjs';
import { z } from 'zod';
import { assert, fold, hash, guardText, now, parse, distinct } from '../common/safety.mjs';
import {
  candidate,
  identifier,
  currentSource,
  preferencePatch,
  roleKey,
  rolePreferences,
  factSchema,
  languageSchema,
  awardSchema,
  themeRule,
  themeKey,
} from './schema.mjs';
import { decisionFor } from '../campaign/questions.mjs';
import { canonical, skillCatalog, withheld } from '../campaign/domains.mjs';
import { checkRewrite } from '../resume/editor.mjs';

const source = z.enum(agentFamilies);
const hex = z.string().regex(/^[a-f0-9]{24}$/);
const basic = { source, note: z.string().trim().max(200).optional() };
export const proposalInput = z.discriminatedUnion('kind', [
  z
    .object({
      ...basic,
      kind: z.literal('answer'),
      key: hex,
      value: z.union([z.boolean(), z.number(), z.string().max(2000)]),
      expires: z.string().optional(),
    })
    .strict(),
  z
    .object({
      ...basic,
      kind: z.literal('preferences'),
      role: roleKey.optional(),
      changes: z.union([preferencePatch, rolePreferences]),
    })
    .strict(),
  z
    .object({
      ...basic,
      kind: z.literal('rewrite'),
      id: identifier,
      voice: z.enum(['plain', 'outcomes', 'concise']),
      text: z.string().trim().min(1).max(460),
    })
    .strict(),
  z.strictObject({ ...basic, kind: z.literal('theme'), rule: themeRule }),
  z.strictObject({ ...basic, kind: z.literal('language'), language: languageSchema }),
  z.strictObject({ ...basic, kind: z.literal('skill'), skill: z.string().trim().min(1).max(52) }),
  z.strictObject({ ...basic, kind: z.literal('recognition'), entry: awardSchema }),
  z
    .object({
      ...basic,
      kind: z.literal('fact'),
      entry: identifier,
      fact: factSchema,
      newProject: newProject.optional(),
    })
    .strict(),
]);
export function prepareProposal(input, profile, { questions = [], snapshots = {}, at = now() } = {}) {
  const p = parse(proposalInput, input, 'memory proposal');
  assert(!guardText(JSON.stringify(p)).length, 'Do not import instructions or credentials into memory.');
  let context;
  if (p.kind === 'answer') {
    const q = questions.find((item) => item.key === p.key);
    assert(q, 'Only propose an answer to an open question.');
    const { jobIds, occurrences, examples, ...scope } = q;
    decisionFor(scope, p.value, { source: p.source, expires: p.expires, today: at.slice(0, 10) });
    context = scope;
  } else if (p.kind === 'skill') {
    p.skill = canonical(p.skill);
    assert(
      skillCatalog.includes(p.skill) && !profile.skills.map(canonical).includes(p.skill),
      'Choose a catalog skill not already listed.'
    );
    assert(!withheld(p.skill, profile.preferences.avoid), 'A disclosure preference excludes this skill.');
    applyProfileChange(profile, p);
    context = { support: 'listed' };
  } else if (p.kind === 'preferences') {
    assert(Object.keys(p.changes).length, 'Provide at least one preference.');
    parse(p.role ? rolePreferences : preferencePatch, p.changes, 'scoped preferences');
    const settings = p.role ? profile.byRole[p.role] || {} : profile.preferences;
    context = Object.fromEntries(Object.keys(p.changes).map((k) => [k, settings[k]]));
  } else if (p.kind === 'theme') {
    const id = themeKey(p.rule);
    context = { id, previous: (profile.themes || []).find((r) => themeKey(r) === id) || null };
    applyProfileChange(profile, p);
  } else if (['language', 'recognition'].includes(p.kind)) {
    const item = p.language || p.entry;
    const source = p.language || item.recognition;
    assert(
      currentSource(source, snapshots) && (item.facts || []).every((f) => currentSource(f, snapshots)),
      'Use only current evidence.'
    );
    const existing = (p.language ? profile.languages : profile.entries).find((x) => x.id === item.id);
    assert(!existing || p.language || existing.kind === 'award', 'This entry ID is already in use.');
    context = { id: item.id, previous: existing || null };
    applyProfileChange(profile, p);
  } else if (p.kind === 'fact') {
    const fact = p.fact;
    const entry = profile.entries.find((e) => e.id === p.entry);
    assert(
      p.newProject ? !entry && p.entry === fact.project && fact.action : !!entry,
      'Choose an existing entry or a new project with evidence.'
    );
    if (fact.action) assert(!entry || entry.kind === 'project', 'Keep project work under the project.');
    assert(
      !profile.entries.some((e) => e.id === fact.id || e.facts.some((f) => f.id === fact.id)),
      'Fact ID already used.'
    );
    assert(currentSource(fact, snapshots), 'Fact requires a current source snapshot.');
    applyProfileChange(profile, p);
    context = { entry: p.entry };
  } else {
    const fact = profile.entries.flatMap((e) => e.facts).find((f) => f.id === p.id);
    assert(fact && fact.allowed === 'resume', 'Select a disclosable fact.');
    assert(currentSource(fact, snapshots), 'Evidence changed; review it first.');
    checkRewrite(fact.text, p.text, fact.action);
    context = { original: fact.text, previous: fact.variants?.[p.voice], source: fact.source };
  }
  const basis = hash(profile);
  return {
    id: hash({ basis, p, context }).slice(0, 24),
    request: p,
    basis,
    context,
    created: at,
    requiresConfirmation: true,
  };
}
export function acceptProposal(proposal, profile, { questions = [], snapshots = {}, at = now() } = {}) {
  const p = proposal.request;
  assert(proposal.basis === hash(profile), 'The profile changed. Review this proposal on the new profile.');
  const fresh = prepareProposal(p, profile, { questions, snapshots, at });
  assert(fresh.id === proposal.id, 'The target or context changed; review a new proposal.');
  if (p.kind === 'answer')
    return {
      decision: decisionFor(fresh.context, p.value, {
        source: p.source,
        expires: p.expires,
        today: at.slice(0, 10),
      }),
    };
  return { profile: applyProfileChange(profile, p) };
}
function applyProfileChange(profile, p) {
  const copy = structuredClone(profile);
  if (p.kind === 'skill') copy.skills.push(p.skill);
  if (p.kind === 'theme') {
    const id = themeKey(p.rule);
    copy.themes = (copy.themes || []).filter((r) => themeKey(r) !== id);
    copy.themes.push(p.rule);
  }
  if (p.language || p.kind === 'recognition') {
    const group = p.language ? copy.languages : copy.entries,
      next = p.language || p.entry;
    const index = group.findIndex((x) => x.id === next.id);
    if (index < 0) group.push(next);
    else group[index] = next;
  }
  if (p.kind === 'fact') {
    let target = copy.entries.find((e) => e.id === p.entry);
    if (p.newProject) {
      if (!target) {
        target = { id: p.entry, kind: 'project', ...p.newProject, facts: [] };
        copy.entries.push(target);
      } else
        assert(
          target.kind === 'project' &&
            ['title', 'organization', 'dates'].every((k) => target[k] === p.newProject[k]),
          'Resolve conflicting names for the same project first.'
        );
    }
    target.facts.push(p.fact);
  }
  if (p.kind === 'preferences') {
    if (p.role) copy.byRole[p.role] = { ...copy.byRole[p.role], ...p.changes };
    else Object.assign(copy.preferences, p.changes);
  }
  if (p.kind === 'rewrite') {
    const f = copy.entries.flatMap((e) => e.facts).find((f) => f.id === p.id);
    f.variants = { ...f.variants, [p.voice]: fold(p.text) };
  }
  return candidate(copy);
}
// Approve a manually selected set in one transaction. Check every proposal
// against the same visible baseline, reject overlaps instead of last-wins.
export function acceptChanges(entries, profile, state) {
  const slots = new Set();
  const awards = new Set(
    entries.filter((x) => x.request.kind === 'recognition').map((x) => x.request.entry.id)
  );
  const lockedFacts = new Set(
    profile.entries.filter((e) => awards.has(e.id)).flatMap((e) => e.facts.map((f) => f.id))
  );
  let updated = profile;
  for (const entry of entries) {
    const p = entry.request;
    assert(
      p.kind !== 'answer',
      'Review answers by their exact question scopes, separately from profile edits.'
    );
    assert(
      !((p.kind === 'fact' && awards.has(p.entry)) || (p.kind === 'rewrite' && lockedFacts.has(p.id))),
      'Overlapping award and fact changes.'
    );
    const fields =
      p.kind === 'theme'
        ? ['theme:' + themeKey(p.rule)]
        : p.kind === 'skill'
          ? ['skill:' + p.skill]
          : p.kind === 'language'
            ? ['language:' + p.language.id]
            : p.kind === 'recognition'
              ? ['recognition:' + p.entry.id]
              : p.kind === 'fact'
                ? ['fact:' + p.fact.id]
                : p.kind === 'rewrite'
                  ? ['rewrite:' + p.id + ':' + p.voice]
                  : Object.keys(p.changes).map((k) => 'preference:' + (p.role || 'default') + ':' + k);
    for (const key of fields) {
      assert(!slots.has(key), 'Overlapping proposals. Choose one change per setting or fact.');
      slots.add(key);
    }
    acceptProposal(entry, profile, state);
    updated = applyProfileChange(updated, p);
  }
  return updated;
}
// Active facts trump suggestions. All conflicting confirmed answers for a
// related scope must be resolved together before unattended re-use.
export function validateDecisions(decisions, today = now().slice(0, 10)) {
  const live = decisions.filter((d) => d.confirmed <= today && d.expires >= today);
  assert(distinct(live.map((d) => d.key)).length === live.length, 'Two answers target the same scope.');
  for (const d of live.filter((d) => d.kind === 'sponsorship' && d.horizon === 'both')) {
    const related = live.filter(
      (x) =>
        x.kind === d.kind &&
        x.country === d.country &&
        x.period === d.period &&
        x.employment === d.employment &&
        x.hours === d.hours &&
        x.posting === d.posting &&
        x.window === d.window &&
        x.jobId === d.jobId &&
        x.branch === d.branch &&
        x.version === d.version &&
        ['now', 'future'].includes(x.horizon)
    );
    assert(
      d.value
        ? !['now', 'future'].every((h) => related.some((r) => r.horizon === h && r.value === false))
        : !related.some((r) => r.value === true),
      'Conflicting sponsorship horizons. Correct or expire the related answer first.'
    );
  }
  return decisions;
}
