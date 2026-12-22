import { assert, hash } from '../common/safety.mjs';
import { validateDecisions } from '../profile/memory.mjs';
import { dependencies } from '../resume/packet.mjs';
import { decisionFor } from './questions.mjs';
import { campaign } from './engine.mjs';

// Preview and confirmation must validate the same binding. Never accept a
// host-supplied scope: resolve it against the current questions and history.
export function planAnswers(state, inputs, revision = null) {
  if (revision !== null) assert(state.revision === revision, 'Refresh the questions before answering.');
  assert(
    Array.isArray(inputs) &&
      inputs.length &&
      inputs.length <= 500 &&
      inputs.every(
        (a) =>
          a &&
          typeof a.key === 'string' &&
          Object.hasOwn(a, 'value') &&
          Object.keys(a).every((k) => ['key', 'value', 'expires'].includes(k))
      ) &&
      new Set(inputs.map((a) => a.key)).size === inputs.length,
    'Provide one answer per question.'
  );
  const before = campaign(state);
  const today = state.at.slice(0, 10);
  const next = new Map(state.decisions.map((q) => [q.key, q]));
  const questions = new Map(before.questions.map((q) => [q.key, q]));
  const accepted = inputs.map(({ key, value, expires }) => {
    const pending = questions.get(key) || next.get(key);
    assert(pending, 'Unknown question. Refresh this campaign first.');
    const {
      jobIds,
      occurrences,
      examples,
      value: old,
      expires: prev,
      source,
      confirmed,
      ...scope
    } = pending;
    const decision = decisionFor(scope, value, { expires, today });
    next.set(key, decision);
    return decision;
  });
  const decisions = validateDecisions([...next.values()], today);
  return { accepted, before, revised: { ...state, decisions } };
}

function fieldDigest(state, row, job) {
  // Frozen records no longer have live form fields. Compare their effective
  // answer dependencies without reopening an attempted application.
  if (row.packet.state === 'retained') return dependencies(state, row, job).answers;
  return hash(row.fields.map((f) => [f.index, f.state, f.question?.key, f.value, f.source, f.reason]));
}

export function answerImpact(state, inputs, revision = null) {
  const { accepted, before, revised } = planAnswers(state, inputs, revision);
  const after = campaign(revised);
  const previous = new Map(before.results.map((r) => [r.id, r]));
  const jobs = new Map(state.jobs.map((j) => [j.id, j]));
  const affected = [];
  let stale = 0,
    retained = 0,
    restored = 0,
    other = 0;
  for (const item of after.results) {
    const old = previous.get(item.id),
      job = jobs.get(item.id);
    // A different internal rank does not create work for a set-aside
    // opportunity or evidence about an attempt with no comparable file.
    if (
      item.status === 'skip' ||
      (['already-applied', 'verify-attempt'].includes(item.status) && item.packet.state !== 'retained')
    )
      continue;
    const fields = fieldDigest(state, old, job) !== fieldDigest(revised, item, job);
    const eligibility = old.band !== item.band || old.status !== item.status || old.reason !== item.reason;
    const file =
      old.packet.state !== item.packet.state ||
      hash(old.packet.changes || []) !== hash(item.packet.changes || []);
    if (!fields && !eligibility && !file) continue;
    if (item.packet.state === 'retained' && item.packet.changes.length) retained++;
    else if (item.packet.state === 'stale' && old.packet.state === 'current') stale++;
    else if (item.packet.state === 'current' && old.packet.state === 'stale') restored++;
    else other++;
    affected.push({
      id: item.id,
      from: old.status,
      to: item.status,
      fields,
      eligibility,
      folder: item.packet.state,
      changes: item.packet.changes || [],
    });
  }
  return {
    mode: 'preview',
    revision: state.revision,
    day: state.at.slice(0, 10),
    decisions: accepted.length,
    affected: affected.length,
    stale,
    restored,
    retained,
    other,
    pending: { before: before.questions.length, after: after.questions.length },
    items: affected,
    note: 'No changes saved. Historical files are never rewritten. Only previously saved packets can be compared with reported attempts.',
  };
}
