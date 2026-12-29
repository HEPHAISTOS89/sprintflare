#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { assert, loadJson, safeMessage } from '../src/common/safety.mjs';
import { clientConfig, validateFlags } from '../src/interfaces/config.mjs';
import { Workspace } from '../src/campaign/workspace.mjs';
import { onboardingReview, decideProfile, isOnboarding, reviewDates, suggestDates } from '../src/profile/onboarding.mjs';
import { screening } from '../src/campaign/screening.mjs';
import { safeOverview, safeDetail } from '../src/campaign/engine.mjs';
import {
  replayBoard,
  readLeadList,
  discoverLeads,
  PROVIDERS,
  LIVE,
} from '../src/discovery/boards.mjs';
import { collectBoards } from '../src/discovery/collection.mjs';
import { catalog, searchPlan, collectMap } from '../src/discovery/sources.mjs';
import { boardPlan } from '../src/discovery/plan.mjs';
import { readHistory } from '../src/discovery/history.mjs';
import { importListings, listingLink } from '../src/discovery/jobs.mjs';
import { discoverRoots } from '../src/profile/projects.mjs';
import { intake } from '../src/profile/intake.mjs';
import { resumeCampaign } from '../src/campaign/execution.mjs';
import { planFormWave } from '../src/campaign/form-wave.mjs';
import { reviewAnnualBasePay } from '../src/campaign/pay.mjs';
import { environment, realm, hostInventory } from '../src/simulation/environment.mjs';

