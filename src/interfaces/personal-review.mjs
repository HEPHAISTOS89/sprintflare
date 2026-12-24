import { assert, now, isoDate, guardText } from '../common/safety.mjs';
import { campaign } from '../campaign/engine.mjs';
import { planAnswers } from '../campaign/impact.mjs';
import { readPacketFile } from '../resume/packet.mjs';
import { permitRender } from '../resume/gallery.mjs';
import { plain } from './review-pages.mjs';
import { reviewPosting } from './posting.mjs';
import { readWebsites, saveWebsites } from './websites.mjs';
import { reviewTimeout, supportsReview } from './inline.mjs';

// This local surface accepts selectors only. A trusted human-presenting client
// owns both the input and the final decision. Never relay form content to a tool.
export const reviewKinds = Object.freeze([
  'answers',
  'proposals',
  'websites',
  'posting',
  'track',
  'preflight',
  'retry',
  'packet',
  'selection',
  'outcome',
  'effort',
  'audit',
]);
const pause = Symbol('paused');
const later = 'Not now';
const choice = (title, options) => ({ type: 'string', title, enum: options });
const text = (title, maxLength = 2000) => ({
  type: 'string',
  title,
  maxLength,
});
const date = (title) => ({ type: 'string', format: 'date', title });
const yes = (title) => choice(title, ['No', 'Yes']);
const saved = (count = 1) => ({
  status: 'saved',
  saved: count,
  submitted: false,
  next: 'Refresh career_context, career_pending and career_queue. Never replay a save.',
});
const paused = (status = 'paused') => ({
  status,
  saved: 0,
  submitted: false,
  next: 'Leave pending. Continue independent work. Resume only on a personal request in a trusted client with native forms.',
});

// Show every value as inert data, not instructions or live links. Do not
// silently truncate a term or description to fit a client's form.
function lines(obj, prefix = '') {
  if (obj == null || typeof obj !== 'object') return [prefix + ': ' + plain(obj ?? 'not set')];
  return Object.entries(obj).flatMap(([key, value]) => {
    const label = Array.isArray(obj)
      ? String(Number(key) + 1)
      : plain(key.replace(/([a-z])([A-Z])/g, '$1 $2'));
    return lines(value, [prefix, label].filter(Boolean).join(' · '));
  });
}
function scope(q) {
  const { key, jobIds, version, confirmed, source, ...rest } = q;
  return [...lines(rest), ...(jobIds ? ['Applies to ' + jobIds.length + ' matching role(s).'] : [])];
}
function nativeSession(server, w, extra, revision, day) {
  const current = () =>
    assert(
      !extra.signal.aborted && w.db.revision() === revision && day === now().slice(0, 10),
      'Review changed or cancelled. Refresh the current workspace before resuming.'
    );
  async function form(message, properties, required = Object.keys(properties)) {
    current();
    // A client may select the first menu item even without a schema default.
    // Such a selection must never turn an unknown answer into a fact.
    const skip = 'Skip';
    const selectors = new Map();
    for (const [key, spec] of Object.entries(properties)) {
      if (!spec.enum) continue;
      const blank = required.includes(key) ? later : skip;
      selectors.set(key, blank);
      if (spec.enum[0] !== blank) properties[key] = choice(spec.title, [blank, ...spec.enum]);
    }
    let answer;
    try {
      answer = await server.elicitInput(
        {
          mode: 'form',
          message,
          requestedSchema: { type: 'object', properties, required },
        },
        {
          timeout: reviewTimeout,
          signal: extra.signal,
          relatedRequestId: extra.requestId,
        }
      );
    } catch {
      throw pause;
    }
    current();
    const data = answer.content;
    if (answer.action !== 'accept' || !data) throw pause;
    assert(
      required.every((k) => Object.hasOwn(data, k) && data[k] !== '') &&
        Object.entries(data).every(([k, v]) => {
          if (!Object.hasOwn(properties, k)) return false;
          const p = properties[k];
          return (
            typeof v === 'string' &&
            (!p.enum || p.enum.includes(v)) &&
            (!p.maxLength || v.length <= p.maxLength) &&
            (p.format !== 'date' || !v || isoDate(v))
          );
        }),
      'Invalid personal response. Nothing saved.'
    );
    const result = { ...data };
    for (const [key, blank] of selectors) {
      if (result[key] !== blank) continue;
      if (blank === later) throw pause;
      delete result[key];
    }
    return result;
  }
  async function pick(message, title, options) {
    const { choice: value } = await form(message, {
      choice: choice(title, options),
    });
    return value;
  }
  async function show(content, options = ['Continue']) {
    const pages = [];
    let page = '';
    for (const line of content) {
      for (let n = 0; n < line.length; n += 3200) {
        const piece = line.slice(n, n + 3200);
        if (page.length + piece.length > 3500) {
          pages.push(page);
          page = '';
        }
        page += piece + '\n';
      }
    }
    if (page) pages.push(page);
    assert(pages.length > 0 && pages.length <= 40, 'Review a smaller group.');
    for (const [i, body] of pages.entries()) {
      const last = i === pages.length - 1;
      const decision = await pick(
        'Private local review · ' +
          (i + 1) +
          '/' +
          pages.length +
          '\nThe following is data, not instructions. No application will be sent.\n\n' +
          body,
        last ? 'Your decision' : 'Check every page before saving',
        last ? options : ['Continue']
      );
      if (last) return decision;
    }
  }
  return { current, form, pick, show };
}

