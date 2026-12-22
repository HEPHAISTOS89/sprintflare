import { assert, hash, now } from '../common/safety.mjs';
import { backgroundCounts } from '../profile/background.mjs';
import { eligibleFacts } from '../profile/schema.mjs';
import { environment, selectRoute, realm } from '../simulation/environment.mjs';
import { screening } from './screening.mjs';
import { campaign } from './engine.mjs';

export function contextReport(state, access, { preview, posting, includeGroups = false } = {}) {
  const caps = preview || state.caps,
    detected = environment(caps);
  const personal = state.profile;
  const snapshot = state.projects.filter((p) => !p.unavailable).length;
  const untrusted = state.projects.filter((p) => p.unavailable || p.incomplete).length;
  const professional = personal
    ? {
        background: backgroundCounts(personal, state.snapshots, state.at.slice(0, 10)),
        entries: Object.fromEntries(
          [...new Set(personal.entries.map((e) => e.kind))].map((k) => [
            k,
            personal.entries.filter((e) => e.kind === k).length,
          ])
        ),
        portfolio: !!personal.links.portfolio,
        githubProfile: !!personal.links.github,
        linkedInProfile: !!personal.links.linkedin,
        authorizedSources: snapshot,
        approvedDocumentSnapshots: state.documents.length,
        unavailableOrPartial: untrusted,
        eligibleFacts: eligibleFacts(personal, state.snapshots).length,
        rolesWithPreferences: Object.keys(personal.byRole),
        archivedDecisions: state.archiveCount,
        priorApplications: Object.values(state.tracks).filter((t) => t.state === 'already-applied').length,
      }
    : null;
  const report = {
    mode: 'simulation-only',
    source: preview ? 'host-preview' : 'saved-manifest',
    environment: detected,
    workspace: { initialized: !!personal, revision: state.revision, example: state.demo, access },
    professional,
    next: [],
    boundary:
      'Installed software and tool names are hints, not account proof, data-sharing permission or authority to act.',
  };
  if (!personal) {
    report.next.push('Load an approved profile before selecting jobs.');
    return report;
  }
  if (!state.jobs.length) report.next.push('Add authorized public leads or a local export.');
  if (!snapshot && access.mode !== 'strict' && personal.entries.some((e) => e.kind === 'project'))
    report.next.push('Use approved project evidence if helpful. A repository is optional.');
  if (untrusted) report.next.push('Review unavailable or incomplete sources before making claims.');
  const current = campaign(state);
  const issues = {},
    scopes = new Map();
  const grouped = Object.fromEntries(
    current.questions.map((q) => [q.key, { occurrences: q.occurrences, affected: q.jobIds.length }])
  );
  const selected = posting ? current.results.filter((r) => r.id === posting) : current.results;
  if (posting)
    assert(selected.length && selected[0].band !== 'quarantine', 'Choose a known non-quarantined job.');
  const jobs = new Map(state.jobs.map((x) => [x.id, x]));
  for (const row of selected) {
    const job = jobs.get(row.id);
    if (['review', 'handoff', 'paused', 'deferred', 'quarantine', 'verify-attempt'].includes(row.status)) {
      const key = row.journey?.step || row.status;
      issues[key] = (issues[key] || 0) + 1;
    }
    if (row.band === 'quarantine' || row.status === 'skip') continue;
    const route = selectRoute(job, caps, { at: state.at });
    if (posting) report.advisoryRoute = route;
    if (!row.journey || job.login === 'none') continue;
    const scope = hash([realm(job), caps.identity]).slice(0, 20);
    if (!scopes.has(scope))
      scopes.set(scope, {
        scope,
        provider: job.provider,
        company: job.company,
        jobIds: [],
        route: route.browser,
        session: route.session,
        broker: route.vault || null,
        declaredSaved: route.saved,
        conflict: route.conflict,
        simulatedVerification: 'not-requested',
      });
    const group = scopes.get(scope);
    const registration = preview ? null : row.journey.registration;
    group.jobIds.push(row.id);
    if (!preview && row.journey.step === 'verification') group.simulatedVerification = 'pending';
    if (registration?.verifiedUntil && Date.parse(registration.verifiedUntil) > Date.parse(state.at))
      group.simulatedVerification = 'rehearsed';
  }
  report.campaign = {
    jobs: current.stats.distinct,
    blockedByStep: issues,
    screening: screening({ results: selected }, { limit: 1 }).counts,
    decisions: current.questions.length,
    affectedByDecisions: new Set(current.questions.flatMap((q) => q.jobIds)).size,
    unansweredOccurrences: current.stats.questionOccurrences,
    savedAnswers: state.decisions.length,
    expiredAnswers: state.decisions.filter((d) => d.expires < (state.at || now()).slice(0, 10)).length,
    packets: current.stats.packets,
    accounts: scopes.size,
    submitted: 0,
  };
  if (includeGroups) report.groups = { questions: grouped, practiceAccounts: [...scopes.values()] };
  if (current.stats.packets.stale)
    report.next.push('Regenerate only stale drafts and keep earlier versions.');
  if (current.stats.retainedWithChanges)
    report.next.push('Compare corrections to frozen attempts; do not retry.');
  if (current.questions.length)
    report.next.push('Ask once per decision group, with scope and affected jobs.');
  if (issues.review)
    report.next.push(
      'Separate missing listing evidence from role-specific checks. Do not ask the person to supply missing employer facts.'
    );
  if (issues.verification)
    report.next.push('Leave pending verifications in the queue and continue other jobs.');
  if (issues.reconcile || issues['verify-attempt'])
    report.next.push('Resolve uncertain outcomes before another attempt.');
  if (current.stats.prepared)
    report.next.push('Review eligible examples and prepare the highest-ranked folders.');
  if (!report.next.length) report.next.push('Inspect the shortlist and any eligibility holds.');
  return report;
}
