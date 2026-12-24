import { assert, guardText, isoDate, now } from '../common/safety.mjs';

// A trusted MCP client can present its own review UI. Neither tool arguments
// nor host-memory suggestions may contain the confirmation. This is not a
// protection against a client that lies about presenting a form to the user.
export function supportsReview(server) {
  return !!server.getClientCapabilities()?.elicitation?.form;
}
// Long enough to read a full draft or fetch and paste a posting. Expiry saves
// nothing; the revision and date are rechecked after every reply.
export const reviewTimeout = 600000;
export function reviewable(q) {
  if (
    !q ||
    !['start', 'availability', 'relocation'].includes(q.kind) ||
    q.jobId ||
    q.posting ||
    q.branch != null
  )
    return false;
  if (!['internship', 'contract', 'full_time'].includes(q.employment) || !q.country) return false;
  if (q.period && !/^(?:spring|summer|autumn|fall|winter) 20\d\d$/i.test(q.period)) return false;
  if (
    q.kind === 'relocation' &&
    (!q.city || !/^[\p{L}.,' -]{2,52}$/u.test(q.city) || guardText(q.city).length)
  )
    return false;
  return q.kind === 'start' ? q.format === 'date' : q.format === 'boolean';
}
function render(q) {
  const place = q.kind === 'relocation' ? q.city : null;
  const scope = [
    q.country,
    q.employment,
    q.hours?.replace('_', ' '),
    q.period,
    q.window,
    place,
    q.jobIds.length + ' role(s)',
  ]
    .filter(Boolean)
    .join(' · ');
  const prompt =
    q.kind === 'availability'
      ? 'Are you available to work ' + q.workload + '?'
      : q.kind === 'relocation'
        ? q.qualification === 'ability'
          ? 'Can you relocate?'
          : 'Are you willing to relocate?'
        : 'Earliest start date';
  const title = prompt + ' — ' + scope;
  return q.format === 'date'
    ? {
        type: 'string',
        format: 'date',
        title,
        description: 'YYYY-MM-DD, today or later. Leave blank to skip.',
      }
    : { type: 'string', enum: ['Skip', 'Yes', 'No'], title };
}
// Stopping the tool call closes its form, so a late answer cannot be saved and
// the next review is not kept waiting.
export async function askCandidate(server, w, keys, { signal, requestId } = {}) {
  assert(supportsReview(server), 'No declared inline form support; leave pending and continue independent work.');
  const batch = w.run({ persist: false });
  assert(!keys.some((k) => w.db.get('inline-deferred', k)), 'This group was deferred. Leave it pending until the person asks to resume.');
  assert(new Set(keys).size === keys.length, 'Choose each decision once.');
  const selected = keys.map((k) => batch.questions.find((q) => q.key === k));
  assert(
    selected.every(reviewable),
    'Only grouped start dates, availability and simple relocation choices can be reviewed inline.'
  );
  const properties = Object.fromEntries(selected.map((q, i) => ['item' + i, render(q)]));
  const before = now().slice(0, 10);
  let response;
  try {
    response = await server.elicitInput(
      {
        mode: 'form',
        message:
          'Sprintflare: save the answers you choose for matching local drafts? The host can see these answers. Reuse lasts up to 90 days. Skip or decline to leave pending without further prompts. Cancel for this session. No applications are sent.',
        requestedSchema: { type: 'object', properties },
      },
      { signal, relatedRequestId: requestId, timeout: reviewTimeout }
    );
  } catch {
    throw new Error('Inline form unavailable, cancelled or invalid. No answers were saved.');
  }
  assert(!signal?.aborted, 'Request stopped. No answers were saved.');
  if (response.action !== 'accept') {
    if (response.action === 'decline') w.answer([], true, batch.revision, before, keys);
    return { saved: 0, action: response.action };
  }
  const values = response.content || {};
  assert(
    Object.keys(values).every((k) => Object.hasOwn(properties, k)),
    'Unexpected answer. Nothing was saved.'
  );
  assert(now().slice(0, 10) === before, 'Review the refreshed dates before saving.');
  const answers = [];
  for (const [i, q] of selected.entries()) {
    const raw = values['item' + i];
    if (raw == null || raw === 'Skip' || raw === '') continue;
    if (q.format === 'date')
      assert(isoDate(raw) && raw >= before, 'Check the start date. Nothing was saved.');
    else assert(['Yes', 'No'].includes(raw), 'Review the selected choices.');
    answers.push({
      key: q.key,
      value: q.format === 'date' ? raw : raw === 'Yes',
      expires: new Date(Date.parse(before) + 90 * 86400000).toISOString().slice(0, 10),
    });
  }
  const skipped = keys.filter((k) => !answers.some((a) => a.key === k));
  w.answer(answers, true, batch.revision, before, skipped);
  return {
    saved: answers.length,
    skipped: keys.length - answers.length,
    action: 'accept',
    submitted: false,
  };
}

// The model supplies an ID only. Feedback is not an eligibility attestation,
// a standing preference, a trigger to re-open a hold or a vote for other users.
export async function askFeedback(server, w, id, { signal, requestId } = {}) {
  assert(supportsReview(server), 'No native review support.');
  const revision = w.db.revision();
  const item = w.db.get('jobs', id);
  assert(
    item && !item.warnings.length && !w.db.get('feedbackAsked', id + item.version),
    'Unavailable or already reviewed.'
  );
  const response = await server.elicitInput(
    {
      mode: 'form',
      message:
        'Local feedback only for ' +
        item.title +
        ' at ' +
        item.company +
        ' (' +
        id +
        '). No submission or policy change.',
      requestedSchema: {
        type: 'object',
        required: ['interest'],
        properties: {
          interest: { type: 'string', title: 'Interested in this role?', enum: ['Skip', 'Yes', 'No'] },
          reason: {
            type: 'string',
            title: 'Reason (optional)',
            enum: [
              'role',
              'location',
              'pay',
              'level',
              'timing',
              'duties',
              'evidence',
              'eligibility',
              'other',
            ],
          },
        },
      },
    },
    { signal, relatedRequestId: requestId, timeout: reviewTimeout }
  );
  assert(!signal?.aborted, 'Request stopped. No feedback was saved.');
  const input = response.content;
  if (response.action !== 'accept' || input?.interest === 'Skip') {
    w.db.write('feedback.defer', () => w.db.set('feedbackAsked', id + item.version, true), revision);
    return { saved: 0 };
  }
  assert(['Yes', 'No'].includes(input?.interest), 'Invalid feedback.');
  return w.record(
    [
      {
        kind: 'selection',
        id,
        date: now().slice(0, 10),
        wanted: input.interest === 'Yes',
        reason: input.reason,
      },
    ],
    true,
    revision
  );
}