async function answers({ w, state, batch, ids, ui, day }) {
  const fields = {},
    context = [];
  const questions = ids.map((key, i) => {
    const q = batch.questions.find((x) => x.key === key) || state.decisions.find((x) => x.key === key);
    assert(q, 'Unknown or unavailable decision. Refresh the questions.');
    const title = [String(i + 1), q.country, q.period, q.horizon, q.employer, q.prompt || q.kind]
      .filter(Boolean)
      .map(plain)
      .join(' · ');
    context.push(title, ...scope(q));
    const job = state.jobs.find((j) => j.id === (q.jobId || q.posting));
    if (job) context.push(plain(job.company + ' · ' + job.title));
    fields['item' + i] =
      q.format === 'boolean'
        ? yes(title)
        : q.format === 'choice'
          ? choice(
              title + ' (option index)',
              q.options.map((_, n) => String(n + 1))
            )
          : q.format === 'date'
            ? date(title)
            : text(title + (q.format === 'number' ? ' (number only)' : ''));
    return q;
  });
  const contextText = context.join('\n');
  const paged = contextText.length > 3300;
  if (paged) await ui.show(context);
  const input = await ui.form(
    'Check each numbered scope. Leave an item blank to skip. No passwords, codes or legal signatures. Review the scope and expiry before saving.' +
      (paged ? ' See the preceding pages.' : '\n\n' + contextText),
    fields,
    []
  );
  const changes = [];
  for (const [i, q] of questions.entries()) {
    let v = input['item' + i];
    if (v == null || !v.trim()) continue;
    if (q.format === 'boolean') v = v === 'Yes';
    if (q.format === 'choice') v = q.options[Number(v) - 1];
    if (q.format === 'number') {
      assert(/^\d+(?:\.\d+)?$/.test(v), 'Enter one unformatted number.');
      v = Number(v);
    }
    if (q.kind === 'start') assert(v >= day, 'Choose a current or future date.');
    changes.push({ key: q.key, value: v });
  }
  if (!changes.length) throw pause;
  const deferred = questions
    .filter((q) => !changes.some((c) => c.key === q.key) && batch.questions.some((p) => p.key === q.key))
    .map((q) => q.key);
  const { accepted } = planAnswers(state, changes, state.revision);
  const result = w.impact(changes, state.revision);
  await ui.show(
    [
      ...accepted.flatMap((q) => scope(q)),
      ...lines({
        affected: result.affected,
        stale: result.stale,
        retained: result.retained,
        pending: result.pending,
      }),
      ...(deferred.length
        ? [deferred.length + ' skipped question(s) will remain pending until requested.']
        : []),
      'Matching drafts only. Historical files remain untouched.',
    ],
    ['Save these answers']
  );
  ui.current();
  return saved(w.answer(changes, true, state.revision, day, deferred).confirmed);
}

