import { allowsAction, independentDispatchAllowed } from './authorization.mjs';
import { assert, hash, now } from '../common/safety.mjs';
import { verificationHost, matchedProof, verifyApplication } from './verification.mjs';
import { campaign } from './engine.mjs';
import { draftStates } from './queue.mjs';
import { executionOrder, routePlanner, lanes } from './routing.mjs';
import { referenceRequirement } from './references.mjs';
import { requiresPerson, restrictedApplication, fieldGate } from './participation.mjs';
import { bindFormPage } from './readback.mjs';
import { planFormWave } from './form-wave.mjs';
import { checkResumeContact } from '../profile/contact.mjs';
import { readPacketFile } from '../resume/packet.mjs';
import { readPublicForm } from '../discovery/boards.mjs';
import { questionBoard } from '../discovery/questions.mjs';
import { normalize } from '../discovery/jobs.mjs';

function current(w) {
  const state = w.state();
  assert(state.profile, 'Review the local candidate profile first.');
  return contextFor(state, campaign(state));
}
function contextFor(state, run) {
  const drafts = draftStates(state, run);
  const jobs = new Map(state.jobs.map((job) => [job.id, job]));
  const route = routePlanner(state.caps, state.at);
  const rows = run.results.map((item) => {
    const job = jobs.get(item.id);
    return { item, job, lane: route(job), track: state.tracks[item.id], policy: state.policy,
      draft: drafts.get(job.id) };
  });
  return { state, rows: executionOrder(rows, state.policy), questions: run.questions };
}

function selected(context, ids) {
  assert(new Set(ids).size === ids.length, 'Duplicate selection.');
  const wanted = new Set(ids);
  const rows = context.rows.filter(({ job }) => wanted.has(job.id));
  assert(rows.length === ids.length, 'Unknown posting.');
  return rows;
}

// Never re-open a receipt, ambiguous attempt or a hold to examine its questions.
function barrier({ job, item, track, policy }) {
  if (track?.source === 'host' && track.version !== job.version && track.state !== 'active')
    return track.phase === 'held' ? 'hold' : 'version-review';
  if (track && track.state !== 'active')
    return track.state === 'already-applied' ? 'received' :
      track.state === 'verify-attempt' ? 'reconcile' : 'hold';
  if (job.warnings.length || item.band === 'quarantine') return 'quarantine';
  if (requiresPerson(job)) return 'personal';
  if (restrictedApplication(job)) return 'restricted-form';
  if (fieldGate(job, policy)) return 'policy-field';
  if (referenceRequirement(job)) return 'references';
  if (item.possibleDuplicate) return 'duplicate';
  if (job.status === 'closed' || item.band === 'excluded') return 'excluded';
  return null;
}

