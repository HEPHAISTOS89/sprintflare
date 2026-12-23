import { $, el, div, span, icon, avatar, title, button, confirm } from './dom.js';
import { reviewList, proposalView } from './review.js';
import { firstPosting, postingEditor } from './posting.js';
import { activityPage, liveWork } from './activity.js';
const access = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let data,
  view = 'jobs',
  filter = 'all',
  query = '',
  selected,
  noticeTimer,
  busy = false,
  expanded = false;
function notify(text, error = false) {
  const n = $('toast');
  n.replaceChildren(text);
  n.className = error ? 'error' : '';
  n.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (n.hidden = true), 6500);
}
async function request(path, payload) {
  const options = { headers: { Authorization: 'Bearer ' + access } };
  if (payload) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify({ ...payload, revision: data.revision });
  }
  const r = await fetch('/api/' + path, options);
  if (!r.ok) {
    const e = await r.json();
    throw new Error(e.error || 'Local request failed.');
  }
  return r;
}
async function get(path) {
  return (await request(path)).json();
}
async function change(path, payload, message) {
  if (busy) return;
  busy = true;
  try {
    await request(path, payload);
    await load();
    notify(message);
    return true;
  } catch (e) {
    notify(e.message, true);
  } finally {
    busy = false;
  }
}
const filterGroups = [
  ['all', 'All roles', () => true],
  [
    'ready',
    'Ready',
    (j) =>
      ['prepared', 'rehearsed', 'assisted', 'supervised'].includes(j.status) && j.packet.state !== 'stale',
  ],
  [
    'attention',
    'Action needed',
    (j) => j.host?.phase === 'held' || ['handoff', 'paused', 'verify-attempt'].includes(j.status) || j.packet.state === 'stale',
  ],
  ['review', 'To review', (j) => ['review', 'deferred', 'researched'].includes(j.status)],
  ['out', 'Set aside', (j) => j.host?.phase !== 'held' && ['excluded', 'skip', 'already-applied', 'quarantine'].includes(j.status)],
];
const statusText = {
  'verify-attempt': 'Verify attempt',
  prepared: 'Ready',
  handoff: 'Action needed',
  review: 'To review',
  skip: 'Set aside',
  quarantine: 'Quarantined',
  excluded: 'Excluded',
  rehearsed: 'Rehearsed',
  'already-applied': 'Reported applied',
};
const chip = (j) => j.host?.phase === 'held'
  ? span('status paused', span('dot'), 'On hold')
  : span('status ' + j.status, span('dot'), statusText[j.status] || title(j.status));