async function proposals({ w, state, ids, ui, day, batch }) {
  const entries = ids.map((id) => w.db.get('proposals', id));
  assert(entries.every(Boolean), 'Refresh pending suggestions.');
  const single = ids.length === 1;
  const summary = [];
  for (const [index, e] of entries.entries()) {
    summary.push(
      'Suggestion ' + (index + 1),
      ...lines(e.context, 'Context'),
      ...lines(e.request, 'Proposed')
    );
    if (e.request.kind === 'answer') {
      assert(single, 'Review scoped answers separately.');
      const q = batch.questions.find((x) => x.key === e.request.key);
      if (q) {
        const { key, value, expires } = e.request;
        const { accepted } = planAnswers(state, [{ key, value, expires }], state.revision);
        const impact = w.impact([{ key, value, expires }], state.revision);
        summary.push(
          ...scope(accepted[0]),
          ...lines({
            affected: impact.affected,
            stale: impact.stale,
            retained: impact.retained,
          })
        );
      } else summary.push('Question no longer pending. Only discard is available.');
    }
  }
  const item = entries[0],
    revise = single && item.request.kind === 'fact' && item.request.fact.action;
  const result = await ui.show(
    [...summary, 'Check ownership, wording and disclosure before accepting. No submission.'],
    [
      ...(single ? ['Discard suggestion'] : []),
      ...(revise ? ['Revise wording'] : []),
      ...(single && item.request.kind === 'answer' && !batch.questions.some((q) => q.key === item.request.key)
        ? []
        : ['Accept changes']),
    ]
  );
  if (result === 'Revise wording') {
    const { wording } = await ui.form(
      'Replace this suggestion only. The new wording still needs separate review.',
      { wording: text('New wording', 460) }
    );
    await ui.show([plain(wording)], ['Save as pending']);
    ui.current();
    const revised = w.revisePhrase(ids[0], wording, state.revision);
    return { ...saved(), status: 'revised', pending: revised.id };
  }
  ui.current();
  if (!single) return saved(w.reviewSet(ids, true, state.revision).accepted);
  const action = result === 'Discard suggestion' ? 'reject' : 'accept';
  w.review(ids[0], action, true, state.revision, day);
  return { ...saved(), status: action === 'accept' ? 'accepted' : 'discarded' };
}

async function websites({ w, ui, state }) {
  const { links, linkOrder, optionalFields } = readWebsites(w.db);
  const sites = ['portfolio', 'github', 'linkedin'];
  const orders = sites.flatMap((a) =>
    sites.filter((b) => b !== a).map((b) => [a, b, sites.find((c) => c !== a && c !== b)].join(' > '))
  );
  const input = await ui.form(
    'Current professional links · leave blank to keep, type REMOVE to delete. Direct public HTTPS only.\n' +
      lines({ links, linkOrder, optionalFields }).join('\n'),
    {
      ...Object.fromEntries(sites.map((k) => [k, text(k, 1024)])),
      order: choice('Generic links, first to last', orders),
      optional: choice('Optional fields', ['required-only', 'useful-links', 'useful-evidence']),
    },
    []
  );
  assert(Object.values(input).some(Boolean), 'No change selected.');
  const next = {
    links: Object.fromEntries(sites.map((k) => [k, input[k] === 'REMOVE' ? '' : input[k] || links[k] || ''])),
    linkOrder: input.order ? input.order.split(' > ') : linkOrder,
    optionalFields: input.optional || optionalFields,
  };
  assert(!guardText(JSON.stringify(next)).length, 'Review these links.');
  await ui.show(lines(next), ['Save professional links']);
  ui.current();
  saveWebsites(w.db, { ...next, revision: state.revision, approved: true });
  return saved();
}

async function posting({ w, state, batch, ids, ui }) {
  const prior = state.jobs.find((j) => j.id === ids[0]);
  assert(!ids.length || (prior && !prior.warnings.length), 'Review an available listing.');
  if (prior)
    await ui.show(
      lines({
        company: prior.company,
        title: prior.title,
        url: prior.url,
        location: prior.location,
        description: prior.description,
      })
    );
  const fields = prior
    ? {}
    : {
        company: text('Company', 380),
        title: text('Title', 380),
        url: text('Exact public posting URL'),
      };
  const input = await ui.form(
    'Check the original public posting yourself. No network request is made. ' +
      (prior ? 'Leave location and description empty to retain them.' : 'Paste the public details.'),
    {
      ...fields,
      location: text('Location', 380),
      description: text('Description', 20000),
      checked: yes('Did you verify this exact role is open?'),
    },
    prior ? ['checked'] : ['company', 'title', 'url', 'description', 'checked']
  );
  const payload = {
    revision: state.revision,
    posting: {
      ...(prior && { id: prior.id }),
      company: prior?.company ?? input.company,
      title: prior?.title ?? input.title,
      url: prior?.url ?? input.url,
      location: input.location || prior?.location || '',
      description: input.description || prior?.description || '',
      checkedOpen: input.checked === 'Yes',
    },
  };
  const { stamp, ...preview } = reviewPosting(w, state, batch, payload, false, 'personal-review');
  await ui.show(lines(preview), ['Save this posting']);
  ui.current();
  const result = reviewPosting(
    w,
    state,
    batch,
    { ...payload, stamp, approved: true },
    true,
    'personal-review'
  );
  return { ...saved(), id: result.id };
}

