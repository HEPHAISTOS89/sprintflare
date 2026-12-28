import { sourceReport } from '../discovery/collection.mjs';
import { importObservations, hostSummary, protectedHost } from './observations.mjs';
import { realpathSync, lstatSync } from 'node:fs';
import { withheld } from './domains.mjs';
import { assert, hash, key, now, within } from '../common/safety.mjs';
import { openStore } from '../common/store.mjs';
import { candidate, identifier, eligibleFacts } from '../profile/schema.mjs';
import {
  accessSettings,
  setAccess,
  grantFolder,
  revokeFolder,
  forgetProject,
  syncGrants,
} from '../profile/access.mjs';
import { backgroundCounts } from '../profile/background.mjs';
import { intake } from '../profile/intake.mjs';
import { phraseFact } from '../profile/phrases.mjs';
import { checkRewrite } from '../resume/editor.mjs';
import { projectCard, measurement } from '../profile/card.mjs';
import { analysisVersion, inspectProject } from '../profile/projects.mjs';
import { prepareProposal, acceptProposal, acceptChanges, validateDecisions } from '../profile/memory.mjs';
import { contextReport } from './context.mjs';
import {
  rehearsalPlan,
  simulateDelivery,
  reconcileDelivery,
  deliveryReport,
} from '../simulation/delivery.mjs';
import { deliverPractice } from '../simulation/mail.mjs';
import { recordEvents, reportedState, progress } from './outcomes.mjs';
import { pilotPool, planPilot, practiceRole, scorePilot } from './pilot.mjs';
import { criteria } from './evaluate.mjs';
import { planAnswers, answerImpact } from './impact.mjs';
import { campaign } from './engine.mjs';
import { queueView, prepareNext, selected } from './queue.mjs';
import { guardPacket, retryDraft } from './reservations.mjs';
import { archiveRecords, archiveMatches } from '../discovery/history.mjs';
import { uniqueListings, enrichmentDirection, listingLink, currentRouteId } from '../discovery/jobs.mjs';
import { surfaces } from '../simulation/environment.mjs';
import { demoData } from '../simulation/fixtures.mjs';
import { recentDifference } from '../resume/diff.mjs';
import { exportProfile } from '../profile/export.mjs';
import { savePacket, reusePacket, intact } from '../resume/packet.mjs';
import { renderResume } from '../resume/pdf.mjs';
import { permitRender, saveGallery } from '../resume/gallery.mjs';
import { answerDrafts } from '../resume/answers.mjs';
import { writingBrief, structurePreview } from '../resume/editor.mjs';

