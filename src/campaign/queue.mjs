import { assert, hash } from '../common/safety.mjs';
import { executionOrder } from './routing.mjs';
import { campaign, skipBands } from './engine.mjs';
import { dependencies } from '../resume/packet.mjs';
import { claim, stopWork, obstruction, workLimits } from './reservations.mjs';

export const selected = (row) =>
  !skipBands.includes(row.band) &&
  ['prepared', 'rehearsed', 'assisted', 'supervised', 'handoff', 'paused'].includes(row.status);
const actions = {
  evidence: 'Review the available claims and disclosure choices.',
  layout: 'Check essential length, font coverage and approved wording.',
  storage: 'Check the private output directory and free space.',
  verification: 'Inspect the local document checks before trying again.',
  interrupted: 'Several workers stopped. Check the machine before retrying.',
};
function signature(state, row, job) {
  return hash([dependencies(state, row, job), row.packet.version || 0, row.packet.changes || []]);
}
// The journal, packets and scoped exceptions are durable. The ranked view
// is derived from current facts on each call. There is no positional cursor
// that can silently skip a listing after a new import or a corrected answer.
function plan(state, batch = campaign(state)) {
  const jobs = new Map(state.jobs.map((j) => [j.id, j]));
  const counts = { eligible: 0, current: 0, ready: 0, active: 0, blocked: 0, outside: 0 };
  const work = [];
  for (const row of executionOrder(batch.results, state.policy)) {
    if (!selected(row)) {
      counts.outside++;
      continue;
    }
    counts.eligible++;
    if (row.packet.state === 'current') {
      counts.current++;
      continue;
    }
    const job = jobs.get(row.id),
      entry = state.work[row.id];
    const digest = entry ? signature(state, row, job) : null;
    const reason = entry ? obstruction(entry, state.inputRevision, digest) : null;
    const status = reason === 'active' ? 'active' : reason ? 'blocked' : 'ready';
    counts[status]++;
    work.push({
      row,
      job,
      digest,
      info: {
        id: row.id,
        lane: row.lane,
        status,
        previous: row.packet.state,
        ...(status === 'active' ? { until: new Date(entry.until).toISOString() } : {}),
        ...(status === 'blocked' ? { reason, next: actions[reason] } : {}),
      },
    });
  }
  return { counts, work, decisions: batch.stats.uniqueQuestions };
}
// One source of lease and failure decisions for the queue and the workflow.
export function draftStates(state, batch) {
  return new Map(plan(state, batch).work.map(({info}) => [info.id, info.status]));
}
// A queue page can be pinned across independent clients. The stamp is
// an optimistic concurrency check, not a permission. Every item must still
// pass the normal policy, eligibility, file and lease checks at execution.
const generation = (state) =>
  hash(['queue-v2', state.workspaceId, state.inputRevision, state.at.slice(0, 10)]);

export function queueView(state, { limit = 20, offset = 0, status } = {}, batch) {
  assert(
    Number.isInteger(limit) && limit > 0 && limit <= 100 && Number.isSafeInteger(offset) && offset >= 0,
    'Choose 1 to 100 queue rows and a non-negative offset.'
  );
  assert(!status || ['active', 'ready', 'blocked'].includes(status), 'Choose ready, active or blocked.');
  const { counts, work, decisions } = plan(state, batch);
  const rows = work.filter((x) => !status || x.info.status === status);
  const items = rows.slice(offset, offset + limit).map((x) => x.info);
  return {
    mode: 'local-drafts',
    submitted: false,
    limits: workLimits,
    counts,
    decisions,
    matched: rows.length,
    offset,
    items,
    selection: {
      generation: generation(state),
      ids: items.filter((x) => x.status === 'ready').map((x) => x.id),
    },
    note: 'Current means the saved files match the inputs. It does not mean approved, delivered or free of review holds.',
  };
}
export async function prepareNext(
  w,
  limit,
  { autoRefresh = true, signal, selection, via = 'local', revision = null } = {}
) {
  let targets = null;
  if (selection !== undefined) {
    assert(
      selection &&
        typeof selection.generation === 'string' &&
        /^[a-f0-9]{64}$/.test(selection.generation) &&
        Object.keys(selection).length === 2 &&
        Array.isArray(selection.ids) &&
        selection.ids.length <= 300 &&
        selection.ids.every((id) => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)) &&
        new Set(selection.ids).size === selection.ids.length,
      'Choose one valid queue selection with distinct job IDs.'
    );
    targets = new Set(selection.ids);
    assert(
      limit === undefined || limit === targets.size,
      'Do not combine a selection and a different limit.'
    );
    limit = targets.size;
  } else {
    if (limit === undefined) limit = 5;
    assert(Number.isInteger(limit) && limit >= 1 && limit <= 300, 'Choose 1 to 300 draft attempts.');
  }
  assert(!w.db.readOnly, 'Workspace opened read-only.');
  if (autoRefresh && !signal?.aborted) w.continuous();
  const state = w.state(undefined, revision);
  if (targets)
    assert(
      generation(state) === selection.generation,
      'Queue inputs changed. Refresh the selection before continuing.'
    );
  const { counts, work } = plan(state);
  const packets = [],
    issues = [];
  let stop = 'end',
    attempts = 0;
  for (const { row, job, digest, info } of work) {
    if (signal?.aborted) {
      stop = 'cancelled';
      break;
    }
    if (info.status !== 'ready' || (targets && !targets.has(row.id))) continue;
    if (attempts === limit) {
      stop = 'limit';
      break;
    }
    const id = row.id;
    const { result, lease } = claim(w.db, state, id, digest || signature(state, row, job), via);
    if (result === 'skip') continue;
    if (result !== 'claimed') {
      stop = result;
      break;
    }
    attempts++;
    try {
      const { localFile, report, version, verdict } = await w.render(state, row, true, { lease, signal });
      packets.push({
        id,
        localFile,
        version,
        verdict,
        pages: report.pages,
        omitted: report.omissions.length,
        editorialFlags: report.editorialReview.length,
      });
    } catch (e) {
      const reason = stopWork(w.db, state, id, lease, e, signal?.aborted);
      if (['cancelled', 'refresh'].includes(reason)) {
        stop = reason;
        break;
      }
      issues.push({ id, reason, next: actions[reason] || 'Read the queue again. A worker lease changed.' });
    }
  }
  if (signal?.aborted) stop = 'cancelled';
  return {
    mode: 'local-drafts',
    submitted: false,
    externalWrites: 0,
    atStart: counts,
    ...(targets ? { selection: { requested: targets.size, notAttempted: targets.size - attempts } } : {}),
    stop,
    attempts,
    packets,
    issues,
    note: 'Read the queue again before continuing. Other clients can be active. No candidate approval or submission.',
  };
}
