# Verification and release gates

See [V1 status and the 51-point evidence checker](release-v1.md). Warm a clean npm cache once with the locked `npm ci --ignore-scripts --no-audit --no-fund` before the offline package and installer tests. A cache miss is not permission to replace an existing workspace.

Run `npm ci --ignore-scripts` with Node 24.14+ and npm. The complete **source** distribution includes scripts, fixtures and tests. A production package intentionally omits the test harness and development dependencies. Executing this matrix does not involve an employer, a real application account, a mailbox or a paid model.

```sh
npm test
npm run check
node scripts/verify.mjs resume
node scripts/verify.mjs all --json > verification.local.json
```

The full run uses one bounded process per group, not one shared eight-minute limit. Every group must report its cases. The last command checks the [product contract](readiness.md) against actual named passing cases and implementation paths. Missing cases, unreferenced suites and broken implementation links fail the release. It also produces per-test receipts (group, file, case, state, duration) plus a distribution check. Use it instead of the other commands to get one machine-readable complete run. The runner fails on a missing or unregistered test suite, test failure, cancellation, skipped case, timeout or failed install check. Keep local receipts out of version control.

For a sustained disconnected check, `npm run practice -- 1000 4` prepares one fictional campaign in batches of 300, 300, 300 and 100 and inspects every form with at most four isolated contexts. Each fictional delivery plan still has a 300-record cap. The first batch leaves three unresolved receipts while the later batches continue. Restart, replay **every** plan, check the number of duplicate holds and then reconcile the three simulated exceptions. No candidate data, online forms, mailbox, passwords or live clients are used.

## Client checks

