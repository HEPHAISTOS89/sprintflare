import { assert, hash, key, now } from '../common/safety.mjs';
import { boardURL, scanBoards, download } from './boards.mjs';
import { uniqueListings } from './jobs.mjs';

// Explicit board allowlist, not the registry. Interleave providers and
// rotate over the entire list even when a preferred board has many pages.
export function rotation(specs, preferred = [], cursor = 0, width = 25) {
  assert(Array.isArray(specs) && specs.length && specs.length <= 500, 'Approve 1–500 boards.');
  const groups = new Map(),
    seen = new Set();
  for (const spec of specs) {
    const url = boardURL(spec);
    assert(!seen.has(url), 'Duplicate board route.');
    seen.add(url);
    if (!groups.has(spec.provider)) groups.set(spec.provider, []);
    groups.get(spec.provider).push(spec);
  }
  const priority = (s) => Number(!preferred.some((c) => key(c) === key(s.company)));
  for (const group of groups.values()) group.sort((a, b) => priority(a) - priority(b));
  const ring = [];
  while (ring.length < specs.length)
    for (const group of groups.values()) if (group.length) ring.push(group.shift());
  return ring.concat(ring).slice(cursor, cursor + Math.min(width, ring.length));
}

export function sourceStats(rows, labels, requests, providerFees = null) {
  const evaluated = rows.filter((r) => labels.has(r.id)),
    hits = evaluated.filter((r) => labels.get(r.id) === true && r.open);
  const measured = rows.length > 0 && evaluated.length === rows.length;
  return {
    observed: rows.length,
    incremental: rows.filter((r) => r.new).length,
    overlap: rows.filter((r) => r.overlap).length,
    labelled: evaluated.length,
    unknown: rows.length - evaluated.length,
    firstRelevantMs: measured && hits.length ? Math.min(...hits.map((r) => r.ms)) : null,
    uniqueRelevantPerRequest: measured && requests ? hits.filter((r) => r.new).length / requests : null,
    requests,
    providerFees,
    costPerRelevant:
      measured && providerFees != null && hits.some((r) => r.new)
        ? providerFees / hits.filter((r) => r.new).length
        : null,
    dated: rows.filter((r) => r.ageDays != null).length,
    oldestDays: rows.some((r) => r.ageDays != null) ? Math.max(...rows.map((r) => r.ageDays ?? 0)) : null,
  };
}

