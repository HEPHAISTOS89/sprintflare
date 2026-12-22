import { fold, key } from '../common/safety.mjs';
import { canonical, skillTerms } from '../campaign/domains.mjs';
import { selectContent } from './editor.mjs';

const active =
  /^(?:analyze|analysed|analyzed|automated|built|checked|compared|connected|created|cut|designed|developed|documented|evaluated|implemented|interviewed|introduced|launched|maintained|masked|measured|migrated|modeled|modelled|prepared|published|ran|reconciled|redesigned|reduced|replaced|resolved|reviewed|tested|traced|trained|used|wrote)\b/;
const projectPrompt = /\b(?:a |one |your |technical |recent |previous |relevant )project\b/i;
const experiencePrompt =
  /\b(?:experience (?:with|using|in|building)|an example of|an example where|a feature (?:you|that)|a technical challenge|a time (?:when )?you)\b/i;
const personal =
  /\b(?:why|motivat\w*|passion\w*|inspir\w*|interested|compensation|visa|disabilit\w*|diversity|confidential|references?|demographic|legal|manager.s|certif\w*)\b/i;
const allowed =
  /^(?:please )?(?:tell us about|describe|share|give us|provide|outline|explain|briefly describe)\b/i;
export function firstPerson(text) {
  const [word] = text.split(' ');
  if (!active.test(key(word))) return null;
  return 'I ' + word.toLowerCase() + text.slice(word.length);
}

// A selected excerpt is a review draft, never an approved application answer.
// No employer praise, invented motivation, numbers, interpolation of job copy,
// or use of unrelated experience to hide a missing skill.
export function answerDrafts(profile, evaluation, fields, options = {}) {
  const content = selectContent(profile, evaluation, options);
  const entries = content.groups.flatMap((g) => g.entries);
  const results = [];
  for (const field of fields) {
    if (
      field.state !== 'ask' ||
      field.question?.kind !== 'exact' ||
      field.question.format !== 'text' ||
      !field.required
    )
      continue;
    const prompt = fold(field.label);
    if (!allowed.test(prompt) || personal.test(prompt)) continue;
    const project = projectPrompt.test(prompt);
    if (!project && !experiencePrompt.test(prompt)) continue;
    const named = skillTerms(prompt)
      .filter((s) => !['Writing', 'Research', 'Analysis'].includes(s))
      .map(canonical);
    if (!named.length && /\b(?:using|used|with|in|on|for|where|about how)\b/i.test(prompt)) continue;
    const candidates = [];
    for (const entry of entries) {
      if (project ? entry.kind !== 'project' : !['employment', 'project', 'research'].includes(entry.kind))
        continue;
      const context =
        entry.kind === 'employment' ? 'At ' + entry.organization + ', ' : 'For ' + entry.title + ', ';
      const source = profile.entries.find((e) => e.id === entry.id);
      const facts = entry.facts.map((f) => ({
        ...f,
        skills: source.facts.find((s) => s.id === f.id).skills.map(canonical),
      }));
      for (const fact of facts) {
        const explicit = skillTerms(fact.text).map(canonical);
        if (!named.every((s) => fact.skills.includes(s) && explicit.includes(s))) continue;
        const lead = firstPerson(fact.text);
        if (!lead) continue;
        const text = context + lead;
        if (text.length > (field.question.limit || 900) || text.length > 900) continue;
        candidates.push({
          key: field.question.key,
          text,
          entry: entry.id,
          factId: fact.id,
          source: fact.source,
          review: 'Check that this answers the whole question before approving it for this posting.',
          score: fact.score,
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length) {
      const { score, ...suggestion } = candidates[0];
      results.push(suggestion);
    }
  }
  return results;
}