For a private test, try the [first prompt](../README.md#get-started) with a clean project and the agent you already use. Decline one review, reopen the same project and ask to continue. Check that the saved draft returns, that the person can correct it, and that the first PDF opens from the path reported in chat. Never test on another person's profile.

**Native plugin checks (macOS, 2026-12-26).** In disposable homes with network access blocked, the actual plugin managers in Claude Code 2.1.357 and Codex CLI 0.147.0 installed the local packages. Each reported the `sprintflare:sprintflare` Skill and 30 tools on first use. Codex app-server handled scripted cancellation and resumption, profile activation, two job reviews, two one-page PDFs and reuse. A different Codex thread in another folder got only a disconnected status; Claude did not load the local plugin in another folder. Removing and reinstalling the plugins preserved the test workspace. These checks used a fictional profile, no paid model turns and no personal client settings. They do **not** establish interactive approval in Claude, general desktop compatibility or live applications.

To repeat in fresh test accounts, follow the [native guide](plugins.md) for each client. Check source and scope in both managers, verify the live tag, restart, open another folder and verify isolation. Remove and re-add only the test entries. Compare the profile, posting IDs and PDF handles. The repository's offline tests deliberately do not change a developer's registered plugins.

**Project-only checks.** On 2026-12-26, in separate disposable macOS homes, Codex CLI 0.147.0 and Claude Code 2.1.357 each listed the Skill and 30 MCP tools. Codex used a test-only trusted project. Its app server handled cancellation, resumption, scripted profile and posting reviews and a checked PDF. Claude Code saw the project awaiting approval; its protocol check used the explicit project configuration in an isolated session. The installer test separately exercises that configuration through the MCP SDK with synthetic responses. No model conversation, real user approval, desktop UI or employer submission is implied. Rerun with actual testers before making broader claims.

## Reproduce the resume examples

In a clean **source** checkout with the locked dependencies installed, run `node scripts/showcase.mjs`, then `node scripts/media.mjs`. The first script renders eight one-page PDFs from fictional profiles, checks their page counts and rasterizes them under `docs/media/resumes/`. The second adds role labels and colored markers over actual excerpts for the README. Check the desktop and narrow crops against both full pages after any layout change. Neither script captures a client interface or uses a candidate workspace.

## Requirements and evidence

Each file below lives in `test` with the suffix `.test.mjs`. Run `node scripts/verify.mjs GROUP` to isolate a group. This table specifies the standard; it is not a claim that an unrun check passed.

| Group | Suite | What must hold |
| --- | --- | --- |
| sources | sources | MIT origin and exact vendored digests; ten public response shapes, fixed GET destinations, query filtering, state, pagination, bounded details and field schemas. Reject unsafe links, conflicting copies, hidden jobs and partial successes disguised as zero. Exercise SimplifyJobs lists and local JobPosting JSON-LD. |
| sources | history | Suppress historical URLs and employer requisitions; distinguish skip, uncertain attempt and reported application. Validate imports and revocation without publishing tracker data. |
| knowledge | knowledge | Cross-client SQLite state, source provenance, changed projects, implementation versus dependency, Git signal limits, guarded wording, approvals, transactions and invalidation. |
| knowledge | evidence | Pinned GitHub reads with a deterministic transport, author hints, operation templates, stale snapshots, disclosure limits, negative samples, selected local memory files and refusal after throttling. Actual network results need separate evidence. |
| knowledge | access | Strict, discovery and command-scoped continuous modes. Constrain parent grants, root replacement, exclusions, permissions, revocation, private work samples, evidence cards and measurements. |
| knowledge | questions | Group compatible paraphrases, not negations or incompatible horizons, seasons, hours, countries, destinations, currencies or constraints. Preserve conditional scope, date precision, expiry and previous approvals. |
| knowledge | background | Separate spoken from programming languages and pending from received recognition. No leaked internal, expired or unsupported evidence. Validate proficiency questions, form groups and stale proposals. |
| campaign | evaluation | Normalize all 11 professions, fallback and custom occupation. Exercise US, CA, GB and FR; check levels, geography, time, work mode, degrees, hard and soft salary floors, alternatives, coverage, and human-attention budget. |
| campaign | journey | Keep the five autonomy levels separate. Rehearse accountless, signed-in, verification, handoff, expired, disconnected and interrupted cases. No live adapter. |
| campaign | environment | Distinguish installation from declared authority. Scope identity to browser, tenant and expiry. Fallback, delayed fictional events, grant removal, dynamic fields and cross-client resumption. |
| campaign | delivery | Require unexpired local mandates, current fictional target and intact packet. Reject replay, duplicates, real targets and stale versions. Reconcile uncertain outcomes without resending. |
| campaign | pilot | Freeze decisions, split calibration and review sets, compare paired candidate time and blinded quality, reject missing or contaminated records. Synthetic examples cannot demonstrate real improvement. |
| resume | resume | Actual PDF text and raster output, three typographic styles, truthful and scoped writing, minimum size, safe failure on excess content, editable sources, answers and duplication. |
| resume | links | Compact visible labels with validated HTTPS targets and rectangles. Reject pasted or unsafe destinations, hidden changes and altered annotations. Check the PDF and source import. |
| resume | adaptation | One posting, three applicants; one person, different roles. Check reading order, verified distinctions and languages, profession, personal or approved organizational cues, contrast and affected versions only. |
| resume | composition | Six distinct **monochrome** bodies, equal approved content on the control, pairwise body-ink comparison, long lines and dates, independent entry style and spacing, bookmarked proof, reference proposals and stale-state rejection. |
| interfaces | cli | Actual subprocesses in paths with spaces; private profiles, approvals, config snippets, design trials, portable export, Skill metadata and no real submission command. |
| interfaces | mcp | Independent stdio client negotiation, prompts, schemas, core and optional tools, context and candidate-owned memory. Native inline elicitation tests use a test client, not a real person's approval. |
| interfaces | studio | Test loopback token, Host, Origin and revision checks, inert markup, normal navigation, draft access, approvals, six actual previews, adjustment and reset at desktop and narrow widths. Stage an MCP lead, review it locally, observe the new queue, preview a manual posting, reject stale saves and protect edits while another client writes. |
| harness | harness | Test worker contention, stale writes, changed inputs, lease loss, packet failures, explicit retry, corrections and replay without moving a fixed selection. |
| harness | hosts | Generate nine private kits, check process arguments, read-only storage, workspace binding, capability opt-ins, cross-process recovery and Skill tool references. |
| harness | plugins | Bind each native catalog to the checked workspace and folder. Test permission flags, a conflicting manager, edited or injected files, a replaced folder and the real stdio response outside it. No personal client settings. |
| harness | first-use | Exercise the actual stdio server with controlled native replies: checks, consent, cancellation, corrections, competing hosts, changed content, lost storage, identity pinning, activation, a one-page packet and separate history. No live UI or model is required. |
| harness | onboarding | Exercise first-use staging, conflict, local rejection and activation across clients. Check every section of the private profile at wide and narrow widths. |
| simulation | adversarial | Reject malicious strings in fields, metadata, encodings and comments; isolate suspicious content from trusted operations. |
| simulation | browser-forms | Exercise disconnected pages using text, choices, required controls, local file bytes, conditions and multi-step flows. These are synthetic shapes, not replicas of commercial portals. |
| simulation | scale | Check known answers, skipped options, duplicate suppression, isolation of exceptions, deterministic replay, cost counters and bounds at 1, 10, 50, 100, 300 and 1,000. |
| verification | integration | Follow a 30-role correction, frozen history, affected packet versions, file damage, outcome and effort denominators, input origins and a disconnected browser-to-receipt exercise. |
| verification | scripts/check-release.mjs | Pack an allowlisted production distribution, unpack in a separate directory, install from the lock offline, exercise the CLI, a human approval, verified PDF, comparison books and a fresh MCP client. |

## Independent loads

- `npm run bench` runs the fast **triage** and replay checks. In the qualified 300-case control, the two repeated questions were deliberately constructed to be compatible. Do not generalize this compression ratio to ordinary campaigns.
- `node scripts/bench.mjs --pdfs 1000` is a **different** workload. It varies role examples, paper, visual preferences, lists and order. Geometry signatures count distinct rounded placements of sections and rows, date and affiliation positions, and body size. No color, contact or identity string enters that signature. This is neither a uniqueness guarantee nor a preference study. Inspect the actual PDF controls with `npm run compare` and `designs JOB_ID --monochrome`.
- `node scripts/bench.mjs --shapes` keeps one candidate, one role, monochrome ink, type family, paper and list style fixed. It tests 6 bodies × 4 entry styles × 3 spacings. The counts exclude any variant that changed the editable copy or omitted evidence. Body grids use 4-point cells below the header; the stricter row-arrangement count ignores line wrapping and spacing changes. Neither number measures aesthetic preference.
- `npm run practice -- 300` uses 300 **fictional** listings, four role variants and 11 synthetic form layouts in a disconnected browser. It verifies attachment bytes, the waiting case, restarts, duplicate suppression and delayed fiction-only receipts. The process peak is for Node, not the full Chrome process tree. There are no provider calls in these loads. Host inference costs, wall-clock candidate effort and real outcome quality remain unknown.
- Compare `npm run practice -- 300 1` and `npm run practice -- 300 4` on the same machine. The last argument caps simultaneous disconnected contexts (1–4). Each context checks the posting ID before and after blur, every settled value, optional skips and its own in-memory attachment. `forms.elapsedMs` covers only the browser loop, `forms.peakContexts` reports actual open contexts, and `timings.completed` includes local document work and fictional reconciliation. Neither metric predicts throughput on real portals.
- `npm run parallel -- 1000 4` runs four local protocol clients over one private fictional campaign. It checks a deliberate restart, file digests and answer values, optional-field skips, completed replay, absence of duplicate versions and lease cleanup. It does not model unrelated concurrent users or a network service.
- Read [the paired pilot](pilot.md) before measuring human benefit. Do not invent candidate preferences, advance through a real form to collect evidence or count a rehearsal as a confirmed application.

## Dependencies and provenance

- Use a locally installed Chrome or Chromium. If needed point `SPRINTFLARE_CHROMIUM` at a trusted executable. Use an npm cache warmed by the initial install, and provide `tar`. A cold offline cache is not an installable package source.
- Run `node scripts/vendor.mjs /path/to/career-ops --check` against the [pinned reference](../THIRD_PARTY_NOTICES.md). The check does not rewrite the selection. Test new provider fixtures separately from any authorized public GET trial.
- `npm audit` is an optional, time-specific network check of dependency advisories. It is not an application security guarantee. Lockfile integrity and local access controls are not a substitute for private storage.
- Host snippet checks are not a certification of a host version or an actual model run. Inspect runtime permissions and retest each host you intend to use. Never bypass protections to turn a blocked test into a pass.
