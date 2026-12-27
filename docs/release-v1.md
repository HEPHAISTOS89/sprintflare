# V1 · Private reviewed preparation

Scope: candidate-controlled research, local ranking, draft preparation and review. **No autonomous live sends, real registrations, private mailbox reads or public distribution.** No new developer keys. Read [search limits](discovery.md), [setup](install.md) and [pilot design](pilot.md). Release identifier: the Git commit containing this file, not just the package version. Comparison: `0bcabf2c8b79a255ca668c32ff46c51869202304`, schema 1 unchanged. Isolated test data only. Roll back by using the prior trusted checkout with a separate workspace; never demote, overwrite, reinitialize or auto-replay private history.

**How to read this table.** PASS means the bounded engineering behavior, not live effectiveness. PARTIAL and OPEN are not checked. The last column matches executable test-name prefixes. `node scripts/verify.mjs all --json > /private/checks.json` runs all suites and the package check; `node scripts/check-v1.mjs /private/checks.json` maps those receipts to this checklist. It cannot sign off on human observations, CLI host trust, current network availability or improvements over human work. The existing 73-row contract is separate.

| ID | State | What was checked / evidence boundary | Test name starts with |
| --- | --- | --- | --- |
| A01 | PASS | Clean private main, locked production install in a fresh path, no user DB migration; fail closed on binding mismatch. | bound paths fail closed |
| A02 | PASS | Frozen four-response replay below; hash-checked ranks, holds, chosen IDs and limitations. | all ten provider parsers |
| A03 | PASS | U joins labels, on-time review, authority and current artifact once; missing labels stay unknown. | useful throughput joins |
| A04 | PASS | All eleven 10-of-20 overlaps yield 0–10; stale, revised, unverifiable and late acceptances removed. | useful throughput joins |
| A05 | PASS | Matched budget limits, missing baseline, incident veto, quality and time accounting. | missing baseline, declines |
| B01 | PASS | Local snapshot, source version, withdrawn routes omitted on refresh; versioned rebuild/rollback procedure in discovery guide. | B01 B02 |
| B02 | PASS | 24,133 base + 4,341 experimental pointers; separate attribution, license and route checks. | B01 B02 |
| B03 | PARTIAL | Five base readers returned public data. Workday sitemap/identity exercised locally; live robots request throttled (429). No retry or live detail claim. | Public Workday uses |
| B04 | PASS | Map fixed search and ID recheck through stdio; no profile input. Disabled, missing, invalid, throttled paths covered. | B04 Map; G01 G02 |
| B05 | PASS | Personio sample feed over stdio; translations, visibility, unknown state, missing fields, malicious and malformed XML. | B05 Personio |
| B06 | PASS | Offline, origin-bound sitemaps, RSS, Atom and HTML/JSON-LD. Never follow links. No general web crawler. | B06 B07 |
| B07 | PASS | TXT, JSON, CSV, lists and shared links normalize to the same identity; no mailbox grant. | SimplifyJobs public-list; B06 B07 |
| B08 | PASS | Separate engineering, product and accounting plans; no GitHub requirement. Adjacent titles are hints only. | B08 search hints |
| B09 | PASS | 30-board fair rotation, bounded waves, shared request/detail caps, one request in flight. | B09 B10 |
| B10 | PASS | Restart, transactional cursor, cached records, partial results, failed revision race and throttle. No scheduler or guaranteed delta API. | B10 Lever; B09 B10 |
| B11 | PASS | Latest wave: source availability, dated rows, time, overlap, incremental labelled yield, unknown fees. No external cost attributed without a report. | B11 unknown; B11 F05 |
| C01 | PASS | Two native Lever IDs with the same gh_jid survive; historical attempts held, origins retained. | C01 native; one public URL |
| C02 | PASS | Changed, stale, incomplete and conflicting copies are distinct; no inference of closure from missing data. | persistent conflicts require; a verified enrichment |
| C03 | PASS | Explicit constraints evaluated independently; missing evidence or unrecognized units cannot justify a hard mismatch. Rule-based scope. | campaign constraints honor; soft requirements never |
| C04 | PASS | Hard stop, quarantine, review, no-known-blocker; independent eligibility labels kept separate. | malicious postings; F05 G04 |
| C05 | PASS | Application-time vs ambiguous, optional, later reference, policy differences. | C05 references |
| C06 | PASS | Country, time, wording, permission and expiry boundaries; no automatic transfer of sensitive commitments. | country-relative permission; answer expiry |
| D01 | PASS | Segment before matching, preserve local clauses and negation; unmatched explicit requirements need review. Not universal language comprehension. | D01 D02; bullet section headings |
| D02 | PASS | Python alone: 1/3 for conjunction, 1/1 for a valid alternative. Mentions cannot prove an unseen requirement. | D01 D02 |
| D03 | PASS | Identical duties across backend, sales, management and product: conflicting titles or level yield review. | D03 shared |
| D04 | PASS | Evidence classes and mandatory coverage interval; no denominator on ambiguous groups. | D04 only; coverage distinguishes |
| D05 | PASS | Weak leads inspectable but deferred by default. Explicit opt-in cannot bypass holds. | D05 E01 |
| D06 | PASS | Explain evidence and issues, invalidate fit, pilot and queue by current inputs and revisions. | fit cache survives; never silently reselect |
| E01 | PASS | Fit, deadline and human budget before form convenience; track ranked/chosen/deferred/delivered separately. | D05 E01; G01 G02 |
| E02 | PASS | 49 equal-cost controls, zero weak winners; direct route breaks equivalent priorities. | D05 E01; direct forms get |
| E03 | PASS | Equivalent questions pooled, conditional branches scoped; a correction only changes dependent open work. | 300 deliberately equivalent; 30-job control |
| E04 | PASS | Isolated concurrent local pages, renewal, wrong identities, timeouts and protected restarts. No live portal assertion. | Isolated public draft wave; delays, interrupted; session priority |
| E05 | PASS | No resubmission after ambiguity or stale receipt. A host claim is not a verified send. | host replay distinguishes; a revised role; failed reads have |
| F01 | PASS | Authorized evidence only. Git metadata, unreviewed work and stale sources cannot substantiate a claim. | GitHub reader pins; grounding: private |
| F02 | PASS | Existing and generated material, exact PDF text, link targets, role and form readback, layout and omissions. | readback catches; link positions; preferences cover |
| F03 | PASS | Required-only consent rules, link order, no unrelated disclosures. | generic links follow; smart optional fields |
| F04 | PASS | Corrections persist across clients. Preserve old files and revoke stale permissions. | 30-job control; two independent stdio |
| F05 | PASS | Allow human feedback on any non-quarantined role, including rejects and low ranks. No vote from silence. | F05 G02; B11 F05 |
| F06 | PASS | Replay comparator, clustered holdout, versioned controls and rollback. No global learning from private profiles. | I01 I02; neutral pilot |
| G01 | PASS | Identical campaign sets and measurements through CLI, MCP and authenticated loopback Studio. | G01 G02 |
| G02 | PASS | Discoverable views, native feedback, absent tools, read-only grants and rejected inputs. | G01 G02; each approved optional |
| G03 | PASS | Existing-client review and refusal in protocol harness, offline volume protection and no silent replacement. | agent setup treats declines; bound host closes idle; in-chat kits require; guided agent stays; agent personal review uses; agent-only front door |
| G04 | PASS | Eight metrics with unknowns, labels, estimates and observed time separate. Same underlying progress object. | F05 G04; G01 G02 |
| G05 | PARTIAL | Nine local launch shapes, two native plugin formats and packaged protocol exercised. [Two Mac CLI checks](verification.md#client-checks) are not proof of human approvals, all host UIs or other operating systems. | a single setup checks; each approved optional |
| G06 | PASS | English install, examples, discovery, troubleshooting, Skill references and distribution allowlist. | the installed Skill and all |
| H01 | PASS | Reproducible offline release suite including adverse inputs, occupations, countries and scoring cases. | malicious postings; D03 shared; host sources reject |
| H02 | PASS | Five repeats per scale per scenario family. Wall, memory, replay, latency, answer and cost counters. No throughput claim for actual applications. | mixed synthetic campaign; 300 deliberately equivalent |
| H03 | PASS | Failing tests block package signoff; incidents anywhere block a positive pilot decision. | missing baseline, declines; I01 I02; stale files, changed |
| H04 | PASS | This ordered register plus the independent proof checker, limitations and baseline. Private review only. | G01 G02 |
| I01 | OPEN | The harness can freeze 10 + 20 per person and return a counterbalanced order. No consenting blinded human cohort here. | I01 I02 |
| I02 | OPEN | Per-workspace strata and mature 30-day denominator are implemented. No measured human gain or mature cohort here. | I01 I02; human reports count |

## Frozen comparison

`node scripts/replay-v1.mjs CHECKOUT CAPTURE_DIRECTORY` is for a maintainer with the original four public responses and receipt.json. Never commit the job bodies. Each run checks the receipt digests and exports rank, ID, status, score, issues and selected IDs. Compare the same example profile and the same reference time (2026-12-23T15:00Z), level 1, no mandatory references. 81 Greenhouse + 100 Lever + 32 Ashby + 1 SmartRecruiters = 214. Only one page per response, not a census.

| Title policy | Old planned | V1 planned | V1 deferred | V1 review | V1 excluded | Weak planned, old → V1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Open | 50 | 7 | 43 | 152 | 12 | 42 → 0 |
| Prefer backend/software | 50 | 3 | 41 | 158 | 12 | 42 → 0 |
| Restrict backend/software | 21 | 2 | 19 | 32 | 161 | 19 → 0 |

A smaller plan is **not** evidence of higher precision. Four of seven open-policy choices had no recognized mandatory group; verify these and sample deferred cases for false negatives. A plan is not a PDF or a receipt. The controlled one-slot inversions went from 20/49 to 0/49.

## Public and simulated checks

Read-only sample on 2026-12-23: Greenhouse/Vercel 81, Lever/Palantir 100 (partial), Ashby/Linear 30, SmartRecruiters/ServiceNow 1, Workable/H2 Health 370. Workday/NVIDIA returned 429 before a sitemap could be retrieved. A first Personio parser attempt failed; after fixing the XML listener setup the English Personio feed returned 68 records and a separate stdio discovery imported 68 in an isolated workspace. The Map stdio probe returned two unverified cards, both found again by ID. Counts change over time. Only use `node scripts/check-public.mjs --allow-public` with permission. Never retry a provider that asked you to stop.

On 2026-12-26, a separate single-page check returned 81 Greenhouse, 100 Lever (partial), 30 Ashby, 1 SmartRecruiters, 369 Workable and 68 Personio records on those boards. Workday returned 429 on its first request; the reader stopped there. These counts describe source responses, not verified unique openings or matches.

`node scripts/bench-v1.mjs 5` runs 1, 10, 50, 100, 300 and 1,000 synthetic cases, qualified and mixed. Each observation includes three passes with answers and checkpoint replay, not PDF production or network I/O. Report p50 and nearest-rank p95 (the maximum with just five runs), process peak memory, questions and exact value checks. Model calls and external requests are zero by design; human interventions are unknown, not measured zero.
