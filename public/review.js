import { el, div, title } from './dom.js';
export function reviewList(obj) {
  const list = el('dl', 'intake-list');
  for (const [name, value] of Object.entries(obj)) {
    const labels = {
      id: 'Reference',
      github: 'GitHub',
      linkedin: 'LinkedIn',
      allowed: 'Disclosure',
      text: 'Statement',
      facts: 'Evidence',
      optionalFields: 'Optional form fields',
      maxSnapshotDays: 'Recheck listing after (days)',
      maxDrafts: 'Draft limit',
      humanMinutes: 'Review budget (minutes)',
      title: 'Title',
      byRole: 'Profession preferences',
      url: 'Link',
      educationDate: 'Graduation date',
      educationMonth: 'Graduation month',
      maxBullets: 'Statements per entry',
      givenName: 'Given name',
      familyName: 'Family name',
      location: 'Location',
      cefr: 'CEFR',
    };
    const label = Object.hasOwn(labels, name)
      ? labels[name]
      : title(name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
    const primitive = (v) => typeof v !== 'object' || v === null;
    const display = (v) => {
      if (name === 'allowed') return v === 'resume' ? 'May appear on the resume' : 'Internal only';
      if (name === 'optionalFields')
        return v === 'required-only' ? 'Leave optional fields blank' : title(v);
      if (name === 'level' && typeof v === 'number')
        return (
          v +
          ' · ' +
          [
            'Research',
            'Prepare documents',
            'Assisted rehearsal',
            'Supervised rehearsal',
            'Delegated rehearsal',
          ][v]
        );
      return v === true ? 'Yes' : v === false ? 'No' : String(v);
    };
    const content = primitive(value)
      ? display(value)
      : !Object.keys(value).length
        ? 'None'
        : Array.isArray(value) && value.every(primitive)
          ? value.join(' · ')
          : Array.isArray(value)
            ? value.map((v, i) =>
                div(
                  'intake-example',
                  el('b', '', label + ' · ' + (i + 1)),
                  primitive(v) ? display(v) : reviewList(v)
                )
              )
            : reviewList(value);
    list.append(el('dt', '', label), el('dd', '', content));
  }
  return list;
}

// Use an actual diff for short preferences. Keep all substantive scope,
// source and disclosure details visible before the user agrees to an edit.
export function proposalView(proposal, person) {
  const { request: p, context } = proposal;
  const via = {
    codex: 'Codex',
    cursor: 'Cursor',
    claude: 'Claude',
    gemini: 'Gemini',
    copilot: 'Copilot',
    opencode: 'OpenCode',
    vscode: 'VS Code',
    local: 'Local',
    other: 'Other client',
    custom: 'Custom client',
  };
  const names = {
    preferences: 'Resume preferences',
    answer: 'Suggested answer',
    theme: 'Design cue',
    language: 'Language',
    skill: 'Self-reported skill',
    recognition: 'Distinction',
    fact: 'New statement',
    rewrite: 'Revised wording',
  };
  const root = div(
    'question suggestion',
    div(
      'between',
      el('h3', '', names[p.kind]),
      el('span', 'tiny', 'Source: ' + (via[p.source] || 'Client'))
    )
  );
  if (p.kind === 'preferences') {
    root.append(el('p', 'scope', p.role ? title(p.role) + ' roles only' : 'Default across professions'));
    const changes = div('preference-changes');
    for (const [name, value] of Object.entries(p.changes)) {
      const before =
        context[name] ??
        person.preferences[name] ??
        (['headline', 'summary'].includes(name) ? 'Inherited' : undefined);
      const display = (v) =>
        Array.isArray(v)
          ? v.length
            ? v.join(', ')
            : 'None'
          : v === undefined
            ? 'Not set'
            : typeof v === 'boolean'
              ? v
                ? 'Yes'
                : 'No'
              : typeof v === 'object'
                ? reviewList(v)
                : ['headline', 'summary'].includes(name)
                  ? String(v)
                  : title(String(v));
      const key =
        {
          style: 'Typography',
          entryStyle: 'Entry layout',
          includeOptionalLinks: 'Embed resume links',
          list: 'List marks',
        }[name] || title(name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
      changes.append(
        div(
          'preference-diff',
          el('span', 'sub', key),
          el('span', 'previous-choice', display(before)),
          el('span', 'change-arrow', '→'),
          el('b', '', display(value))
        )
      );
    }
    root.append(changes);
  } else {
    const { source, note, kind, ...detail } = p;
    if (p.kind === 'answer') {
      const { key, ...scope } = context;
      root.append(
        el('p', 'scope', scope.prompt),
        reviewList({ answer: p.value, ...(p.expires ? { validThrough: p.expires } : {}), scope })
      );
    } else if (p.kind === 'skill') {
      root.append(
        el('p', 'scope', p.skill),
        el(
          'p',
          'sub',
          'Confirm only if you have used it. This can appear under Skills on your resume, not as a project or achievement.'
        )
      );
    } else if (p.kind === 'fact' && p.fact.action) {
      const proof = proposal.proof;
      root.append(
        el('p', 'scope', 'Project · ' + (p.newProject?.title || p.entry)),
        el('p', '', p.fact.text),
        el('p', 'sub', p.fact.skills.join(' · ')),
        el('p', 'tiny', proof ? proof.path + ' · line ' + proof.line : 'Refresh this source before review.'),
        el(
          'p',
          'sub',
          proof?.authorTouched
            ? 'A matching account touched this file. This does not prove you wrote this operation.'
            : 'No author match for this file. Confirm only your own work.'
        ),
        reviewList({
          source: p.fact.source,
          disclosure: 'Resume · matching roles only',
          snapshot: p.fact.snapshot,
          ...(p.newProject && { newProject: p.newProject }),
        })
      );
    } else if (p.kind === 'rewrite') {
      root.append(
        el('p', 'sub', 'Original'),
        el('p', '', context.original),
        el('p', 'sub', 'Proposed · ' + title(p.voice)),
        el('p', '', p.text),
        reviewList({ source: context.source, ...(context.previous ? { previous: context.previous } : {}) })
      );
    } else {
      if (context.previous)
        root.append(el('h4', '', 'Current'), reviewList(context.previous), el('h4', '', 'Proposed'));
      root.append(reviewList(p.language || p.rule || (p.kind === 'recognition' ? p.entry : detail)));
    }
  }
  if (proposal.stale)
    root.append(
      el('p', 'status handoff', 'The profile or evidence changed. Reject this suggestion and request a fresh one.')
    );
  if (p.note) root.append(el('p', 'sub', p.note));
  return root;
}