// Advice only. These steps cannot authorize an action. Keep names and
// permissions independent of the model, employer and candidate's answers.
const checkpoints = {
  'version-review': ['history', 'candidate', 'Compare the changed posting with the original report'],
  received: ['history', 'done', 'Keep the receipt and do not apply again'],
  reconcile: ['history', 'candidate', 'Check the previous attempt before any retry'],
  hold: ['hold', 'candidate', 'Resolve the recorded hold before resuming'],
  quarantine: ['safety', 'stop', 'Isolate untrusted content'],
  duplicate: ['safety', 'stop', 'Reconcile the requisition before drafting'],
  personal: ['safety', 'candidate', 'Personal action only'],
  references: ['safety', 'candidate', 'Review reference requirements privately'],
  'restricted-form': ['safety', 'candidate', 'Review restricted controls without disclosing data'],
  'policy-field': ['safety', 'candidate', 'Review the campaign rule for this required field'],
  excluded: ['screening', 'stop', 'Exclude under the current policy'],
  screen: ['screening', 'agent', 'Check missing or conflicting listing details'],
  research: ['research', 'done', 'Research only; preparation is off'],
  deferred: ['budget', 'wait', 'Wait for available campaign capacity'],
  'draft-active': ['documents', 'wait', 'A worker has reserved this draft'],
  'draft-blocked': ['documents', 'candidate', 'Correct the draft error before returning it to the queue'],
  prepare: ['documents', 'agent', 'Prepare or refresh the local packet'],
  scan: ['forms', 'host', 'Obtain a permitted form schema'],
  resolve: ['answers', 'candidate', 'Group unresolved questions by scope'],
  'check-policy': ['safety', 'candidate', 'Check permitted actions and missing controls'],
  'check-account': ['identity', 'host', 'Check the employer, portal and active identity'],
  handoff: ['identity', 'candidate', 'Resolve the personal authentication step'],
  'check-packet': ['documents', 'candidate', 'Review the saved packet issues'],
  review: ['review', 'candidate', 'Review the current packet; no submission implied'],
};
function outline(row) {
  const { job, item, lane, track } = row;
  const stop = barrier(row);
  const manual = item.fields.filter((f) => f.state === 'manual').map((f) => f.index);
  const unknown = item.fields.filter((f) => f.state === 'ask').length;
  const reused = item.fields.filter((f) => f.source?.startsWith('decision.') || f.source === 'candidate.noCurrentConnections').length;
  const { level } = row.policy;
  const draft = row.draft === 'blocked' ? 'draft-blocked' : row.draft === 'active' ? 'draft-active' :
    item.packet.state !== 'current' ? 'prepare' :
    item.packet.verdict === 'ready-for-review' ? 'review' : 'check-packet';
  // Research and document-only campaigns must never be routed to an
  // employer login, even when a later level would encounter a challenge.
  const next = stop || (item.band === 'review' || job.status !== 'open' ? 'screen' :
    level === 0 ? 'research' : item.status === 'deferred' ? 'deferred' :
    level === 1 || row.draft === 'active' || row.draft === 'blocked' ? draft :
    lane === 'handoff' ? 'handoff' : !job.fields.length ? 'scan' :
    !item.fields.length ? 'check-policy' : manual.length || unknown ? 'resolve' :
    lane !== 'direct' ? 'check-account' : draft);
  const [stage, owner, guidance] = checkpoints[next];
  const excluded = item.band === 'excluded' && ['policy-field','restricted-form','references'].includes(next);
  const followUp = next === 'received' && track?.followUp;
  const checkpoint = { stage, owner: excluded ? 'stop' : followUp ? 'candidate' : owner,
    guidance: excluded ? checkpoints.excluded[2] : followUp ? 'Complete the outstanding follow-up without reapplying' : guidance };
  return {
    id: job.id, lane, next, checkpoint, ...(track?.reason ? { reason: track.reason } : {}),
    ...(track?.followUp ? { followUp: true } : {}),
    ...(stop ? {} : {
      controls: job.fields.length, required: job.fields.filter((f) => f.required === true).length,
      unresolvedRequirement: job.fields.filter((f) => f.required === null).length,
      evaluated: item.fields.length, unknown, manual, reused,
    }),
  };
}

export function resumeCampaign(w, options) {
  const state = w.state();
  assert(state.profile, 'Review the local candidate profile first.');
  return campaignPlan(state, campaign(state), options);
}

// Studio, CLI and MCP derive their checkpoints from the same snapshot.
// Do not page the input first: doing so can hide a shared duplicate or hold.
export function campaignPlan(state, run, { limit = 50, offset = 0 } = {}) {
  assert(Number.isInteger(limit) && limit > 0 && limit <= 100 && Number.isSafeInteger(offset) &&
    offset >= 0, 'Invalid resumption page.');
  const { rows } = contextFor(state, run);
  const totals = {};
  const ownership = { agent: 0, candidate: 0, host: 0, wait: 0, stop: 0, done: 0 };
  const byLane = Object.fromEntries(lanes.map(l => [l, { total: 0, received: 0, reconcile: 0, stopped: 0 }]));
  // Barriers do not consume the first page of independent work. They remain
  // visible in totals on every page, even when there is nothing to dispatch.
  const pending = [], stopped = [], history = [];
  for (const row of rows) {
    const item = outline(row);
    const { lane, next } = item;
    ownership[item.checkpoint.owner]++;
    const summary = byLane[lane];
    summary.total++;
    totals[next] = (totals[next] || 0) + 1;
    if (next === 'received') { summary.received++; history.push(item); }
    else if (next === 'reconcile') { summary.reconcile++; stopped.push(item); }
    else if (barrier(row) || next === 'handoff' || item.checkpoint.owner === 'wait') { summary.stopped++; stopped.push(item); }
    else pending.push(item);
  }
  const items = [...pending, ...stopped, ...history];
  return { revision: state.revision, total: items.length, totals, byLane, ownership,
    order: state.policy.executionOrder, advisoryOnly: true,
    items: items.slice(offset, offset + limit), nextOffset: offset + limit < items.length ? offset + limit : null };
}