const help = [
  'Sprintflare • local career intelligence and simulation, v0.1.0',
  'Usage: sprintflare COMMAND [args] [--home PRIVATE_DIRECTORY]',
  '',
  'Start in your agent: setup CLIENT --onboard --in-chat --home DIR',
  'Optional existing campaign: setup CLIENT --personal-review --home DIR',
  '',
  'Try it',
  '  demo                                           Create or reopen a fictional campaign',
  '  plan-forms FILE                                Stateless form review advice; no portal action',
  '  review-pay FILE [--private]                    Check a scoped, required annual base amount offline',
  '  mcp [--read-only] [--github FILE] [--host-memory FILE] [--boards FILE] [--lead-list internships|graduates] [--allow-public] [--share-evidence] [--share-postings] [--allow-refresh] [--inline-review] [--personal-review] [--host-browser] [--career-twin] [--allow-import]',
  '  schema profile|policy|jobs|boards|github|host-memory|capabilities|proposal|events|observations|measurement|history|mandate|receipt|votes|comparison',
  '  config CLIENT [--bind] [--read-only]             Print a local host configuration only',
  '  setup [CLIENT|all] [NEW_DIRECTORY] [--read-only]       Check the bridge and build a private connection kit',
  '  setup CLIENT --onboard [--in-chat] --home DIR     Stage one profile; opt into private review by this trusted client',
  '  onboarding [--private]                          Inspect a first-use proposal in a trusted terminal',
  '  suggest-dates FILE                             Stage an entry date correction; no replacement',
  '  review-dates ID apply|dismiss --confirm         Personally resolve a pending correction only',
  '  onboarding ID accept|reject --confirm           Personally activate or discard the exact draft',
  '    Clients: codex|claude|claude-desktop|cursor|gemini|copilot|vscode|opencode|json',
  '    setup uses fictional data unless --home or SPRINTFLARE_HOME selects an initialized workspace.',
  '  chrome-kit NEW_ABSOLUTE_DIR --home DIR         Stage a private Chrome kit without installing it',
  '  browser-request ID ACTION --home DIR            Queue inspect, scan, fill_form, validate_application, submit_application or cancel',
  '  browser-status ID --home DIR                    Read review status without opening a browser',
  '  connect-codex KIT --home DIR --host CODEX_PATH --confirm  Register one approved personal Codex connection',
  '  check-install CLIENT|all KIT_DIR --home DIR     Recheck a first-use install, even after profile approval',
  '  doctor [--host FILE]                           Detect installations and preview host tools',
  '',
  'Set up a private workspace',
  '  taste FILE [--role CODE]                       Propose visual preferences from a reference PDF',
  '  intake FILE [--private]                        Inspect resume or profile export, no import',
  '  document ID FILE [--kind TYPE] --confirm       Bind a static work sample without keeping its text',
  '  init --profile FILE [--policy FILE] --confirm  Approve a candidate and search policy',
  '  export-profile NEW_DIRECTORY --confirm          Save a private copy of profile and policy only',
  '  policy FILE --confirm                          Change campaign rules',
  '  context [JOB_ID] [--host FILE] [--private]      Reconcile capabilities, active memory and exceptions',
  '  practice-plan [--limit 10]                     Prepare a time-limited fictional mandate',
  '  practice-delivery FILE --confirm               Simulate final outcomes for reviewed fictional packets',
  '  practice-report                                Inspect fictional receipts and unresolved attempts',
  '  practice-receipt FILE --confirm                Reconcile an exact delayed fictional receipt',
  '  practice-mail JOB_ID EVENT --confirm            Deliver a synthetic, typed event only',
  '  capabilities FILE --confirm                    Approve a credential-free host manifest',
  '  access [strict|discovery|continuous] [--confirm] Inspect or set project access',
  '  grant ID DIRECTORY [--exclude-file FILE] --confirm   Authorize a dedicated project parent',
  '  revoke ID --confirm                             Remove one folder grant and its index',
  '  roots DIRECTORY                                Discover project names below a chosen folder',
  '  index ID DIRECTORY [--author-file FILE] --confirm',
  '  refresh                                        Refresh previously registered roots only',
  '  card PROJECT_ID [JOB_ID] [--private]          Map a project to a role; distinguish observed and proven',
  '  measure FILE --confirm                         Verify supplied sample arithmetic; no code execution',
  '  projects [--private]                           Summaries, optional local file references',
  '',
  'Find jobs',
  '  catalog [--query NAME] | search-plan | map --map-plan FILE --allow-public',
  '  scan --boards FILE --allow-public [--query TEXT] [--keywords TEXT] [--pages 2] [--limit 100] [--details 0] [--questions 0]',
  '  leads internships|graduates --allow-public       Read a public SimplifyJobs list',
  '  board-plan [--limit 10]                        Suggest public boards for local lead review. No network.',
  '  leads FILE                                      Import an authorized list snapshot instead',
  '  archive FILE --confirm                          Suppress known past URLs and requisitions',
  '  import FILE [--replace --confirm]              Local CSV/JSON, .jsonld JobPosting, or TXT public links',
  '  replay FILE                                    Local [board, snapshot] pair, no network',
  '  list [--limit N] [--offset N] [--status STATE] [--band BAND] [--query TEXT]',
  '  inspect JOB_ID [--private]                     Evidence, requirements, stopping point',
  '  track JOB_ID active|skip|already-applied --confirm',
  '',
  'Prepare, never submit',
  '  run                                            Rehearse and save progress',
  '  preflight JOB_ID --confirm                     Include local field questions for a role on hold',
  '  screening [--lane check|source|duplicate]       Group posting gaps separately from personal questions',
  '  questions                                      Show repeated questions once per meaning',
  '  impact FILE                                    Preview decision effects without recording answers',
  '  answer FILE --confirm [--revision N]            Approve a JSON answer array',
  '  suggest FILE                                   Propose one host-memory change',
  '  proposals                                      Read local proposals for manual review',
  '  review-set FILE --confirm                      Accept explicitly reviewed profile proposal IDs together',
  '  review ID accept|reject --confirm               Resolve a proposal locally',
  '  memory [--private]                             Review stored context',
  '  forget decisions|proposals|projects|documents|metrics|jobs|archive ID --confirm',
  '  designs JOB_ID [--directions recommended|all|NAME,NAME] [--monochrome]   Compare private previews',
  '    [--header-from NAME] [--type-from NAME] [--entries-from NAME] [--sections-from NAME]',
  '    [--style TYPE] [--entry-style TYPE] [--spacing TYPE] [--list TYPE] [--paper SIZE] [--color NAME] [--inspiration SOURCE]',
  '  outline JOB_ID                                 Explain the person- and role-specific reading order',
  '  brief JOB_ID --private                         Review supported wording and answer drafts',
  '  resume JOB_ID                                  Save a versioned packet with verified PDF',
  '  diff JOB_ID                                     Compare the two latest verified packets without values',
  '  versions JOB_ID                                Check file integrity and earlier versions',
  '  batch [--limit 5] [--offset 0]                 Save a fixed page of ranked drafts',
  '  resume-campaign [--limit 50] [--offset 0]       Access lanes, next steps and protected history; no dispatch',
  '  queue [--status ready|active|blocked]          Inspect the durable draft work queue',
  '  prepare-next [--limit 5 | --selection FILE]    Claim missing and stale packets, optionally pin queue IDs',
  '  retry JOB_ID --confirm                          Release an interrupted or failed draft after review',
  '  record FILE --confirm                          Log local candidate reports or time, not portal actions',
  '  progress                                       Show candidate-reported metrics with denominators',
  '  observe FILE --confirm                          Reconcile reviewed, bound external host reports locally',
  '  observed [ID]                                  Read separate host report counts or a listing status',
  '  pilot-pool                                     Inspect unranked candidates for a paired trial',
  '  pilot-plan FILE --confirm                      Freeze 30 preferences before tuning on 10',
  '  pilot [FILE]                                   Get a run ID, or assess timed, blinded reviews on 20',
  '  history                                        Check the local operation journal',
  '',
  'Default: SPRINTFLARE_HOME or .sprintflare. Keep real profiles separate from demo.',
  'No send, sign-in, account creation or access to stored passwords is implemented.',
].join('\n');
const options = Object.fromEntries([
  ...[
    'workspace-id',
    'plugin-scope',
    'plugin-folder',
    'role',
    'style',
    'directions', 'header-from', 'type-from', 'entries-from', 'sections-from',
    'entry-style',
    'spacing',
    'list',
    'paper',
    'color',
    'inspiration',
    'home',
    'handoff',
    'profile',
    'policy',
    'boards',
    'github',
    'host-memory',
    'lead-list', 'map-plan', 'origin',
    'query',
    'keywords',
    'limit',
    'offset',
    'revision',
    'selection',
    'pages',
    'details',
    'questions',
    'status',
    'band',
    'lane',
    'author-file',
    'exclude-file',
    'host',
    'kind',
  ].map((k) => [k, { type: 'string' }]),
  ...[
    'bind',
    'onboard',
    'in-chat',
    'read-only',
    'monochrome',
    'allow-public',
    'inline-review',
    'personal-review',
    'host-browser',
    'career-twin',
    'allow-import',
    'share-evidence',
    'share-postings',
    'allow-refresh',
    'confirm',
    'private',
    'replace',
    'help',
    'version',
  ].map((k) => [k, { type: 'boolean' }]),
]);
const read = (path) => {
  assert(path, 'Specify a JSON file.');
  return loadJson(resolve(path), 24_000_000);
};
const integer = (v, fallback) => (v === undefined ? fallback : Number(v));
const print = (value) => console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));