export async function collectBoards(w, specs, opts = {}, read = download, paused = new Set()) {
  const db = w.db,
    revision = db.revision(),
    started = Date.now(),
    policy = db.get('policy') || {};
  assert(db.get('profile') && !db.get('demo'), 'Initialize a private workspace.');
  const scope = hash([
    'collection-v1',
    specs,
    policy.prefer?.companies,
    opts.query,
    opts.keywords,
    opts.limit,
    opts.pages,
    opts.details,
    opts.questionSets,
  ]);
  const prior = db.get('collection', scope) || { cursor: 0, pages: {}, tails: {} };
  const active = rotation(specs, policy.prefer?.companies, prior.cursor, Math.min(25, opts.limit || 100));
  const pages = { ...prior.pages },
    tails = { ...prior.tails },
    reports = [],
    results = [];
  const totals = {
    enrichment: { requests: 0, verified: 0, failed: 0 },
    schemas: { requests: 0, verified: 0, failed: 0 },
  };
  let requests = 0,
    details = opts.details || 0,
    questions = opts.questionSets || 0,
    incompleteDescriptions = 0,
    matched = 0;
  const bounded = async (...args) => {
    assert(requests < 60 && Date.now() - started < 90000, 'Collection budget exhausted.');
    requests++;
    return read(...args);
  };
  const reserved = active.filter((s) => s.provider === 'workday').length;
  let workday = reserved;
  for (const spec of active) {
    if (requests >= 60 || Date.now() - started >= 90000) break;
    const name = hash(spec),
      offset = pages[name] || 0;
    const isWorkday = spec.provider === 'workday';
    const allowance = isWorkday ? Math.ceil(details / workday--) : Math.max(0, details - workday);
    if (reports.length && read === download) await new Promise((resolve) => setTimeout(resolve, 300));
    const scan = await scanBoards(
      [spec],
      { ...opts, limit: 10000, offset, details: allowance, questionSets: questions },
      bounded,
      paused
    );
    const report = scan.boards[0];
    report.elapsedMs = Date.now() - started;
    report.offset = offset;
    if (!report.error) pages[name] = report.next ?? 0;
    for (const k of Object.keys(totals)) for (const f of Object.keys(totals[k])) totals[k][f] += scan[k][f];
    questions -= scan.schemas.requests;
    details -= scan.enrichment.requests + (isWorkday ? Math.max(0, report.requests - 2) : 0);
    incompleteDescriptions += scan.incompleteDescriptions;
    matched += scan.matched;
    const identity = hash(scan.jobs.map((j) => j.id));
    const skip = tails[name]?.identity === identity ? tails[name].skip : 0;
    results.push({ name, identity, skip, rows: scan.jobs.slice(skip), report });
    reports.push(report);
  }
  // Round-robin delivery avoids spending the entire output limit on board 1.
  const raw = [],
    observations = [],
    known = new Map(),
    labels = new Map();
  for (const e of db.values('events')) if (e.kind === 'selection' && e.eligible != null) labels.set(e.id, e);
  const providers = new Map();
  let truncated = false;
  for (let i = 0; raw.length < (opts.limit || 100); i++) {
    const before = raw.length;
    for (const b of results) {
      const j = b.rows[i];
      if (!j) continue;
      const old = db.get('jobs', j.id);
      if (!providers.has(j.provider)) providers.set(j.provider, []);
      const other = known.get(j.id);
      const ageDays = j.posted ? Math.floor((Date.parse(j.seenAt) - Date.parse(j.posted)) / 86400000) : null;
      const row = {
        id: j.id,
        version: j.version,
        provider: j.provider,
        ageDays: ageDays >= 0 ? ageDays : null,
        new: !old && !other,
        open: j.status === 'open' && !j.warnings.length && (!j.closes || j.closes >= j.seenAt.slice(0, 10)),
        overlap: !!other || !!(old && old.provider !== j.provider),
        ms: b.report.elapsedMs,
      };
      if (labels.get(j.id)?.listing !== j.version) labels.delete(j.id);
      observations.push(row);
      providers.get(j.provider).push(row);
      known.set(j.id, j.provider);
      raw.push(j);
      b.skip++;
      if (raw.length === (opts.limit || 100)) break;
    }
    if (before === raw.length) break;
  }
  for (const b of results) {
    if (b.report.error && !b.rows.length) continue;
    if (
      b.skip < b.report.found &&
      b.skip < (tails[b.name]?.identity === b.identity ? tails[b.name].skip : 0) + b.rows.length
    ) {
      tails[b.name] = { identity: b.identity, skip: b.skip };
      pages[b.name] = b.report.offset;
      truncated = b.report.partial = true;
    } else delete tails[b.name];
  }
  const { jobs, repeated } = uniqueListings(raw);
  const audited = new Map(
    [...labels].filter(([, e]) => e.prelabelled).map(([id, e]) => [id, e.wanted && e.eligible])
  );
  const cursor = (prior.cursor + reports.length) % specs.length;
  const bySource = [...new Set(reports.map((r) => r.provider))].map((provider) => {
    const p = reports.filter((r) => r.provider === provider);
    return {
      provider,
      reads: p.length,
      available: p.filter((r) => !r.error).length,
      partial: p.filter((r) => r.partial).length,
      ...sourceStats(
        providers.get(provider) || [],
        audited,
        p.reduce((n, r) => n + r.requests, 0) +
          (provider === 'greenhouse'
            ? totals.schemas.requests
            : provider === 'smartrecruiters'
              ? totals.enrichment.requests
              : 0)
      ),
    };
  });
  const stamp = now();
  const summary = {
    boards: reports,
    ...totals,
    matched,
    incompleteDescriptions,
    selected: jobs.length,
    unique: jobs.length,
    duplicates: repeated.length,
    paused: [...paused],
    truncated,
    configured: specs.length,
    nextBoard: cursor,
    partial:
      reports.length < specs.length ||
      reports.some((b) => b.partial) ||
      !!(totals.enrichment.failed || totals.schemas.failed),
    measuredAt: stamp,
    staleCached: db
      .values('jobs')
      .filter(
        (j) =>
          !known.has(j.id) &&
          Date.parse(stamp) - Date.parse(j.seenAt) > (policy.maxSnapshotDays || 7) * 86400000
      ).length,
    bySource,
    metrics: sourceStats(observations, audited, requests),
  };
  if (opts.auditOnly) return { jobs, ...summary };
  const imported = w.ingest(raw, {
    revision,
    checkpoint: () => {
      db.set('collection', scope, { cursor, pages, tails });
      db.set('discovery', 'main', summary);
      // Only the last wave's hashed identities, not job texts, are retained here.
      db.set('wave', 'main', observations);
    },
  });
  return { ...summary, imported };
}

// Re-evaluate the last scan using separately reviewed, pre-labelled decisions.
// Initial captures have no labels; never count absence as a negative judgement.
export function sourceReport(db) {
  const summary = db.get('discovery');
  if (!summary) return { measuredAt: null };
  const rows = db.get('wave') || [],
    decisions = new Map();
  for (const e of db.values('events')) if (e.kind === 'selection') decisions.set(e.id, e);
  const labels = new Map();
  for (const row of rows) {
    const vote = decisions.get(row.id);
    if (
      vote?.prelabelled &&
      vote.eligible != null &&
      vote.listing === row.version &&
      db.get('jobs', row.id)?.version === row.version &&
      !db.get('jobs', row.id)?.warnings.length
    )
      labels.set(row.id, vote.eligible && vote.wanted);
  }
  const bySource = summary.bySource.map((s) => ({
    ...s,
    ...sourceStats(
      rows.filter((r) => r.provider === s.provider),
      labels,
      s.requests
    ),
  }));
  return { ...summary, bySource, metrics: sourceStats(rows, labels, summary.metrics.requests) };
}