export function resolveQuestions(w, ids) {
  const context = current(w);
  const items = selected(context, ids).map(outline);
  const eligible = new Set(items.filter(i => i.unknown).map(i => i.id));
  const groups = context.questions.flatMap(({ jobIds, examples, occurrences, ...question }) => {
    const affected = jobIds.filter((id) => eligible.has(id));
    return affected.length ? [{ ...question, jobIds: affected }] : [];
  });
  return { revision: context.state.revision, items, groups, repeatedAvoided:
    items.reduce((sum, r) => sum + (r.unknown || 0), 0) - groups.length };
}

function target(job) {
  const { id, version, url, company, tenant, requisition } = job;
  return { id, version, url, company, tenant, requisition };
}

// Only the trusted host can supply a schema. Never replace a different
// existing snapshot or a held version silently.
function withFields(job, fields) {
  const { id, version, warnings, seenAt, provider, synthetic, ...source } = job;
  const next = normalize({ ...source, fields }, { seenAt, provider, synthetic });
  assert(next.id === id && !next.warnings.length && next.fields.length &&
    !next.fields.some((f) => /password|one.time code|verification code|passcode|security code/i.test(f.label)),
    'Untrusted or empty form schema.');
  return next;
}

export function formScanner(w, { boards, questionSets, portal, paused = new Set() }) {
  let availableAt = 0;
  return async ({ ids, source = 'stored' }, { signal } = {}) => {
    const context = current(w);
    const rows = selected(context, ids);
    if (source === 'stored') return { source, requests: 0, items: rows.map(outline) };
    assert(!context.state.demo && !rows.some((r) => r.job.synthetic), 'Real listings only.');
    const isPublic = source === 'public';
    if (isPublic) {
      assert(!paused.has('greenhouse'), 'Public provider paused after HTTP 429. Not retried.');
      assert(questionSets && ids.length <= questionSets, 'Check the configured public question budget.');
      assert(Date.now() >= availableAt, 'Wait before another public form wave.');
      availableAt = Date.now() + 60000;
    } else assert(portal?.scan, 'No trusted form reader attached.');
    let requests = 0;
    const items = [];
    let limited = false;
    // Fence the saved packet and any outstanding host approval after drift.
    // A changed page is not permission to replace the previously reviewed one.
    const holdChanged = (job, result, reason) => {
      if (signal?.aborted || w.db.revision() !== context.state.revision) {
        result.status = 'refresh';
        return;
      }
      w.db.write('form.hold', () => {
        const prior = w.db.get('tracks', job.id);
        assert(!prior || prior.state === 'active', 'Reconcile existing tracking first.');
        w.db.set('tracks', job.id, { state: 'skip', source: 'form-review', version: job.version, reason });
      }, context.state.revision);
      context.state.revision = w.db.revision();
      result.status = reason;
    };
    for (const row of rows) {
      const { job } = row;
      const result = { id: job.id, source, status: 'not-read' };
      items.push(result);
      const hold = barrier(row);
      if (hold) { result.status = hold; continue; }
      if (limited || signal?.aborted || (isPublic && paused.has('greenhouse'))) continue;
      try {
        if (!isPublic && (context.state.policy.level < 2 || row.item.status === 'deferred')) {
          result.status = 'check-policy';
          continue;
        }
        if (isPublic && !questionBoard(job, boards)) continue;
        if (!isPublic && !permitted(portal, context.state, job, 'scan')) continue;
        requests++;
        let fields;
        if (isPublic) {
          const publicJob = await readPublicForm(job, boards);
          if (job.description && publicJob.description !== job.description) {
            holdChanged(job, result, 'changed');
            continue;
          }
          fields = publicJob.fields;
        }
        else {
          const observed = await portal.scan(target(job), signal);
          assert(observed?.posting === job.id, 'Posting mismatch.');
          fields = observed.fields;
        }
        let next;
        try { next = withFields(job, fields); }
        catch {
          if (job.fields.length) holdChanged(job, result, 'changed');
          else result.status = 'unverified';
          continue;
        }
        result.controls = next.fields.length;
        if (signal?.aborted) continue;
        if (w.db.revision() !== context.state.revision) {
          result.status = 'refresh'; continue;
        }
        if (job.fields.length) {
          if (restrictedApplication(next)) holdChanged(job, result, 'restricted-form');
          else if (fieldGate(next, context.state.policy)) holdChanged(job, result, 'policy-field');
          else if (hash(job.fields) === hash(next.fields)) result.status = 'matched';
          else holdChanged(job, result, 'changed');
        } else if (context.state.tracks[job.id]) result.status = 'reconcile';
        else {
          w.ingest([next], { replace: true, revision: context.state.revision });
          context.state.revision = w.db.revision();
          result.status = restrictedApplication(next) ? 'restricted-form' :
            fieldGate(next, context.state.policy) ? 'policy-field' : 'captured';
        }
      } catch (error) {
        if (isPublic && /HTTP 429/.test(error.message)) {
          limited = true;
          paused.add('greenhouse');
        }
        if (
          isPublic &&
          /HTTP (?:404|410)\b|no longer publicly available|identity mismatch|location mismatch|Different requisition/.test(
            error.message
          )
        ) {
          holdChanged(job, result, 'changed');
          continue;
        }
        result.status = limited ? 'rate-limited' : 'unverified';
      }
    }
    return { source, requests, items };
  };
}

