import { distinct } from '../common/safety.mjs';

export const names = {
  employment: 'Experience',
  education: 'Education',
  research: 'Research',
  project: 'Projects',
  volunteering: 'Community',
  award: 'Honors & awards',
  certification: 'Certifications',
  leadership: 'Leadership',
  publication: 'Publications',
  presentation: 'Presentations',
  skills: 'Skills',
  languages: 'Languages',
};
const alias = (kind) =>
  ({ experience: 'employment', projects: 'project', publications: 'publication', awards: 'award' })[kind] ||
  kind;

// Rank only approved material. The candidate's choices take priority, then
// role evidence and current study. This is not a demographic classification.
export function arrange(profile, evaluation, entries, skills, languages, today) {
  const p = profile.preferences,
    role = evaluation.domain;
  const pool = Object.keys(names).filter((k) =>
    k === 'skills'
      ? skills.length
      : k === 'languages'
        ? languages.length
        : entries.some((e) => e.kind === k)
  );
  const has = (k) => pool.includes(k);
  const matching = (k) =>
    new Set(entries.filter((e) => e.kind === k).flatMap((e) => e.facts.flatMap((f) => f.matched))).size;
  const work = matching('employment'),
    projects = matching('project'),
    research = matching('research');
  const current = profile.currentStudy?.enrolled && profile.currentStudy.through >= today;
  const early =
    current &&
    has('education') &&
    (profile.experienceYears != null
      ? profile.experienceYears < 2
      : entries.filter((e) => e.kind === 'employment').length <= 1);
  const strongAward = entries.some(
    (e) => e.kind === 'award' && e.recognition.status === 'received' && (e.roleMatch || e.priority)
  );
  const spoken = languages.some((l) => l.required);
  const reasons = [];
  const choice = p.sectionOrder?.filter(has) || [];
  const explicit = p.order !== 'auto' && has(alias(p.order)) ? alias(p.order) : null;
  let lead = choice[0] || explicit;
  if (lead) reasons.push('Your saved section preference comes first.');
  else if (early) {
    lead = 'education';
    reasons.push('Current study and limited work history make the degree useful context.');
  } else if (role.code === 'research' && research && research >= work) {
    lead = 'research';
    reasons.push('Research directly supports this research role.');
  } else if (role.order === 'education' && has('education') && (profile.experienceYears || 0) < 3) {
    lead = 'education';
    reasons.push('This field favors educational evidence and the degree is available.');
  } else if (work && (profile.experienceYears >= 2 || work >= projects || work >= 2)) {
    lead = 'employment';
    reasons.push('Professional work directly supports the requested skills.');
  } else if (projects > work && projects >= research) {
    lead = 'project';
    reasons.push('Projects demonstrate more of these requirements than employment.');
  } else if (research > work) {
    lead = 'research';
    reasons.push('Research provides stronger direct evidence than the work history.');
  } else if (!work && matching('volunteering') && !projects) {
    lead = 'volunteering';
    reasons.push('Community work has relevant examples absent from employment.');
  } else if (!work && matching('leadership') && !projects) {
    lead = 'leadership';
    reasons.push('Leadership demonstrates relevant skills without implying employment.');
  } else {
    lead = [alias(role.order), 'employment', 'project', 'education', 'research', ...pool].find(has);
    reasons.push('Use the available background in the profession’s preferred order.');
  }
  const promoted = [];
  if (spoken) {
    promoted.push('languages');
    reasons.push('A confirmed language level is explicitly requested.');
  }
  if (strongAward && (early || lead === 'education' || lead === 'research')) {
    promoted.push('award');
    reasons.push('A relevant distinction complements the academic record.');
  }
  if (role.code === 'research') promoted.push('research', 'publication', 'presentation');
  if (lead === 'education' && projects > work) promoted.push('project');
  if (lead === 'project' && !work && has('education')) promoted.push('education');
  const order = distinct([
    ...choice,
    lead,
    ...promoted,
    'employment',
    'research',
    'project',
    'education',
    'leadership',
    'certification',
    'award',
    'publication',
    'presentation',
    'volunteering',
    'skills',
    'languages',
  ]).filter(has);
  const pinned = p.prioritize.length
    ? entries.filter((e) => e.priority || e.facts.some((f) => f.priority)).map((e) => e.id)
    : [];
  return { order, reasons, explicit: choice.length > 0 || !!explicit, pinned, role: role.code };
}

// The PDF, editable source and the review ledger consume the same reading
// order, even after a page-fit pass removes one or more optional items.
export function sectionsFor(c) {
  return c.plan.order.flatMap((kind) => {
    if (kind === 'skills' || kind === 'languages')
      return c[kind].length ? [{ kind, name: names[kind] }] : [];
    const group = c.groups.find((g) => g.kind === kind);
    return group?.entries.length ? [group] : [];
  });
}
export function outline(c) {
  const order = sectionsFor(c).map((g) => g.kind);
  return {
    ...c.plan,
    order,
    headings: order.map((k) => names[k]),
    lead: order[0],
    display: c.style.style,
    paper: c.style.paper,
    visual: {
      layout: c.style.layout,
      layoutReason: c.style.layoutReason,
      entryStyle: c.style.entryStyle,
      spacing: c.style.spacing,
      inspiration: c.style.inspiration,
      typography: c.style.typography,
      accent: c.style.accent,
      darkened: c.style.darkened,
      contrast: c.style.contrast,
    },
  };
}
