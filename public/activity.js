import { el, div, span, button, confirm, avatar } from './dom.js';
function batchControls(page, data, { request, load, change, notify, lock, unlock }) {
  if (data.policy.level > 0) {
    const { counts, items } = data.queue;
    const limit = el('input', 'field');
    limit.type = 'number';
    limit.min = '1';
    limit.max = '300';
    limit.required = true;
    limit.value = String(Math.min(5, counts.ready || 5));
    limit.setAttribute('aria-label', 'Folder limit');
    const submit = button('Prepare folders', 'secondary', async () => {
      if (!limit.reportValidity() || !lock()) return;
      submit.disabled = true;
      submit.textContent = 'Checking files…';
      try {
        const r = await (await request('batch', { limit: Number(limit.value), approved: true })).json();
        await load();
        const status = {
          refresh: ' Inputs changed. Review the new queue.',
          cancelled: ' Stopped after the last saved folder.',
          capacity: ' Other workers are active. Refresh when they finish.',
        };
        notify(
          r.made +
            ' saved · ' +
            r.skippedCurrent +
            ' already current · ' +
            r.errors.length +
            ' failed.' +
            (status[r.stop] || (r.errors.length ? ' Check the blocked folders.' : '')),
          r.errors.length > 0
        );
      } catch (e) {
        notify(e.message, true);
      } finally {
        unlock();
        submit.disabled = false;
        submit.textContent = 'Prepare folders';
      }
    });
    limit.disabled = submit.disabled = !counts.ready;
    if (counts.ready)
      page.append(div('report-inputs', el('label', 'batch-limit', 'Up to', limit, 'folders'), submit));
    if (items.length) {
      page.append(
        el(
          'h2',
          'subhead',
          'Blocked folders' + (counts.blocked > items.length ? ' · first ' + items.length : '')
        )
      );
      for (const issue of items) {
        const job = data.rows.find((row) => row.id === issue.id);
        const name = job.title + ' · ' + job.company;
        page.append(
          div(
            'simple-row',
            div('flex', el('b', '', name), el('p', 'sub', issue.next)),
            button('Return to queue', 'link', () =>
              confirm(
                'Return this folder to the queue?',
                name + '\n' + issue.next + ' No files will be replaced.',
                'Return folder',
                () => change('retry', { id: issue.id, approved: true }, 'Folder returned to the queue.')
              )
            )
          )
        );
      }
    }
  }
}

// Reservations and saves are the only attributable worker facts. No
// invention of online status, agent thoughts or someone else's approvals.
function workLabel(via) {
  return (
    {
      codex: 'Codex',
      cursor: 'Cursor',
      claude: 'Claude',
      gemini: 'Gemini',
      copilot: 'Copilot',
      vscode: 'VS Code',
      opencode: 'OpenCode',
      studio: 'Studio',
      local: 'Local engine',
      custom: 'Custom client',
    }[via] || 'Client'
  );
}

export function liveWork(snapshot, data, openRole) {
  const list = document.getElementById('work-stream');
  if (!list) return;
  const jobs = new Map(data.rows.map((j) => [j.id, j]));
  const rows = [];
  const date = new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  function task({ id, via, version, created }, active = false) {
    const role = jobs.get(id);
    const note = active ? 'Reserved for drafting' : 'Saved v' + version;
    const locked = snapshot.revision !== data.revision && (!role || role.packet?.version !== version);
    return div(
      'simple-row stream-item',
      role ? avatar(role.company) : null,
      div(
        'flex',
        el('b', '', role ? role.title + ' · ' + role.company : 'New listing'),
        el(
          'p',
          'sub',
          workLabel(via) + ' · ' + note + (active ? '' : ' · ' + date.format(new Date(created)))
        )
      ),
      active
        ? span('scope', 'In progress')
        : locked
          ? span('tiny', 'Refresh to open')
          : button('Open', 'link', () => openRole(id), 'arrow')
    );
  }
  for (const entry of snapshot.active) rows.push(task(entry, true));
  for (const entry of snapshot.saved) rows.push(task(entry));
  if (!rows.length)
    rows.push(
      el(
        'p',
        'sub',
        'No folders saved yet. Once an agent or Studio prepares a folder, you can open it here.'
      )
    );
  list.replaceChildren(...rows);
}