// The embedding host is trusted code, never an MCP argument. It binds a
// privately reviewed grant to one action, one candidate and one exact packet.
export function executionStamp(state, job, action) {
  const packet = state.packets[job.id];
  return hash([state.workspaceId, action, target(job), state.profile, state.policy,
    state.decisions, state.snapshots, packet?.hashes, state.tracks[job.id], state.at.slice(0, 10)]);
}

function permitted(portal, state, job, action) {
  const grant = portal?.grant?.(job.id, action);
  return !!grant && grant.stamp === executionStamp(state, job, action) &&
    Date.parse(grant.expires) > Date.now() && Date.parse(grant.expires) <= Date.now() + 3600000;
}

function approvedPage(w, state, row) {
  const { job, item } = row;
  const packet = state.packets[job.id];
  assert(item.packet.state === 'current' && packet?.verdict === 'ready-for-review' &&
    !packet.damaged && job.letter !== 'required' && job.fields.length &&
    job.fields.length === item.fields.length && job.fields.length <= 30 &&
    item.fields.every((f) => ['filled', 'skipped', 'attachment'].includes(f.state)) &&
    item.fields.filter((f) => f.state === 'attachment').length === 1,
    'An intact, complete reviewed single-resume form is required.');
  const pdf = readPacketFile(w.db.home, packet, 'pdf').bytes;
  return { posting: job.id, controls: item.fields.map((f, i) => {
    const { label, type, required, protection, when } = job.fields[i];
    assert(typeof required === 'boolean' && !protection && !when && f.index === i &&
      !(required && f.state === 'skipped') && !/\b(pay|salary|compensation|signature|sign here)\b/i.test(label),
      'Unsupported control; review the complete page personally.');
    return { key: String(i), label, type, required,
      field: type === 'file' ? 'document' : type === 'checkbox' ? 'opt-in' : 'answer',
      values: f.state === 'attachment' ? [pdf] : f.state === 'filled' ? [f.value] : [] };
  }) };
}

// Trusted browser preview only: never expose the returned row, file or values over MCP.
export function browserReview(w, id, action) {
  const context = current(w);
  const [row] = selected(context, [id]);
  const { job, item } = row;
  const { state } = context;
  assert(!w.db.readOnly && !state.demo && !job.synthetic && !job.warnings.length && !barrier(row),
    'Use an active, unprotected personal listing.');
  const write = !['inspect', 'scan'].includes(action);
  if (write) {
    assert(job.login === 'none' && job.status === 'open' && item.band !== 'review' &&
      item.status !== 'deferred' && state.policy.level >= 2 &&
      (action !== 'submit_application' || (allowsAction(state.policy,'submit') && independentDispatchAllowed(w.db))),
      'Only eligible open direct forms with the required permissions are supported.');
  }
  return { job, revision: state.revision, stamp: executionStamp(state, job, action),
    page: write ? approvedPage(w, state, row) : null };
}