const directoryIdentity = (path) => {
  const stat = lstatSync(path, { bigint: true });
  assert(stat.isDirectory(), 'A project root must be a real directory.');
  return stat.dev + ':' + stat.ino;
};
const approved = (confirmed) => assert(confirmed === true, 'Confirm this local change after reviewing it.');
const redactProject = (p, showExamples = false) => ({
  id: p.id,
  snapshot: p.snapshot,
  scannedAt: p.scannedAt,
  fileCount: p.fileCount,
  testFiles: p.testFiles,
  languages: p.languages,
  incomplete: p.incomplete,
  history: p.history,
  skipped: p.skipped,
  documents: showExamples ? p.documents : (p.documents || []).map((d) => d.kind),
  signals: p.signals.map(({ examples, ...s }) => (showExamples ? { ...s, examples } : s)),
  structure: showExamples
    ? p.structure
    : {
        resolvedImports: p.structure.resolvedImports,
        filesImportedByTests: p.structure.filesImportedByTests,
        connections: p.structure.connections,
        layers: p.structure.layers.map(({ examples, ...l }) => l),
      },
  review: p.review,
});
export class Workspace {
  constructor(home, options) {
    this.db = openStore(home, options);
  }
  close() {
    this.db.close();
  }
  setup(profile, policy = {}, confirm = false) {
    approved(confirm);
    const person = candidate(profile),
      config = criteria(policy);
    return this.db.write('profile.confirm', () => {
      assert(!this.db.get('onboarding'), 'Review the first-use draft in your trusted client. Do not reinitialize it.');
      assert(!this.db.get('demo'), 'Use a new private workspace for real data. This one is an example.');
      const prior = this.db.get('profile');
      assert(
        !prior || (key(prior.email) === key(person.email) && key(prior.name) === key(person.name)),
        'This workspace belongs to another identity. Use a new directory.'
      );
      this.db.set('profile', 'main', person);
      if (!prior && policy?.level == null) this.db.set('intent','main',true);
      if (prior && policy?.level != null) this.db.remove('intent','main');
      this.db.set('policy', 'main', config);
      return { entries: person.entries.length, mode: 'simulation-only' };
    });
  }
  demo() {
    const data = demoData();
    return this.db.write('example.initialize', () => {
      assert(!this.db.get('onboarding'), 'Keep examples separate from first-use workspaces.');
      assert(
        !this.db.get('profile') || this.db.get('demo'),
        'A profile exists. Choose another workspace for the example.'
      );
      if (!this.db.get('demo')) {
        this.db.set('demo', 'main', true);
        this.db.set('profile', 'main', data.profile);
        this.db.set('policy', 'main', data.policy);
        this.db.set('caps', 'main', data.caps);
        this.db.set('scenarios', 'main', data.scenarios);
        for (const job of data.jobs) this.db.set('jobs', job.id, job);
      }
      return { example: true, listings: this.db.values('jobs').length };
    });
  }
  policy(input, confirm = false) {
    approved(confirm);
    const config = criteria(input);
    return this.db.write('policy.confirm', () => {
      if (input?.level != null) this.db.remove('intent','main');
      this.db.set('policy', 'main', config);
      return config;
    });
  }
  capabilities(input, confirm = false) {
    approved(confirm);
    const caps = surfaces(input);
    return this.db.write('capabilities.confirm', () => {
      this.db.set('caps', 'main', caps);
      return { connected: caps.connectors, claims: caps.accounts.length };
    });
  }
  ingest(rows, { replace = false, onlyNew = false, revision = null, checkpoint } = {}) {
    const { jobs, repeated } = uniqueListings(rows);
    return this.db.write(
      'listings.import',
      () => {
        assert(this.db.get('profile'), 'Set up a private workspace before importing.');
        assert(
          !this.db.get('demo') || jobs.every((j) => j.synthetic),
          'Never mix real jobs and the example workspace.'
        );
        const summary = { added: 0, duplicates: repeated.length, updated: 0, conflicts: 0, quarantined: 0 };
        for (const job of rows) {
          if (onlyNew && this.db.get('jobs', job.id)) continue;
          const sourceKey = hash([job.id, job.provider, job.version, job.url]);
          const prior = this.db.get('origins', sourceKey);
          const source = prior || {
            id: job.id,
            provider: job.provider,
            version: job.version,
            firstSeen: job.seenAt,
            url: job.url,
          };
          if (!prior || job.seenAt > prior.lastSeen)
            this.db.set('origins', sourceKey, { ...source, lastSeen: job.seenAt });
        }
        // Do not re-open attempts or discard their history after a routing fix.
        const legacy = new Set();
        for (const prior of this.db.values('jobs'))
          if (!listingLink(prior)) {
            legacy.add(prior.id);
            if (prior.url) legacy.add(currentRouteId(prior.url));
          }
        for (let job of jobs) {
          if (
            legacy.has(job.id) ||
            (job.previousRoute &&
              (legacy.has(job.previousRoute) ||
                this.db.get('tracks', job.previousRoute) ||
                this.db.get('archive', job.previousRoute))) ||
            this.db.get('jobs', job.id)?.warnings.includes('Reconcile legacy posting identity')
          )
            job = { ...job, warnings: [...new Set([...job.warnings, 'Reconcile legacy posting identity'])] };
          assert(
            /^[a-f0-9]{24}$/.test(job.id) && job.version && Array.isArray(job.warnings),
            'Use normalized listings.'
          );
          const old = this.db.get('jobs', job.id);
          if (old && onlyNew) {
            summary.duplicates++;
            continue;
          }
          if (old && old.version === job.version && hash(old.warnings) === hash(job.warnings)) {
            // Refresh the observation time without replacing a verified description.
            if (job.seenAt > old.seenAt) this.db.set('jobs', job.id, { ...old, seenAt: job.seenAt });
            summary.duplicates++;
            continue;
          }
          if (old && !replace) {
            const direction = enrichmentDirection(old, job);
            if (direction > 0) {
              this.db.set('jobs', job.id, job);
              summary.updated++;
              continue;
            }
            if (direction < 0) {
              summary.duplicates++;
              continue;
            }
          }
          // A verified employer listing outranks an unverified lead from the public list.
          if (
            old &&
            !old.warnings.length &&
            !job.warnings.length &&
            key(old.company) === key(job.company) &&
            key(old.title) === key(job.title)
          ) {
            if (old.provider !== 'simplify-list' && job.provider === 'simplify-list') {
              summary.duplicates++;
              continue;
            }
            if (old.provider === 'simplify-list' && job.provider !== 'simplify-list' && job.description) {
              this.db.set('jobs', job.id, job);
              summary.updated++;
              continue;
            }
          }
          if (old && !replace) {
            const conflict = uniqueListings([old, job]).jobs[0];
            conflict.warnings = [
              ...new Set([
                ...old.warnings,
                ...conflict.warnings,
                ...job.warnings,
                'conflicting copies of the same listing',
              ]),
            ];
            this.db.set('jobs', job.id, conflict);
            summary.conflicts++;
            continue;
          }
          this.db.set('jobs', job.id, job);
          if (job.warnings.length) summary.quarantined++;
          summary[old ? 'updated' : 'added']++;
        }
        checkpoint?.();
        return summary;
      },
      revision
    );
  }
  archive(rows, confirm = false) {
    approved(confirm);
    const records = archiveRecords(rows);
    return this.db.write('history.reconcile', () => {
      assert(
        !this.db.get('demo') && this.db.get('profile'),
        'Use a private workspace for historical records.'
      );
      let added = 0,
        duplicates = 0,
        conflicts = 0;
      for (const r of records) {
        const before = this.db.get('archive', r.id);
        if (before && hash(before) === hash(r)) {
          duplicates++;
          continue;
        }
        if (before) {
          conflicts++;
          this.db.set('archive', r.id, { ...before, state: 'verify-attempt' });
        } else {
          this.db.set('archive', r.id, r);
          added++;
        }
      }
      return { added, duplicates, conflicts, source: 'reported history, not verified receipts' };
    });
  }
  state(at = now(), revision = null) {
    return this.db.read(() => {
      assert(
        revision === null || this.db.revision() === revision,
        'Workspace changed. Refresh before continuing.'
      );
      const projects = this.db.map('projects'),
        packets = this.db.map('packets');
      for (const p of Object.values(packets)) if (!intact(this.db.home, p)) p.damaged = true;
      const snapshots = Object.fromEntries(
        Object.entries(projects)
          .filter(([, v]) => !v.unavailable)
          .map(([k, v]) => [k, v.snapshot])
      );
      const documents = this.db.values('documents');
      for (const doc of documents) snapshots['document:' + doc.id] = doc.snapshot;
      const jobs = this.db.values('jobs'),
        archive = this.db.values('archive');
      return {
        profile: this.db.get('profile'),
        policy: this.db.get('policy'),
        jobs,
        archiveCount: archive.length,
        previews: this.db.map('previews'),
        analysis: this.db.map('analysis'),
        caps: this.db.get('caps') || surfaces(),
        scenarios: this.db.get('scenarios') || {},
        checkpoints: this.db.map('checkpoints'),
        projects: Object.values(projects),
        dismissedActions: this.db.map('dismissed-actions'),
        documents,
        demo: !!this.db.get('demo'),
        intent: this.db.get('intent') === true,
        decisions: this.db.values('decisions'),
        tracks: archiveMatches(jobs, archive, this.db.map('tracks')),
        packets,
        snapshots,
        at,
        revision: this.db.revision(),
        workspaceId: this.db.workspaceId,
        inputRevision: this.db.inputRevision(),
        work: this.db.map('work'),
      };
    });
  }
  run({ persist = true, at = now(), autoRefresh = true } = {}) {
    if (persist && autoRefresh) this.continuous();
    const state = this.state(at),
      batch = campaign(state);
    if (persist)
      this.db.write(
        'batch.rehearse',
        () => {
          for (const [id, record] of Object.entries(batch.analysis))
            if (record.signature !== state.analysis[id]?.signature) this.db.set('analysis', id, record);
          for (const [id, checkpoint] of Object.entries(batch.checkpoints))
            this.db.set('checkpoints', id, checkpoint);
        },
        state.revision
      );
    const result = { ...batch, revision: persist ? this.db.revision() : state.revision };
    Object.defineProperty(result, 'epoch', { value: batch.epoch, enumerable: false });
    return result;
  }
  async taste(path, role) {
    const before = this.db.revision();
    const { designHint } = await intake(path);
    assert(
      designHint && this.db.revision() === before,
      'Provide a text PDF with at least two identifiable sections and a stable workspace.'
    );
    const staged = this.propose({
      kind: 'preferences',
      role,
      source: 'other',
      changes: designHint.changes,
      note: 'Visual reference from a PDF chosen locally. Review before use.',
    });
    return { ...staged, designHint };
  }
  async document(id, path, { kind = 'work-sample', confirm = false } = {}) {
    approved(confirm);
    assert(identifier.safeParse(id).success, 'Choose a document ID.');
    assert(
      ['resume', 'work-sample', 'portfolio', 'research', 'profile', 'reference'].includes(kind),
      'Choose a professional document type.'
    );
    assert(
      this.db.get('profile') && !this.db.get('demo'),
      'Use a non-example workspace for professional documents.'
    );
    const revision = this.db.revision();
    const observation = await intake(path);
    const { pages, headings, possibleSkills, background, digest: snapshot } = observation;
    const doc = {
      id,
      kind,
      snapshot,
      pages,
      headings,
      possibleSkills,
      background,
      observed: now(),
      confidence: 'observed',
    };
    return this.db.write(
      'document.register',
      () => {
        const old = this.db.get('documents', id);
        assert(!old || old.kind === kind, 'Choose a distinct ID for another document type.');
        assert(
          old || this.db.values('documents').length < 100,
          'Review registered documents before adding more.'
        );
        if (!old || old.snapshot !== snapshot) this.db.set('documents', id, doc);
        return {
          id,
          kind,
          snapshot,
          pages,
          background,
          changed: !!old && old.snapshot !== snapshot,
          possibleSkills,
          boundary: 'A static observation, not a candidate claim. No file path, links or body retained.',
        };
      },
      revision
    );
  }
  project(id, path, { authorEmail, confirm = false } = {}) {
    approved(confirm);
    assert(this.access().mode !== 'strict', 'Strict mode accepts explicit documents only.');
    assert(!this.db.get('demo'), 'Use a private workspace for your projects.');
    assert(identifier.safeParse(id).success, 'Choose a project ID.');
    const root = realpathSync(path);
    assert(
      !within(root, this.db.home) && !within(this.db.home, root),
      'Keep your workspace outside your source tree.'
    );
    const prior = this.db.get('roots', id);
    assert(!this.db.get('projects', id)?.remote, 'Choose a separate ID from the GitHub source.');
    assert(!prior || prior.root === root, 'Project path has changed. Use another ID.');
    const identity = directoryIdentity(root);
    const revision = this.db.revision();
    const index = { id, ...inspectProject(path, { authorEmail }) };
    assert(index.fileCount, 'No supported files were found.');
    this.db.write(
      'project.register',
      () => {
        assert(
          this.access().mode !== 'strict' && directoryIdentity(root) === identity,
          'Project authorization or directory changed.'
        );
        this.db.set('roots', id, { ...prior, root, authorEmail, identity });
        this.db.set('projects', id, index);
      },
      revision
    );
    return redactProject(index);
  }
  access(mode, confirm = false) {
    if (mode === undefined) return accessSettings(this.db);
    approved(confirm);
    return setAccess(this.db, mode);
  }
  grant(id, path, { confirm = false, excluded = [] } = {}) {
    approved(confirm);
    grantFolder(this.db, id, path, excluded);
    const result = this.refresh();
    return { access: this.access(), result };
  }
  revoke(id, confirm = false) {
    approved(confirm);
    return revokeFolder(this.db, id);
  }
  continuous() {
    if (this.access().mode === 'continuous') return this.refresh();
    return [];
  }
  refresh() {
    assert(this.access().mode !== 'strict', 'Strict mode accepts explicit documents only.');
    const reports = syncGrants(this.db);
    for (const [id, settings] of Object.entries(this.db.map('roots'))) {
      const old = this.db.get('projects', id);
      let index;
      try {
        assert(
          !settings.paused &&
            realpathSync(settings.root) === settings.root &&
            (!settings.identity || directoryIdentity(settings.root) === settings.identity),
          'Project path changed.'
        );
        index = { id, ...inspectProject(settings.root, { authorEmail: settings.authorEmail }) };
        assert(
          index.fileCount && (!settings.identity || directoryIdentity(settings.root) === settings.identity),
          'No readable sources.'
        );
      } catch {
        if (!old) {
          reports.push({ id, available: false, stale: true });
          continue;
        }
        index = { ...old, unavailable: true };
      }
      this.db.write('project.refresh', () => {
        if (
          this.access().mode !== 'strict' &&
          this.db.get('roots', id)?.root === settings.root &&
          (!old ||
            old.analysisVersion !== analysisVersion ||
            index.snapshot !== old.snapshot ||
            !!old.unavailable !== !!index.unavailable ||
            hash(old.skipped) !== hash(index.skipped) ||
            hash(old.history) !== hash(index.history))
        )
          this.db.set('projects', id, index);
      });
      reports.push({
        id,
        available: !index.unavailable,
        changed: old?.snapshot !== index.snapshot,
        stale: !!index.unavailable || (!!old && old.snapshot !== index.snapshot),
      });
    }
    return reports;
  }
  projects(showExamples = false) {
    return this.db.values('projects').map((p) =>
      p.unavailable
        ? {
            id: p.id,
            unavailable: true,
            incomplete: true,
            signals: [],
            fileCount: 0,
            testFiles: 0,
            snapshot: '',
          }
        : { ...redactProject(p, showExamples), unavailable: false }
    );
  }
  context(options = {}) {
    return contextReport(this.state(), this.access(), options);
  }
  preflight(id, confirm = false, revision = null) {
    approved(confirm);
    const state = this.state(undefined, revision),
      item = campaign(state).results.find((i) => i.id === id),
      job = state.jobs.find((j) => j.id === id);
    assert(
      item?.status === 'review' &&
        item.band === 'review' &&
        !item.possibleDuplicate &&
        job.fields.length &&
        (state.intent || state.policy.level >= 2),
      'Choose a review-stage role with a field snapshot and form review enabled.'
    );
    this.db.write('questions.preview', () => this.db.set('previews', id, job.version), state.revision);
    return { id, requested: true, scope: 'local preview only', eligible: false };
  }
  practicePlan(limit = 10) {
    return rehearsalPlan(this.db, this.state(), limit);
  }
  practiceDelivery(mandate, confirm = false) {
    approved(confirm);
    this.continuous();
    return simulateDelivery(this.db, this.state(), mandate);
  }
  practiceReceipt(receipt, confirm = false) {
    approved(confirm);
    return reconcileDelivery(this.db, receipt);
  }
  practiceReport() {
    return deliveryReport(this.db);
  }
  practiceMail(id, kind, confirm = false, revision = null) {
    approved(confirm);
    return deliverPractice(this.db, this.state(undefined, revision), id, kind);
  }
  measure(input, confirm = false) {
    approved(confirm);
    const state = this.state(),
      entry = measurement(input, state.snapshots);
    this.db.write(
      'project.measure',
      () => {
        const old = this.db.get('metrics', entry.id);
        assert(!old || old.digest === entry.digest, 'Choose another measurement ID for changed samples.');
        this.db.set('metrics', entry.id, entry);
      },
      state.revision
    );
    return entry;
  }
  card(id, posting, privateView = false) {
    const state = this.state();
    assert(state.profile, 'Import a profile first.');
    const item = posting ? campaign(state).results.find((r) => r.id === posting) : null;
    if (posting) assert(item && item.band !== 'quarantine', 'Select a known, non-quarantined posting.');
    return projectCard(state, id, { item, privateView, metrics: this.db.values('metrics') });
  }
  origins(id) {
    const job = this.db.get('jobs', id);
    assert(job && !job.warnings.length, 'Choose a known, non-quarantined listing.');
    return this.db
      .values('origins')
      .filter((o) => o.id === id)
      .map((o) => ({ ...o, url: listingLink(o) }));
  }
  pilotProgress() {
    return this.db.read(() => {
      const state = this.state(),
        plan = this.db.get('pilot'),
        pool = pilotPool(state);
      const available = pool.filter((row) => !practiceRole(row) && row.status === 'open').length;
      const expected = { independentListings: 30, calibration: 10, blindedPairs: 20 };
      if (!plan)
        return {
          stage: available >= 30 ? 'label-before-ranking' : 'need-live-listings',
          available,
          expected,
          measured: false,
          next: 'The candidate must label 30 distinct roles before ranking. Do not fabricate preferences or reuse previous applications.',
        };
      const selected = [...plan.calibration, ...plan.holdout];
      const current = selected.every((ref) =>
        state.jobs.some((j) => j.id === ref.id && j.version === ref.version && !j.warnings.length)
      );
      if (current && selected.some((ref) => practiceRole(state.jobs.find((j) => j.id === ref.id))))
        return {
          stage: 'practice-only',
          expected,
          measured: false,
          next: 'This exercise cannot measure real-world benefit.',
        };
      return {
        stage: current ? 'collect-blind-comparison' : 'changed-holdout',
        expected,
        measured: false,
        next: current
          ? 'Compare both methods on the 20 held-out roles. Include all candidate time and obtain separate blind ratings.'
          : 'Do not mix posting versions. Start a new protocol on stable roles.',
      };
    });
  }
  pilotPool() {
    return pilotPool(this.state());
  }
  planPilot(rows, confirm = false) {
    approved(confirm);
    return planPilot(this.db, this.state(), rows);
  }
  pilot(review) {
    return scorePilot(this.db.get('pilot'), this.state(), review);
  }
  observe(input, confirm = false, revision = null, reserve) {
    approved(confirm);
    return importObservations(this.db, this.state(undefined, revision), input, reserve);
  }
  observed(id) {
    assert(
      id === undefined || (typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)),
      'Choose a valid listing ID.'
    );
    return this.db.read(() => {
      assert(this.db.get('profile') && !this.db.get('demo'), 'Use an initialized non-demo workspace.');
      return hostSummary(id ? { [id]: this.db.get('host', id) } : this.db.map('host'), id);
    });
  }
  record(events, confirm = false, revision = null) {
    approved(confirm);
    const state = this.state(undefined, revision);
    return recordEvents(this.db, state, campaign(state), events);
  }
  sources() {return this.db.read(()=>sourceReport(this.db));}
  progress(batch = this.run({ persist: false })) {
    return progress(batch, this.db.values('events'), undefined, this.sources());
  }
  track(id, state, confirm = false, revision = null) {
    approved(confirm);
    assert(['active', 'already-applied', 'skip'].includes(state), 'Use active, already-applied or skip.');
    return this.db.write(
      'tracking.confirm',
      () => {
        assert(this.db.get('jobs', id), 'Unknown posting.');
        const job = this.db.get('jobs', id);
        const held = this.db.get('tracks', id);
        if (held?.source === 'form-review') {
          if (state === 'skip') return { id, state, source: held.source };
          assert(
            state !== 'active' || (job.version !== held.version && job.fields.length),
            'Review an updated listing and its form before resuming.'
          );
        }
        assert(!protectedHost(this.db, id), 'Reconcile the protected host observation first.');
        assert(
          !archiveMatches([job], this.db.values('archive'), {})[id],
          'This role is protected by a historical record. Review the archive first.'
        );
        const { attempt, confirmation } = reportedState(this.db.values('events').filter((e) => e.id === id));
        assert(
          !attempt && !confirmation,
          'Reconcile a reported outcome through the results ledger, not a status override.'
        );
        this.db.set('tracks', id, { state });
        return { id, state, source: 'candidate' };
      },
      revision
    );
  }
  proposals() {
    return this.db.values('proposals');
  }
  propose(input, revision = null) {
    return this.proposeMany([input], { revision })[0];
  }
  proposeMany(inputs, { revision = null, via = 'local', hintKeys = null } = {}) {
    const state = this.state(undefined, revision);
    assert(state.profile, 'Import a candidate first.');
    assert(
      Array.isArray(inputs) && inputs.length >= 1 && inputs.length <= 20,
      'Stage up to 20 reviewed suggestions together.'
    );
    const batch = inputs.some((p) => ['answer', 'project_phrase'].includes(p.kind)) ? campaign(state) : null;
    const basis = hash(state.profile);
    const active = this.proposals().filter((p) => p.basis === basis);
    const pending = new Map(active.filter((p) => p.request.fact?.action).map((p) => [p.request.fact.id, p]));
    const hints = new Map(active.filter((p) => p.hintKey).map((p) => [p.hintKey, p]));
    const proposals = inputs.map((input, index) => {
      const request =
        input.kind === 'project_phrase'
          ? phraseFact(
              state,
              batch.results.find((r) => r.id === input.posting),
              input,
              via
            )
          : input;
      if (input.kind !== 'project_phrase')
        assert(
          !input.fact?.action && !input.newProject,
          'Use an engine-issued phrase reference for project actions.'
        );
      const next = prepareProposal(request, state.profile, { ...state, questions: batch?.questions || [] });
      if (hintKeys) {
        // A repeated suggestion in another permitted thread is not new
        // evidence. Keep the original attribution and ask only once.
        next.hintKey = hintKeys[index];
        if (hints.has(next.hintKey)) return hints.get(next.hintKey);
      }
      const prior = request.fact?.action && pending.get(request.fact.id);
      if (!prior || prior.basis !== next.basis) return next;
      assert(
        prior.request.entry === request.entry &&
          hash(prior.request.newProject || null) === hash(next.request.newProject || null),
        'A different project label is already pending. Review it first.'
      );
      return prior;
    });
    assert(new Set(proposals.map((p) => p.id)).size === proposals.length, 'Choose each proposal once.');
    this.db.write(
      'proposal.receive',
      () => {
        const fresh = proposals.filter((p) => !this.db.get('proposals', p.id));
        assert(this.db.values('proposals').length + fresh.length <= 200, 'Review pending suggestions first.');
        for (const p of fresh) this.db.set('proposals', p.id, p);
      },
      state.revision
    );
    return proposals.map((p) => ({
      id: p.id,
      kind: p.request.kind,
      source: p.request.source,
      pending: true,
    }));
  }
  revisePhrase(id, text, revision) {
    const state = this.state(undefined, revision),
      prior = this.db.get('proposals', id);
    assert(
      prior?.request.kind === 'fact' && prior.request.fact.action && prior.basis === hash(state.profile),
      'Choose a current project phrase.'
    );
    const fact = prior.request.fact;
    assert(
      typeof text === 'string' && text.trim().length >= 16 && text.length <= 460,
      'Review the project wording.'
    );
    checkRewrite(fact.text, text, fact.action);
    const edited = prepareProposal(
      { ...prior.request, source: 'local', fact: { ...fact, text } },
      state.profile,
      state
    );
    this.db.write(
      'proposal.receive',
      () => {
        assert(!this.db.get('proposals', edited.id), 'Choose different wording.');
        this.db.remove('proposals', id);
        this.db.set('proposals', edited.id, edited);
      },
      state.revision
    );
    return { id: edited.id, pending: true };
  }
  review(id, action, confirm = false, revision = null, day = null) {
    approved(confirm);
    assert(['accept', 'reject'].includes(action), 'Use accept or reject.');
    const state = this.state(undefined, revision),
      entry = this.db.get('proposals', id);
    assert(entry, 'Unknown proposal.');
    if (day !== null) assert(state.at.slice(0, 10) === day, 'Refresh the proposal before confirming.');
    const result =
      action === 'accept'
        ? acceptProposal(entry, state.profile, {
            ...state,
            questions: entry.request.kind === 'answer' ? campaign(state).questions : [],
          })
        : {};
    this.db.write(
      'proposal.' + action,
      () => {
        if (result.decision) {
          this.db.set('decisions', result.decision.key, result.decision);
          this.db.remove('inline-deferred', result.decision.key);
          validateDecisions(this.db.values('decisions'));
        }
        if (result.profile) this.db.set('profile', 'main', result.profile);
        if (action === 'reject' && entry.hintKey) this.db.set('dismissed-hints', entry.hintKey, true);
        const fact = entry.request.fact;
        if (
          action === 'reject' &&
          fact?.action &&
          entry.basis === hash(state.profile) &&
          state.snapshots[fact.project] === fact.snapshot
        ) {
          this.db.set('dismissed-actions', fact.id, { project: fact.project });
        }
        this.db.remove('proposals', id);
      },
      state.revision
    );
    return { id, action };
  }
  reviewSet(ids, confirm = false, revision = null) {
    approved(confirm);
    assert(
      Array.isArray(ids) &&
        ids.length &&
        ids.length <= 100 &&
        new Set(ids).size === ids.length &&
        ids.every((id) => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)),
      'Choose 1 to 100 reviewed profile proposal IDs.'
    );
    const state = this.state();
    if (revision !== null)
      assert(state.revision === revision, 'Refresh pending proposals before confirming.');
    const entries = ids.map((id) => this.db.get('proposals', id));
    assert(entries.every(Boolean), 'A selected proposal is no longer available.');
    const profile = acceptChanges(entries, state.profile, state);
    return this.db.write(
      'proposal.accept-selected',
      () => {
        this.db.set('profile', 'main', profile);
        for (const id of ids) this.db.remove('proposals', id);
        return { accepted: ids.length };
      },
      state.revision
    );
  }
  impact(inputs, revision = null) {
    return answerImpact(this.state(), inputs, revision);
  }
  answer(inputs, confirm = false, revision = null, day = null, deferred = []) {
    approved(confirm);
    const state = this.state();
    if (day !== null) assert(day === state.at.slice(0, 10), 'Refresh the questions before answering.');
    if (deferred.length) {
      assert(
        revision === state.revision &&
          deferred.length <= 8 &&
          deferred.every((k) => /^[0-9a-f]{24}$/.test(k)),
        'Refresh the decisions before deferring.'
      );
    }
    const { accepted } =
      deferred.length && !inputs.length ? { accepted: [] } : planAnswers(state, inputs, revision);
    this.db.write(
      accepted.length ? 'answers.confirm' : 'answers.defer',
      () => {
        for (const k of deferred) this.db.set('inline-deferred', k, true);
        for (const decision of accepted) {
          this.db.remove('inline-deferred', decision.key);
          this.db.set('decisions', decision.key, decision);
        }
        validateDecisions(this.db.values('decisions'));
      },
      state.revision
    );
    return { confirmed: accepted.length, keys: accepted.map((d) => d.key) };
  }
  forget(kind, id, confirm = false) {
    approved(confirm);
    assert(
      ['decisions', 'proposals', 'projects', 'documents', 'jobs', 'metrics', 'archive'].includes(kind),
      'Unknown collection.'
    );
    return this.db.write('memory.forget', () => {
      assert(this.db.get(kind, id), 'No such record.');
      if (kind === 'projects' && this.db.get(kind, id).remote) this.db.set('github-revoked', id, true);
      this.db.remove(kind, id);
      if (kind === 'projects') {
        for (const [key, dismissal] of Object.entries(this.db.map('dismissed-actions')))
          if (dismissal.project === id) this.db.remove('dismissed-actions', key);
        for (const proposal of this.proposals())
          if (proposal.request.fact?.project === id) this.db.remove('proposals', proposal.id);
        forgetProject(this.db, id);
        for (const m of this.db.values('metrics')) if (m.project === id) this.db.remove('metrics', m.id);
      }
      if (kind === 'jobs') {
        const profile = this.db.get('profile');
        const connections = profile?.noCurrentConnections;
        if (connections && Object.hasOwn(connections.postings, id)) {
          delete connections.postings[id];
          if (!Object.keys(connections.postings).length) delete profile.noCurrentConnections;
          this.db.set('profile', 'main', candidate(profile));
        }
        const plan = this.db.get('pilot');
        if (plan && [...plan.calibration, ...plan.holdout].some((j) => j.id === id))
          this.db.remove('pilot', 'main');
        this.db.remove('checkpoints', id);
        this.db.remove('work', id);
        this.db.remove('tracks', id);
        this.db.remove('host', id);
        this.db.remove('packets', id);
        this.db.remove('analysis', id);
        this.db.remove('previews', id);
        this.db.remove('practice-delivery', id);
        for (const collection of ['versions', 'origins', 'events', 'practice-mail'])
          for (const [k, v] of Object.entries(this.db.map(collection)))
            if (v.id === id) this.db.remove(collection, k);
        for (const d of this.db.values('decisions'))
          if (d.jobId === id || d.posting === id) this.db.remove('decisions', d.key);
      }
      if (kind === 'decisions')
        for (const proposal of this.proposals())
          if (proposal.request.key === id) this.db.remove('proposals', proposal.id);
      return { removed: kind };
    });
  }
  memory({ forHost = false, limit = 20, offset = 0 } = {}) {
    // The answer and evidence index is independent of packet size. Do not
    // reopen every PDF or load every job to answer a memory question.
    return this.db.read(() => {
      const projects = this.projects();
      const documents = this.db.values('documents');
      const state = {
          profile: this.db.get('profile'),
          demo: !!this.db.get('demo'),
          at: now(),
          documents,
          decisions: this.db.values('decisions'),
          snapshots: Object.fromEntries([
            ...projects.filter((p) => !p.unavailable).map((p) => [p.id, p.snapshot]),
            ...documents.map((d) => ['document:' + d.id, d.snapshot]),
          ]),
        },
        p = state.profile;
      assert(p, 'Set up a candidate first.');
      const { hide, avoid, prioritize, ...preferences } = p.preferences;
      const visible = (id) => !hide.includes(id) && !withheld(id, avoid);
      const record = {
        demo: state.demo,
        access: this.access(),
        designRules: p.themes?.length || 0,
        background: backgroundCounts(p, state.snapshots, state.at.slice(0, 10)),
        preferences: forHost ? preferences : p.preferences,
        roleOverrides: Object.keys(p.byRole),
        entries: p.entries
          .filter((e) => !forHost || visible(e.id))
          .map((e) => ({ kind: e.kind, id: e.id, facts: e.facts.length })),
        eligibleFacts: eligibleFacts(p, state.snapshots).length,
        skills: p.skills.length,
        projects: projects.filter((r) => visible(r.id) && !r.unavailable),
        documents: state.documents
          .filter((d) => visible(d.id))
          .map((d) => ({
            ...d,
            possibleSkills: d.possibleSkills.filter((s) => !withheld(s, p.preferences.avoid)),
          })),
        answers: state.decisions.map(({ key, kind, country, horizon, expires, source }) => ({
          key,
          kind,
          country,
          horizon,
          expires,
          source,
        })),
        pending: this.proposals().map(({ id, request }) => ({
          id,
          kind: request.kind,
          source: request.source,
        })),
      };
      if (!forHost) return record;
      assert(
        Number.isInteger(limit) && limit >= 1 && limit <= 100 && Number.isSafeInteger(offset) && offset >= 0,
        'Choose 1 to 100 memory rows and a non-negative offset.'
      );
      const totals = {};
      for (const collection of ['entries', 'projects', 'documents', 'answers', 'pending']) {
        const items = record[collection];
        totals[collection] = items.length;
        record[collection] = items.slice(offset, offset + limit);
      }
      record.projects = record.projects.map(({ id, incomplete, fileCount, testFiles, signals }) => ({
        id,
        incomplete,
        fileCount,
        testFiles,
        signals: signals
          .filter((s) => visible(s.label))
          .slice(0, 8)
          .map((s) => s.label),
      }));
      record.documents = record.documents.map(({ id, kind, pages, possibleSkills }) => ({
        id,
        kind,
        pages,
        possibleSkills: possibleSkills.slice(0, 12),
      }));
      return {
        ...record,
        page: {
          revision: this.db.revision(),
          totals,
          limit,
          offset,
          nextOffset: Object.values(totals).some((n) => n > offset + limit) ? offset + limit : null,
        },
      };
    });
  }
  outline(id) {
    const state = this.state(),
      item = campaign(state).results.find((r) => r.id === id);
    assert(
      state.policy.level > 0 &&
        item &&
        !item.possibleDuplicate &&
        !['quarantine', 'excluded', 'skip', 'already-applied', 'verify-attempt'].includes(item.status),
      'Choose an active listing in preparation mode.'
    );
    return structurePreview(state.profile, item.evaluation, state);
  }
  writing(id) {
    const state = this.state(),
      item = campaign(state).results.find((r) => r.id === id);
    assert(item, 'Unknown posting.');
    assert(state.policy.level > 0, 'Research-only settings do not allow draft preparation.');
    return {
      ...writingBrief(state.profile, item.evaluation, state),
      answerDrafts: answerDrafts(state.profile, item.evaluation, item.fields, state),
    };
  }
  async designs(id, { monochrome = false, trial, directions, autoRefresh = true } = {}) {
    assert(!this.db.readOnly, 'Workspace opened read-only.');
    if (autoRefresh) this.continuous();
    const state = this.state(),
      item = campaign(state).results.find((r) => r.id === id);
    assert(item, 'Unknown posting.');
    return saveGallery(this.db, state, item, { monochrome, trial, directions });
  }
  async resume(id, { persist = true, autoRefresh = true, via = 'local', revision = null } = {}) {
    if (persist && autoRefresh) this.continuous();
    const state = this.state(undefined, revision),
      item = campaign(state).results.find((r) => r.id === id);
    assert(item, 'Unknown posting.');
    return this.render(state, item, persist, { via });
  }
  async render(state, item, persist, { lease, signal, via = 'local' } = {}) {
    permitRender(state, item);
    assert(!persist || !this.db.readOnly, 'Workspace opened read-only.');
    signal?.throwIfAborted();
    if (persist && item.packet.state === 'current') {
      guardPacket(this.db, state, item.id, lease);
      return reusePacket(this.db.home, state.packets[item.id]);
    }
    const output = await renderResume(state.profile, item.evaluation, state);
    if (!persist) return output;
    signal?.throwIfAborted();
    guardPacket(this.db, state, item.id, lease);
    return savePacket(
      this.db,
      state,
      item,
      state.jobs.find((j) => j.id === item.id),
      output,
      lease,
      via
    );
  }
  difference(id) {
    assert(this.db.get('jobs', id), 'Unknown posting.');
    return recentDifference(this.db, id);
  }
  exportProfile(path, confirm = false) {
    approved(confirm);
    return exportProfile(this.state(), path);
  }
  versions(id) {
    assert(this.db.get('jobs', id), 'Unknown posting.');
    return this.db
      .values('versions')
      .filter((p) => p.id === id)
      .map((p) => ({
        version: p.version,
        created: p.created,
        listing: p.dependencies.listing,
        changes: p.changes,
        letter: p.letter,
        verdict: p.verdict,
        intact: intact(this.db.home, p),
      }));
  }
  queue(options = {}) {
    return queueView(this.state(), options);
  }
  prepareNext(limit, options = {}) {
    return prepareNext(this, limit, options);
  }
  retryDraft(id, confirm = false, revision = null) {
    approved(confirm);
    return retryDraft(this.db, id, revision);
  }
  async batchResumes(limit = 5, { autoRefresh = true, offset = 0, via = 'local' } = {}) {
    if (autoRefresh) this.continuous();
    assert(Number.isInteger(limit) && limit > 0 && limit <= 300, 'Choose 1 to 300 drafts.');
    assert(Number.isSafeInteger(offset) && offset >= 0, 'Offset must be a non-negative integer.');
    const state = this.state(),
      batch = campaign(state);
    const chosen = batch.results.filter(selected).slice(offset, offset + limit);
    const results = [];
    for (const item of chosen) {
      try {
        const { path, report, version, reused, verdict } = await this.render(state, item, true, { via });
        results.push({
          id: item.id,
          path,
          version,
          reused,
          verdict,
          pages: report.pages,
          omitted: report.omissions.length,
          editorialFlags: report.editorialReview.length,
        });
      } catch (err) {
        results.push({ id: item.id, error: err.message });
      }
    }
    return results;
  }
}
