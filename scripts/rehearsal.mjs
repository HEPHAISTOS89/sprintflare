// A complete disconnected exercise using only fictional data. No argument
// accepts a profile, file, server, target URL, secret or saved session.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { Workspace } from '../src/campaign/workspace.mjs';
import { createFormReviewer } from '../src/campaign/form-wave.mjs';
import { hash, loadJson } from '../src/common/safety.mjs';
import { PROVIDERS } from '../src/discovery/boards.mjs';
import { sample, exampleJob, occupations, demoPolicy } from '../src/simulation/fixtures.mjs';
import { expectedRoles } from './profiles.mjs';
import { exercise } from '../test/practice.mjs';
import { launchLocalBrowser, isolated } from '../test/browser.mjs';

export async function fullExercise(n = 12, workers = 1, { batchSize = 300 } = {}) {
  assert(Number.isInteger(n) && n >= 4 && n <= 1000, 'Choose a sample from 4 to 1000.');
  assert(Number.isInteger(batchSize) && batchSize >= 4 && batchSize <= 300,
    'Choose 4 to 300 roles per fictional batch.');
  assert(Number.isInteger(workers) && workers >= 1 && workers <= 4, 'Choose 1 to 4 isolated readers.');
  const start = performance.now();
  const clock = () => Math.round(performance.now() - start);
  const home = mkdtempSync(join(tmpdir(), 'Sprintflare disconnected lab '));
  let w = new Workspace(home),
    browser;
  const counts = { filled: 0, skipped: 0, attachments: 0, letters: 0, pages: 0, verifiedDocuments: 0 };
  const timings = {},
    milestones = [];
  const codes = [0, 1, 2, 4];
  const layouts = [...PROVIDERS, 'custom'];
  const persona = sample();
  persona.preferences.includeOptionalLinks = true;
  const bodies = ['axis', 'folio', 'timeline', 'margin'];
  for (const [k, i] of codes.entries())
    persona.byRole[expectedRoles[i]] = {
      layout: bodies[k],
      headline: occupations[i][0] + ' · Developer tools and data systems',
    };
  try {
    w.setup(persona, { ...demoPolicy(), humanMinutes: 2400, maxDrafts: Math.max(400, n), period: 'Summer 2027' }, true);
    w.capabilities({ browsers: ['sandbox'], connectors: ['os-keychain', 'mail'] }, true);
    const jobs = Array.from({ length: n }, (_, id) => {
      const index = codes[id % codes.length];
      return exampleJob(index, {
        id,
        provider: layouts[id % layouts.length],
        changes: {
          country: 'US',
          location: 'Austin, TX',
          title: occupations[index][0] + ' · Summer 2027',
          login: id === 0 ? 'new' : 'none',
          company: 'Fictional Lab ' + (id + 1),
          requisition: 'REQ-' + id,
          fields: exampleJob(0, { id }).fields,
          letter: id % 11 === 0 ? 'required' : 'none',
        },
      });
    });
    const ingest = w.ingest([...jobs, jobs[0]]);
    assert.equal(ingest.duplicates, 1);
    const first = w.run();
    assert.equal(first.questions.length, 2);
    assert.equal(first.stats.questionOccurrences, 2 * n);
    // Two human-style fixture answers for one country, horizon and season.
    w.answer(
      first.questions.map((q) => ({ key: q.key, value: q.kind === 'authorization' })),
      true
    );
    const pending = w.run();
    assert.equal(pending.stats.byStatus.rehearsed, n - 1);
    assert.equal(pending.results.find((j) => j.id === jobs[0].id).journey.step, 'verification');
    w.practiceMail(jobs[0].id, 'verification', true);
    const batch = w.run();
    assert.equal(batch.stats.byStatus.rehearsed, n);
    timings.answeredAndResumed = clock();
    const packets = [];
    // No changing inputs or outside writers in this disposable fixture.
    // Preserve the same per-call limits as the normal CLI.
    for (let offset = 0; offset < n; offset += batchSize) {
      const limit = Math.min(n - offset, batchSize);
      const part = await w.batchResumes(limit, { offset });
      assert.equal(part.length, limit);
      packets.push(...part);
    }
    assert.equal(packets.length, n);
    assert.ok(packets.every((p) => p.verdict === 'ready-for-review' && p.version === 1 && p.pages === 1));
    const byID = new Map(packets.map((p) => [p.id, p]));
    assert.equal(byID.size, n);
    timings.packetsReady = clock();
    w.close();
    w = new Workspace(home);
    const replay = w.run();
    assert.equal(replay.stats.packets.current, n);
    assert.ok(replay.results.every((r) => !r.journey.trace.length));
    const indexed = new Map(replay.results.map((r) => [r.id, r]));
    browser = await launchLocalBrowser();
    const testedLayouts = new Set();
    let opened = 0, peak = 0, checked = 0, waves = 0;
    const completed = new Set(), errorsByRole = new Map();
    const slots = new Map(jobs.map((job, i) => [job.id, i]));
    const inspect = async (i, job) => {
      const { path } = byID.get(job.id);
      const folder = dirname(path);
      const report = loadJson(join(folder, 'review.json'));
      const answers = loadJson(join(folder, 'Answers.json')).answers;
      const pdf = readFileSync(path),
        row = indexed.get(job.id);
      assert.equal(report.sha256, hash(pdf));
      assert.equal(report.listing, job.id);
      assert.equal(report.employer, job.company);
      assert.equal(report.title, job.title);
      assert.equal(report.style.layout, bodies[i % codes.length]);
      assert(
        report.noVisibleUrls && report.composition.nonOverlapping && report.composition.separateSections
      );
      assert.equal(report.verifiedLinks, 2);
      assert.ok(report.extracted && report.ordered);
      assert.equal(row.evaluation.domain.code, expectedRoles[codes[i % codes.length]]);
      const edit = readFileSync(join(folder, 'Resume.md'), 'utf8');
      assert.ok(
        edit.includes(occupations[codes[i % codes.length]][0] + ' · Developer tools and data systems')
      );
      assert.equal(report.requiredLetter, i % 11 === 0);
      if (report.requiredLetter) {
        const letter = readFileSync(join(folder, 'Cover-letter.md'), 'utf8');
        assert(letter.includes(job.company + '.'));
        counts.letters++;
      }
      const expected = [
        persona.name,
        persona.email,
        undefined,
        undefined,
        undefined,
        undefined,
        'Yes',
        'No',
      ];
      assert.deepEqual(
        answers.map((f) => f.value),
        expected
      );
      assert.deepEqual(
        row.fields.map((f) => f.value),
        expected
      );
      counts.verifiedDocuments++;
      // No shared picker or focus: an offline context, in-memory fixture
      // and simulation-only controls per job. Never reuse a session.
      const { context, page, refused, errors } = await isolated(browser);
      opened++;
      peak = Math.max(peak, opened);
      try {
        await context.setOffline(true);
        const done = await exercise(page, job, job.provider, row.fields, pdf);
        assert.equal(done.filled, 4);
        assert.equal(done.preserved, 3);
        assert.equal(done.attachments, 1);
        assert.equal(page.url(), 'about:blank');
        assert.deepEqual(refused, []);
        assert.deepEqual(errors, []);
        counts.pages += done.pages;
        counts.filled += done.filled;
        counts.skipped += done.preserved;
        counts.attachments += done.attachments;
        testedLayouts.add(job.provider);
      } finally {
        await context.close();
        opened--;
      }
      checked++;
      if ([1, 10, 50, 100, 300, n].includes(checked)) milestones.push({ forms: checked, cumulativeMs: clock() });
    };
    const review = createFormReviewer(async ({ id, action }) => {
      const i = slots.get(id);
      try {
        assert.equal(action, 'review-draft');
        assert(!completed.has(id));
        await inspect(i, jobs[i]);
        completed.add(id);
        return 'read-back';
      } catch (error) {
        errorsByRole.set(id, error);
        return 'mismatch';
      }
    });
    const startForms = clock();
    for (let i = 0; i < n; i += workers) {
      const items = jobs.slice(i, i + workers).map((job, slot) => {
        const binding = { portal: slot + 1, tenant: slot + 1, identity: 1 };
        return {
          id: job.id, tab: slot + 1, portal: binding.portal, tenant: binding.tenant, phase: 'draft',
          ...(job.login === 'new'
            ? { access: 'session', target: binding, presented: binding,
                account: { stage: 'authenticated', listing: 'match' } }
            : { access: 'public' }),
        };
      });
      const { plan, readings } = await review({ transport: 'independent-tabs', limit: workers, items });
      waves++;
      if (errorsByRole.size) throw errorsByRole.values().next().value;
      assert.equal(plan.authorized, false);
      assert.equal(readings.length, items.length);
      assert(readings.every((r) => r.result === 'read-back'));
      assert.equal(opened, 0);
    }
    timings.browserChecked = clock();
    assert.equal(completed.size, n);
    assert(peak <= workers && peak >= 1);
    const forms = { workers, waves, peakContexts: peak, verified: completed.size, elapsedMs: timings.browserChecked - startForms };
    const mandates = [];
    for (let offset = 0; offset < n; offset += batchSize) {
      const limit = Math.min(n - offset, batchSize);
      const mandate = w.practicePlan(limit);
      if (!offset) {
        mandate.items[0].exercise = 'interrupted';
        mandate.items[1].exercise = 'wrong-account';
        mandate.items[2].exercise = 'delayed';
      }
      const initial = w.practiceDelivery(mandate, true);
      assert.equal(initial.results.length, limit);
      assert.equal(initial.externalWrites, 0);
      assert.equal(w.practiceReport().attempts, offset + limit);
      mandates.push(mandate);
    }
    assert.equal(w.practiceReport().unresolved, 3);
    w.close();
    w = new Workspace(home);
    let heldOnReplay = 0;
    for (const mandate of mandates) {
      const replayed = w.practiceDelivery(mandate, true);
      assert.ok(replayed.results.every((r) => r.state === 'duplicate-held'));
      heldOnReplay += replayed.results.length;
    }
    assert.equal(heldOnReplay, n);
    for (const record of w.practiceReport().records.filter((r) => r.state === 'needs-reconciliation')) {
      w.practiceReceipt({ mode: 'fictional-receipt', ticket: record.ticket, ...record.target }, true);
    }
    const { attempts, receipts, unresolved } = w.practiceReport();
    assert.equal(attempts, n);
    assert.equal(receipts, n);
    assert.equal(unresolved, 0);
    assert.equal(w.progress().confirmed, 0);
    assert.equal(w.db.journal().verified, true);
    timings.completed = clock();
    return {
      mode: 'synthetic, disconnected',
      n,
      rankedRoles: codes.length,
      layouts: testedLayouts.size,
      approvedAnswers: 2,
      occurrences: n * 2,
      duringVerification: n - 1,
      checkpoints: 2,
      duplicateImports: 1,
      counts,
      forms,
      attempts,
      initiallyUncertain: 3,
      heldOnReplay,
      batches: mandates.map((m) => m.items.length),
      fictionalReceipts: receipts,
      unresolved,
      modelCalls: 0,
      tokens: 0,
      externalWrites: 0,
      submitted: 0,
      errors: 0,
      blockedBrowserRequests: 0,
      nodePeakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      timings,
      milestones,
    };
  } finally {
    if (browser) await browser.close();
    w.close();
    rmSync(home, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await fullExercise(Number(process.argv[2] || 12), Number(process.argv[3] || 1))));