function observe(w, state, job, document, kind) {
  const seq = (w.db.get('host', job.id)?.events.length || 0) + 1;
  const event = { id: job.id, version: job.version, document, kind, observedAt: now(), seq };
  w.observe({ workspace: state.workspaceId, events: [event] }, true, state.revision);
}

// A directory never proves that the candidate is signed into an employer.
// Recheck the contact and the paired view for each new use, including retries.
async function mailbox(w, portal, state, job, signal) {
  const packet = state.packets[job.id];
  const allowed = () => !signal?.aborted && w.db.revision() === state.revision &&
    permitted(portal, state, job, 'browser_profiles');
  if (!allowed()) return { summary: { status: 'not-authorized' } };
  if (packet?.damaged) return { summary: { status: 'check-contact' } };
  const contact = packet ? (await checkResumeContact(
    readPacketFile(w.db.home, packet, 'pdf').bytes, state.profile.email)).status : 'profile-only';
  if (packet && contact !== 'matched') return { summary: { status: 'check-contact' } };
  if (!allowed()) return { summary: { status: 'refresh' } };
  const { summary, page } = await portal.directory.route(state.profile.email, signal);
  if (!allowed()) return { summary: { status: 'refresh' } };
  return { summary: { ...summary, contact }, page };
}

function accountMatches(result, t) {
  return result?.posting === t.id && result.version === t.version && result.identityMatched === true &&
    result.origin === new URL(t.url).origin && result.tenant === t.tenant && result.company === t.company;
}

async function register(w, portal, state, job, t, signal) {
  const id = t.id;
  const held = { id, status: 'check-account' };
  const origin = new URL(t.url).origin;
  if (!allowsAction(state.policy,'account') || job.login !== 'new' || !t.tenant || !origin.startsWith('https://') ||
      !permitted(portal, state, job, 'account_status')) return { id, status: 'not-authorized' };
  // Never assume an absent account from a sign-in prompt. Reserve once per
  // employer tenant, not once per vacancy. A crash is not permission to retry.
  const key = hash([state.workspaceId, origin, t.tenant.toLowerCase()]);
  if (w.db.get('registrations', key)) return held;
  const result = await portal.account_status(t, signal);
  if (!accountMatches(result, t) || result.status !== 'absent') return held;
  const recheck = await mailbox(w, portal, state, job, signal);
  if (!t.mailbox || recheck.page !== t.mailbox || signal?.aborted ||
      !permitted(portal, state, job, 'account_status') ||
      !permitted(portal, state, job, 'create_account')) return held;
  w.db.write('account.reserve', () => {
    assert(!w.db.get('registrations', key), 'Check the existing registration.');
    w.db.set('registrations', key, { id, at: now() });
  }, state.revision);
  try {
    const current = async () => {
      const route = await mailbox(w, portal, { ...state, revision: state.revision + 1 }, job, signal);
      return route.page === t.mailbox && permitted(portal, state, job, 'create_account') &&
        permitted(portal, state, job, 'account_status');
    };
    if (!await current()) return held;
    Object.defineProperty(t, 'matchesContact', { value: email => email === state.profile.email });
    const proof = await portal.create_account(t, signal, current);
    if (!signal?.aborted && accountMatches(proof, t) && proof.status === 'awaiting-verification')
      return { id, status: 'awaiting-verification' };
  } catch { /* An ambiguous registration stays reserved across restarts. */ }
  return held;
}

