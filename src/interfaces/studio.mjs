import { reviewPosting, reviewable } from './posting.mjs';
import { listingLink } from '../discovery/jobs.mjs';
import { readWebsites, saveWebsites } from './websites.mjs';
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { root, assert, safeMessage, now, hash } from '../common/safety.mjs';
import { safeDetail, campaign } from '../campaign/engine.mjs';
import { campaignPlan } from '../campaign/execution.mjs';
import { screening } from '../campaign/screening.mjs';
import { hostSummary, stageHistory } from '../campaign/observations.mjs';
import { activity, readActivity } from '../campaign/activity.mjs';
import { queueView } from '../campaign/queue.mjs';
import { isOnboarding, onboardingReview, decideProfile, reviewDates } from '../profile/onboarding.mjs';
import { readPacketFile } from '../resume/packet.mjs';
import { environment } from '../simulation/environment.mjs';
import { answerDrafts } from '../resume/answers.mjs';
import { languageRecords } from '../profile/background.mjs';
import { structurePreview } from '../resume/editor.mjs';
import { warmFonts } from '../resume/layout.mjs';
import { variation, previewImage, permitRender } from '../resume/gallery.mjs';
import { compositions } from '../resume/composition.mjs';
import { eligibleFacts, visibleRecognition } from '../profile/schema.mjs';

