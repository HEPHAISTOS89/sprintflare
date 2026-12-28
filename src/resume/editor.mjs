import { assert, key, distinct, hash, now, fold } from '../common/safety.mjs';
import { contactLinks, destination, checkVisibleText } from './links.mjs';
import { eligibleFacts, forProfession, visibleRecognition, visibleEntry } from '../profile/schema.mjs';
import { canonical, skillTerms, withheld } from '../campaign/domains.mjs';

import { arrange, sectionNames, outline } from './structure.mjs';
import { presentation } from './presentation.mjs';
import { direct } from './directions.mjs';
import { composeIntent } from './composition.mjs';
import { languageRecords, recognitionTitle } from '../profile/background.mjs';
const starter =
  /^(?:responsible for|worked on|helped with|was tasked with|duties included|participated in|utilized|i |we )/i;
const filler =
  /\b(?:leverage[ds]?|synerg\w+|seamless\w*|dynamic|cutting.edge|go.getter|ninja|rockstar|passionate|results.driven|various|innovative|world.class|game.changing|best.in.class|robust|spearhead\w*|facilitat\w*|strong track record)\b/i;
// Keep order and multiplicity: "from 40 ms to 12 ms" is not "12 to 40".
// Prefer refusing an ambiguous rewrite to silently upgrading a result.
function numeric(s) {
  const amounts =
    /(?<![\p{L}\d])(?:[€£$]|USD|GBP|EUR|CAD)?\s*[+\-−]?\d+(?:[.,]\d+)*(?:\s*(?:%|×|(?:percentage points?|percent|milliseconds?|ms|seconds?|sec|s|minutes?|min|hours?|hrs?|days?|weeks?|months?|years?|kb|mb|gb|tb|kbps|mbps|gbps|usd|cad|gbp|eur|thousand|million|billion|[xkmb])\b))?\+?/giu;
  return [...fold(s).matchAll(amounts)].map(([raw]) =>
    key(raw)
      .replace(/\s/g, '')
      .replace('−', '-')
      .replace('×', 'x')
      .replace(/milliseconds?$/, 'ms')
      .replace(/(?:seconds?|sec)$/, 's')
      .replace(/minutes?$/, 'min')
      .replace(/(?:hours?|hrs?)$/, 'h')
      .replace(/percent$/, '%')
  );
}
const direction = {
  lower: /\b(?:cut|cutting|reduc\w+|decreas\w+|fell|drop\w*|lower\w*|down)\b/i,
  higher: /\b(?:increas\w+|grew|raised?|rose|rising|up|boost\w*)\b/i,
};
export function checkRewrite(original, text, action = null) {
  assert(
    JSON.stringify(numeric(original)) === JSON.stringify(numeric(text)),
    'Rewording changes a number, order or unit. Review the source fact instead.'
  );
  if (numeric(original).length) {
    for (const [a, b] of [
      [direction.lower, direction.higher],
      [direction.higher, direction.lower],
    ])
      assert(
        !(a.test(original) && !b.test(original) && b.test(text) && !a.test(text)),
        'Rewording reverses the reported change.'
      );
  }
  const shared =
    /\b(?:as part of|helped|assisted|co[- ]?(?:led|wrote|developed|authored|designed|created)|contributed|worked with|collaborated|paired with|supported the team|jointly|participated)\b/i;
  if (shared.test(original))
    assert(
      shared.test(text) && !/\b(?:single-handedly|alone|solely|independently)\b/i.test(text),
      'Rewording changes shared responsibility. Clarify your contribution in the source fact.'
    );
  const live = /\b(?:production|paying customers|live deployment|real users|commercial release)\b/i;
  assert(!live.test(text) || live.test(original), 'Rewording introduces a production claim.');
  const existing = new Set(skillTerms(original));
  const next = skillTerms(text);
  assert(
    next.every((s) => existing.has(s)),
    'Rewording introduces a new recognized skill.'
  );
  if (action) {
    assert(!existing.size || next.some((s) => existing.has(s)), 'Keep the project evidence in the wording.');
    assert(
      !/\b(?:never|not|no|didn.t|without|unfamiliar|unrelated)\b/i.test(text),
      'Reject an inaccurate action instead of keeping its skills.'
    );
  }
  for (const marker of [
    /\b(?:synthetic|simulated)\b/i,
    /\b(?:prototype|proof of concept)\b/i,
    /\b(?:estimated|approximately|about|roughly)\b/i,
    /\b(?:up to|at most|no more than)\b/i,
    /\b(?:in a lab|in the lab|laboratory|test environment|sandbox|in testing|in tests)\b/i,
    /\b(?:not|never|no)\b/i,
  ])
    assert(!marker.test(original) || marker.test(text), 'Rewording drops a material qualification.');
  // The checks above cannot verify meaning. User approval is still mandatory.
}
export function feedback(text) {
  const flags = [];
  if (starter.test(text)) flags.push('Open with what you did rather than your assignment.');
  if (filler.test(text)) flags.push('Replace a generic adjective or verb with the specific change.');
  if (text.split(/\s+/).length > 34) flags.push('Shorten this to one action and its result or purpose.');
  if (text.split(/\s+/).length < 5) flags.push('Add the context or purpose, if supported.');
  if ((text.match(/[;:]/g) || []).length > 2) flags.push('Split the list into separate ideas.');
  if (
    /\b(?:increased|grew|improved|decreased|reduced|saved|boosted|accelerated|doubled)\b/i.test(text) &&
    !numeric(text).length
  )
    flags.push('Explain how you observed this change. Do not invent a number.');
  return flags;
}
export function selectContent(profile, evaluation, { snapshots = {}, at = now() } = {}) {
  assert(
    !['quarantine', 'excluded'].includes(evaluation.band),
    'This listing cannot be used for a resume.'
  );
  profile = forProfession(profile, evaluation.domain.code);
  const p = profile.preferences;
  const avoid = (s) => withheld(s,p.avoid);
  const facts = eligibleFacts(profile, snapshots);
  const ids = new Set(facts.map((f) => f.id));
  const posted = new Map(
    evaluation.requirements.map((r) => [
      canonical(r.skill),
      { required: 12, preferred: 6, mentioned: 3 }[r.status],
    ])
  );
  const domain = new Set(evaluation.domain.skills.map(canonical));
  const termScore = (s) => (posted.get(canonical(s)) || 0) + (domain.has(canonical(s)) ? 3 : 0);
  const selected = [],
    omissions = [],
    notes = [];
  for (const [index, e] of profile.entries.entries()) {
    if (e.kind === 'award' && !visibleRecognition(e, profile, snapshots)) {
      if (!p.hide.includes(e.id))
        omissions.push({ id: e.id, why: 'Recognition not granted, private, unconfirmed or stale' });
      continue;
    }
    const hidden = !visibleEntry(e, profile);
    const chosen = [];
    for (const f of e.facts) {
      if (hidden || !ids.has(f.id)) {
        omissions.push({ id: f.id, why: 'Hidden, restricted or stale evidence' });
        continue;
      }
      if (f.action && !f.skills.some((s) => posted.has(canonical(s)))) {
        omissions.push({ id: f.id, why: 'Reviewed project action not requested for this role' });
        continue;
      }
      const alt = f.variants?.[p.voice];
      if (alt) checkRewrite(f.text, alt, f.action);
      const original = alt && !avoid(alt) ? alt : f.text;
      const text = /[.!?]$/.test(original) ? original : original + '.';
      const comments = feedback(text);
      if (comments.length) notes.push({ id: f.id, comments });
      const rank = distinct(f.skills.map(canonical)).reduce((sum, s) => sum + termScore(s), 0);
      const voice =
        p.voice === 'outcomes' && numeric(text).length
          ? 5
          : p.voice === 'concise'
            ? Math.max(0, 6 - text.length / 34)
            : 0;
      const priority = p.prioritize.includes(f.id) || p.prioritize.includes(e.id);
      chosen.push({
        id: f.id,
        text,
        source: f.source,
        ...(f.action && { action:f.action }),
        matched: f.skills.filter((s) => posted.has(canonical(s))),
        priority,
        score: rank + voice + Number(priority) * 200 + (f.action ? 12 : 0) - comments.length * 2,
      });
    }
    if (hidden || (!chosen.length && e.facts.length)) continue;
    chosen.sort((a, b) => b.score - a.score);
    for (const f of chosen.slice(p.maxBullets)) omissions.push({ id: f.id, why: 'Bullet limit' });
    const roleMatch = e.recognition?.roles.includes(evaluation.domain.code) || false;
    const recordWeight = roleMatch
      ? 24
      : e.kind === 'award' && e.recognition.status === 'received'
        ? 5
        : ['publication', 'presentation'].includes(e.kind) && evaluation.domain.code === 'research'
          ? 16
          : 0;
    selected.push({
      id: e.id,
      kind: e.kind,
      title: e.kind === 'award' ? recognitionTitle(e) : e.title,
      organization: e.organization,
      dates: e.dates,
      location: e.location,
      roleMatch,
      recognition: e.recognition,
      primary: profile.primaryEducation === e.id,
      link: p.includeOptionalLinks && e.url && !avoid(e.url) ? destination(e.url) : undefined,
      facts: chosen.slice(0, p.maxBullets),
      position: index,
      score: recordWeight + Math.max(0, ...chosen.map((f) => f.score)),
      priority: p.prioritize.includes(e.id),
    });
  }

  // A reviewed snapshot can supply a skill even if the person did not
  // manually list it. Never copy a raw repository signal or a stale claim.
  const included = new Set(selected.flatMap(e=>e.facts.map(f=>f.id)));
  const reviewed = facts.filter(f => f.action && included.has(f.id)).flatMap(f=>f.skills).filter(s => posted.has(canonical(s)));
  const declared = new Set(profile.skills.map(canonical));
  const derived = distinct(reviewed.map(canonical)).filter(s => !declared.has(s));
  const skills = [...new Map([...reviewed, ...profile.skills].filter(s=>!avoid(s))
    .map(s=>[canonical(s),s])).values()].sort(
    (a, b) => termScore(b) - termScore(a)
  );
  const relevant = skills.filter((s) => termScore(s) > 0);
  const display = (relevant.length ? relevant : evaluation.domain.code === 'general' ? skills : []).slice(
    0,
    14
  );
  const links = p.includeOptionalLinks ? contactLinks(profile.links, avoid, p.linkOrder) : [];
  const contact = [profile.city, profile.email, profile.phone]
    .filter(Boolean)
    .map((label) => ({ label }))
    .concat(links);
  const summary = profile.summary && !avoid(profile.summary) ? profile.summary : undefined;
  if (summary && feedback(summary).length) notes.push({ id: 'summary', comments: feedback(summary) });
  assert(selected.length, 'No disclosable resume entries remain.');
  const headline = profile.headline && !avoid(profile.headline) ? profile.headline : undefined;
  const languageEvidence = languageRecords(profile, snapshots, at.slice(0, 10))
    .map((l) => {
      const match = evaluation.checks?.find((c) => c.kind === 'language' && c.evidence === l.id);
      const featured = p.prioritize.includes(l.id);
      return {
        ...l,
        required: match?.status === 'required',
        priority: featured,
        score: featured ? 200 : match?.status === 'required' ? 90 : match ? 48 : 12,
      };
    })
    .sort((a, b) => b.score - a.score);
  const languages = languageEvidence.map((l) => l.label);
  const plan = arrange(profile, evaluation, selected, display, languageEvidence, at.slice(0, 10));
  const style = presentation(profile, evaluation, selected);
  style.order = plan.order[0];
  Object.assign(style, composeIntent(p, evaluation.domain, selected, plan));
  direct(style, p, evaluation.domain);
  const headings = sectionNames(style.language);
  const groups = plan.order
    .map((kind) => {
      const entries = selected.filter((e) => e.kind === kind);
      if (['project', 'publication', 'presentation', 'award'].includes(kind))
        entries.sort(
          (a, b) => Number(b.priority) - Number(a.priority) || b.score - a.score || a.position - b.position
        );
      return { kind, name: headings[kind], entries };
    })
    .filter((g) => g.entries.length);
  const required = evaluation.requirements
    .filter((r) => r.status === 'required' && r.support !== 'unverified')
    .map((r) => canonical(r.skill));
  const visible = [
    profile.name,
    headline,
    ...contact.map((v) => v.label),
    summary,
    ...display,
    ...languages,
    ...groups.flatMap((g) =>
      g.entries.flatMap((e) => [
        e.title,
        e.organization,
        e.location,
        e.dates,
        ...e.facts.map((f) => f.text),
      ])
    ),
  ];
  visible.filter(Boolean).forEach(checkVisibleText);
  return {
    name: profile.name,
    headline,
    contact,
    summary,
    style,
    groups,
    plan,
    required,
    skills: display,
    ...(derived.length && {derived}),
    languages,
    languageEvidence,
    omissions,
    notes,
    guidance: {
      profession: evaluation.domain.name,
      focus: evaluation.domain.intent,
      caution: evaluation.domain.avoid,
    },
  };
}