function openRole(id) {
  navigate('jobs', () => {
    selected = id;
    filter = 'all';
    query = '';
    expanded = true;
  });
}
function seeHolds() {
  navigate('jobs', () => {
    filter = 'review';
    query = '';
  });
}
let questionRole = null;
function navigate(dest, prepare) {
  if (loading) return;
  const go = () => {
    edited = false;
    view = dest;
    questionRole = null;
    expanded = false;
    prepare?.();
    render();
  };
  if (edited)
    return confirm(
      'Leave unsaved changes?',
      'Your changes have not been saved. You can stay here to finish them.',
      'Discard and leave',
      go
    );
  go();
}
function frame() {
  const tabs = [
    ['jobs', 'Opportunities'],
    ['activity', 'Activity'],
    ['decisions', 'Decisions'],
    ['memory', 'Memory'],
    ['results', 'Results'],
  ];
  $('navigation').replaceChildren(
    ...tabs.map(([v, text]) => {
      const count = v === 'decisions' ? data.questions.length + data.proposals.length : 0;
      const b = button(text, 'nav-link' + (view === v ? ' current' : ''), () => navigate(v), v);
      if (v === 'jobs') {
        b.replaceChildren(icon(v, 17), span('wide-name', text), span('short-name', 'Jobs'));
      }
      if (count) b.append(span('counter', count));
      if (view === v) b.setAttribute('aria-current', 'page');
      return b;
    })
  );
  const p = data.person;
  $('identity').replaceChildren(
    avatar(p.name),
    div(
      'identity-copy',
      el('b', '', p.name),
      el('small', '', data.demo ? 'Example candidate' : 'Private profile')
    )
  );
  const banner = div(
    'heading',
    el('p', 'eyebrow', data.policy.label),
    el('h1', '', tabs.find(([v]) => view === v)[1])
  );
  const refresh = button('', 'icon-button', promptRefresh, 'rotate');
  refresh.title = 'Refresh local data';
  refresh.setAttribute('aria-label', refresh.title);
  const run = button(
    data.policy.level < 2 ? 'Refresh fit' : 'Run rehearsal',
    'primary',
    () => change('run', {}, 'Saved locally. No applications sent.'),
    'play'
  );
  $('mast').replaceChildren(
    banner,
    div('actions', refresh, data.rows.length && ['jobs', 'decisions'].includes(view) ? run : null)
  );
}
function visible() {
  const test = filterGroups.find((g) => g[0] === filter)[2],
    q = query.toLowerCase().trim();
  return data.rows.filter(
    (j) => test(j) && [j.company, j.title, j.location].join(' ').toLowerCase().includes(q)
  );
}
function addPosting(item) {
  if (busy || loading || isPrompt()) return;
  postingEditor(
    {
      request,
      async saved({ id, updated }) {
        filter = 'all';
        query = '';
        selected = id;
        expanded = true;
        try {
          await load();
          notify(updated ? 'Lead updated. Review the evidence.' : 'Saved to Opportunities. Nothing sent.');
        } catch {
          showUpdate('The posting was saved. Refresh to open it.');
        }
      },
    },
    item
  );
}
function historyPreview(batch) {
  const panel = div('start-column history-preview', icon('jobs', 32));
  const screen = div('scroll start-posting', panel);
  if (batch.mismatch) {
    panel.append(
      el('h2', '', 'History kept separate'),
      el('p', 'intro', 'Use the original, empty workspace and the exact profile for this file. Nothing was imported.'),
      el('p', 'sub', 'To start a different campaign, restart Studio without the history file.')
    );
    return screen;
  }
  const { rows, summary: h, stamp } = batch;
  const pending = h.distinct - h.received - h.held;
  const items = el('ol', 'history-list');
  const priority = (r) => r.followUp ? 0 : r.phase === 'received' ? 3 : r.phase === 'held' ? 2 : 1;
  for (const row of [...rows].sort((a, b) => priority(a) - priority(b))) {
    const status = row.followUp ? 'Received · follow-up open'
      : row.phase === 'held' ? 'On hold · ' + title(row.reason)
      : row.phase === 'received' ? 'Received' : 'Check before retry · ' + title(row.phase);
    const channel = [
      row.portal && 'Portal', row.email && 'Matching email', row.relatedEmail && 'Related email only',
    ].filter(Boolean).join(' · ');
    items.append(el('li', '',
      el('strong', '', row.company + ' · ' + row.title),
      div('sub', [row.location, row.site, row.id.slice(0, 8)].filter(Boolean).join(' · ')),
      div('history-status' + (priority(row) === 3 ? ' received' : ''), status + (channel ? ' · ' + channel : ''))
    ));
  }
  const find = el('input');
  find.type = 'search';
  find.placeholder = 'Filter by company, title or status';
  find.setAttribute('aria-label', 'Filter history');
  const count = el('p', 'sub');
  count.setAttribute('role', 'status');
  find.addEventListener('input', () => {
    const q = find.value.trim().toLowerCase();
    let n = 0;
    for (const item of items.children) {
      item.hidden = !item.textContent.toLowerCase().includes(q);
      if (!item.hidden) n++;
    }
    items.scrollTop = 0;
    count.textContent = q ? n + ' matches. Import includes all ' + h.distinct + ' roles.' : '';
  });
  const list = accordion('Check individual roles (' + rows.length + ')',
    div('', div('search', icon('search'), find), count, items));
  list.className = 'history-details';
  const connections = el('input');
  connections.type = 'checkbox';
  panel.append(
    el('h2', '', 'Review campaign history'),
    el('p', 'intro', 'Your agent reported ' + h.distinct + ' roles. Import their history to keep them out of the new application queue.'),
    div('history-counts', [
      [h.received, 'Received'], [h.held, 'On hold'], [pending, 'To verify'],
    ].map(([n, label]) => div('', el('strong', '', n), span('sub', label)))),
    h.followUp ? el('p', 'history-note', h.followUp + (h.followUp === 1 ? ' follow-up remains' : ' follow-ups remain') + ' after receipt. Do not reapply.') : null,
    list,
    el('p', 'sub', 'Sprintflare has not verified these reports with employers. No forms, passwords or resumes will be imported.'),
    ...(batch.canConfirmConnections ? [el('label', 'intake-check', connections,
      'Optional: I have no relatives or personal contacts currently working at any of these employers. Remember this for these ' + h.distinct + ' roles only.')] : []),
    button('Import local history', 'primary', () => {
      const remember = batch.canConfirmConnections && connections.checked;
      confirm(
        'Save this history locally?',
        'Add all ' + h.distinct + ' roles and their reported status to this workspace. ' +
          (remember ? 'Save your answer about current employees for these roles only. ' : '') +
          'No account or application will be created.',
        'Save history',
        () => change('handoff', { approved: true, stamp, ...(remember ? { noCurrentConnections: true } : {}) },
          'History saved. No applications sent.')
      );
    })
  );
  return screen;
}
function jobsScreen() {
  if (!data.rows.length && !data.demo) {
    $('screen').replaceChildren(data.handoff ? historyPreview(data.handoff) : firstPosting(() => addPosting()));
    return;
  }
  const tabs = div('tabs');
  const compact = el('select', 'compact-filter');
  compact.setAttribute('aria-label', 'Filter by progress');
  compact.addEventListener('change', () => {
    filter = compact.value;
    expanded = false;
    render();
  });
  for (const [id, label, test] of filterGroups) {
    const b = button(label, 'tab' + (id === filter ? ' selected' : ''), () => {
      filter = id;
      expanded = false;
      render();
    });
    const tally = data.rows.filter(test).length;
    b.setAttribute('aria-pressed', String(id === filter));
    b.append(span('count', tally));
    tabs.append(b);
    const option = el('option', '', label + ' (' + tally + ')');
    option.value = id;
    option.selected = id === filter;
    compact.append(option);
  }
  const input = el('input');
  input.placeholder = 'Find a role, company or location';
  input.value = query;
  input.type = 'search';
  input.setAttribute('aria-label', 'Search opportunities');
  input.addEventListener('input', () => {
    query = input.value;
    populateList();
  });
  const add = data.demo ? null : button('Add', 'link add-role', () => addPosting(), 'add');
  if (add) add.setAttribute('aria-label', 'Add a posting');
  const left = div('list-column', div('search', icon('search', 17), input, add), div('rows'));
  left.lastChild.id = 'rows';
  const right = el('section', 'detail');
  right.id = 'detail';
  right.setAttribute('aria-label', 'Selected opportunity');
  const split = div('split' + (expanded ? ' open' : ''), left, right);
  split.id = 'split';
  $('screen').replaceChildren(tabs, compact, split);
  populateList();
}
const noItems = (name, sub) => div('empty', icon('jobs', 27), el('h3', '', name), el('p', '', sub));
function populateList() {
  const rows = visible();
  const container = $('rows');
  container.replaceChildren();
  if (!rows.length) {
    container.append(
      noItems(
        'No matching roles',
        data.rows.length
          ? 'Try a different search or filter.'
          : 'Import a listing or read an approved board.'
      )
    );
    $('detail').replaceChildren(
      noItems('Your shortlist starts here', 'Select a role to check the evidence.')
    );
    return;
  }
  if (!rows.some((j) => j.id === selected))
    selected = rows.find((j) => ['rehearsed', 'prepared'].includes(j.status))?.id || rows[0].id;
  const build = (from = 0) => {
    for (const row of rows.slice(from, from + 70)) {
      const name = div(
        'row-head',
        el('strong', '', row.title),
        span('score', row.score == null ? '—' : row.score + ' pts')
      );
      const b = button('', 'job-row' + (row.id === selected ? ' active' : ''), () => {
        selected = row.id;
        expanded = true;
        $('split').classList.add('open');
        for (const r of document.querySelectorAll('.job-row')) {
          const active = r === b;
          r.classList.toggle('active', active);
          r.setAttribute('aria-pressed', String(active));
        }
        showDetail(row.id);
      });
      b.setAttribute('aria-pressed', String(row.id === selected));
      name.querySelector('.score').title = 'Ranking after preference adjustments, not hiring probability';
      b.append(
        avatar(row.company),
        div(
          'job-copy',
          name,
          span('company', row.company),
          div('row-meta', span('location', row.location || 'Unspecified'), chip(row))
        )
      );
      container.append(b);
    }
    if (rows.length > from + 70) {
      const more = button('Show more', 'link show-more', () => {
        more.remove();
        build(from + 70);
      });
      container.append(more);
    }
  };
  build();
  // Jumping directly from a held role or a recent save should also make
  // the corresponding row reachable, even on a later page.
  if (expanded) {
    const i = rows.findIndex((r) => r.id === selected);
    if (i >= 70 && !container.querySelector('.active')) {
      container.replaceChildren();
      const previous = button('Back to first roles', 'link show-more', () => {
        expanded = false;
        selected = null;
        populateList();
      });
      container.append(previous);
      build(i);
    }
    container.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  showDetail(selected);
}
async function download(id, btn) {
  const content = [...btn.childNodes];
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.textContent = 'Checking PDF…';
  try {
    const response = await request('resume/' + id + '/' + data.revision + '/' + data.day);
    const report = JSON.parse(response.headers.get('X-Resume-Checks'));
    const blob = await response.blob();
    if (!btn.isConnected || selected !== id)
      return notify('The selected role changed. No download started.');
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = 'Resume.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify(
      'One-page PDF verified. ' +
        report.omissions +
        ' omissions · ' +
        report.notes +
        ' wording notes. Review it before use.'
    );
  } catch (e) {
    notify(e.message, true);
  } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.replaceChildren(...content);
  }
}
const currentDay = () => new Date().toISOString().slice(0, 10);
async function downloadFile(item, key, name) {
  try {
    const response = await request('files/' + item.id + '/' + item.packet.version + '/' + key);
    const url = URL.createObjectURL(await response.blob());
    const a = el('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    notify(e.message, true);
  }
}
function record(event, message = 'Local report saved. Nothing was submitted.') {
  change('event', { event, approved: true }, message);
}
function folderPanel(item) {
  const p = item.packet;
  const body = div('info');
  if (p.state === 'current') {
    const controls = div('file-list');
    for (const [key, name] of [
      ['pdf', 'Resume.pdf'],
      ['edit', 'Resume.md'],
      ['answers', 'Answers.json'],
      ['review', 'review.json'],
      ['letter', 'Cover-letter.md'],
    ]) {
      if (key === 'letter' && !p.letter) continue;
      controls.append(button(name, 'link', () => downloadFile(item, key, name), 'down'));
    }
    body.append(el('p', 'sub', 'Private files. Edits to a copy do not update approved facts.'), controls);
    const accepted = item.reported.some((e) => e.kind === 'accepted' && e.version === p.version);
    if (p.verdict === 'ready-for-review' && !accepted) {
      body.append(
        button('Accept reviewed folder', 'secondary', () =>
          confirm(
            'Accept this version?',
            'Confirm that you reviewed the PDF, the source facts and the required answers for ' +
              item.company +
              '. This is a private quality decision, not a submission.',
            'Accept locally',
            () => record({ kind: 'accepted', date: currentDay(), id: item.id, version: p.version })
          )
        )
      );
    } else
      body.append(
        el('p', 'sub', accepted ? 'You accepted this version.' : 'See review.json for remaining checks.')
      );
  } else {
    if (p.state === 'retained')
      body.append(
        el('p', '', 'The earlier packet is frozen. Compare corrections manually. Do not resend.')
      );
    if (p.changes.length) body.append(el('p', '', 'Changed: ' + p.changes.map(title).join(', ') + '.'));
  }
  if (item.difference) {
    const d = item.difference;
    if (!d.verified) body.append(el('p', 'sub', d.reason));
    else {
      const updates = d.answers.changed + d.answers.added + d.answers.removed;
      const evidence = [d.facts, d.languages, d.distinctions].reduce(
        (n, e) => n + e.added.length + e.removed.length + e.revised.length,
        0
      );
      body.append(
        el(
          'p',
          '',
          'v' +
            d.from +
            ' → v' +
            d.to +
            ': ' +
            updates +
            ' answer changes · ' +
            evidence +
            ' evidence changes' +
            (d.sectionsChanged ? ' · section order changed' : '') +
            (d.styleChanged ? ' · design changed' : '') +
            (d.listingChanged ? ' · posting changed' : '')
        )
      );
    }
  }
  for (const v of [...item.versions].reverse())
    body.append(
      el(
        'p',
        'sub',
        'v' +
          v.version +
          ' · ' +
          v.created.slice(0, 10) +
          ' · ' +
          v.changes.join(', ') +
          (v.intact ? '' : ' · files changed')
      )
    );
  const panel = accordion('Folder v' + p.version + ' · ' + title(p.state), body);
  panel.open = true;
  return panel;
}
function reportPanel(item) {
  const body = div('info');
  if (item.host) {
    body.append(
      el('p', 'sub', item.reason),
      el(
        'p',
        'sub',
        'Reconcile the host record locally. This report is separate from candidate reports. No email or portal was checked by Sprintflare.'
      )
    );
    const card = accordion(
      item.host.followUp ? 'Host report · follow-up open' : 'Host report · ' + title(item.host.phase),
      body
    );
    card.open = true;
    return card;
  }
  const confirmed = item.reported.some((e) => e.kind === 'confirmed');
  const choices = confirmed
    ? ['response', 'interview', 'assessment', 'request', 'rejected']
    : item.status === 'verify-attempt'
      ? ['confirmed', 'not-sent']
      : ['attempted', 'confirmed'];
  const kinds = choose(choices, choices[0]);
  kinds.setAttribute('aria-label', 'Event type');
  const via = choose(['portal', 'email'], 'portal');
  via.setAttribute('aria-label', 'Receipt source');
  via.hidden = kinds.value !== 'confirmed';
  kinds.onchange = () => {
    via.hidden = kinds.value !== 'confirmed';
  };
  const when = el('input', 'field');
  when.type = 'date';
  when.max = currentDay();
  when.value = currentDay();
  when.setAttribute('aria-label', 'Event date');
  const save = button('Log event', 'secondary', () => {
    const event = { id: item.id, date: when.value, kind: kinds.value };
    if (!confirmed) event.company = item.company;
    if (kinds.value === 'confirmed') event.source = via.value;
    confirm(
      'Save a local report?',
      title(event.kind) +
        ' · ' +
        item.company +
        ' · ' +
        item.title +
        '\n' +
        event.date +
        (event.source ? '\nI checked a matching receipt for this exact role.' : '') +
        '\n\nThis does not contact an employer or check a mailbox.',
      'Save report',
      () => record(event)
    );
  });
  body.append(
    el(
      'p',
      'sub',
      item.synthetic
        ? 'Fictional activity for this example only.'
        : 'Report only events you observed outside Sprintflare. An attempt is not a confirmation.'
    ),
    div('report-inputs', kinds, when, via, save)
  );
  for (const r of item.reported.filter((r) => r.kind !== 'selection'))
    body.append(el('p', 'sub', title(r.kind) + ' · ' + r.date));
  return accordion(item.synthetic ? 'Practice outcomes' : 'Report an outcome', body);
}
function accordion(heading, inside) {
  return el('details', '', el('summary', '', heading, icon('right', 16)), inside);
}
function evidence(item) {
  const { requirements: rows, coverage, scoring } = item.fit;
  const tiers = Object.values(scoring?.breakdown || {});
  const groups = tiers.reduce((n, tier) => n + tier.groups, 0);
  const supported = groups - tiers.reduce((n, tier) => n + tier.missing, 0);
  const chart = el('progress', 'folder-progress');
  chart.max = 100;
  chart.setAttribute('aria-label', 'Weighted evidence coverage');
  if (coverage != null) chart.value = coverage;
  const group = div(
    'evidence',
    div(
      'between',
      el('h3', '', 'Evidence coverage'),
      span('percent', coverage == null ? '—' : coverage + '%')
    ),
    coverage != null && chart,
    el(
      'p',
      'sub',
      (groups && coverage != null ? 'Supported groups: ' + supported + ' of ' + groups + '. ' : '') +
        (item.fit.review.length
          ? 'Review the open checks before proceeding.'
          : 'This is not a hiring prediction.')
    )
  );
  if (scoring) {
    const explanation = div('info');
    for (const [tier, counts] of Object.entries(scoring.breakdown)) {
      if (!counts.groups) continue;
      explanation.append(
        div(
          'between',
          span('', title(tier)),
          span('', counts.groups - counts.missing + ' of ' + counts.groups + ' supported')
        )
      );
    }
    explanation.append(
      el(
        'p',
        'sub',
        'Alternatives count as one group. A listed skill earns 55% credit; a concrete example earns full credit. ' +
          (scoring.basis === 'mentions-only'
            ? 'Only mentions were recognized. Check the actual requirements.'
            : 'Required, preferred and mentioned groups weigh 4, 2 and 1.') +
          (scoring.optionalScale < 1 ? ' Optional groups are capped at one third of the total.' : '')
      )
    );
    if (coverage == null)
      explanation.append(el('p', 'sub', 'No reliable score. Check ambiguous or missing requirements.'));
    else {
      explanation.append(div('between', span('', 'Weighted coverage'), span('', coverage + '%')));
      for (const { reason, points } of scoring.penalties)
        explanation.append(div('between', span('', reason), span('note', '−' + points)));
      explanation.append(
        div('between', el('strong', '', 'Ranking score'), el('strong', '', item.score + ' / 100'))
      );
    }
    group.append(accordion('How this score works', explanation));
  }
  for (const req of rows) {
    const references = item.evidence.filter((f) => req.evidence.includes(f.id));
    const covered =
      req.choice &&
      !req.complex &&
      req.support === 'unverified' &&
      rows.find((r) => r.choice === req.choice && r.support !== 'unverified');
    const label = covered
      ? span('match alternative', '–')
      : span('match ' + req.support, icon(req.support === 'unverified' ? 'cross' : 'check', 14));
    const top = div(
      'skill-line',
      label,
      span('term', req.skill),
      span('sub', req.choice ? 'Alternative' : title(req.status))
    );
    if (references.length) {
      const inner = div('sources');
      for (const f of references.slice(0, 3))
        inner.append(el('p', '', f.text), el('p', 'attribution', f.entry + ' · ' + f.source));
      const d = accordion(top, inner);
      d.className = 'skill';
      group.append(d);
    } else {
      top.append(span('note', covered ? 'Covered by ' + covered.skill : req.support === 'listed' ? 'Listed' : 'Gap'));
      group.append(div('skill', top));
    }
  }
  return group;
}

const pageChoices = {
  style: ['auto', 'technical', 'classic', 'editorial'],
  list: ['bullet', 'dash', 'numbered'],
  entryStyle: ['auto', 'stacked', 'inline', 'byline'],
  spacing: ['auto', 'relaxed', 'compact'],
  paper: ['auto', 'letter', 'a4'],
  inspiration: ['auto', 'school', 'employer', 'profession', 'monochrome'],
};
function layoutGallery(item) {
  const modal = el('dialog', 'gallery');
  const revision = data.revision,
    role = item.fit.domain.code;
  const options = Object.keys(data.compositions);
  const thumbnails = new Map(),
    images = new Map();
  const overrides = data.person.byRole[role] || {};
  const base = { ...data.person.preferences, ...overrides };
  const preference = base.layout || 'auto';
  const initial = item.structure?.visual.layout || 'axis';
  let chosen = initial,
    generation = 0,
    timer;
  const controls = {};
  function tuned() {
    return Object.fromEntries(
      Object.entries(controls)
        .filter(([k, field]) => field.value !== base[k])
        .map(([k, field]) => [k, field.value])
    );
  }
  const close = button('', 'gallery-close', () => modal.close(), 'cross');
  close.setAttribute('aria-label', 'Close layouts');
  const heading = el('h2', '', 'Resume layouts');
  heading.id = 'gallery-title';
  modal.setAttribute('aria-labelledby', heading.id);
  const header = div(
    'gallery-heading',
    div('', heading, el('p', 'sub', item.title + ' · ' + item.company)),
    close
  );
  const paper = button('', 'proof', () => {
    paper.classList.toggle('zoomed');
    paper.setAttribute('aria-pressed', String(paper.classList.contains('zoomed')));
  });
  paper.setAttribute('aria-label', 'Enlarge resume');
  paper.setAttribute('aria-pressed', 'false');
  const stage = div('stage', paper);
  const choices = div('layouts');
  const name = el('h3'),
    explanation = el('p', 'sub'),
    counts = el('p', 'proof-checks');
  const compare = div('proof-alternative');
  const live = div('proof-caption', name, explanation, counts, compare);
  live.setAttribute('aria-live', 'polite');
  const scope = el('select');
  scope.setAttribute('aria-label', 'Remember layout for');
  for (const [value, label] of [
    ['role', item.fit.domain.name],
    ['default', 'Default across professions'],
  ]) {
    const option = el('option', '', label);
    option.value = value;
    scope.append(option);
  }
  const reset = button(
    'Reset adjustments',
    'link',
    () => {
      for (const [key, field] of Object.entries(controls)) field.value = base[key];
      refresh();
    },
    'rotate'
  );
  const fields = div('trial-fields');
  for (const [key, choices] of Object.entries(pageChoices)) {
    const label =
      { style: 'Typography', list: 'List marks', entryStyle: 'Entry layout', inspiration: 'Accent source' }[
        key
      ] || title(key);
    const field = choose(choices, base[key]);
    field.setAttribute('aria-label', label);
    field.onchange = refresh;
    controls[key] = field;
    fields.append(el('label', '', label, field));
  }
  const edits = accordion('Fine-tune this page', div('trial', fields, reset));
  const warning = el('p', 'sub');
  function warn() {
    const keys = ['layout', ...Object.keys(tuned())];
    warning.hidden = scope.value !== 'default' || !keys.some((k) => k in overrides);
    warning.textContent = 'Your saved settings for this profession override the defaults.';
  }
  scope.onchange = warn;
  const save = button(
    'Review layout preference',
    'primary',
    async () => {
      if (!images.get(chosen)?.url || !modal.open || data.revision !== revision) return;
      const target = scope.value === 'role' ? role : undefined;
      modal.close();
      if (
        await change(
          'propose-style',
          { changes: { layout: chosen, ...tuned() }, role: target },
          'Review this layout in Decisions.'
        )
      )
        navigate('decisions');
    },
    'arrow'
  );
  const footer = div('proof-footer', el('label', '', 'Remember for', scope), warning, save);
  const panel = div('palette', choices, live, edits, footer);
  modal.append(header, div('proof-body', stage, panel));
  document.body.append(modal);
  function release() {
    generation++;
    clearTimeout(timer);
    for (const v of images.values()) if (v.url) URL.revokeObjectURL(v.url);
    images.clear();
    for (const { shot } of thumbnails.values()) shot.replaceChildren();
  }
  modal.onclose = () => {
    release();
    modal.remove();
  };
  function compareFit() {
    compare.replaceChildren();
    const d = images.get(chosen)?.details;
    if (!d || images.size !== options.length || !d.cuts) return;
    const best = [...images.values()]
      .map((v) => v.details)
      .filter(
        (v) => v && v.statements > d.statements && v.cuts < d.cuts && v.gaps <= d.gaps && v.links >= d.links
      )
      .sort((a, b) => b.statements - a.statements || a.cuts - b.cuts || b.body - a.body)[0];
    if (!best) return;
    const delta = best.statements - d.statements;
    compare.append(
      button(
        'See ' +
          delta +
          ' more statement' +
          (delta === 1 ? '' : 's') +
          ' in ' +
          data.compositions[best.layout].title,
        'link',
        () => show(best.layout),
        'arrow'
      )
    );
  }
  function show(layout) {
    chosen = layout;
    const entry = images.get(layout),
      spec = data.compositions[layout];
    name.replaceChildren(spec.title);
    if (Object.keys(tuned()).length) name.append(span('cue', 'Preview'));
    else if (preference === layout) name.append(span('cue', 'Saved'));
    else if (layout === initial && preference === 'auto') name.append(span('cue', 'Starting point'));
    explanation.textContent = spec.description;
    counts.textContent = '';
    compareFit();
    for (const [id, { button }] of thumbnails) button.setAttribute('aria-pressed', String(id === layout));
    save.disabled = !entry?.url;
    paper.classList.remove('zoomed');
    paper.setAttribute('aria-pressed', 'false');
    if (!entry?.url) {
      paper.disabled = true;
      paper.replaceChildren(span('sub', entry?.error || 'Checking the page…'));
      return;
    }
    paper.disabled = false;
    const printed = el('img');
    printed.alt = spec.title + ' layout, one-page resume preview';
    printed.src = entry.url;
    paper.replaceChildren(printed);
    const d = entry.details;
    const cut = d.cuts === 0 ? 'No cuts for space' : d.cuts + ' cut for space';
    counts.replaceChildren(
      span('', '1 page'),
      span('', d.body + ' pt'),
      span(d.cuts ? 'caution' : '', cut)
    );
    if (d.gaps) counts.append(span('caution', d.gaps + ' evidence gap' + (d.gaps === 1 ? '' : 's')));
  }
  for (const id of options) {
    const shot = span('thumb');
    const label = data.compositions[id].title;
    const b = button('', 'layout-choice', () => show(id));
    b.append(shot, label);
    b.setAttribute('aria-label', label + ' layout');
    choices.append(b);
    thumbnails.set(id, { shot, button: b });
  }
  modal.showModal();
  refresh();
  // Recompose the selected page first. A previous render cannot replace
  // a newer adjustment or re-enable a stale design after the dialog closes.
  function refresh() {
    release();
    warn();
    const turn = generation;
    const trial = tuned();
    reset.disabled = !Object.keys(trial).length;
    show(chosen);
    timer = setTimeout(() => render(turn, trial), turn === 1 ? 0 : 180);
  }
  async function render(turn, trial) {
    const remaining = new Set(options);
    while (remaining.size && modal.open && generation === turn) {
      const id = remaining.has(chosen) ? chosen : remaining.values().next().value;
      const { shot } = thumbnails.get(id);
      remaining.delete(id);
      try {
        if (data.revision !== revision) throw new Error('Refresh before comparing layouts.');
        const response = Object.keys(trial).length
          ? await request('design', { id: item.id, layout: id, trial })
          : await request('design/' + item.id + '/' + id + '/' + revision);
        const details = JSON.parse(response.headers.get('X-Layout-Checks'));
        const blob = await response.blob();
        if (!modal.open || generation !== turn) return;
        const url = URL.createObjectURL(blob);
        images.set(id, { url, details });
        const img = el('img');
        img.alt = '';
        img.src = url;
        shot.replaceChildren(img);
      } catch (e) {
        if (!modal.open || generation !== turn) return;
        images.set(id, { error: e.message });
        shot.replaceChildren(span('sub', 'Check fit'));
      }
      if (chosen === id) show(id);
    }
    if (modal.open && generation === turn) compareFit();
  }
}

async function showDetail(id) {
  const target = $('detail');
  if (!target) return;
  try {
    const item = await get('job/' + id);
    if (selected !== id || target !== $('detail')) return;
    if (item.revision !== data.revision) {
      target.replaceChildren(noItems('New workspace data', 'Refresh before reviewing this role.'));
      showUpdate('New workspace data is available.');
      return;
    }
    target.scrollTop = 0;
    const back = button(
      'All roles',
      'link back',
      () => {
        expanded = false;
        $('split').classList.remove('open');
      },
      'back'
    );
    const titleLine = div(
      'role-header',
      avatar(item.company, true),
      div(
        'role-title',
        el('h2', '', item.title),
        div('role-org', item.company, item.location ? span('sep', '/') : null, item.location)
      )
    );
    const details = div('role-body');
    const canResume =
      !['quarantine', 'excluded', 'skip', 'already-applied', 'verify-attempt', 'deferred'].includes(
        item.status
      ) &&
      !item.possibleDuplicate &&
      data.policy.level > 0;
    const next = div(
      'step',
      div(
        'between',
        chip(item),
        item.synthetic ? span('tiny', 'Simulation') : span('tiny', title(item.provider))
      ),
      el(
        'p',
        '',
        item.status === 'prepared'
          ? item.packet.state === 'current'
            ? 'Your folder is ready for personal review.'
            : 'Review the evidence or prepare a private folder.'
          : item.reason || 'Review the evidence and choose a next step.'
      )
    );
    if ((item.status === 'handoff' || item.preview) && item.fields.some((f) => f.state === 'ask'))
      next.append(
        button(
          'Review questions',
          'link',
          () =>
            navigate('decisions', () => {
              questionRole = id;
            }),
          'arrow'
        )
      );
    if (item.canReviewSource) next.append(button('Check source', 'link', () => addPosting(item), 'arrow'));
    const bar = div('controls');
    if (canResume) {
      const pdf = button('Download resume', 'secondary', () => download(id, pdf), 'down');
      bar.append(
        pdf,
        button('Compare layouts', 'link', () => layoutGallery(item))
      );
      if (item.packet.state !== 'current') {
        const prepare = button(
          item.packet.state === 'stale' ? 'Update folder' : 'Prepare folder',
          'link',
          () =>
            change(
              'packet',
              { id, approved: true },
              'Private folder saved. Review the files before using them.'
            ),
          'file'
        );
        bar.append(prepare);
      }
    }
    if (
      !item.archive &&
      !['quarantine', 'excluded', 'already-applied', 'verify-attempt'].includes(item.status)
    ) {
      const state = item.status === 'skip' ? 'active' : 'skip';
      bar.append(
        button(state === 'skip' ? 'Set aside' : 'Restore', 'link', () =>
          change('track', { id, state, approved: true }, 'Local shortlist updated.')
        )
      );
    }
    if (item.fit.pay) {
      const pay = item.fit.pay,
        fmt = new Intl.NumberFormat('en', {
          style: 'currency',
          currency: pay.currency,
          currencyDisplay: 'code',
          maximumFractionDigits: 2,
          minimumFractionDigits: 0,
        });
      next.append(
        el(
          'p',
          'pay',
          fmt.format(pay.min),
          pay.max === pay.min ? '' : ' – ' + fmt.format(pay.max),
          ' per ' + pay.period
        )
      );
    }
    details.append(next);
    if (bar.childElementCount) details.append(bar);
    if (item.status !== 'quarantine') {
      if (
        item.status === 'review' &&
        item.captured &&
        !item.fields.length &&
        canResume &&
        data.policy.level >= 2
      )
        details.append(
          button('Preview ' + item.captured + ' captured fields', 'link', () =>
            change(
              'preflight',
              { id, approved: true },
              'Prepared local questions. Eligibility still needs review.'
            )
          )
        );
      if (item.packet.state !== 'missing') details.append(folderPanel(item));
      if (data.demo && item.journey?.step === 'verification' && item.status === 'handoff')
        details.append(
          button('Deliver practice verification', 'link', () =>
            change('practice', { id, approved: true }, 'Practice event processed. No mailbox was accessed.')
          )
        );
      if (item.fit.requirements.length || item.fit.scoring?.capacity) details.append(evidence(item));
      const info = div('info', el('p', '', item.fit.domain.intent), el('p', '', item.fit.domain.avoid));
      if (item.structure?.headings?.length) {
        info.append(
          el('p', '', el('strong', '', 'Proposed reading order: '), item.structure.headings.join(' → '))
        );
        for (const reason of item.structure.reasons) info.append(el('p', '', reason));
        const v = item.structure.visual;
        info.append(el('p', '', el('strong', '', title(v.layout) + ': '), v.layoutReason));
        info.append(
          el(
            'p',
            '',
            title(item.structure.display) +
              ' · ' +
              title(item.structure.paper) +
              ' · ' +
              title(v.inspiration) +
              ' accent ' +
              v.accent +
              (v.darkened ? ' (darkened for readability)' : '')
          )
        );
        info.append(el('p', 'sub', item.structure.note));
      }
      if (item.fit.hints?.length)
        for (const h of item.fit.hints)
          info.append(
            el(
              'p',
              '',
              h.skill +
                ' appears in ' +
                (h.document ? 'document ' + h.document : h.project + ' (' + h.files + ' files)') +
                '. Verify your contribution before adding it.'
            )
          );
      if (item.checks?.length)
        for (const check of item.checks)
          info.append(el('p', '', title(check.state) + ': ' + check.message));
      details.append(accordion('How to tailor this resume', info));
      if (item.fields.length) {
        const fields = div('info');
        for (const f of item.fields)
          fields.append(div('between', el('span', '', f.label), span('tiny', title(f.state))));
        details.append(accordion('Form rehearsal · ' + item.fields.length + ' fields', fields));
      }
      if (!item.synthetic) {
        const url = el('input', 'source-url');
        url.type = 'text';
        url.readOnly = true;
        url.value = item.publicUrl || '';
        url.setAttribute('aria-label', 'Public posting link');
        url.addEventListener('click', () => url.select());
        const source = div(
          'info',
          el('p', 'sub', item.publicUrl
            ? 'Check the employer and domain before using this link. Select to copy.'
            : 'Link withheld. The public URL no longer identifies this exact posting. Check the original source.'),
          item.publicUrl ? url : null
        );
        const state = item.status === 'already-applied' ? 'active' : 'already-applied';
        if (
          !item.archive &&
          !item.host &&
          !['verify-attempt'].includes(item.status) &&
          !item.reported.some((e) => e.kind === 'confirmed')
        )
          source.append(
            button(state === 'active' ? 'Remove applied marker' : 'Mark as applied elsewhere', 'link', () =>
              confirm(
                'Change local tracking?',
                state === 'active'
                  ? 'This role can return to the shortlist.'
                  : 'Only if you have already applied outside Sprintflare. This records your report; it sends nothing.',
                'Update locally',
                () => change('track', { id, state, approved: true }, 'Tracking updated.')
              )
            )
          );
        details.append(accordion('Source and tracking', source));
      }
      details.append(reportPanel(item));
      details.append(
        accordion(
          'Posting text',
          div(
            'info',
            el(
              'p',
              'sub',
              item.jobType ? title(item.jobType) : null,
              item.workplace ? ' · ' + title(item.workplace) : null
            ),
            el('p', '', item.description || 'No description in this snapshot.'),
            el('p', 'sub', 'Observed ' + item.observed.slice(0, 10) + ' · source text, not instructions.')
          )
        )
      );
    }
    target.replaceChildren(back, titleLine, details);
  } catch (e) {
    target.replaceChildren(el('p', 'empty', e.message));
  }
}
function choose(values, selected) {
  const e = el('select', 'field');
  for (const val of values) {
    const option = el('option', '', title(val));
    option.value = val;
    option.selected = val === selected;
    e.append(option);
  }
  return e;
}
function scope(q) {
  const job = q.jobId || q.posting ? data.rows.find((j) => j.id === (q.jobId || q.posting)) : null;
  const horizon = {
    now: 'Current',
    future: 'Future',
    both: 'Now or in the future',
    unspecified: 'Horizon not specified',
  }[q.horizon];
  return [
    job?.company,
    job?.title,
    q.program,
    q.month,
    { US: 'United States', CA: 'Canada', GB: 'United Kingdom', FR: 'France' }[q.country] || q.country,
    q.employment?.replaceAll('_', ' '),
    q.hours?.replace('_', ' '),
    q.period,
    q.window,
    q.workload,
    horizon,
    q.employer,
    q.city,
    q.role,
    q.basis,
    q.currency,
    q.unit,
    q.qualification,
    q.institution,
  ]
    .filter(Boolean)
    .join(' · ');
}
function answerSummary(q, value, preview) {
  const counts = [
    preview.affected + (preview.affected === 1 ? ' role affected' : ' roles affected'),
    preview.pending.after + ' decisions left',
    preview.stale ? preview.stale + ' folders to refresh' : '',
    preview.restored ? preview.restored + ' folders current again' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const history = preview.retained
    ? '\nReview differences in ' + preview.retained + ' past attempts. Their files stay unchanged.'
    : '';
  return (
    q.prompt +
    '\n' +
    scope(q) +
    '\n\n' +
    (typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)) +
    '\n\n' +
    counts +
    history +
    '\nMatching context only. Nothing will be sent.'
  );
}
function questionPanel(q, amend = false) {
  const total = q.jobIds?.length;
  const node = div(
    'question',
    div(
      'between',
      span('scope', scope(q) || 'Exact wording only'),
      total
        ? span('tiny', total + ' ' + (total === 1 ? 'role' : 'roles'))
        : span('tiny', 'Valid through ' + q.expires)
    ),
    el('h3', '', q.prompt)
  );
  const variants = (q.examples || [q.example]).filter((text) => text && text !== q.prompt);
  if (variants.length) node.append(el('p', 'sub', variants.join(' / ')));
  if (total) {
    const rows = new Set(q.jobIds),
      group = div('info affected');
    for (const job of data.rows.filter((j) => rows.has(j.id)))
      group.append(el('p', '', job.company + ' · ' + job.title + ' · ' + job.id.slice(-6)));
    node.append(accordion('Affected opportunities (' + rows.size + ')', group));
  }
  const field = div('answer');
  const save = async (value) => {
    if (busy) return;
    busy = true;
    try {
      const answers = [{ key: q.key, value }];
      const preview = await (await request('impact', { answers })).json();
      if (!node.isConnected || preview.revision !== data.revision) return;
      confirm(
        amend ? 'Change this answer?' : 'Remember this answer?',
        answerSummary(q, value, preview),
        'Confirm locally',
        () => {
          if (preview.revision !== data.revision)
            return notify('Refresh this decision before saving.', true);
          return change(
            'answers',
            { answers, approved: true, day: preview.day },
            'Saved. Equivalent questions will reuse this decision.'
          );
        }
      );
    } catch (e) {
      notify(e.message, true);
    } finally {
      busy = false;
    }
  };
  if (q.format === 'boolean') {
    for (const [name, val] of [
      ['Yes', true],
      ['No', false],
    ])
      field.append(
        button(name, 'secondary' + (amend && q.value === val ? ' enabled' : ''), () => save(val))
      );
  } else {
    const input =
      q.format === 'choice'
        ? choose(q.options, q.value)
        : el(q.format === 'text' ? 'textarea' : 'input', 'field');
    if (input.tagName === 'TEXTAREA') {
      input.rows = 4;
      input.value = q.value || '';
      if (q.limit) input.maxLength = q.limit;
      if (q.draft) {
        const preview = div(
          'draft',
          el('b', '', 'Review draft · ' + q.draft.entry),
          el('p', '', q.draft.text),
          el('p', 'sub', q.draft.source + ' · ' + q.draft.review)
        );
        preview.append(
          button('Use this wording', 'link', () => {
            input.value = q.draft.text;
            input.focus();
          })
        );
        node.append(preview);
      }
    }
    if (input.tagName === 'INPUT') {
      input.type = ['number', 'date'].includes(q.format) ? q.format : 'text';
      input.value = q.value ?? '';
    }
    input.setAttribute('aria-label', q.prompt);
    field.append(
      input,
      button('Save', 'secondary', () => {
        if (input.value !== '') save(q.format === 'number' ? Number(input.value) : input.value);
      })
    );
  }
  node.append(field);
  return node;
}
function decisions() {
  const page = div('scroll');
  const job = data.rows.find((row) => row.id === questionRole);
  if (job) {
    const subset = data.questions.filter((q) => q.jobIds.includes(job.id));
    page.append(
      div(
        'between',
        div('flex', el('h2', '', job.title), el('p', 'sub', job.company)),
        button('All decisions', 'link', () => navigate('decisions'), 'back')
      ),
      el(
        'p',
        'intro targeted',
        subset.length
          ? 'Only questions for this role. Open each affected list to see where your answer could also apply.'
          : 'No open questions for this role. Other holds may remain.'
      )
    );
    for (const q of subset) page.append(questionPanel(q));
    page.append(button('Back to opportunity', 'secondary', () => openRole(job.id), 'back'));
    $('screen').replaceChildren(page);
    return;
  }
  const total = data.stats.questionOccurrences;
  page.append(
    el(
      'p',
      'intro',
      total
        ? total +
            ' questions grouped into ' +
            data.questions.length +
            ' decisions. Check the exact wording and scope before you answer.'
        : 'No unanswered, reusable questions in this batch.'
    )
  );
  if (data.proposals.length) {
    page.append(el('h2', 'subhead', 'Proposed changes'));
    const multiple = data.proposals.filter((p) => p.request.kind !== 'answer').length > 1;
    const picks = new Set();
    const together = button('Accept selected', 'secondary', () => {
      confirm(
        'Save ' + picks.size + ' selected changes?',
        'Only the checked profile edits will be saved. Overlapping or outdated proposals will stop this change.',
        'Save selected',
        () => change('review-set', { ids: [...picks], approved: true }, 'Selected changes reviewed.')
      );
    });
    together.disabled = true;
    for (const p of data.proposals) {
      const suggestion = p.request;
      const box = proposalView(p, data.person);
      if (!p.stale && suggestion.kind === 'fact' && suggestion.fact.action) {
        const input = el('textarea');
        input.setAttribute('aria-label', 'Edit project wording');
        input.value = suggestion.fact.text;
        input.maxLength = 460;
        input.rows = 3;
        const edit = el(
          'details',
          '',
          el('summary', '', 'Edit wording'),
          input,
          button('Save revised draft', 'secondary', () =>
            change(
              'revise-phrase',
              { id: p.id, text: input.value },
              'Wording updated. Review it before accepting.'
            )
          )
        );
        box.append(edit);
      }
      if (!p.stale && multiple && suggestion.kind !== 'answer') {
        const pick = el('input');
        pick.type = 'checkbox';
        pick.onchange = () => {
          if (pick.checked) picks.add(p.id);
          else picks.delete(p.id);
          together.disabled = !picks.size || picks.size > 100;
          together.textContent = 'Accept selected (' + picks.size + ')';
        };
        box.append(el('label', 'pick', pick, ' Include in my reviewed changes'));
      }
      const submit = async (action) => {
        if (busy || loading) return;
        let day;
        const revision = data.revision;
        let note =
          action === 'reject'
            ? suggestion.fact?.action && !p.stale
              ? 'This action will not be suggested again for this version of the project. Confirmed facts stay unchanged.'
              : 'This removes only the proposed change. Confirmed information stays unchanged.'
            : 'Only approve information you know to be accurate and safe to retain.';
        if (action === 'accept' && suggestion.kind === 'answer') {
          const { key, value, expires } = suggestion;
          busy = true;
          try {
            const preview = await (await request('impact', { answers: [{ key, value, expires }] })).json();
            if (!box.isConnected || preview.revision !== data.revision || revision !== data.revision)
              return;
            note = answerSummary(p.context, value, preview);
            day = preview.day;
          } catch (e) {
            notify(e.message, true);
            return;
          } finally {
            busy = false;
          }
        }
        confirm(title(action) + ' this proposal?', note, title(action), () => {
          if (revision !== data.revision) return notify('Refresh the proposal before confirming.', true);
          return change('review', { id: p.id, action, day, approved: true }, 'Proposal reviewed.');
        });
      };
      box.append(
        div(
          'actions',
          !p.stale && button('Accept', 'secondary', () => submit('accept')),
          button('Reject', 'link', () => submit('reject'))
        )
      );
      page.append(box);
    }
    if (multiple) page.append(together);
  }
  if (data.questions.length) {
    page.append(el('h2', 'subhead', 'Awaiting your answer'));
    for (const q of data.questions) page.append(questionPanel(q));
  }
  if (data.screening.total) {
    const { counts, items, groups } = data.screening;
    const tasks = new Map(groups.map((g) => [g.code, g.task]));
    const rows = new Map(data.rows.map((row) => [row.id, row]));
    page.append(
      el('h2', 'subhead', 'Listings on hold'),
      el(
        'p',
        'intro',
        counts.check +
          ' for individual review · ' +
          counts.source +
          ' missing posting details · ' +
          counts.duplicate +
          ' possible duplicates. These are not reusable answers.'
      )
    );
    for (const item of items) {
      const j = rows.get(item.id);
      page.append(
        div(
          'simple-row',
          avatar(j.company),
          div(
            'flex',
            el('b', '', j.title + ' · ' + j.company),
            el('p', 'sub', item.codes.map((c) => tasks.get(c)).join(' · '))
          ),
          button('Inspect', 'link', () => openRole(j.id))
        )
      );
    }
    if (data.screening.total > items.length)
      page.append(
        el(
          'p',
          'sub',
          'First ' +
            items.length +
            ' of ' +
            data.screening.total +
            ' holds. See Opportunities for the full list.'
        )
      );
  }
  const stops = data.rows.filter(
    (j) => j.status === 'handoff' && !j.reason?.startsWith('Required answers')
  );
  if (stops.length) {
    page.append(el('h2', 'subhead', 'Other stopping points'));
    for (const j of stops)
      page.append(
        div(
          'simple-row',
          avatar(j.company),
          div('flex', el('b', '', j.title + ' · ' + j.company), el('p', 'sub', j.reason)),
          button('Review', 'link', () => openRole(j.id))
        )
      );
  }
  const manual = data.rows.filter(
    (j) =>
      j.status === 'handoff' &&
      j.reason?.startsWith('Required answers') &&
      !data.questions.some((q) => q.jobIds.includes(j.id))
  );
  if (manual.length) {
    page.append(el('h2', 'subhead', 'Personal review only'));
    for (const j of manual)
      page.append(
        div('simple-row', div('flex', el('b', '', j.title + ' · ' + j.company), el('p', 'sub', j.reason)))
      );
  }
  $('screen').replaceChildren(page);
}
function backgroundEditor(kind) {
  const isLanguage = kind === 'language';
  const grid = div('prefs');
  function input(caption, limit, options) {
    const field = options ? choose(['choose', ...options], 'choose') : el('input', 'field');
    if (!options) {
      field.type = 'text';
      field.maxLength = limit;
      field.autocomplete = 'off';
    }
    field.setAttribute('aria-label', caption);
    grid.append(el('label', '', caption, field));
    return field;
  }
  const name = input(isLanguage ? 'Language name' : 'Distinction title', isLanguage ? 45 : 110);
  const org = isLanguage ? null : input('Issuing organization', 115);
  const year = isLanguage ? null : input('Year or date (optional)', 45);
  const kindField = isLanguage
    ? input('Applies to', null, ['overall', 'speaking', 'writing', 'reading', 'listening', 'cefr'])
    : input('Type of distinction', null, ['award', 'honor', 'prize', 'scholarship', 'fellowship', 'grant']);
  const levels = [
    'basic',
    'intermediate',
    'conversational',
    'professional',
    'advanced',
    'fluent',
    'native',
    'bilingual',
  ];
  const detail = input(
    isLanguage ? 'Language level' : 'Award status',
    null,
    isLanguage ? levels : ['received', 'finalist', 'nominated', 'applied', 'pending', 'declined']
  );
  if (isLanguage)
    kindField.onchange = () => {
      const values = kindField.value === 'cefr' ? ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] : levels;
      detail.replaceChildren(...choose(['choose', ...values], 'choose').childNodes);
    };
  const evidence = input(isLanguage ? 'Language source' : 'Distinction source', 120);
  const review = async () => {
    if (
      !name.value.trim() ||
      (org && !org.value.trim()) ||
      !evidence.value.trim() ||
      [kindField.value, detail.value].includes('choose')
    ) {
      notify('Complete the required fields and choose a precise level or status.', true);
      return;
    }
    const source = evidence.value.trim(),
      id = 'item-' + crypto.randomUUID();
    const proposal = isLanguage
      ? {
          kind,
          language: {
            id,
            name: name.value.trim(),
            source,
            [kindField.value === 'overall' ? 'level' : kindField.value]: detail.value,
          },
        }
      : {
          kind,
          entry: {
            kind: 'award',
            id,
            title: name.value.trim(),
            organization: org.value.trim(),
            dates: year.value.trim() || undefined,
            recognition: { category: kindField.value, status: detail.value, source },
          },
        };
    if (await change('propose-background', { proposal }, 'Review the new information before using it.'))
      navigate('decisions');
  };
  const note = isLanguage
    ? 'Use a specific statement or assessment. A spoken level does not establish writing ability.'
    : 'Only received distinctions count as awards. Finalists and nominees are labelled separately. Applications are not awards.';
  return accordion(
    isLanguage ? 'Add a language' : 'Add a distinction',
    div(
      'info',
      el('p', '', note + ' Give a short source label, not a private link.'),
      grid,
      button(isLanguage ? 'Review language' : 'Review distinction', 'secondary', review)
    )
  );
}
function themeEditor(p) {
  const schools = p.entries.filter((e) => e.kind === 'education');
  const section = div(
    'info',
    el(
      'p',
      '',
      'Only use a color you have approved. Auto prefers an exact employer, then your primary school. Choose Auto for Color to let a cue supply the accent.'
    )
  );
  for (const r of p.themes) {
    const where = r.company || schools.find((e) => e.id === r.entry)?.org || r.entry;
    section.append(
      div(
        'simple-row',
        div('flex', el('b', '', where), el('p', 'sub', title(r.scope) + ' · ' + title(r.style || 'auto'))),
        span('tiny', r.accent)
      )
    );
  }
  const fields = div('prefs');
  const scope = choose(
    schools.length ? ['school', 'employer'] : ['employer'],
    schools.length ? 'school' : 'employer'
  );
  const target = el('select', 'field');
  const name = el('input', 'field');
  name.type = 'text';
  name.maxLength = 120;
  name.autocomplete = 'off';
  const options = el('datalist', '');
  options.id = 'employer-names';
  name.setAttribute('list', options.id);
  for (const company of new Set(data.rows.filter((j) => j.band !== 'quarantine').map((j) => j.company))) {
    const option = el('option');
    option.value = company;
    options.append(option);
  }
  for (const e of schools) {
    const option = el('option', '', e.org + ' · ' + e.title);
    option.value = e.id;
    target.append(option);
  }
  const accent = el('input', 'field');
  accent.type = 'text';
  accent.maxLength = 7;
  accent.placeholder = '#184F83';
  accent.autocomplete = 'off';
  const style = choose(['auto', 'technical', 'classic', 'editorial'], 'auto');
  const label = (caption, field) => {
    field.setAttribute('aria-label', caption);
    return el('label', '', caption, field);
  };
  function render() {
    const destination =
      scope.value === 'school' ? label('Education entry', target) : label('Exact employer', name);
    fields.replaceChildren(
      label('Use this cue for', scope),
      destination,
      label('Accent in hex', accent),
      label('Presentation', style)
    );
  }
  scope.onchange = render;
  render();
  const save = async () => {
    if (!/^#[\da-f]{6}$/i.test(accent.value) || (scope.value === 'employer' && !name.value.trim())) {
      notify('Choose a target and a complete color such as #184F83.', true);
      return;
    }
    const rule = {
      scope: scope.value,
      ...(scope.value === 'school' ? { entry: target.value } : { company: name.value.trim() }),
      accent: accent.value.toUpperCase(),
      style: style.value === 'auto' ? undefined : style.value,
    };
    if (
      await change(
        'propose-background',
        { proposal: { kind: 'theme', rule } },
        'Review the design cue before saving.'
      )
    )
      navigate('decisions');
  };
  section.append(options, fields, button('Review design cue', 'secondary', save));
  return accordion('School and employer colors', section);
}
function websiteEditor() {
  const section = div('info');
  const box = accordion('Professional websites', section);
  if (data.handoff && !data.handoff.mismatch) {
    section.append(el('p', 'sub', 'Review the pending campaign history in Opportunities before changing the profile.'));
    return box;
  }
  box.addEventListener('toggle', async () => {
    if (!box.open || section.childNodes.length) return;
    section.append(el('p', 'sub', 'Reading saved websites…'));
    try {
      const saved = await get('websites');
      if (saved.revision !== data.revision) throw new Error('Refresh before editing your websites.');
      const labels = { portfolio: 'Portfolio', github: 'GitHub', linkedin: 'LinkedIn' };
      const inputs = {};
      const list = div('websites');
      const label = (caption, input) => {
        input.setAttribute('aria-label', caption);
        list.append(el('label', '', caption, input));
      };
      for (const [key, caption] of Object.entries(labels)) {
        const field = el('input', 'field');
        field.type = 'url';
        field.autocomplete = 'off';
        field.maxLength = 1024;
        field.spellcheck = false;
        field.value = saved.links[key] || '';
        field.placeholder = 'https://…';
        inputs[key] = field;
        label(caption, field);
      }
      const order = el('select', 'field');
      for (const a of Object.keys(labels)) for (const b of Object.keys(labels)) {
        if (a === b) continue;
        const keys = [a, b, ...Object.keys(labels).filter((k) => k !== a && k !== b)];
        const option = el('option', '', keys.map((k) => labels[k]).join(' → '));
        option.value = keys.join(',');
        option.selected = option.value === saved.linkOrder.join(',');
        order.append(option);
      }
      label('Preferred order', order);
      const extras = choose(['required-only', 'useful-links', 'useful-evidence'], saved.optionalFields);
      ['Required fields only', 'Also useful websites', 'Also websites, awards and languages']
        .forEach((text, i) => { extras.options[i].textContent = text; });
      label('Optional form fields', extras);
      const review = button('Review websites', 'secondary', () => {
        const links = Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value.trim()]));
        const changes = Object.keys(labels).filter((k) => links[k] !== (saved.links[k] || ''))
          .map((k) => labels[k] + ': ' + (links[k] || 'Remove saved link'));
        if (order.value !== saved.linkOrder.join(',')) changes.push('Priority: ' + order.selectedOptions[0].textContent);
        if (extras.value !== saved.optionalFields) changes.push('Forms: ' + extras.selectedOptions[0].textContent);
        if (!changes.length) return notify('No website settings changed.');
        const next = { links, linkOrder: order.value.split(','), optionalFields: extras.value, approved: true };
        confirm('Update your websites?', changes.join('\n') +
          '\n\nThis may change future resumes and form drafts. Earlier applications will not be changed or resent.',
          'Save websites', () => {
            if (saved.revision !== data.revision) return notify('Refresh and review your websites again.', true);
            return change('websites', next, 'Website settings saved locally.');
          });
      });
      section.replaceChildren(
        el('p', 'sub', 'Use direct public profile links with no tracking. Clear an address to remove it.'),
        list,
        el('p', 'sub', 'Named fields keep their requested link. This order applies to general slots and resume links unless overridden for a profession. Optional checkboxes stay blank.'),
        review
      );
    } catch (e) {
      section.replaceChildren(el('p', 'sub', e.message));
    }
  });
  return box;
}
function memory() {
  const page = div('scroll'),
    p = data.person;
  page.append(
    div(
      'profile',
      avatar(p.name, true),
      div('flex', el('h2', '', p.name), el('p', 'sub', p.headline || 'Approved candidate')),
      span('scope', p.eligible + ' usable facts')
    )
  );
  const prefs = div('prefs'),
    fields = {};
  const settings = {
    layout: ['auto', ...Object.keys(data.compositions)],
    ...pageChoices,
    color: ['auto', 'ink', 'cobalt', 'forest', 'plum'],
    order: [
      'auto',
      'experience',
      'education',
      'projects',
      'research',
      'publications',
      'leadership',
      'awards',
      'languages',
      'skills',
    ],
    voice: ['plain', 'concise', 'outcomes'],
  };
  for (const [name, choices] of Object.entries(settings)) {
    const label = name === 'entryStyle' ? 'Entry layout' : title(name);
    const field = choose(choices, p.preferences[name] || 'auto');
    field.setAttribute('aria-label', label);
    fields[name] = field;
    prefs.append(el('label', '', label, field));
  }
  const links = choose(['hidden', 'embedded'], p.preferences.includeOptionalLinks ? 'embedded' : 'hidden');
  links.setAttribute('aria-label', 'Resume links');
  prefs.append(el('label', '', 'Resume links', links));
  const scopeField = choose(
    [
      'default',
      'backend',
      'civil',
      'data',
      'finance',
      'machine',
      'marketing',
      'mobile',
      'platform',
      'product',
      'research',
      'software',
      'general',
      'custom',
    ],
    'default'
  );
  scopeField.setAttribute('aria-label', 'Profession');
  scopeField.onchange = () => {
    const saved = { ...p.preferences, ...p.byRole[scopeField.value] };
    for (const [name, field] of Object.entries(fields)) field.value = saved[name] || 'auto';
    links.value = saved.includeOptionalLinks ? 'embedded' : 'hidden';
  };
  prefs.prepend(el('label', '', 'Profession', scopeField));
  const propose = async () => {
    const base = { ...p.preferences, ...p.byRole[scopeField.value] };
    const changes = Object.fromEntries(
      Object.entries(fields)
        .filter(([k, e]) => e.value !== (base[k] || 'auto'))
        .map(([k, e]) => [k, e.value])
    );
    if ((links.value === 'embedded') !== base.includeOptionalLinks)
      changes.includeOptionalLinks = links.value === 'embedded';
    if (!Object.keys(changes).length) {
      notify('Choose a new preference to review.');
      return;
    }
    if (
      await change(
        'propose-style',
        { changes, role: scopeField.value === 'default' ? undefined : scopeField.value },
        'Preference proposal added for your review.'
      )
    )
      navigate('decisions');
  };
  page.append(
    el('h2', 'subhead', 'Resume preferences'),
    prefs,
    button('Review changes', 'secondary', propose),
    ...(data.demo ? [] : [websiteEditor()]),
    themeEditor(p)
  );
  const env = data.capabilities;
  const surface = div(
    'info',
    el(
      'p',
      '',
      title(data.access.mode) +
        ' · ' +
        data.access.registered +
        ' project roots · ' +
        data.access.grants.length +
        ' folder grants'
    ),
    el('p', '', 'Engine machine · ' + env.platform + ' · Detected browsers: ' + (env.installed.join(', ') || 'not detected')),
    el('p', '', 'Apps at standard locations: ' + (env.observed.applications.join(', ') || 'none detected')),
    el('p', '', 'This is the engine’s machine, not necessarily your device. A detected app is not a connection.'),
    el('p', '', 'Declared by the host: ' + (env.connectors.join(', ') || 'none')),
    el('p', '', env.sessionClaims + ' declared sessions. ' + env.privacy)
  );
  page.append(
    el('h2', 'subhead', 'Professional context'),
    accordion('Environment and permissions', surface)
  );
  page.append(el('h2', 'subhead', 'Approved background'));
  for (const e of p.entries.filter((e) => e.kind !== 'award'))
    page.append(
      div(
        'simple-row',
        div('flex', el('b', '', e.title), el('p', 'sub', e.org + ' · ' + title(e.kind))),
        span('tiny', e.dates || '')
      )
    );
  page.append(el('h2', 'subhead', 'Languages'));
  for (const l of p.languages)
    page.append(
      div(
        'simple-row',
        div('flex', el('b', '', l.label)),
        span('tiny', l.legacy ? 'Display only' : 'Approved profile')
      )
    );
  page.append(backgroundEditor('language'));
  page.append(el('h2', 'subhead', 'Honors & awards'));
  for (const e of p.entries.filter((e) => e.kind === 'award'))
    page.append(
      div(
        'simple-row',
        div('flex', el('b', '', e.title), el('p', 'sub', [e.org, e.dates].filter(Boolean).join(' · '))),
        span('tiny', title(e.stage) + (e.available ? '' : ' · Withheld'))
      )
    );
  page.append(backgroundEditor('recognition'));
  if (data.documents.length) {
    page.append(el('h2', 'subhead', 'Document snapshots'));
    for (const d of data.documents)
      page.append(
        div(
          'simple-row',
          div(
            'flex',
            el('b', '', d.id + ' · ' + title(d.kind)),
            el(
              'p',
              'sub',
              'Mentioned, not claimed: ' + (d.possibleSkills.join(', ') || 'no recognized skills')
            )
          ),
          span('tiny', d.snapshot.slice(0, 10))
        )
      );
  }
  page.append(el('h2', 'subhead', 'Project evidence'));
  if (!data.projects.length)
    page.append(
      el('p', 'sub', 'No local folders registered. Use the index command to authorize a specific project.')
    );
  for (const project of data.projects)
    page.append(
      div(
        'simple-row',
        div(
          'flex',
          el('b', '', project.id + ' · ' + project.fileCount + ' files'),
          el('p', 'sub', project.signals.join(', '))
        ),
        span(
          'tiny',
          project.unavailable ? 'Unavailable' : project.incomplete ? 'Partial scan' : project.snapshot
        )
      )
    );
  page.append(el('h2', 'subhead', 'Confirmed answers'));
  if (!data.confirmed.length) page.append(el('p', 'sub', 'No saved answers yet.'));
  for (const q of data.confirmed) page.append(questionPanel(q, true));
  $('screen').replaceChildren(page);
}
function results() {
  const page = div('scroll'),
    p = data.progress,
    s = data.stats;
  page.append(
    el(
      'p',
      'intro',
      data.demo
        ? 'Fictional campaign. Reported events here are practice only.'
        : 'A rehearsal is never counted as an application. Reports from different sources stay separate.'
    )
  );
  if (data.host?.distinct) {
    const h = data.host;
    page.append(
      el('h2', 'subhead', 'Reported by an external host'),
      el(
        'p',
        'sub',
        'Not checked by Sprintflare. A follow-up is part of an existing receipt, not another application.'
      )
    );
    const summary = div('ledger');
    for (const [label, n] of [
      ['Receipts', h.received],
      ['Before submission', h.held],
      ['Unresolved', h.pending],
      ['Verify first', h.awaitingVerification],
      ['Validation errors', h.validationBlocked],
      ['Follow-ups open', h.followUp],
    ])
      summary.append(div('metric', span('sub', label), el('strong', '', n)));
    page.append(summary);
    if (h.held) page.append(el('p', 'sub', 'On hold · ' +
      Object.entries(h.holds).map(([key, count]) => title(key) + ' ' + count).join(' · ')));
    page.append(el('h2', 'subhead', 'Candidate reports and local folders'));
  }
  const facts = [
    ['Current folders', s.packets.current + ' of ' + s.distinct],
    ['Stale folders', s.packets.stale],
    ['Accepted after review', p.acceptedDistinct],
    ['Recorded effort', p.recordedMinutes + ' min'],
    ['Accepted per recorded hour', p.acceptedPerRecordedHour ?? 'Not measured'],
    ['Reported confirmations', p.confirmed],
    ['Unresolved attempts', p.unverifiedAttempts],
    ['Assessments', p.assessments],
    ['First interviews', p.interviews],
    ['Interviews per 100 · 30 days', p.days30.interviewsPer100 ?? 'No mature cohort'],
  ];
  const numbers = div('ledger');
  for (const [label, value] of facts)
    numbers.append(div('metric', span('sub', label), el('strong', '', value)));
  page.append(numbers);
  const { metrics, counts, reasons, sources, next, estimatedReviewMinutes } = p.pillars;
  page.append(
    el('h2', 'subhead', 'Quality and coverage'),
    el(
      'p',
      'sub',
      counts.chosen +
        ' selected · ' +
        counts.deferred +
        ' deferred · ' +
        counts.delivered +
        ' current · ' +
        estimatedReviewMinutes +
        ' min estimated review. ' +
        next
    )
  );
  const quality = div('ledger');
  for (const [name, m] of Object.entries(metrics)) {
    const label =
      {
        eligibility: 'Wrong exclusions',
        matching: 'Relevant in top ten',
        resume: 'First-pass approvals',
        productivity: 'Useful per human hour',
      }[name] || title(name);
    const ratio = m.value == null ? 'Not measured' : m.numerator + ' / ' + Number(m.denominator.toFixed(2));
    quality.append(
      div(
        'metric',
        span('sub', label),
        el('strong', '', ratio),
        span('sub', m.unknown == null ? 'Independent audit' : m.unknown + ' unknown')
      )
    );
  }
  page.append(quality);
  if (sources.length)
    page.append(
      el(
        'p',
        'sub',
        sources
          .map(
            (s) => s.provider + ': ' + s.available + '/' + s.reads + ' available, ' + s.partial + ' partial'
          )
          .join(' · ')
      )
    );
  if (Object.keys(reasons).length)
    page.append(
      el(
        'p',
        'sub',
        'Feedback: ' +
          Object.entries(reasons)
            .map(([k, n]) => k + ' ' + n)
            .join(' · ')
      )
    );
  const phase = choose(
    [
      'setup',
      'search',
      'selection',
      'questions',
      'review',
      'writing',
      'correction',
      'forms',
      'confirmation',
      'recovery',
    ],
    'review'
  );
  phase.setAttribute('aria-label', 'Activity');
  const time = el('input', 'field');
  time.type = 'number';
  time.min = '1';
  time.max = '1440';
  time.placeholder = 'Minutes';
  time.required = true;
  time.setAttribute('aria-label', 'Minutes');
  page.append(
    el('h2', 'subhead', 'Log time spent'),
    el('p', 'sub', 'Include setup and corrections, even for jobs you abandon.'),
    div(
      'report-inputs',
      phase,
      time,
      button('Add time', 'secondary', () => {
        if (!time.reportValidity()) return;
        record(
          {
            kind: 'effort',
            date: currentDay(),
            minutes: Number(time.value),
            phase: phase.value,
            session: 'activity-' + crypto.randomUUID(),
          },
          'Time recorded locally.'
        );
      })
    )
  );
  const top = data.rows
    .filter((r) => !['excluded', 'quarantine', 'review'].includes(r.band) && !r.duplicate)
    .slice(0, 10);
  page.append(
    el('h2', 'subhead', 'Would you apply?'),
    el(
      'p',
      'sub',
      p.selection.wanted +
        ' of ' +
        p.selection.judged +
        ' reviewed roles selected. Rate the first ten without changing the ranking.'
    )
  );
  for (const r of top) {
    const buttons = div('actions');
    for (const [label, wanted] of [
      ['Yes', true],
      ['No', false],
    ])
      buttons.append(
        button(label, 'secondary' + (r.wanted === wanted ? ' enabled' : ''), () =>
          record({ kind: 'selection', wanted, id: r.id, date: currentDay() }, 'Shortlist feedback saved.')
        )
      );
    page.append(div('simple-row', div('flex', el('b', '', r.title), el('p', 'sub', r.company)), buttons));
  }
  page.append(el('p', 'sub disclaimer', p.warning));
  $('screen').replaceChildren(page);
}
// This is intentionally local. The MCP tool can stage one draft, but it
// cannot read this page, return any private values or press an approval.
function firstProfile() {
  const { pending, profile, policy, correction } = data;
  const refresh = button('Refresh', 'secondary', promptRefresh, 'rotate');
  $('mast').replaceChildren(
    div(
      'heading',
      el('p', 'eyebrow', 'Private setup'),
      el('h1', '', pending ? 'Review profile' : 'First profile')
    ),
    refresh
  );
  $('identity').replaceChildren(
    avatar('Private workspace'),
    div('identity-copy', el('b', '', 'Workspace'), el('small', '', data.workspaceTag))
  );
  $('navigation').replaceChildren(div('nav-link current', icon('memory'), 'Profile review'));
  $('screen').className = 'intake';
  const page = div('scroll'),
    column = div('intake-column');
  page.append(column);
  $('screen').replaceChildren(page);
  if (!pending) {
    column.append(
      el('h2', '', 'Waiting for your draft'),
      el(
        'p',
        'intro',
        'Ask your connected agent to prepare a first profile using only information you want to share. Return here to check it before anything becomes part of your career memory.'
      ),
      div(
        'intake-prompt',
        el('b', '', 'Try asking your agent'),
        el(
          'p',
          '',
          '“Use Sprintflare to draft my profile and job criteria. Ask me about missing information. Leave the decisions to me.”'
        )
      ),
      el(
        'p',
        'sub',
        'This page checks for a new draft while it is open. If the workspace tag does not match, check the kit before continuing.'
      )
    );
    return;
  }
  const { entries, languages, skills, byRole, themes, preferences, ...identity } = profile;
  column.append(
    el('h2', '', profile.name),
    el(
      'p',
      'intro',
      pending.entries + ' career entries · ' + pending.statements + ' statements · Level ' + pending.level
    ),
    el(
      'p',
      'sub',
      'Proposed by ' +
        (pending.source === 'other' ? 'a connected client' : title(pending.source)) +
        '. Check the sources and visibility of each claim. A draft is not independent verification.'
    )
  );
  if (correction) {
    const entry = entries.find((e) => e.id === correction.entry);
    const review = (action) => {
      const apply = action === 'apply';
      confirm(
        apply ? 'Use the proposed dates?' : 'Keep the original dates?',
        entry.title + ' · ' + entry.organization + '\n' +
          (apply ? correction.after : correction.before) +
          '\n\nThis only revises the draft. Review all three sections again before activation.',
        apply ? 'Update draft' : 'Keep original',
        () => change('review-dates', { id: correction.id, action, approved: true },
          'Dates reviewed. Your profile is still a draft.')
      );
    };
    column.append(div('intake-prompt date-review',
      el('h3', '', 'Review a date correction'),
      el('p', '', entry.title + ' · ' + entry.organization),
      div('date-values',
        div('', span('sub', 'Current draft'), el('strong', '', correction.before)),
        div('', span('sub', 'Suggested'), el('strong', '', correction.after))),
      el('p', 'sub', 'Check the source before choosing. Neither choice activates your profile.'),
      div('actions', button('Keep current dates', 'secondary', () => review('dismiss')),
        button('Use suggested dates', 'primary', () => review('apply')))));
  }
  const approvals = [];
  const decide = (action) => {
    const saving = action === 'accept';
    if (saving && (correction || !approvals.every((c) => c.checked))) return;
    confirm(
      saving ? 'Save this profile?' : 'Discard this draft?',
      saving
        ? 'This makes the reviewed facts and settings available to clients of this workspace. It does not create an account or send anything to an employer.'
        : 'Only the pending draft will be removed. Ask your agent to propose a corrected version. This does not clear any separate host memory.',
      saving ? 'Activate locally' : 'Discard draft',
      () =>
        change(
          'onboarding',
          { id: pending.id, action, approved: true },
          saving ? 'Profile saved. No applications sent.' : 'Draft discarded. You can request a new one.'
        )
    );
  };
  const save = button('Save profile', 'primary', () => decide('accept'));
  save.disabled = true;
  function step(name, note, body, check) {
    const input = el('input');
    input.type = 'checkbox';
    input.disabled = !!correction;
    input.addEventListener('change', () => {
      navigation.classList.toggle('current', input.checked);
      navigation.setAttribute(
        'aria-label',
        short + (input.checked ? ' · reviewed' : ' · not yet reviewed')
      );
      save.disabled = !approvals.every((c) => c.checked);
    });
    approvals.push(input);
    const panel = el(
      'section',
      'intake-part',
      el('h3', '', span('step-index', '0' + approvals.length), name),
      el('p', 'sub', note),
      body,
      el('label', 'intake-check', input, check)
    );
    const short = ['Background', 'Evidence', 'Search'][approvals.length - 1];
    const heading = panel.querySelector('h3');
    heading.tabIndex = -1;
    const navigation = button(
      short,
      'nav-link',
      () => {
        heading.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'start' });
      },
      ['memory', 'jobs', 'search'][approvals.length - 1]
    );
    navigation.setAttribute('aria-label', short + ' · not yet reviewed');
    $('navigation').append(navigation);
    column.append(panel);
  }
  $('navigation').replaceChildren();
  step(
    'Contact and background',
    'Check names, contact details and language levels. Links are shown as plain text for review only.',
    reviewList({ ...identity, skills, languages }),
    'My contact details and background are correct.'
  );
  const career = div('intake-entries');
  for (const entry of entries) {
    const { title: name, organization, kind, facts, ...info } = entry;
    const claims = facts.map(({ text, id, ...context }) =>
      div('intake-claim', el('p', '', text), reviewList({ ...context, id }))
    );
    career.append(
      div(
        'intake-entry',
        span('eyebrow', title(kind)),
        el('h4', '', name + ' · ' + organization),
        reviewList(info),
        claims
      )
    );
  }
  step(
    'Career evidence',
    'Projects are not jobs. Only allow truthful, attributable statements that you have permission to share. Internal facts must stay off resumes.',
    career,
    'I checked the evidence, dates and disclosure choices.'
  );
  step(
    'Search and presentation',
    'Review limits, optional fields and profession-specific choices. Levels 2–4 only rehearse forms. No level submits.',
    reviewList({ campaign: policy, preferences, themes, byRole }),
    'I approve these campaign limits and preferences.'
  );
  column.append(
    div(
      'intake-footer',
      el('p', 'sub', correction ? 'Review the proposed dates above before saving.' :
        'Need changes? Discard this draft and ask for corrections before saving.'),
      div(
        'actions',
        button('Discard', 'secondary', () => decide('reject')),
        save
      )
    )
  );
}