// The host may embed more than one bridge. Never let two of them manipulate
// the same in-process browser context at once. Final dispatch also has a
// durable, cross-process revision lock; filling intentionally has no retry.
const activeContexts = new Set();
export function executionBridge(w, portal) {
  let busy = false;
  return async function run(action, id, signal) {
    assert(!busy, 'Wait for the active portal action.');
    busy = true;
    try {
      const context = current(w);
      if (action !== 'fill_forms') return await single(action, id, signal, context);
      // Independent native contexts only. Do not parallelize authentication,
      // account creation, verification, shared-focus work or final actions.
      assert(Array.isArray(id) && id.length >= 2 && id.length <= 4 && portal?.isolationKey,
        'Choose two to four isolated public pages.');
      const rows = selected(context, id);
      const keys = rows.map(row => {
        const { job } = row;
        try {
          if (barrier(row) || job.login !== 'none' || !permitted(portal, context.state, job, 'fill_form'))
            return null;
          return portal.isolationKey(target(job));
        } catch {
          return null;
        }
      });
      const items = await Promise.all(rows.map(({ job }, i) => {
        if (job.login !== 'none') return { id: job.id, status: 'check-account' };
        if (!keys[i]) return { id: job.id, status: barrier(rows[i]) || 'not-authorized' };
        if (keys.filter(k => k === keys[i]).length > 1) return { id: job.id, status: 'shared-context' };
        return single('fill_form', job.id, signal, context, keys[i]);
      }));
      return { items, filled: items.filter(i => i.status === 'filled').length };
    } finally { busy = false; }
  };

  async function single(action, id, signal, context, isolated) {
    let reserved;
    try {
      const [row] = selected(context, [id]);
      const { state } = context;
      const { job, item } = row;
      const stop = barrier(row);
      const verify = action === 'verify_submission';
      const follow = action === 'verify_email' && stop === 'reconcile' && verificationHost(portal);
      if (stop && !(verify && stop === 'reconcile') && !follow) return { id, status: stop };
      const profiles = action === 'browser_profiles' && portal?.directory;
      if (!follow && !profiles && !portal?.[action]) return { id, status: 'host-required', available: false };
      if (state.demo || job.synthetic || job.warnings.length || signal?.aborted ||
          !permitted(portal, state, job, action)) return { id, status: 'not-authorized' };
      const t = target(job);
      if (action === 'create_account' && (!allowsAction(state.policy,'account') || job.login !== 'new' ||
          job.status !== 'open' || item.band === 'review' || item.status === 'deferred' ||
          !permitted(portal, state, job, 'account_status'))) return { id, status: 'not-authorized' };
      if (profiles || (portal.directory && ['create_account', 'verify_email'].includes(action))) {
        if (state.policy.level < 2) return { id, status: 'check-policy' };
        const route = await mailbox(w, portal, state, job, signal);
        if (profiles || !route.page) return { id, ...route.summary };
        if (!permitted(portal, state, job, action)) return { id, status: 'refresh' };
        Object.defineProperty(t, 'mailbox', { value: route.page });
      }
      if (follow) {
        const events = w.db.get('host', id)?.events;
        const last = events?.at(-1);
        return await verifyApplication({
          portal, state, target: t, last, attempt: events?.at(-2), signal,
          current: (locked=false) => !signal?.aborted && w.db.revision() === state.revision + Number(locked) &&
            permitted(portal, state, job, action),
          lock: () => observe(w, state, job, last.document, 'verification-dispatched'),
        });
      }
      if (verify) {
        const last = w.db.get('host', id)?.events.at(-1);
        if (!last || !['attempt', 'verification-required', 'verification-code-required', 'verification-dispatched'].includes(last.kind) || last.version !== job.version)
          return { id, status: 'no-matching-attempt' };
        const receipt = await portal.verify_submission(t, signal);
        if (!matchedProof(receipt, t, last.document) || signal?.aborted ||
            !permitted(portal, state, job, action)) return { id, status: 'reconcile' };
        if (receipt.verificationRequired === true) {
          if (last.kind === 'attempt' && receipt.received === false && ['link', 'application-code'].includes(receipt.method)) {
            observe(w, state, job, last.document,
              receipt.method === 'link' ? 'verification-required' : 'verification-code-required');
            return { id, status: 'awaiting-verification' };
          }
          return { id, status: 'reconcile' };
        }
        if (receipt.received !== true) return { id, status: 'reconcile' };
        observe(w, state, job, last.document, 'portal-receipt');
        return { id, status: 'received', source: 'host' };
      }
      if (job.status !== 'open' || item.band === 'review' || item.status === 'deferred' ||
          state.policy.level < 2) return { id, status: 'check-policy' };
      if (action === 'create_account') return await register(w, portal, state, job, t, signal);
      if (['account_status', 'authenticate', 'verify_email'].includes(action)) {
        if (job.login === 'none') return { id, status: 'not-required' };
        if (['captcha', 'mfa', 'unknown'].includes(job.login)) return { id, status: 'manual' };
        const result = await portal[action](t, signal);
        if (signal?.aborted || w.db.revision() !== state.revision ||
            !permitted(portal, state, job, action)) return { id, status: 'refresh' };
        if (action === 'account_status' && result?.status === 'absent' && accountMatches(result, t)) return { id, status: 'absent' };
        const status = result?.posting === id && result.identityMatched === true &&
          ['authenticated', 'signed-out', 'awaiting-verification', 'verified', 'manual'].includes(result.status)
          ? result.status : 'manual';
        if (action === 'verify_email' && !['manual', 'awaiting-verification', 'verified'].includes(status))
          return { id, status: 'manual' };
        if (action === 'verify_email' && status === 'verified' &&
            !(result.purposeMatched === true && result.freshSingleMatch === true &&
              result.senderMatched === true && result.recipientMatched === true))
          return { id, status: 'manual' };
        return { id, status };
      }
      const scope = portal.isolationKey ? portal.isolationKey(t) : portal;
      if (!scope || typeof scope.then === 'function' || (isolated && scope !== isolated))
        return { id, status: 'refresh' };
      if (activeContexts.has(scope)) return { id, status: 'shared-context' };
      reserved = scope;
      activeContexts.add(scope);
      if (job.login !== 'none' && (await portal.sessionMatches?.(t, signal)) !== true)
        return { id, status: 'check-account' };
      const submit = action === 'submit_application';
      assert(!submit || (allowsAction(state.policy,'submit') && independentDispatchAllowed(w.db)), 'Submission disabled.');
      const page = approvedPage(w, state, row);
      const compare = bindFormPage(page);
      // The host must check the target and current form identity before writing.
      const schema = await portal.scan(t, signal);
      if (schema.posting !== id || hash(withFields(job, schema.fields).fields) !== hash(job.fields))
        return { id, status: 'rescan' };
      const unchanged = (locked = false) =>
        !signal?.aborted &&
        w.db.revision() === state.revision + Number(locked) &&
        (!portal.isolationKey || portal.isolationKey(t) === scope) &&
        permitted(portal, state, job, action);
      const mayWrite = async (locked = false) =>
        unchanged(locked) &&
        (job.login === 'none' || (await portal.sessionMatches?.(t, signal)) === true) &&
        unchanged(locked);
      if (!unchanged()) return { id, status: 'refresh' };
      if (action === 'fill_form') {
        await portal.fill_form(t, page, signal, () => mayWrite());
        if (!unchanged()) return { id, status: 'refresh' };
      }
      const settled = await portal.validate_application(t, signal);
      const wave = planFormWave({ transport: 'shared-focus',
        items: [{ id, tab: 1, access: 'public', phase: 'review', ...compare(settled) }] });
      if (wave.next[0]?.action !== 'review-only') return { id, status: 'mismatch' };
      if (!unchanged()) return { id, status: 'refresh' };
      // Verify the candidate and the disk-backed packet again after awaiting
      // browser work. An external file edit need not change a DB revision.
      if (job.login !== 'none' && (await portal.sessionMatches?.(t, signal)) !== true)
        return { id, status: 'check-account' };
      if (!unchanged()) return { id, status: 'refresh' };
      readPacketFile(w.db.home, state.packets[id], 'pdf');
      if (!submit) return { id, status: action === 'fill_form' ? 'filled' : 'validated' };
      const document = state.packets[id].hashes['Resume.pdf'];
      // One durable, revision-checked attempt before any irreversible dispatch.
      // A transport exception, timeout, crash or absence of proof is NOT a retry.
      observe(w, state, job, document, 'attempt');
      await portal.submit_application(t, signal, () => mayWrite(true));
      return { id, status: 'reconcile' };
    } catch {
      // No raw host errors, tokens, form data or provider URLs across MCP.
      return { id, status: ['pending', 'verification'].includes(w.db.get('host', id)?.phase) ? 'reconcile' : 'unverified' };
    } finally {
      if (reserved) activeContexts.delete(reserved);
    }
  }
}