const require = createRequire(import.meta.url);
const assets = new Map([
  ['/', [join(root, 'public/index.html'), 'text/html; charset=utf-8']],
  ...['dom', 'review', 'activity', 'posting'].map((name) => [
    '/' + name + '.js',
    [join(root, 'public', name + '.js'), 'text/javascript; charset=utf-8'],
  ]),
  ['/studio.js', [join(root, 'public/studio.js'), 'text/javascript; charset=utf-8']],
  ['/studio.css', [join(root, 'public/studio.css'), 'text/css; charset=utf-8']],
  ['/mark.svg', [join(root, 'public/mark.svg'), 'image/svg+xml']],
  ...[400, 500, 600, 700].map((n) => [
    '/plex-' + n + '.woff2',
    [
      require.resolve('@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-' + n + '-normal.woff2'),
      'font/woff2',
    ],
  ]),
  [
    '/serif.woff2',
    [
      require.resolve('@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff2'),
      'font/woff2',
    ],
  ],
]);
function bundle(w, state, batch) {
  const p = state.profile;
  const profileHash = hash(p);
  const rows = batch.results.map((r) => ({
    id: r.id,
    version: r.version,
    title: r.title,
    company: r.company,
    score: r.score,
    band: r.band,
    status: r.status,
    ...(r.host ? { host: r.host } : {}),
    location: r.location,
    duplicate: !!r.possibleDuplicate,
    provider: r.provider,
    reason: r.reason,
    packet: r.packet,
    synthetic: r.synthetic,
    area: r.evaluation.domain.name,
  }));
  const projects = w
    .projects()
    .map(({ id, testFiles, fileCount, signals, unavailable, incomplete, snapshot }) => ({
      id,
      testFiles,
      fileCount,
      signals: signals.slice(0, 6).map((s) => s.label),
      unavailable,
      incomplete,
      snapshot: snapshot.slice(0, 10),
    }));
  const drafts = new Map();
  for (const item of batch.results)
    if (item.fields.some((f) => f.question?.kind === 'exact')) {
      for (const option of answerDrafts(p, item.evaluation, item.fields, state))
        drafts.set(option.key, option);
    }
  const questions = batch.questions.map((q) => ({ ...q, draft: drafts.get(q.key) }));
  const events = w.db.values('events');
  const choices = Object.fromEntries(
    events
      .filter((e) => e.kind === 'selection')
      .map((e) => [e.id, { wanted: e.wanted, version: e.listing }])
  );
  for (const row of rows) if (choices[row.id]?.version === row.version) row.wanted = choices[row.id].wanted;
  return {
    compositions,
    day: state.at.slice(0, 10),
    activity: readActivity(w.db),
    progress: w.progress(batch),
    host: state.demo ? null : hostSummary(w.db.map('host')),
    screening: screening(batch, { limit: 5 }),
    workflow: campaignPlan(state, batch, { limit: 5 }),
    queue: queueView(state, { status: 'blocked', limit: 10 }, batch),
    capabilities: environment(state.caps),
    access: w.access(),
    demo: state.demo,
    policy: state.policy,
    revision: state.revision,
    stats: batch.stats,
    rows,
    questions,
    person: {
      name: p.name,
      headline: p.headline,
      skills: p.skills,
      entries: p.entries.map((e) => ({
        id: e.id,
        title: e.title,
        org: e.organization,
        kind: e.kind,
        dates: e.dates,
        ...(e.kind === 'award'
          ? {
              stage: e.recognition?.status || 'unconfirmed',
              available: visibleRecognition(e, p, state.snapshots),
            }
          : {}),
      })),
      languages: languageRecords(p, state.snapshots, state.at.slice(0, 10)).map((l) => ({
        label: l.label,
        legacy: !!l.legacy,
      })),
      preferences: p.preferences,
      themes: p.themes || [],
      byRole: p.byRole,
      eligible: eligibleFacts(p, state.snapshots).length,
    },
    confirmed: state.decisions,
    projects,
    documents: state.documents,
    proposals: w.proposals().map((p) => ({
      ...p,
      ...(p.request.fact?.action && {
        proof: state.projects
          .find(
            (q) => q.id === p.request.fact.project && q.snapshot === p.request.fact.snapshot && !q.unavailable
          )
          ?.actions?.filter((op) => op.key === p.request.fact.action)
          .map(({ path, line, authorTouched }) => ({ path, line, authorTouched }))[0],
      }),
      stale:
        p.basis !== profileHash ||
        (!!p.request.fact?.project && state.snapshots[p.request.fact.project] !== p.request.fact.snapshot) ||
        (p.request.kind === 'answer' && !batch.questions.some((q) => q.key === p.request.key)),
    })),
  };
}
function details(w, state, batch, id) {
  const item = batch.results.find((i) => i.id === id);
  assert(item, 'Unknown listing.');
  const job = state.jobs.find((j) => j.id === id);
  const masked = safeDetail(item);
  if (item.band === 'quarantine') return masked;
  const p = state.profile,
    facts = eligibleFacts(p, state.snapshots);
  const resolver = (ref) => {
    const fact = facts.find((f) => f.id === ref);
    if (!fact) return null;
    const group = p.entries.find((e) => e.id === fact.entryId);
    return { id: fact.id, text: fact.text, entry: group.title, source: fact.source };
  };
  const ids = [...new Set(item.evaluation.requirements.flatMap((r) => r.evidence))];
  const structure =
    state.policy.level > 0 && !item.possibleDuplicate ? structurePreview(p, item.evaluation, state) : null;
  return {
    ...masked,
    structure,
    versions: w.versions(id),
    difference: w.difference(id),
    reported: w.db
      .values('events')
      .filter((e) => e.id === id)
      .map((e) => ({ kind: e.kind, date: e.date, version: e.packet })),
    observed: job.seenAt,
    evidence: ids.map(resolver).filter(Boolean),
    description: job.description,
    jobType: job.employment,
    captured: job.fields.length,
    workplace: job.workplace,
    checks: item.evaluation.checks,
    publicUrl: listingLink(job),
    canReviewSource: !state.demo && reviewable(job, item),
  };
}
const json = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
};
async function body(req, max = 32_000) {
  assert(req.headers['content-type'] === 'application/json', 'JSON expected.');
  let n = 0;
  const blocks = [];
  for await (const chunk of req) {
    n += chunk.length;
    assert(n < max, 'Request too large.');
    blocks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(blocks).toString('utf8'));
  } catch {
    throw new Error('Invalid JSON.');
  }
}
export async function serveStudio(w, { handoff } = {}) {
  const history = handoff === undefined ? null : stageHistory(w.db, handoff);
  // Warm the offline checker and static fonts before offering the first
  // download. Do not touch a profile or render a document at startup.
  warmFonts();
  await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ]);
  const secret = randomBytes(32).toString('base64url'),
    token = Buffer.from('Bearer ' + secret);
  let origin, host, cache;
  const load = () => {
    const time = now();
    if (
      !cache ||
      cache.state.revision !== w.db.revision() ||
      time.slice(0, 10) !== cache.state.at.slice(0, 10) ||
      Date.now() - Date.parse(cache.state.at) > 60_000
    ) {
      const state = w.state(time);
      const batch = campaign(state);
      cache = { state, batch };
    }
    return cache;
  };
  async function preview(res, id, layout, revision, trial) {
    const { state, batch } = load();
    assert(revision === state.revision, 'Refresh before comparing layouts.');
    const item = batch.results.find((r) => r.id === id);
    const { pdf, details } = await variation(state, item, layout, { trial });
    const png = await previewImage(pdf);
    assert(w.db.revision() === state.revision, 'Refresh before comparing layouts.');
    res.writeHead(200, { 'Content-Type': 'image/png', 'X-Layout-Checks': JSON.stringify(details) });
    return res.end(png);
  }
  const server = createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
        return json(res, 403, { error: 'Local requests only.' });
      const path = req.url;
      if (req.method === 'GET' && assets.has(path)) {
        const [file, mime] = assets.get(path);
        const bytes = readFileSync(file);
        res.writeHead(200, { 'Content-Type': mime });
        return res.end(bytes);
      }
      const auth = Buffer.from(req.headers.authorization || '');
      if (token.length !== auth.length || !timingSafeEqual(token, auth))
        return json(res, 401, { error: 'Open the private link from the terminal.' });
      if (req.method === 'GET') {
        if (path === '/api/activity') return json(res, 200, activity(w.db));
        if (isOnboarding(w.db)) {
          if (path !== '/api/data') return json(res, 404, { error: 'Review the first profile first.' });
          return json(res, 200, { ...onboardingReview(w.db, true), day: now().slice(0, 10) });
        }
        if (path === '/api/websites') return json(res, 200, readWebsites(w.db));
        const { state, batch } = load();
        if (path === '/api/data') {
          const result = w.db.read(() => {
            assert(
              w.db.revision() === state.revision,
              'Workspace changed. Refresh to see the latest data.'
            );
            const result = bundle(w, state, batch);
            if (history && !state.jobs.length)
              result.handoff = history.preview() || { mismatch: true };
            return result;
          });
          return json(res, 200, result);
        }
        const job = path.match(/^\/api\/job\/([a-f0-9]{24})$/);
        if (job) return json(res, 200, { ...details(w, state, batch, job[1]), revision: state.revision });
        const saved = path.match(
          /^\/api\/files\/([a-f0-9]{24})\/(\d{1,8})\/(pdf|edit|answers|review|letter)$/
        );
        if (saved) {
          const item = batch.results.find((r) => r.id === saved[1]);
          assert(
            item?.packet.state === 'current' && item.packet.version === Number(saved[2]),
            'Refresh the packet before using it.'
          );
          const { name, bytes } = readPacketFile(w.db.home, state.packets[item.id], saved[3]);
          assert(w.db.revision() === state.revision, 'Refresh the packet before using it.');
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment; filename="' + name + '"',
          });
          return res.end(bytes);
        }
        const design = path.match(/^\/api\/design\/([a-f0-9]{24})\/([a-z]{1,20})\/(\d{1,12})$/);
        if (design) return await preview(res, design[1], design[2], Number(design[3]));
        const pdf = path.match(/^\/api\/resume\/([a-f0-9]{24})\/(\d{1,14})\/(\d{4}-\d{2}-\d{2})$/);
        if (pdf) {
          const current = () =>
            state.revision === Number(pdf[2]) &&
            w.db.revision() === state.revision &&
            state.at.slice(0, 10) === pdf[3] &&
            now().slice(0, 10) === pdf[3];
          if (!current()) return json(res, 409, { error: 'Refresh the candidate before downloading.' });
          const entry = batch.results.find((r) => r.id === pdf[1]);
          permitRender(state, entry);
          let bytes, report;
          if (entry.packet.state === 'current') {
            // Return exactly what the person reviewed, not an equivalent rerender.
            const record = state.packets[entry.id];
            bytes = readPacketFile(w.db.home, record, 'pdf').bytes;
            report = JSON.parse(readPacketFile(w.db.home, record, 'review').bytes);
            assert(hash(bytes) === report.sha256, 'The saved file is not the verified version.');
          } else {
            const output = await w.render(state, entry, false);
            bytes = output.pdf;
            report = output.report;
          }
          if (!current()) return json(res, 409, { error: 'Refresh the candidate before downloading.' });
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="Resume.pdf"',
            'X-Resume-Checks': JSON.stringify({
              pages: report.pages,
              omissions: report.omissions.length,
              notes: report.editorialReview.length,
            }),
          });
          return res.end(bytes);
        }
      }
      if (req.method === 'POST') {
        if (req.headers.origin !== origin) return json(res, 403, { error: 'Invalid origin.' });
        const sourceAction = path === '/api/preview-posting' || path === '/api/save-posting';
        const input = await body(req, sourceAction ? 120_000 : 32_000);
        if (input.revision !== w.db.revision())
          return json(res, 409, { error: 'Workspace changed. Refresh before confirming.' });
        if (isOnboarding(w.db)) {
          if (path === '/api/review-dates')
            return json(res, 200, reviewDates(w.db, input.id, input.action, input.approved, input.revision));
          if (path !== '/api/onboarding')
            return json(res, 400, { error: 'Review the first profile before continuing.' });
          return json(
            res,
            200,
            decideProfile(w.db, input.id, input.action, input.approved, input.revision)
          );
        }
        if (path === '/api/websites') {
          assert(!history?.preview(), 'Review the pending campaign history before changing this profile.');
          const result = saveWebsites(w.db, input);
          cache = null;
          return json(res, 200, result);
        }
        if (path === '/api/handoff') {
          assert(history, 'Start Studio with a private campaign history file first.');
          const summary = history.accept(input);
          cache = null;
          return json(res, 200, summary);
        }
        if (sourceAction) {
          const { state, batch } = load();
          const save = path === '/api/save-posting';
          const response = reviewPosting(w, state, batch, input, save);
          if (save) cache = null;
          return json(res, 200, response);
        }
        if (path === '/api/design')
          return await preview(res, input.id, input.layout, input.revision, input.trial);
        if (path === '/api/run') w.run();
        else if (path === '/api/preflight' && input.approved === true)
          w.preflight(input.id, true, input.revision);
        else if (path === '/api/packet' && input.approved === true)
          await w.resume(input.id, { revision: input.revision, via: 'studio' });
        else if (path === '/api/batch' && input.approved === true) {
          const controller = new AbortController();
          res.once('close', () => {
            if (!res.writableEnded) controller.abort();
          });
          const work = await w.prepareNext(input.limit, {
            signal: controller.signal,
            revision: input.revision,
            via: 'studio',
          });
          cache = null;
          return json(res, 200, {
            made: work.packets.length,
            skippedCurrent: work.atStart.current,
            stop: work.stop,
            errors: work.issues.map((r) => r.id),
          });
        } else if (path === '/api/event' && input.approved === true)
          w.record([input.event], true, input.revision);
        else if (path === '/api/practice' && w.db.get('demo') && input.approved === true)
          w.practiceMail(input.id, 'verification', true, input.revision);
        else if (path === '/api/retry' && input.approved === true)
          w.retryDraft(input.id, true, input.revision);
        else if (path === '/api/impact') return json(res, 200, w.impact(input.answers, input.revision));
        else if (path === '/api/answers' && input.approved === true && typeof input.day === 'string')
          w.answer(input.answers, true, input.revision, input.day);
        else if (path === '/api/revise-phrase') w.revisePhrase(input.id, input.text, input.revision);
        else if (path === '/api/review-set' && input.approved === true)
          w.reviewSet(input.ids, true, input.revision);
        else if (path === '/api/review' && input.approved === true)
          w.review(input.id, input.action, true, input.revision, input.day);
        else if (path === '/api/propose-background') {
          assert(
            ['recognition', 'language', 'theme'].includes(input.proposal?.kind),
            'Only language, recognition and presentation proposals are expected.'
          );
          w.propose(
            { ...input.proposal, source: 'local', note: 'Requested in the local studio' },
            input.revision
          );
        } else if (path === '/api/propose-style') {
          const {
            layout,
            entryStyle,
            spacing,
            style,
            list,
            order,
            voice,
            paper,
            color,
            inspiration,
            includeOptionalLinks,
          } = input.changes;
          w.propose(
            {
              kind: 'preferences',
              source: 'local',
              role: input.role || undefined,
              note: 'Requested in the local studio',
              changes: Object.fromEntries(
                Object.entries({
                  layout,
                  entryStyle,
                  spacing,
                  style,
                  list,
                  order,
                  voice,
                  paper,
                  color,
                  inspiration,
                  includeOptionalLinks,
                }).filter(([, value]) => value !== undefined)
              ),
            },
            input.revision
          );
        } else if (path === '/api/track' && input.approved === true)
          w.track(input.id, input.state, true, input.revision);
        else return json(res, 400, { error: 'Unsupported action or missing personal approval.' });
        cache = null;
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (!res.headersSent) json(res, 400, { error: safeMessage(err) });
      else res.destroy();
    }
  });
  server.requestTimeout = 15000;
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', ok);
  });
  host = '127.0.0.1:' + server.address().port;
  origin = 'http://' + host;
  return {
    url: origin + '/#' + secret,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
