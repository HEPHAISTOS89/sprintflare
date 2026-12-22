import { assert, hash, now } from '../common/safety.mjs';
import { verificationHost, matchedProof, verifyApplication } from './verification.mjs';
import { campaign } from './engine.mjs';
import { executionOrder, routePlanner, lanes } from './routing.mjs';
import { referenceRequirement } from './references.mjs';
import { requiresPerson } from './participation.mjs';
import { bindFormPage } from './readback.mjs';
import { planFormWave } from './form-wave.mjs';
import { readPacketFile } from '../resume/packet.mjs';
import { readPublicForm } from '../discovery/boards.mjs';
import { questionBoard } from '../discovery/questions.mjs';
import { normalize } from '../discovery/jobs.mjs';

function current(w) {
  const state = w.state();
  assert(state.profile, 'Review the local candidate profile first.');
  const run = campaign(state);
  const jobs = new Map(state.jobs.map((job) => [job.id, job]));
  const route = routePlanner(state.caps, state.at);
  const rows = run.results.map((item) => {
    const job = jobs.get(item.id);
    return { item, job, lane: route(job), track: state.tracks[item.id] };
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
function barrier({ job, item, track }) {
  if (track && track.state !== 'active')
    return track.state === 'already-applied' ? 'received' :
      track.state === 'verify-attempt' ? 'reconcile' : 'hold';
  if (job.warnings.length || item.band === 'quarantine') return 'quarantine';
  if (requiresPerson(job)) return 'personal';
  if (referenceRequirement(job)) return 'references';
  if (item.possibleDuplicate) return 'duplicate';
  if (job.status === 'closed' || item.band === 'excluded') return 'excluded';
  return null;
}

function outline(row) {
  const { job, item, lane, track } = row;
  const stop = barrier(row);
  const manual = item.fields.filter((f) => f.state === 'manual').map((f) => f.index);
  const unknown = item.fields.filter((f) => f.state === 'ask').length;
  const reused = item.fields.filter((f) => f.source?.startsWith('decision.') || f.source === 'candidate.noCurrentConnections').length;
  const next = stop || (lane === 'handoff' ? 'handoff' : item.band === 'review' || job.status !== 'open' ? 'screen' :
    !job.fields.length ? 'scan' : item.status === 'deferred' ? 'deferred' :
    !item.fields.length ? 'check-policy' : manual.length || unknown ? 'resolve' :
    lane !== 'direct' ? 'check-account' : item.packet.state !== 'current' ? 'prepare' :
    item.packet.verdict === 'ready-for-review' ? 'review' : 'check-packet');
  return {
    id: job.id, lane, next, ...(track?.reason ? { reason: track.reason } : {}),
    ...(track?.followUp ? { followUp: true } : {}),
    ...(stop ? {} : {
      controls: job.fields.length, required: job.fields.filter((f) => f.required === true).length,
      unresolvedRequirement: job.fields.filter((f) => f.required === null).length,
      evaluated: item.fields.length, unknown, manual, reused,
    }),
  };
}

export function resumeCampaign(w, { limit = 50, offset = 0 } = {}) {
  assert(Number.isInteger(limit) && limit > 0 && limit <= 100 && Number.isSafeInteger(offset) &&
    offset >= 0, 'Invalid resumption page.');
  const { rows, state } = current(w);
  const totals = {};
  const byLane = Object.fromEntries(lanes.map(l => [l, { total: 0, received: 0, reconcile: 0, stopped: 0 }]));
  // Barriers do not consume the first page of independent work. They remain
  // visible in totals on every page, even when there is nothing to dispatch.
  const pending = [], stopped = [], history = [];
  for (const row of rows) {
    const item = outline(row);
    const { lane, next } = item;
    const summary = byLane[lane];
    summary.total++;
    totals[next] = (totals[next] || 0) + 1;
    if (next === 'received') { summary.received++; history.push(item); }
    else if (next === 'reconcile') { summary.reconcile++; stopped.push(item); }
    else if (barrier(row) || next === 'handoff') { summary.stopped++; stopped.push(item); }
    else pending.push(item);
  }
  const items = [...pending, ...stopped, ...history];
  return { revision: state.revision, total: items.length, totals, byLane,
    order: state.policy.executionOrder, advisoryOnly: true,
    items: items.slice(offset, offset + limit), nextOffset: offset + limit < items.length ? offset + limit : null };
}

export function resolveQuestions(w, ids) {
  const context = current(w);
  const items = selected(context, ids).map(outline);
  const groups = context.questions.flatMap(({ jobIds, examples, occurrences, ...question }) => {
    const affected = jobIds.filter((id) => ids.includes(id));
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

export function formScanner(w, { boards, questionSets, portal }) {
  let availableAt = 0;
  return async ({ ids, source = 'stored' }, { signal } = {}) => {
    const context = current(w);
    const rows = selected(context, ids);
    if (source === 'stored') return { source, requests: 0, items: rows.map(outline) };
    assert(!context.state.demo && !rows.some((r) => r.job.synthetic), 'Real listings only.');
    const isPublic = source === 'public';
    if (isPublic) {
      assert(questionSets && ids.length <= questionSets, 'Check the configured public question budget.');
      assert(Date.now() >= availableAt, 'Wait before another public form wave.');
      availableAt = Date.now() + 60000;
    } else assert(portal?.scan, 'No trusted form reader attached.');
    let requests = 0;
    const items = [];
    let limited = false;
    for (const row of rows) {
      const { job } = row;
      const result = { id: job.id, source, status: 'not-read' };
      items.push(result);
      const hold = barrier(row);
      if (hold) { result.status = hold; continue; }
      if (limited || signal?.aborted) continue;
      try {
        if (isPublic && !questionBoard(job, boards)) continue;
        if (!isPublic && !permitted(portal, context.state, job, 'scan')) continue;
        requests++;
        let fields;
        if (isPublic) {
          const publicJob = await readPublicForm(job, boards);
          if (job.description && publicJob.description !== job.description) {
            result.status = 'changed';
            continue;
          }
          fields = publicJob.fields;
        }
        else {
          const observed = await portal.scan(target(job), signal);
          assert(observed?.posting === job.id, 'Posting mismatch.');
          fields = observed.fields;
        }
        const next = withFields(job, fields);
        result.controls = next.fields.length;
        if (signal?.aborted) continue;
        if (w.db.revision() !== context.state.revision) {
          result.status = 'refresh'; continue;
        }
        if (job.fields.length) {
          result.status = hash(job.fields) === hash(next.fields) ? 'matched' : 'changed';
        } else if (context.state.tracks[job.id]) result.status = 'reconcile';
        else {
          w.ingest([next], { replace: true, revision: context.state.revision });
          context.state.revision = w.db.revision();
          result.status = 'captured';
        }
      } catch (error) {
        if (isPublic && /HTTP 429/.test(error.message)) limited = true;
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
      (action !== 'submit_application' || state.policy.level === 4),
      'Only eligible open direct forms with the required policy level are supported.');
  }
  return { job, revision: state.revision, stamp: executionStamp(state, job, action),
    page: write ? approvedPage(w, state, row) : null };
}

function observe(w, state, job, document, kind) {
  const seq = (w.db.get('host', job.id)?.events.length || 0) + 1;
  const event = { id: job.id, version: job.version, document, kind, observedAt: now(), seq };
  w.observe({ workspace: state.workspaceId, events: [event] }, true, state.revision);
}

export function executionBridge(w, portal) {
  let busy = false;
  return async function run(action, id, signal) {
    assert(!busy, 'Wait for the active portal action.');
    busy = true;
    try {
      const context = current(w);
      const [row] = selected(context, [id]);
      const { state } = context;
      const { job, item } = row;
      const stop = barrier(row);
      const verify = action === 'verify_submission';
      const follow = action === 'verify_email' && stop === 'reconcile' && verificationHost(portal);
      if (stop && !(verify && stop === 'reconcile') && !follow) return { id, status: stop };
      if (!follow && !portal?.[action]) return { id, status: 'host-required', available: false };
      if (state.demo || job.synthetic || job.warnings.length || signal?.aborted ||
          !permitted(portal, state, job, action)) return { id, status: 'not-authorized' };
      const t = target(job);
      if (follow) {
        const events = w.db.get('host', id)?.events;
        const last = events?.at(-1);
        return await verifyApplication({
          portal, state, target: t, last, attempt: events?.at(-2), signal,
          current: () => !signal?.aborted && w.db.revision() === state.revision &&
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
      if (['account_status', 'authenticate', 'verify_email'].includes(action)) {
        if (job.login === 'none') return { id, status: 'not-required' };
        if (['captcha', 'mfa', 'unknown'].includes(job.login)) return { id, status: 'manual' };
        const result = await portal[action](t, signal);
        const status = result?.posting === id && result.identityMatched === true &&
          ['authenticated', 'signed-out', 'awaiting-verification', 'verified', 'manual'].includes(result.status)
          ? result.status : 'manual';
        if (signal?.aborted || w.db.revision() !== state.revision) return { id, status: 'refresh' };
        if (action === 'verify_email' && status === 'verified' &&
            !(result.purposeMatched === true && result.freshSingleMatch === true &&
              result.senderMatched === true && result.recipientMatched === true))
          return { id, status: 'manual' };
        return { id, status };
      }
      if (job.login !== 'none' && (await portal.sessionMatches?.(t, signal)) !== true)
        return { id, status: 'check-account' };
      const submit = action === 'submit_application';
      assert(!submit || state.policy.level === 4, 'Submission disabled.');
      const page = approvedPage(w, state, row);
      const compare = bindFormPage(page);
      // The host must check the target and current form identity before writing.
      const schema = await portal.scan(t, signal);
      if (schema.posting !== id || hash(withFields(job, schema.fields).fields) !== hash(job.fields))
        return { id, status: 'rescan' };
      const unchanged = () => !signal?.aborted && w.db.revision() === state.revision &&
        permitted(portal, state, job, action);
      if (!unchanged()) return { id, status: 'refresh' };
      if (action === 'fill_form') await portal.fill_form(t, page, signal);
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
      await portal.submit_application(t, signal);
      return { id, status: 'reconcile' };
    } catch {
      // No raw host errors, tokens, form data or provider URLs across MCP.
      return { id, status: ['pending', 'verification'].includes(w.db.get('host', id)?.phase) ? 'reconcile' : 'unverified' };
    } finally { busy = false; }
  };
}