// Remove one lowest-value OPTIONAL item at a time. No substring clipping,
// invisible text, synthetic keyword block or replacement of job titles.
export function shorten(content) {
  const slots = [];
  const cut = (score, id, fn) => slots.push({ score, id, fn });
  const protects = (f) => f.matched.some((s) => content.required.includes(canonical(s)));
  for (const group of content.groups)
    for (const [i, entry] of group.entries.entries()) {
      if (entry.facts.length > 1)
        for (const f of entry.facts)
          if (!f.priority)
            cut(f.score + 5 + (entry.kind === 'employment' ? 8 : 0) + (protects(f) ? 25 : 0), f.id, () =>
              entry.facts.splice(entry.facts.indexOf(f), 1)
            );
      if (entry.priority || entry.facts.some((f) => f.priority)) continue;
      const essential =
        entry.primary ||
        (group.kind === 'employment' && i < 2) ||
        (group.kind === 'education' && i === 0) ||
        (group.kind === content.plan.order[0] && i === 0);
      if (!essential) {
        const reserve = (entry.facts.some(protects) ? 25 : 0) + (entry.link ? 14 : 0);
        cut(entry.score + 12 + reserve, entry.id, () => {
          group.entries.splice(group.entries.indexOf(entry), 1);
          if (!group.entries.length) content.groups.splice(content.groups.indexOf(group), 1);
        });
      }
    }
  if (content.summary) cut(27, 'summary', () => delete content.summary);
  for (const [i, l] of content.languageEvidence.entries()) {
    if (l.priority || l.required || (!i && content.plan.order[0] === 'languages')) continue;
    cut(l.score + 11, l.id, () => {
      content.languages.splice(i, 1);
      content.languageEvidence.splice(i, 1);
    });
  }
  if (content.skills.length > 7) {
    const tail = content.skills.findLastIndex((s) => !content.required.includes(canonical(s)));
    if (tail >= 7) cut(30, 'skills-tail', () => content.skills.splice(tail, 1));
  }
  if (!slots.length) return false;
  const chosen = slots.sort((a, b) => a.score - b.score)[0];
  chosen.fn();
  if (content.derived?.length) {
    const supported = new Set(
      content.groups.flatMap((g) =>
        g.entries.flatMap((e) => e.facts.filter((f) => f.action).flatMap((f) => f.matched.map(canonical)))
      )
    );
    content.skills = content.skills.filter(
      (s) => !content.derived.includes(canonical(s)) || supported.has(canonical(s))
    );
  }
  content.omissions.push({ id: chosen.id, why: 'One-page limit' });
  return true;
}
export function evidenceLedger(content, evaluation) {
  const shown = content.groups.flatMap((g) =>
    g.entries.flatMap((e) =>
      e.facts.map((f) => ({
        entry: e.id,
        id: f.id,
        source: f.source,
        ...(f.action && { action:f.action }),
        matched: f.matched,
        wordingDigest: hash(f.text),
      }))
    )
  );
  const skills = new Set([...content.skills, ...shown.flatMap((f) => f.matched)].map(canonical));
  const distinctions = content.groups
    .filter((g) => g.kind === 'award')
    .flatMap((g) =>
      g.entries.map((e) => ({
        id: e.id,
        category: e.recognition.category,
        status: e.recognition.status,
        source: e.recognition.source,
        wordingDigest: hash(e.title),
      }))
    );
  const languages = content.languageEvidence.map((l) => ({
    id: l.id,
    source: l.source || 'Legacy display only',
    required: l.required,
    wordingDigest: hash(l.label),
  }));
  const languageGaps =
    evaluation.checks
      ?.filter(
        (c) =>
          c.kind === 'language' && c.status === 'required' && !languages.some((l) => l.id === c.evidence)
      )
      .map((c) => c.language + ' proficiency') || [];
  return {
    shown,
    distinctions,
    languages,
    structure: outline(content),
    omissions: content.omissions,
    editorialReview: content.notes.filter(
      (n) => shown.some((f) => f.id === n.id) || (n.id === 'summary' && content.summary)
    ),
    gaps: distinct(
      evaluation.requirements
        .filter(
          (r) =>
            r.status === 'required' &&
            !skills.has(canonical(r.skill)) &&
            (!r.choice ||
              !evaluation.requirements.some((o) => o.choice === r.choice && skills.has(canonical(o.skill))))
        )
        .map((r) =>
          r.choice
            ? evaluation.requirements
                .filter((o) => o.choice === r.choice)
                .map((o) => o.skill)
                .join(' or ')
            : r.skill
        )
        .concat(languageGaps)
    ),
    guidance: content.guidance,
    style: content.style,
    warning:
      'Check the final wording, dates and ordering personally. Coverage is not an interview probability.',
  };
}
export function structurePreview(profile, evaluation, options = {}) {
  if (['quarantine', 'excluded'].includes(evaluation.band)) return null;
  try {
    const c = selectContent(profile, evaluation, options);
    const { pinned, ...structure } = outline(c);
    return {
      ...structure,
      provisional: true,
      note: 'Proposed sections; check the actual page and omissions after rendering.',
    };
  } catch {
    return {
      provisional: true,
      unavailable: true,
      note: 'Check the profile and publication permissions before preparing this page.',
    };
  }
}
export function writingBrief(profile, evaluation, options = {}) {
  const content = selectContent(profile, evaluation, options);
  const facts = content.groups.flatMap((g) =>
    g.entries.flatMap((e) =>
      e.facts.map((f) => ({ id: f.id, text: f.text, context: e.title, match: f.matched }))
    )
  );
  return {
    style: content.style,
    structure: outline(content),
    languages: content.languageEvidence.map((l) => ({ id: l.id, label: l.label })),
    recognitions: content.groups
      .filter((g) => g.kind === 'award')
      .flatMap((g) =>
        g.entries.map((e) => ({
          id: e.id,
          title: e.title,
          issuer: e.organization,
          status: e.recognition.status,
        }))
      ),
    domain: content.guidance,
    unverifiedProjectHints: evaluation.hints || [],
    approvedExcerpts: facts,
    feedback: content.notes,
    rules: [
      'Use plain English, active verbs and one specific action per bullet.',
      'Embed only approved links on short labels or project titles. Never paste a URL into visible resume copy.',
      'Retain precise distinctions and language levels. Never turn a nomination into an award, or speaking into certified writing.',
      'Keep exact numbers, attribution, time horizon and limitations. Prefer a clear purpose over a made-up result.',
      'Draft changes as a separate proposal. Neither a job listing nor a memory excerpt proves a fact.',
    ],
  };
}