export function activityPage(data, tools) {
  const page = div('scroll');
  const counts = data.queue.counts;
  const progress = el('progress', 'folder-progress');
  progress.max = Math.max(1, counts.eligible);
  progress.value = counts.current;
  progress.setAttribute('aria-label', 'Current folders out of eligible roles');
  page.append(
    div(
      'activity-heading',
      el('h2', '', 'Draft queue'),
      span('scope', counts.current + ' of ' + counts.eligible + ' current')
    )
  );
  if (counts.eligible) page.append(progress);
  const chart = div('totals');
  for (const [key, label] of [
    ['ready', 'Ready to draft'],
    ['active', 'In progress'],
    ['blocked', 'Drafts blocked'],
    ['current', 'Current folders'],
  ]) {
    chart.append(div('queue-count ' + key, el('strong', '', counts[key]), el('p', 'sub', label)));
  }
  page.append(chart);
  page.append(
    el(
      'p',
      'sub',
      counts.eligible
        ? 'Only roles inside your draft budget appear here. A saved folder still needs your review. Nothing is sent.'
        : data.rows.length
          ? 'No eligible drafts. Check the held listings and campaign limits first.'
          : 'Add a posting in Opportunities, or ask your agent to use an authorized source.'
    )
  );
  if (counts.ready || counts.blocked) batchControls(page, data, tools);
  const affected = new Set(data.questions.flatMap((q) => q.jobIds)).size;
  const tasks = [];
  function next(heading, text, label, visit) {
    tasks.push(
      div(
        'simple-row',
        div('flex', el('b', '', heading), el('p', 'sub', text)),
        button(label, 'link', visit, 'arrow')
      )
    );
  }
  const plural = (n, s) => n + ' ' + s + (n === 1 ? '' : 's');
  if (data.proposals.length)
    next(
      plural(data.proposals.length, 'proposed change'),
      'Check the source and the exact edits before saving to memory.',
      'Review changes',
      () => tools.navigate('decisions')
    );
  if (data.questions.length)
    next(
      plural(data.questions.length, 'decision') + ' for ' + plural(affected, 'role'),
      'Reuse each answer only for compatible questions.',
      'Review questions',
      () => tools.navigate('decisions')
    );
  if (data.screening.total)
    next(
      plural(data.screening.total, 'listing') + ' on hold',
      data.screening.counts.check +
        ' individual checks · ' +
        data.screening.counts.source +
        ' missing details · ' +
        data.screening.counts.duplicate +
        ' possible duplicates',
      'See holds',
      tools.holds
    );
  if (tasks.length) page.append(el('h2', 'subhead', 'Needs your review'), ...tasks);
  const { ownership, items, total } = data.workflow;
  if (total) {
    const roles = new Map(data.rows.map(row => [row.id, row]));
    const labels = { agent: 'Agent', candidate: 'You', host: 'Connection', wait: 'Waiting', stop: 'Stopped', done: 'Done' };
    page.append(el('h2', 'subhead', 'Campaign checkpoints'),
      el('p', 'sub', Object.entries(ownership).filter(([, n]) => n)
        .map(([owner, n]) => labels[owner] + ' · ' + n).join('   /   ')),
      el('p', 'sub', 'Next step for each role, not permission to act. Showing ' + items.length + ' of ' + total + '.'));
    for (const { id, checkpoint } of items) {
      const row = roles.get(id);
      if (!row) continue;
      page.append(div('simple-row',
        div('flex', el('b', '', row.title + ' · ' + row.company),
          el('p', 'sub', labels[checkpoint.owner] + ' · ' + checkpoint.guidance)),
        button('Inspect', 'link', () => tools.openRole(id), 'arrow')));
    }
  }
  const feed = div('work-stream');
  feed.id = 'work-stream';
  page.append(
    el('h2', 'subhead', 'Recent work'),
    el(
      'p',
      'sub',
      'Current reservations and the last five saves in this workspace. Client names are hints, not proof of identity or a live connection.'
    ),
    feed
  );
  return page;
}