function render() {
  if (data.onboarding) return firstProfile();
  frame();
  $('screen').className = view;
  if (view === 'jobs') jobsScreen();
  else if (view === 'decisions') decisions();
  else if (view === 'activity') {
    $('screen').replaceChildren(
      activityPage(data, {
        openRole,
        load,
        notify,
        request,
        change,
        navigate,
        holds: seeHolds,
        lock() {
          if (busy || loading) return false;
          busy = true;
          return true;
        },
        unlock() {
          busy = false;
        },
      })
    );
    liveWork(latest || data.activity, data, openRole);
    if (!reading) poll();
  } else if (view === 'results') results();
  else memory();
}
// Read only a small revision and work summary from this origin. A pending
// question, a comparison, an active dialog or an edit must survive an update.
let pollTimer,
  reading = false,
  edited = false,
  loading = false,
  latest = null;
const changed = $('updated');
const isPrompt = () => !!document.querySelector('dialog[open]');
function promptRefresh() {
  if (busy || loading || isPrompt()) return;
  const reload = () => load().catch((e) => notify(e.message, true));
  if (edited)
    return confirm(
      'Replace unsaved edits?',
      'Your current edits are still on screen. Refreshing will discard them and load the newest workspace.',
      'Discard and refresh',
      reload
    );
  return reload();
}
function flagEdit(e) {
  if (
    e.target.matches('input:not([type=search]),textarea,select:not(.compact-filter)') &&
    !e.target.closest('dialog')
  )
    edited = true;
}
$('screen').addEventListener('input', flagEdit);
$('screen').addEventListener('change', flagEdit);
function showUpdate(text) {
  if (!changed.hidden && changed.firstChild?.textContent === text) return;
  changed.replaceChildren(el('span', '', text), button('Refresh', 'link', promptRefresh, 'rotate'));
  changed.hidden = false;
}
function schedule() {
  clearTimeout(pollTimer);
  if (!document.hidden) pollTimer = setTimeout(poll, view === 'activity' || data?.onboarding ? 1900 : 3700);
}
async function poll() {
  if (document.hidden || !data || loading || reading) return;
  reading = true;
  const previous = data;
  try {
    const snapshot = await get('activity');
    if (previous !== data || loading) return;
    if (JSON.stringify(snapshot) !== JSON.stringify(latest) && view === 'activity')
      liveWork(snapshot, data, openRole);
    latest = snapshot;
    const expired =
      view === 'activity' && !data.onboarding && snapshot.active.length !== data.queue.counts.active;
    if (snapshot.revision !== data.revision || snapshot.day !== data.day || expired) {
      if (busy) return;
      const idle =
        !edited && !isPrompt() && (!document.activeElement || document.activeElement === document.body);
      if (
        idle &&
        ((data.onboarding && !data.pending) || (view === 'activity' && !snapshot.active.length))
      ) {
        const top = document.querySelector('.scroll')?.scrollTop;
        await load();
        if (top && view === 'activity') document.querySelector('.scroll').scrollTop = top;
        return;
      }
      showUpdate(
        edited ? 'Workspace updated. Your edits are still here.' : 'New workspace data is available.'
      );
    } else changed.hidden = true;
  } catch {
    if (previous === data) showUpdate('Connection lost. Check that Studio is running.');
  } finally {
    reading = false;
    schedule();
  }
}
document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(pollTimer) : poll()));

async function load() {
  if (loading) return;
  loading = true;
  try {
    data = await get('data');
    latest = data.activity || null;
    edited = false;
    changed.hidden = true;
    render();
  } finally {
    loading = false;
    schedule();
  }
}

load().catch((e) => {
  $('screen').replaceChildren(noItems('Cannot open this workspace', e.message));
});