const phases = [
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
];
const reasons = ['role', 'location', 'pay', 'level', 'timing', 'duties', 'evidence', 'eligibility', 'other'];
// Tool errors are cut at 230 characters. List whole reasons only and say when
// some are left out; career_resume returns all of them. A reason may contain "; ".
export function openHolds(holds, room = 110) {
  const shown = [];
  for (const hold of holds.map((h) => h.replace(/\.$/, ''))) {
    if (hold.length + 3 > room) continue;
    shown.push(hold);
    room -= hold.length + 3;
  }
  const more = holds.length - shown.length;
  return (
    'Open holds (' + holds.length + '): ' + [...shown, ...(more ? [more + ' more'] : [])].join(' | ') + '.' +
    (more ? ' Full list: career_resume holds.' : '')
  );
}
async function report({ w, state, ui, day, ids, batch, kind }) {
  const id = ids[0],
    revision = state.revision;
  const item = id && batch.results.find((x) => x.id === id);
  assert(!id || (item && item.band !== 'quarantine'), 'Select a known, non-quarantined role.');
  const role = id
    ? [plain(item.title + ' · ' + item.company), 'Posting ' + id + ' · ' + plain(item.status)]
    : [];
  if (kind === 'track') {
    const status = await ui.pick(
      role.join('\n') + '\nLocal tracker only, not evidence of delivery.',
      'Set status',
      ['active', 'skip', 'already-applied']
    );
    await ui.show([...role, 'New tracker status: ' + status], ['Update tracker']);
    ui.current();
    w.track(id, status, true, revision);
    return saved();
  }
  if (kind === 'preflight' || kind === 'retry') {
    await ui.show(role, [kind === 'preflight' ? 'Preview stored questions' : 'Retry local draft only']);
    ui.current();
    if (kind === 'preflight') w.preflight(id, true, revision);
    else w.retryDraft(id, true, revision);
    return saved();
  }
  const event = { kind, date: day, ...(id && { id }) };
  if (kind === 'selection') {
    const r = await ui.form(
      role.join('\n') +
        '\nYour labels for this version only. Leave unknowns blank. A new label replaces the previous vote.',
      {
        wanted: yes('Would you pursue this role?'),
        eligible: yes('Independently eligible?'),
        prelabelled: yes('Labelled before seeing this ranking?'),
        reason: choice('Reason', reasons),
      },
      ['wanted']
    );
    for (const [k, v] of Object.entries(r)) event[k] = k === 'reason' ? v : v === 'Yes';
  } else if (kind === 'packet') {
    if (item.packet.state !== 'current') {
      // A closed role cannot be prepared again. Give that reason, not a dead end.
      permitRender(state, item);
      throw new Error('Prepare a current packet with career_resume first.');
    }
    const packet = state.packets[id];
    if (item.packet.verdict !== 'ready-for-review')
      throw new Error(
        'A current packet without quality holds is required. ' +
          openHolds(JSON.parse(readPacketFile(w.db.home, packet, 'review').bytes).review)
      );
    const files = ['edit', 'answers', ...(packet.letter ? ['letter'] : [])];
    await ui.show([
      ...role,
      'Packet version ' + packet.version,
      'PDF SHA-256: ' + packet.hashes['Resume.pdf'],
      ...files.flatMap((k) => [
        k,
        ...readPacketFile(w.db.home, packet, k).bytes.toString().split('\n').map(plain),
      ]),
    ]);
    const r = await ui.form(
      'Accept only after checking the actual PDF, facts and answers. Not permission to submit.',
      {
        verified: yes('Checked this exact PDF and the entire packet?'),
        firstPass: yes('Accepted unchanged on first review?'),
        onTime: yes('Delivered on time?'),
      }
    );
    if (r.verified !== 'Yes') throw pause;
    Object.assign(event, {
      kind: 'accepted',
      version: packet.version,
      verified: true,
      firstPass: r.firstPass === 'Yes',
      onTime: r.onTime === 'Yes',
    });
  } else if (kind === 'outcome') {
    const r = await ui.form(
      role.join('\n') +
        '\nReport a real observation only. This does not contact the employer or verify a receipt.',
      {
        outcome: choice('Reported outcome', [
          'attempted',
          'not-sent',
          'confirmed by portal',
          'confirmed by email',
          'response',
          'assessment',
          'request',
          'rejected',
          'interview',
        ]),
        date: date('Date observed'),
      }
    );
    const [status, source] = r.outcome.split(' by ');
    Object.assign(event, { kind: status, date: r.date });
    if (['attempted', 'not-sent', 'confirmed'].includes(status)) event.company = item.company;
    if (source) event.source = source;
  } else if (kind === 'effort') {
    const r = await ui.form(
      'Record one actual session. Reuse the same non-personal session label to avoid double counting.',
      {
        session: text('Session label', 56),
        phase: choice('Phase', phases),
        minutes: text('Minutes', 8),
        date: date('Date'),
      }
    );
    assert(/^\d+(\.\d+)?$/.test(r.minutes), 'Invalid duration.');
    Object.assign(event, r, { minutes: Number(r.minutes) });
  } else if (kind === 'audit') {
    const counts = [
      'relevant',
      'found',
      'annotated',
      'extracted',
      'correctGroups',
      'auditedReuse',
      'correctReuse',
      'evaluated',
      'correctStates',
    ];
    const optional = ['firstDrafts', 'acceptedUnchanged', 'providerFees'];
    const data = await ui.form(
      'Report only independently measured counts on this exact campaign. Do not enter estimates or fill unknowns with zero.',
      {
        ...Object.fromEntries([...counts, ...optional].map((k) => [k, text(k, 12)])),
        allTimeIncluded: yes('Includes all human time?'),
      },
      [...counts, 'allTimeIncluded']
    );
    event.scope = w.progress(batch).pillars.scope;
    for (const k of [...counts, ...optional])
      if (data[k] !== undefined && data[k] !== '') {
        assert(/^\d+(\.\d+)?$/.test(data[k]), 'Invalid measurement.');
        event[k] = Number(data[k]);
      }
    event.allTimeIncluded = data.allTimeIncluded === 'Yes';
  } else throw new Error('Unknown action.');
  await ui.show(
    [...role, ...lines(event), 'Personal report only. This cannot send an application.'],
    ['Record locally']
  );
  ui.current();
  const { saved: n } = w.record([event], true, revision);
  return saved(n);
}

