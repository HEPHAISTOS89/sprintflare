import { originTag } from '../common/agents.mjs';
import { listingLink } from '../discovery/jobs.mjs';
import { join } from 'node:path';
import { lstatSync, mkdirSync, renameSync, rmSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { hash, assert, privateDir, readSmall, atomicSave, now } from '../common/safety.mjs';
import { guardPacket } from '../campaign/reservations.mjs';
import { resolveFields } from '../campaign/questions.mjs';
import { sectionsFor } from './structure.mjs';
import { selectContent } from './editor.mjs';
import { answerDrafts, firstPerson } from './answers.mjs';

export function requestedLetter(job) {
  const letterWord =
    '(?:cover\\s*letter|lettre\\s+de\\s+motivation|anschreiben|motivationsschreiben|carta\\s+de\\s+presentaci[oó]n|motivatiebrief|lettera\\s+di\\s+presentazione)';
  const control = job.fields.some((f) => f.required && new RegExp('\\b' + letterWord + '\\b', 'i').test(f.label));
  const clause = new RegExp(
    '(?:\\b(?:must|please|kindly|required to|veuillez|bitte)\\s+(?:also )?(?:submit|attach|include|send|provide|upload|joindre|envoyer|beif[uü]gen)\\b[^.;]{0,75}\\b' +
      letterWord +
      '\\b|\\b' +
      letterWord +
      '\\s+(?:is\\s+|est\\s+|ist\\s+)?(?:mandatory|required|obligatoire|erforderlich|verplicht)\\b)',
    'i'
  );
  if (control || job.letter === 'required') return true;
  return (
    !job.letter &&
    job.description
      .split(/[.;]\s/)
      .some((s) => clause.test(s) && !/\b(?:not|no|optional|unnecessary|if desired|facultati(?:f|ve)|optionnel(?:le)?|nicht erforderlich|freiwillig)\b/i.test(s))
  );
}
const escape = (s) => String(s).replace(/([\\_*[\]<>&#~|!])/g, '\\$1');
const anchor = (label, href) => (href ? '[' + escape(label) + '](<' + href + '>)' : escape(label));
const sentence = (s) => (/[.!?]$/.test(s) ? s : s + '.');
export function editableResume(c) {
  const lines = ['# ' + escape(c.name), ''];
  if (c.headline) lines.push(escape(c.headline), '');
  lines.push(c.contact.map(({ label, href }) => anchor(label, href)).join(' · '), '');
  if (c.summary) lines.push(escape(c.summary), '');
  for (const g of sectionsFor(c)) {
    lines.push('## ' + g.name, '');
    if (['skills', 'languages'].includes(g.kind)) {
      lines.push(c[g.kind].map(escape).join(', '), '');
      continue;
    }
    for (const e of g.entries) {
      lines.push('### ' + [anchor(e.title, e.link), escape(e.organization)].join(' — '), '');
      const context = [e.dates, e.location].filter(Boolean).map(escape);
      if (context.length) lines.push(context.join(' · '), '');
      for (const [i, f] of e.facts.entries())
        lines.push((c.style.list === 'numbered' ? i + 1 + '. ' : '- ') + escape(f.text));
      lines.push('');
    }
  }
  return lines.join('\n');
}
export function coverLetter(job, content) {
  if (!requestedLetter(job)) return null;
  const candidates = [];
  for (const group of content.groups)
    for (const e of group.entries) {
      if (!['employment', 'project', 'research'].includes(e.kind)) continue;
      for (const fact of e.facts) {
        if (!fact.matched.length) continue;
        const clause = firstPerson(fact.text);
        if (!clause) continue;
        candidates.push({
          entry: e.id,
          id: fact.id,
          rank: fact.score,
          line: sentence(
            (e.kind === 'employment' ? 'At ' + e.organization : 'For ' + e.title) + ', ' + clause
          ),
        });
      }
    }
  if (!candidates.length) return { missing: true };
  candidates.sort((a, b) => b.rank - a.rank);
  const first = candidates[0],
    second = candidates.find((c) => c.entry !== first.entry && c.line !== first.line);
  const examples = [first, second].filter(Boolean);
  const intro = 'I am applying for the ' + job.title + ' position at ' + job.company + '.';
  const body = [
    intro,
    ...examples.map((c) => c.line),
    'I would welcome the opportunity to discuss how I approached this work and what I learned from it.',
  ];
  return {
    sources: examples.map((e) => e.id),
    text: [
      'Dear hiring team,',
      '',
      ...body.flatMap((s) => [escape(s), '']),
      'Thank you for your consideration.',
      '',
      escape(content.name),
      '',
    ].join('\n'),
  };
}

// A resolved or newly required authentication handoff changes the review
// checklist even when the profile, PDF and answer text stay identical.
function handoff(item) {
  return !item.evaluation.review.length && ['handoff', 'paused', 'deferred'].includes(item.status)
    ? item.reason || item.status
    : null;
}
// Hash only dependencies of this application. Changing a question for a
// different job must not invalidate the other 299 folders in a batch.
export function dependencies(state, item, job) {
  const { profile, policy, snapshots, decisions, at } = state;
  const evaluation = item.evaluation;
  let content;
  try {
    const { omissions, notes, ...selected } = selectContent(profile, evaluation, { snapshots, at });
    const ids = new Set(selected.groups.flatMap((g) => g.entries.flatMap((e) => e.facts.map((f) => f.id))));
    const bindings = profile.entries.flatMap((e) =>
      e.facts.filter((f) => ids.has(f.id)).map((f) => [f.id, f.snapshot, f.source, f.project || f.document])
    );
    content = hash([selected, bindings]);
  } catch {
    content = 'not-disclosable';
  }
  // A reported attempt is frozen: its past answers never go back into the
  // live queue. Recompute them solely for a discrepancy warning.
  const fields =
    state.intent || policy.level >= 2
      ? resolveFields(job, profile, policy, { decisions, today: at.slice(0, 10), snapshots })
      : [];
  const form = hash([
    !!item.preview || item.band !== 'review',
    fields.map((f) => [f.index, f.state, f.source, f.value, f.question?.key, f.reason]),
  ]);
  const eligibility = hash([
    evaluation.scoring?.version,
    evaluation.band,
    evaluation.blocks,
    evaluation.review,
    evaluation.notes,
    evaluation.coverage,
    evaluation.graduationWindow ? profile.educationDate?.slice(0, 7) || profile.educationMonth : null,
    evaluation.checks?.map((c) => [c.kind, c.state]),
  ]);
  return {
    listing: job.version,
    content,
    answers: form,
    eligibility,
    mode: String(policy.level),
    handoff: handoff(item),
    format: '8',
  };
}
export function packetState(state, item, job, prior) {
  if (!prior) return { state: 'missing' };
  const current = dependencies(state, item, job);
  const changes = Object.keys(current).filter((k) => current[k] !== prior.dependencies[k]);
  if (prior.damaged) changes.push('local-files');
  const frozen = ['verify-attempt', 'already-applied'].includes(state.tracks?.[job.id]?.state);
  if (item.possibleDuplicate || item.status === 'skip') changes.push('set-aside');
  return {
    state: frozen ? 'retained' : changes.length ? 'stale' : 'current',
    version: prior.version,
    verdict: changes.length ? 'review' : prior.verdict,
    changes,
    created: prior.created,
    letter: prior.letter,
  };
}
function assemble(state, item, job, output, version, changes) {
  const { profile } = state;
  const letter = coverLetter(job, output.content);
  const answers = item.fields.map(({ index, label, state, source, value, reason, required, question }) => ({
    index,
    label,
    state,
    source,
    value,
    reason,
    required,
    question: question?.key,
  }));
  const drafts = answerDrafts(profile, item.evaluation, item.fields, state);
  const holds = [...item.evaluation.review];
  if (handoff(item)) holds.push(handoff(item));
  if (!job.fields.length) holds.push('No form snapshot; check the employer requirements.');
  else if (!state.intent && state.policy.level < 2) holds.push('Form review is not authorized.');
  if (answers.some((a) => a.required !== false && ['manual', 'ask'].includes(a.state)))
    holds.push('Unresolved required answers or personal decisions.');
  if (letter?.missing)
    holds.push('A cover letter is required but no directly relevant, approved example is available.');
  if (output.report.gaps.length) holds.push('Some required evidence is not on the rendered page.');
  if (output.report.editorialReview.length) holds.push('Check the flagged wording before accepting.');
  if (item.status === 'deferred') holds.push('Outside the current review budget.');
  const verdict = holds.length ? 'review' : 'ready-for-review';
  const files = {
    'Resume.pdf': output.pdf,
    'Resume.md': editableResume(output.content),
    'Answers.json':
      JSON.stringify({ mode: 'draft-only', answers, unapprovedDrafts: drafts }, null, 2) + '\n',
  };
  if (letter?.text) files['Cover-letter.md'] = letter.text;
  const details = {
    listing: item.id,
    version: item.version,
    packetVersion: version,
    employer: job.company,
    title: job.title,
    link: listingLink(job),
    provider: job.provider,
    observed: job.seenAt,
    synthetic: job.synthetic,
    band: item.band,
    policy: state.policy,
    changes,
    review: holds,
    verdict,
    requiredLetter: !!letter,
    letterEvidence: letter?.sources,
    reminder:
      'Review the source link, letter, answers and all statements. Nothing was sent or approved here. Edits to exported Markdown do not alter approved memory.',
    ...output.report,
  };
  files['review.json'] = JSON.stringify(details, null, 2) + '\n';
  return { files, verdict, holds, letter: !!letter?.text };
}
const label = (n) => 'v' + String(n).padStart(4, '0');
const allowedFiles = ['Resume.pdf', 'Resume.md', 'Answers.json', 'review.json', 'Cover-letter.md'];
function location(home, id, n) {
  assert(/^[a-f0-9]{24}$/.test(id) && Number.isSafeInteger(n) && n >= 1, 'Invalid document handle.');
  const parent = join(home, 'resumes'),
    root = join(parent, id);
  return {
    parent,
    root,
    dir: join(root, label(n)),
    localFile: 'resumes/' + id + '/' + label(n) + '/Resume.pdf',
  };
}
export function intact(home, record) {
  try {
    const { parent, root, dir } = location(home, record.id, record.version);
    if (![parent, root, dir].every((p) => lstatSync(p).isDirectory())) return false;
    const names = Object.keys(record.hashes);
    return (
      allowedFiles.slice(0, record.letter ? 5 : 4).every((name) => names.includes(name)) &&
      names.every((name) => {
        if (!allowedFiles.includes(name)) return false;
        const f = join(dir, name);
        return lstatSync(f).nlink === 1 && hash(readSmall(f)) === record.hashes[name];
      })
    );
  } catch {
    return false;
  }
}
export const packetFiles = {
  pdf: 'Resume.pdf',
  edit: 'Resume.md',
  answers: 'Answers.json',
  review: 'review.json',
  letter: 'Cover-letter.md',
};
export function readPacketFile(home, record, key) {
  assert(Object.hasOwn(packetFiles, key) && intact(home, record), 'Review an intact packet first.');
  const name = packetFiles[key];
  assert(record.hashes[name], 'No such document in this packet.');
  const { dir } = location(home, record.id, record.version);
  const bytes = readSmall(join(dir, name));
  assert(hash(bytes) === record.hashes[name], 'File changed while reading.');
  return { name, bytes };
}
export function reusePacket(home, record) {
  assert(intact(home, record), 'Local packet changed; refresh the campaign.');
  const { dir, localFile } = location(home, record.id, record.version);
  const meta = JSON.parse(readSmall(join(dir, 'review.json')));
  return {
    path: join(dir, 'Resume.pdf'),
    localFile,
    version: record.version,
    reused: true,
    report: meta,
    verdict: record.verdict,
    holds: meta.review,
  };
}
export function savePacket(db, state, item, job, output, lease, via = 'local') {
  const old = state.packets?.[item.id];
  let n = (old?.version || 0) + 1;
  const { parent, root } = location(db.home, item.id, n);
  privateDir(parent);
  privateDir(root);
  // A crash after rename but before the SQLite commit may leave an orphan.
  // Never overwrite it, or a user's hand-edited copy.
  while (existsSync(join(root, label(n)))) {
    n++;
    assert(n < (old?.version || 0) + 1000, 'Inspect unexpected versions in the packet folder.');
  }
  const { dir, localFile } = location(db.home, item.id, n);
  const temp = join(root, '.draft-' + randomUUID());
  const changes = old ? item.packet.changes : ['initial'];
  const { files, verdict, holds, letter } = assemble(state, item, job, output, n, changes);
  const hashes = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, hash(bytes)]));
  const meta = {
    id: item.id,
    version: n,
    created: now(),
    via: originTag(lease?.via ?? via),
    dependencies: dependencies(state, item, job),
    changes,
    hashes,
    verdict,
    letter,
  };
  mkdirSync(temp, { mode: 0o700 });
  try {
    for (const [name, bytes] of Object.entries(files)) atomicSave(join(temp, name), bytes);
    db.write('packet.prepare', () => {
      // Recheck inside BEGIN IMMEDIATE. A concurrent render of another
      // listing is harmless. A changed profile, target or owner is not.
      guardPacket(db, state, item.id, lease);
      assert(!existsSync(dir), 'Document folder already exists.');
      renameSync(temp, dir);
      assert(intact(db.home, meta), 'Packet read-back failed.');
      db.set('packets', item.id, meta);
      db.set('versions', item.id + ':' + n, meta);
      db.remove('work', item.id);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return {
    path: join(dir, 'Resume.pdf'),
    localFile,
    version: n,
    reused: false,
    report: output.report,
    verdict,
    holds,
    changes,
  };
}