async function main() {
  const {
    positionals: [command, a, b, ...extra],
    values: v,
  } = parseArgs({ allowPositionals: true, options });
  if (v.version) return print('0.1.0');
  if (!command || v.help || command === 'help') return print(help);
  assert(!extra.length, 'Unexpected positional arguments.');
  if (v.handoff !== undefined)
    assert(v.home && v.handoff && ((command === 'studio' && !a) ||
      (v['in-chat'] && ['setup', 'check-install', 'connect-codex', 'mcp'].includes(command))),
      'History needs an individually selected file and a supported personal review connection.');
  if (v['workspace-id'] !== undefined)
    assert(
      command === 'mcp' && /^[a-f0-9]{32}$/.test(v['workspace-id']),
      'Expected a valid MCP workspace binding.'
    );
  if (v.revision !== undefined)
    assert(
      command === 'answer' &&
        /^(?:0|[1-9]\d*)$/.test(v.revision) &&
        Number.isSafeInteger(Number(v.revision)),
      'Specify a valid preview revision for answer.'
    );
  if (v.selection !== undefined)
    assert(command === 'prepare-next' && !!v.selection, 'Use --selection FILE with prepare-next.');
  if (v['personal-review'])
    assert(v.home && (command==='setup' || (command==='config' && v.bind) || (command==='mcp' && v['workspace-id'])) && !v.onboard && !v['read-only'],
      'Personal review needs a bound writable campaign. For first use choose in-chat setup.');
  if (v['host-browser'])
    assert(v.home && (command==='setup' || (command==='config' && v.bind) || (command==='mcp' && v['workspace-id'])) && !v.onboard && !v['read-only'],
      'Host browser execution needs a bound writable personal campaign.');
  if (v['career-twin'])
    assert(v.home && (command==='setup' || (command==='config' && v.bind) || (command==='mcp' && v['workspace-id'])) && !v.onboard && !v['read-only'],
      'Career Twin sync needs a bound writable personal campaign.');
  if (v['in-chat'])
    assert(['check-install', 'connect-codex'].includes(command) ||
      (v.onboard && ['setup', 'mcp'].includes(command)),
      'In-chat review is only for a trusted first-use client.');
  if (v.onboard)
    assert(
      (command === 'setup' && v.home) || (command === 'mcp' && v.home && v['workspace-id']),
      'Use setup --onboard with --home and an explicit private path.'
    );
  if (v.github !== undefined)
    assert(
      ['config', 'setup', 'mcp'].includes(command) && !!v.github,
      'Use --github FILE with setup, a bound config or mcp.'
    );
  if (v['host-memory'] !== undefined)
    assert(
      ['config', 'setup', 'mcp'].includes(command) && !!v['host-memory'],
      'Use --host-memory FILE with setup, a bound config or mcp.'
    );
  if (v.bind) assert(['config', 'setup'].includes(command), 'Use --bind with config or setup.');
  if (v['read-only'])
    assert(['config', 'setup', 'mcp'].includes(command), 'Use --read-only with config, setup or mcp.');
  if (command === 'mcp') validateFlags(v);
  if (v['plugin-folder'] !== undefined)
    assert(command === 'check-install' && v['plugin-folder'] && v['in-chat'] && !v.handoff &&
      ['codex', 'claude'].includes(a), 'A native plugin check needs one trusted local client.');
  if (v['plugin-scope'] !== undefined) {
    assert(command === 'mcp' && v['in-chat'] && v.onboard && !v.handoff &&
      /^[a-f0-9]{64}$/.test(v['plugin-scope']), 'A native plugin requires a bound first-use connection.');
    const { matchesPluginScope, disconnectedPlugin } = await import('../src/interfaces/plugin-scope.mjs');
    if (!matchesPluginScope(v['plugin-scope'])) return disconnectedPlugin();
  }
  if(command==='catalog')return print(catalog({query:v.query,limit:integer(v.limit,10),offset:integer(v.offset,0)}));
  if (command === 'chrome-kit') {
    assert(a && !b && v.home, 'Use chrome-kit NEW_DIRECTORY --home DIR.');
    const { createChromeKit } = await import('../src/browser/kit.mjs');
    return print(createChromeKit(v.home, a));
  }
  if (['browser-request', 'browser-status'].includes(command)) {
    const status = command === 'browser-status';
    assert(v.home && /^[a-f0-9]{24}$/.test(a) && (status ? !b : b), 'Expected an ID, action where applicable, and explicit --home.');
    const { browserStatus, requestBrowser, cancelBrowser } = await import('../src/browser/requests.mjs');
    const { id } = (await import('../src/interfaces/config.mjs')).bindWorkspace(v.home);
    const w = new Workspace(v.home, { expectedWorkspace: id, readOnly: status });
    try {
      return print(status ? browserStatus(w, a) : b === 'cancel' ? cancelBrowser(w, a) : requestBrowser(w, a, b));
    } finally { w.close(); }
  }
  if (command === 'connect-codex') {
    assert(!b, 'Use one Codex kit directory.');
    const { connectCodex } = await import('../src/interfaces/codex.mjs');
    return print(await connectCodex(a, v.home, v.host, v.confirm, !!v['in-chat'], v.handoff));
  }
  if (command === 'check-install') {
    assert(a && b && v.home, 'Use check-install CLIENT|all KIT_DIR --home DIR.');
    const { checkInstall } = await import('../src/interfaces/setup.mjs');
    return print(await checkInstall(a, b, v.home, !!v['in-chat'], v.handoff, v['plugin-folder']));
  }
  if (command === 'setup') {
    const { setupClient } = await import('../src/interfaces/setup.mjs');
    return print(await setupClient(a, b, v.home || process.env.SPRINTFLARE_HOME, v));
  }
  if (command === 'schema') {
    const { inputSchema } = await import('../src/interfaces/schemas.mjs');
    return print(inputSchema(a));
  }
  if (command === 'config')
    return print(clientConfig(a, v.home || process.env.SPRINTFLARE_HOME || '.sprintflare', v));
  if (command === 'plan-forms') return print(planFormWave(read(a)));
  if (command === 'review-pay') return print(reviewAnnualBasePay(read(a), v.private));
  if (command === 'roots') {
    assert(a, 'Specify one dedicated project directory.');
    return print(discoverRoots(a));
  }
  if (command === 'intake') {
    assert(a, 'Specify a local file.');
    return print(await intake(a, { includeText: !!v.private }));
  }
  if (command === 'doctor' && v.host)
    return print({
      version: process.version,
      environment: environment(hostInventory(read(v.host))),
      saved: false,
    });
  if (command === 'doctor' && !v.home && !process.env.SPRINTFLARE_HOME)
    return print({
      version: process.version,
      environment: environment(),
      readOnly: LIVE, experimental:['personio'],
      snapshotOnly: PROVIDERS.filter((s) => !LIVE.includes(s)),
      modelRequired: false,
    });
  const w = new Workspace(
    command === 'preview'
      ? resolve(v.home || process.env.SPRINTFLARE_HOME || '.sprintflare', 'example')
      : v.home,
    { readOnly: !!v['read-only'], expectedWorkspace: v['workspace-id'],
      releaseWhenIdle: command === 'mcp' && !!v['workspace-id'],
      waitForStorage: command === 'mcp' && !!v.onboard }
  );
  let keep = false;
  const browse = {
    limit: integer(v.limit, 50),
    offset: integer(v.offset, 0),
    status: v.status,
    band: v.band,
    query: v.query,
  };
  const batch = () => w.run({ persist: false });
  try {
    switch (command) {
      case 'demo':
        w.demo();
        return print(safeOverview(w.run(), { limit: 6 }));
      case 'doctor':
        return print({
          version: process.version,
          environment: environment(w.state().caps),
          readOnly: LIVE, experimental:['personio'],
          snapshotOnly: PROVIDERS.filter((s) => !LIVE.includes(s)),
          modelRequired: false,
        });
      case 'onboarding':
        return print(a || b ? decideProfile(w.db, a, b, v.confirm) : onboardingReview(w.db, !!v.private));
      case 'suggest-dates':
        assert(!b && !v.confirm, 'A date suggestion cannot include a decision.');
        return print(suggestDates(w.db, read(a)));
      case 'review-dates':
        return print(reviewDates(w.db, a, b, v.confirm));
      case 'init':
        return print(
          w.setup(read(v.profile), v.policy ? read(v.policy) : w.db.get('policy') || {}, v.confirm)
        );
      case 'taste':
        return print(await w.taste(a, v.role));
      case 'document':
        return print(await w.document(a, b, { kind: v.kind, confirm: v.confirm }));
      case 'policy':
        return print(w.policy(read(a), v.confirm));
      case 'context':
        return print(
          w.context({
            preview: v.host ? hostInventory(read(v.host)) : undefined,
            posting: a,
            includeGroups: !!v.private,
          })
        );
      case 'practice-plan':
        return print(w.practicePlan(integer(v.limit, 10)));
      case 'practice-delivery':
        return print(w.practiceDelivery(read(a), v.confirm));
      case 'practice-report':
        return print(w.practiceReport());
      case 'practice-receipt':
        return print(w.practiceReceipt(read(a), v.confirm));
      case 'practice-mail':
        return print(w.practiceMail(a, b, v.confirm));
      case 'capabilities':
        return print(w.capabilities(read(a), v.confirm));
      case 'access':
        return print(w.access(a, v.confirm));
      case 'grant': {
        assert(a && b, 'Specify a grant ID and dedicated project parent.');
        return print(
          w.grant(a, b, { confirm: v.confirm, excluded: v['exclude-file'] ? read(v['exclude-file']) : [] })
        );
      }
      case 'revoke':
        return print(w.revoke(a, v.confirm));
      case 'index': {
        assert(a && b && v.confirm, 'Use index ID DIRECTORY --confirm.');
        const authorEmail = v['author-file'] ? read(v['author-file']).authorEmail : undefined;
        return print(w.project(a, b, { authorEmail, confirm: v.confirm }));
      }
      case 'refresh':
        return print(w.refresh());
      case 'card':
        return print(w.card(a, b, !!v.private));
      case 'measure':
        return print(w.measure(read(a), v.confirm));
      case 'projects':
        return print(w.projects(!!v.private));
      case 'sources': return print(w.sources());
      case 'search-plan': return print(searchPlan(w.db.get('policy')||{}));
      case 'map':
        assert(v['allow-public'] && v['map-plan'],'Approve a public Map plan.');
        return print(await collectMap(w,read(v['map-plan'])));
      case 'scan': {
        assert(v['allow-public'], 'Pass --allow-public to request approved public boards.');
        assert(w.db.get('profile') && !w.db.get('demo'), 'Initialize a private, non-demo workspace.');
        const metrics = await collectBoards(w,read(v.boards), {
          query: v.query,
          keywords: v.keywords,
          limit: integer(v.limit, 100),
          pages: integer(v.pages, 2),
          details: integer(v.details, 0),
          questionSets: integer(v.questions, 0),
        });
        print(metrics);
        if (metrics.boards.some((b) => b.error)) process.exitCode = 2;
        return;
      }
      case 'board-plan':
        return print(
          boardPlan(
            w.db.values('jobs').filter((j) => j.provider === 'simplify-list'),
            { limit: integer(v.limit, 10) }
          )
        );
      case 'leads': {
        assert(w.db.get('profile') && !w.db.get('demo'), 'Initialize a private, non-demo workspace.');
        const opts = { query: v.query, limit: integer(v.limit, 100) };
        const online = ['internships', 'graduates'].includes(a);
        assert(!online || v['allow-public'], 'Use --allow-public for a live list.');
        const { jobs, ...stats } = online ? await discoverLeads(a, opts) : readLeadList(read(a), opts);
        return print({ ...stats, imported: w.ingest(jobs) });
      }
      case 'archive':
        return print(w.archive(readHistory(a), v.confirm));
      case 'import': {
        assert(a, 'Specify a local CSV, TXT or JSON file.');
        assert(!v.replace || v.confirm, 'Review the changed listings and use --replace --confirm.');
        return print(w.ingest(importListings(a,v.origin), { replace: v.replace }));
      }
      case 'replay': {
        const [spec, doc] = read(a);
        const { jobs, failures } = await replayBoard(spec, doc);
        return print({ imported: w.ingest(jobs), failures });
      }
      case 'list':
        return print(safeOverview(batch(), browse));
      case 'inspect': {
        const item = batch().results.find((r) => r.id === a);
        assert(item, 'Unknown posting.');
        const job = w.db.get('jobs', a);
        const more =
          item.band === 'quarantine'
            ? {}
            : {
                publicLink: listingLink(job),
                realm: realm(job),
                observed: job.seenAt,
                ...(v.private ? { untrustedListing: job.description } : {}),
              };
        return print({
          ...safeDetail(item),
          ...more,
          ...(v.private && item.band !== 'quarantine' ? { origins: w.origins(a) } : {}),
        });
      }
      case 'track':
        return print(w.track(a, b, v.confirm));
      case 'run': {
        if (v['allow-refresh']) w.refresh();
        const run = w.run({ autoRefresh: !v['allow-refresh'] });
        return print({ ...run.stats, reuse: run.reuse });
      }
      case 'preflight':
        return print(w.preflight(a, v.confirm));
      case 'screening':
        return print(
          screening(batch(), { limit: integer(v.limit, 20), offset: integer(v.offset, 0), lane: v.lane })
        );
      case 'questions':
        return print(batch().questions);
      case 'impact':
        return print(w.impact(read(a)));
      case 'answer':
        return print(w.answer(read(a), v.confirm, integer(v.revision, null)));
      case 'suggest':
        return print(w.propose(read(a)));
      case 'proposals':
        return print(w.proposals());
      case 'review-set':
        return print(w.reviewSet(read(a), v.confirm));
      case 'review':
        return print(w.review(a, b, v.confirm));
      case 'memory':
        return print({ ...w.memory(), ...(v.private ? { confirmedAnswers: w.state().decisions } : {}) });
      case 'forget':
        return print(w.forget(a, b, v.confirm));
      case 'designs': {
        const trial = Object.fromEntries(
          ['header-from', 'type-from', 'entries-from', 'sections-from', 'style', 'entry-style', 'spacing', 'list', 'paper', 'color', 'inspiration']
            .filter((k) => v[k] !== undefined)
            .map((k) => [k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v[k]])
        );
        const directions = ['all','recommended'].includes(v.directions) ? v.directions : v.directions?.split(',');
        return print(await w.designs(a, { monochrome: !!v.monochrome, trial, directions }));
      }
      case 'outline':
        return print(w.outline(a));
      case 'brief':
        assert(v.private, 'Use --private for candidate excerpts.');
        return print(w.writing(a));
      case 'resume':
        return print(await w.resume(a));
      case 'export-profile':
        return print(w.exportProfile(a, v.confirm));
      case 'diff':
        return print(w.difference(a));
      case 'versions':
        return print(w.versions(a));
      case 'resume-campaign':
        return print(resumeCampaign(w, { limit: integer(v.limit, 50), offset: integer(v.offset, 0) }));
      case 'queue':
        return print(
          w.queue({ limit: integer(v.limit, 20), offset: integer(v.offset, 0), status: v.status })
        );
      case 'prepare-next':
        assert(v.offset === undefined, 'prepare-next resumes automatically. Use batch for an offset.');
        if (v.selection) {
          const selected = read(v.selection);
          assert(
            selected && typeof selected === 'object' && selected.selection && v.limit === undefined,
            'Supply a saved queue page without an additional limit.'
          );
          return print(await w.prepareNext(undefined, { selection: selected.selection }));
        }
        return print(await w.prepareNext(integer(v.limit, 5)));
      case 'retry':
        return print(w.retryDraft(a, v.confirm));
      case 'batch':
        return print(await w.batchResumes(integer(v.limit, 5), { offset: integer(v.offset, 0) }));
      case 'record':
        return print(w.record(read(a), v.confirm));
      case 'observe':
        assert(!b, 'Use one reviewed host report file.');
        return print(w.observe(read(a), v.confirm));
      case 'observed':
        assert(!b, 'Use at most one listing ID.');
        return print({ workspace: w.db.workspaceId, ...w.observed(a) });
      case 'progress':
        return print(w.progress());
      case 'pilot-pool':
        return print(w.pilotPool());
      case 'pilot-plan':
        return print(w.planPilot(read(a), v.confirm));
      case 'pilot':
        return print(w.pilot(a ? read(a) : undefined));
      case 'history':
        return print(w.db.journal());
      case 'mcp': {
        assert(
          (!v.boards && !v['lead-list'] && !v['map-plan']) || v['allow-public'],
          'Authorize a board list with --allow-public.'
        );
        const { serveMcp } = await import('../src/interfaces/mcp.mjs');
        await serveMcp(w, {
          bound: !!v['workspace-id'],
          onboard: !!v.onboard,
          inChat: !!v['in-chat'],
          historySource: v.handoff ? () => loadJson(resolve(v.handoff)) : null,
          allowImport: !!v['allow-import'],
          inlineReview: !!v['inline-review'],
          personal: !!v['personal-review'],
          hostBrowser: !!v['host-browser'],
          careerTwin: !!v['career-twin'],
          questionSets: integer(v.questions, 0),
          boardPages: integer(v.pages, 1),
          boardDetails: integer(v.details, 0),
          leadList: v['lead-list'],
          mapInput:v['map-plan']?read(v['map-plan']):null,
          github: v.github ? read(v.github) : null,
          hostMemory: v['host-memory'] ? read(v['host-memory']) : null,
          boards: v.boards ? read(v.boards) : [],
          shareEvidence: !!v['share-evidence'],
          sharePostings: !!v['share-postings'],
          allowRefresh: !!v['allow-refresh'],
        });
        keep = true;
        return;
      }
      case 'preview':
      case 'studio': {
        if (command === 'preview') {
          w.demo();
          w.run();
        }
        assert(w.db.get('profile') || isOnboarding(w.db), 'Run demo, init or setup --onboard first.');
        const { serveStudio } = await import('../src/interfaces/studio.mjs');
        const studio = await serveStudio(w, v.handoff ? { handoff: loadJson(resolve(v.handoff)) } : {});
        keep = true;
        print(
          'Open this private, local link in your browser. Do not share it. Press Ctrl+C to stop.\n' +
            studio.url
        );
        const stop = () => {
          studio.close();
          w.close();
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
        return;
      }
      default:
        throw new Error('Unknown command. Use sprintflare help.');
    }
  } finally {
    if (!keep) w.close();
  }
}
main().catch((err) => {
  console.error('Sprintflare: ' + safeMessage(err));
  process.exitCode = 1;
});