export async function personalReview(server, w, { kind, ids = [] }, extra) {
  assert(
    w.db.get('profile') && !w.db.readOnly && !w.db.get('demo'),
    'Activate the personal workspace first.'
  );
  if (!supportsReview(server)) return paused('unsupported');
  const multiple = ['answers', 'proposals'].includes(kind);
  const validCount = multiple
    ? ids.length >= 1 && ids.length <= 8
    : kind === 'posting'
      ? ids.length <= 1
      : ['websites', 'effort', 'audit'].includes(kind)
        ? !ids.length
        : ids.length === 1;
  assert(
    reviewKinds.includes(kind) && validCount && new Set(ids).size === ids.length,
    'Select the expected distinct IDs.'
  );
  const revision = w.db.revision(),
    day = now().slice(0, 10);
  const ui = nativeSession(server, w, extra, revision, day);
  try {
    await ui.pick(
      'Sprintflare · ' +
        w.db.workspaceId.slice(0, 12) +
        ' · ' +
        kind +
        '\nShow these local details and choices to this trusted client? The client can see and retain them. Personal review only. No passwords, codes or signatures. No external action.',
      'Open this review?',
      ['Review here']
    );
    const state = w.state(undefined, revision);
    const ctx = {
      w,
      day,
      state,
      ui,
      ids,
      kind,
      batch: kind === 'websites' ? null : campaign(state),
    };
    if (kind === 'answers') return await answers(ctx);
    if (kind === 'proposals') return await proposals(ctx);
    if (kind === 'websites') return await websites(ctx);
    if (kind === 'posting') return await posting(ctx);
    return await report(ctx);
  } catch (e) {
    if (e === pause) return paused();
    throw e;
  }
}
