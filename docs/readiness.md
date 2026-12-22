# What can this release actually do?

Use this map to audit a campaign, not to estimate hiring odds. A person controls activation and disclosure. **There is no live send path.** A successful test is evidence only within the boundary in its row.

- **Local**: real code, storage and/or documents on this machine. A test input may be fictional.
- **Host**: protocol behavior tested with an isolated client. Host UI, trust, permissions, tool routing by a particular model and a remote computer's access still require that host.
- **Reader**: fixed, opt-in public GET adapters. The repeatable tests use controlled responses. The source may block or change.
- **Import**: an authorized local export or captured schema; not a live integration.
- **Exercise**: deterministic fiction or disconnected browser. No sign-in, email, account, upload or application is performed at an employer.
- **Measure**: a repeatable load or measurement method, not a demonstrated improvement for a real candidate.

Run `npm run check` in the full source tree. For a machine-readable record use `node scripts/verify.mjs all --json`. The runner validates the implementation links and resolves every witness to passing case names. A witness such as `sources:all ten` means the cases in `test/sources.test.mjs` whose names begin with “all ten”. See [targeted checks](verification.md), [host setup](hosts.md) and [trust boundaries](behavior.md).

## Install, connect and own the workspace

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R01 | Local | Install from source; start with fictional data. No Sprintflare account, model or paid API. | [CLI](../bin/sprintflare.mjs) | `cli:CLI first run` |
| R02 | Host | Generate and launch nine host configurations, including literal paths with spaces. Never overwrite another client's configuration. | [Kits](../src/interfaces/setup.mjs) | `hosts:a single setup` `cli:stdio setup` |
| R03 | Host | Pin a workspace and fail closed on replacement. A read-only kit excludes mutating tools and denies database writes. | [Binding](../src/interfaces/config.mjs) | `hosts:bound paths` `hosts:read-only is enforced` |
| R04 | Host | Discover tools, resources, prompts and relevant Skill guides. Expose public reads or approved evidence only on explicit grants. | [Bridge](../src/interfaces/mcp.mjs) · [Skill](../skills/sprintflare/SKILL.md) | `mcp:actual MCP client` `hosts:the installed Skill` `hosts:each approved optional` |
| R05 | Host | Let a permitted agent stage one first profile, never activate or replace one. Confirm locally, distinguish a changed draft and close the inbox. | [First use](../src/profile/onboarding.mjs) | `onboarding:a first-use MCP` `onboarding:first-use approval` `onboarding:the Studio review` |
| R06 | Host | Separate OS/browser installation, negotiated client features, declared extensions, tools, skills, services and session claims. Do not read cookies or a vault. | [Inventory](../src/simulation/environment.mjs) · [Client](../src/interfaces/host.mjs) | `environment:host environment` `environment:browser fallback` `onboarding:a first-use MCP` |
| R07 | Local | Use the optional Studio at desktop or phone widths. Review reservations, recent saves and pending edits. Require an ephemeral local session, exact origin and current revision. | [Studio](../src/interfaces/studio.mjs) · [Activity](../src/campaign/activity.mjs) | `studio:loopback scope` `studio:desktop and mobile` `studio:Studio observes` `studio:Studio activity` `studio:Studio narrows` |
| R08 | Local | Persist one identity per workspace; strict permissions, separate histories, deliberate profile export and revocation. No implicit cloud sync. | [Store](../src/common/store.mjs) · [Export](../src/profile/export.mjs) | `knowledge:profile and linked` `knowledge:database refuses` `cli:CLI real-mode` |

## Sources, history and personal evidence

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R09 | Local | Reuse selected MIT Career-Ops parsers, not the runner. Compare exact upstream digests and license. | [Inventory](../vendor/manifest.json) · [Notices](../THIRD_PARTY_NOTICES.md) | `sources:vendored files` |
| R10 | Reader | Read Greenhouse, Lever, Ashby and SmartRecruiters through fixed endpoints. Bound pages, field/detail reads and errors. | [Broker](../src/discovery/boards.mjs) | `sources:the actual broker` `sources:paginated reads` `sources:one board failure` `history:approved read-only` |
| R11 | Import | Replay ten provider shapes, including Workday, iCIMS, BambooHR, UKG, SuccessFactors and Workable. No live access implied for those six. | [Adapters](../src/discovery/boards.mjs) | `sources:all ten provider` `sources:an authorized Workday` |
| R12 | Reader | Distinguish SimplifyJobs public lists from verified openings or a private Simplify API. | [Lead lists](../src/discovery/boards.mjs) | `sources:SimplifyJobs public-list` `sources:board suggestions` |
| R13 | Import | Support CSV, JSON, local JobPosting JSON-LD and optional structured host leads without granting a fetch or accepting the host's open-status claim. | [Jobs](../src/discovery/jobs.mjs) · [Structured data](../src/discovery/structured.mjs) · [Personal source review](../src/interfaces/posting.mjs) | `sources:CSV and JSON` `sources:custom sites` `mcp:explicit MCP import` `studio:a first posting` `studio:source review` |
| R14 | Local | Distinguish equal titles, canonical URLs, conflicting versions, shared requisitions and prior reported attempts. | [History](../src/discovery/history.mjs) · [Screening](../src/campaign/engine.mjs) | `sources:canonical identity` `sources:persistent conflicts` `history:past-campaign` `resume:one employer requisition` |
| R15 | Local | A stale posting needs attention. Reuse cached fit only while the job, policy, date and relevant evidence still match. | [Evaluation](../src/campaign/evaluate.mjs) | `evaluation:an old public` `history:fit cache` |
| R16 | Local | Strict, discovery and continuous modes. Start with zero grants; constrain and revoke roots. Refresh at authorized commands, not while idle. | [Access](../src/profile/access.mjs) | `access:strict only` `access:replacing a granted` `access:a manually indexed` |
| R17 | Local | Observe actual implementation, imports, layers, infrastructure, tests and Git history without executing a repository. A library alone does not prove skill or authorship. | [Source index](../src/profile/projects.mjs) · [Structure](../src/profile/structure.mjs) | `knowledge:read-only project` `knowledge:local git` |
| R18 | Local | Separate observations, measured arithmetic, candidate-confirmed contributions, inferred or unknown work and confidential material. Recheck snapshots. | [Evidence cards](../src/profile/card.mjs) | `access:project card` `access:role privacy` `knowledge:a changed, missing` |
| R19 | Import | A non-programmer can bring a document, research note or exported profile. Do not import extracted claims or style suggestions as approvals. | [Intake](../src/profile/intake.mjs) | `access:non-code evidence` `resume:profile intake` `composition:a local PDF` |
| R20 | Local | Keep actual employment separate from projects and studies, including repeated employer fields. Honor internal-only and hidden evidence. | [Typed profile](../src/profile/schema.mjs) · [Fields](../src/campaign/background-fields.mjs) | `knowledge:first-class profile` `knowledge:a withheld employer` `questions:repeatable sections` |
| R21 | Local | Quarantine hostile directives in listings, fields, markup and metadata. Do not let job text select private files, endpoints or commands. | [Input controls](../src/common/safety.mjs) | `adversarial:malicious postings` `adversarial:injection in metadata` `studio:hostile markup` `sources:only allowlisted` |

## Fit, decisions and review

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R22 | Local | Exercise eleven professional tracks and a fallback, including students and experienced people. Check the US, Canada, UK and France without deducing legal status. | [Professions](../src/campaign/domains.mjs) | `evaluation:profession packs` `evaluation:identity and geography` `scale:11 profession-specific` |
| R23 | Local | Separate role, location, work mode, season, hours, duration, level, graduation, enrollment and other hard constraints from soft preferences. | [Constraints](../src/campaign/constraints.mjs) | `evaluation:campaign constraints` `evaluation:season labels` `evaluation:alternate tracks` `questions:seasonal decisions` `evaluation:graduation cutoffs` `evaluation:seniority and` `history:a title preference` |
| R24 | Local | Distinguish unspecified pay from failing a floor. Never silently change the currency, period or scope of an expectation. | [Pay](../src/campaign/evaluate.mjs) | `evaluation:pay extraction` `questions:compensation never` |
| R25 | Local | Extract job requirements before matching evidence. Distinguish mandatory, preferred and alternative skills; show gaps, not interview probabilities. | [Fit](../src/campaign/evaluate.mjs) | `evaluation:coverage distinguishes` `evaluation:an OR group` `evaluation:skill boundaries` |
| R26 | Local | Schedule direct forms first unless overridden. Respect a draft cap and estimated minutes. Isolate a blocked case. Distinguish missing employer data from checks for a person; never treat a repeated hold as an answer. | [Lanes](../src/campaign/routing.mjs) · [Budget](../src/campaign/engine.mjs) · [Triage](../src/campaign/screening.mjs) | `evaluation:screening` `mcp:screening` `evaluation:campaign budget` `scale:adding an unrelated` `routing:direct forms` `routing:opt-out` `routing:neither priority` |
| R27 | Local | Group genuinely equivalent paraphrases. Split relocation costs, destinations, salary units, hours, seasons, negations and field constraints. | [Decision scopes](../src/campaign/questions.mjs) | `questions:relocation paraphrases` `questions:negations` `questions:clustering reports` `questions:seasonal answers` |
| R28 | Local | Separate authorization, current, future and combined sponsorship. Keep conflicts and incomplete or expired answers under review. | [Validation](../src/profile/memory.mjs) | `questions:sponsorship time` `knowledge:answer expiry` `evaluation:a negative authorization` |
| R29 | Host | Authorized host memory may suggest, never silently approve. Review several compatible edits atomically; page through scopes without contacts or values. | [Memory](../src/campaign/workspace.mjs) | `mcp:host memory proposals` `mcp:memory suggestions` `mcp:memory pages` `knowledge:selected memory changes` |
| R30 | Host | Group eligible simple questions in a trusted host form. Keep refusal, changed context, sensitive answers and unsupported clients on a personal path. | [Inline review](../src/interfaces/inline.mjs) | `mcp:trusted inline` `mcp:inline review is off` |
| R31 | Local | Predict the effects of an answer before committing. Correct dependent drafts only, report discrepancies and never rewrite prior attempts. | [Impact preview](../src/campaign/impact.mjs) | `knowledge:answer preview` `integration:30-job control` `integration:a candidate-reported` |

## Forms and the boundary of autonomy

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R32 | Exercise | L0 research through L4 delegated rehearsal are separate. None can send. Remove grants or downgrade a policy while work is active. | [Journey](../src/simulation/journey.mjs) | `journey:research, preparation` `environment:rehearsal permissions` `harness:a competing policy` |
| R33 | Exercise | Handle no account, matching session, saved credential reference, a possible broker/keychain or SSO. Conflicting or expired identities do not authorize login. | [Routes](../src/simulation/environment.mjs) | `journey:no auth` `journey:conflicting users` `harness:a matching simulated` `routing:session priority` |
| R34 | Exercise | Require scoped permission for a fictional account, isolate tenants even on one ATS, and bind verification to the expected event. | [Account state](../src/simulation/journey.mjs) | `journey:account creation` `journey:a missing or ambiguous` `environment:browser fallback` |
| R35 | Exercise | Let other jobs continue during delayed verification. Distinguish practice mail from real receipts and require the person at MFA and CAPTCHA. | [Mail events](../src/simulation/mail.mjs) | `environment:a delayed practice` `journey:authorization barriers` `integration:a disconnected campaign` |
| R36 | Exercise | Check required values; leave newsletters, marketing, consent, optional and unknown boxes alone. Reserve named link fields and fill useful websites in candidate order only with permission. | [Form policy](../src/campaign/questions.mjs) | `questions:smart optional` `questions:only confirmed` `background:only explicit` `browser-forms:mandatory notices` `routing:generic links` `routing:no optional` |
| R37 | Exercise | Reevaluate conditional controls, missing fields and changed options. Read back filled values and attachment bytes in eleven disconnected form layouts. | [Local forms](../src/simulation/forms.mjs) | `environment:a conditional form` `browser-forms:a custom portal` `browser-forms:isolated browser` `integration:a disconnected campaign` |
| R38 | Exercise | Survive temporary faults, account barriers, restarts and a changed model client without treating the previous checkpoint as authority. | [Recovery](../src/simulation/journey.mjs) | `journey:recovery resumes` `journey:workspace checkpoint` `journey:a new portal` |
| R39 | Exercise | Bind fictional delivery to the target, account, packet, mandate and expiry. Never retry an ambiguous result blindly or count it as real. | [Reconciliation](../src/simulation/delivery.mjs) | `delivery:fictional delegation` `delivery:delays, interrupted` `delivery:stale files` `adversarial:only controlled` |

## Writing, content and page design

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R40 | Local | Select truthful examples for the role. A proposal cannot silently change attribution, measurement, technical skill or a material qualifier. Flag weak writing for a person. | [Editor](../src/resume/editor.mjs) | `resume:an attractive rewrite` `resume:writing review` `knowledge:high-confidence rewrites` |
| R41 | Local | Adapt section order to the person and role. Preserve distinctions, leadership, research and spoken languages as separate categories; distinguish applications from awards. | [Sections](../src/resume/structure.mjs) · [Background](../src/profile/background.mjs) | `adaptation:one listing` `adaptation:the same person` `background:recognition, leadership` |
| R42 | Local | Match speaking, reading and writing levels only as supported. Honor expiry and privacy. A programming language is not spoken fluency. | [Language requirements](../src/campaign/languages.mjs) | `background:spoken fluency` `background:private, hidden` `background:language mentions` |
| R43 | Local | Vary the body, not just the accent. Compare six monochrome arrangements, four entry treatments and three spacing settings. Check omitted evidence and unavailable variants. | [Composition](../src/resume/composition.mjs) · [Proofs](../src/resume/gallery.mjs) | `composition:six monochrome` `composition:entry structure` `composition:every arrangement` `studio:custom trials` |
| R44 | Local | Personal tastes, role overrides and approved exact school/employer cues can change color and typography. A trial is not a saved preference. | [Presentation](../src/resume/presentation.mjs) | `adaptation:exact employer` `adaptation:a school is` `resume:cross-agent career-specific` `studio:Studio separates language` |
| R45 | Local | No long visible URLs. Verify embedded links, safe destinations, rectangles and exact labels after PDF creation. | [Links](../src/resume/links.mjs) | `links:embedded links` `links:link positions` `links:no inline URLs` |
| R46 | Local | Require a readable single page. Verify extracted text, reading order, margins, body size and geometry; fail rather than clip essential material. | [Layout](../src/resume/layout.mjs) · [PDF](../src/resume/pdf.mjs) | `resume:resume verification` `resume:content pressure` `resume:the text layout` `scale:11 profession-specific` |
| R47 | Local | Keep an editable resume, answers, checks and a letter when required and supported. Gate unsupported or ambiguous open-text answers. | [Packets](../src/resume/packet.mjs) · [Answers](../src/resume/answers.mjs) | `integration:a requested letter` `resume:short answers` `questions:unknown free text` |
| R48 | Local | Version, compare and recheck saved files. A changed, damaged or stale packet is not a current one, nor is a current one necessarily approved. | [Version comparison](../src/resume/diff.mjs) | `integration:30-job control` `harness:the workset follows` `studio:Studio saves and reads` `studio:the main download` |

## Volume, resilience and outcomes

| ID | Boundary | What to check | Implementation | Witness |
| --- | --- | --- | --- | --- |
| R49 | Local | Resume from missing and stale jobs across Studio, CLI and MCP. Isolate blocked entries and explicitly release failed work after correction. | [Queue](../src/campaign/queue.mjs) | `harness:one real disk` `studio:Studio and CLI` `hosts:two independent stdio` |
| R50 | Local | Limit active queue workers. Fence expired owners, survive cancellation, stop repeated abandonment and commit unrelated folders independently. | [Reservations](../src/campaign/reservations.mjs) | `harness:one claim per` `harness:worker exit` `harness:an expired owner` `harness:cancellation releases` `harness:two concurrent` |
| R51 | Host | Pin a strict batch by ID. A repeated request after a lost reply may not spill into another page. Reject stale and cross-workspace selections. | [Selection](../src/campaign/queue.mjs) | `harness:a frozen selection` `hosts:a strict three-packet` |
| R52 | Measure | Exercise 1, 10, 50, 100, 300 and 1,000 fictional roles. Check known answers, optional skips, unsupported cases, duplicate rows, interruptions, time and engine cost counters. | [Fixtures](../src/simulation/fixtures.mjs) | `scale:mixed synthetic campaign` `scale:300 deliberately` |
| R53 | Measure | Separate candidate logs, accepted folders, minutes, attempts and later outcomes. Do not silently reclassify a reported attempt as a confirmed delivery. | [Outcomes](../src/campaign/outcomes.mjs) | `integration:human reports` `integration:a candidate-reported` |
| R54 | Measure | Compare candidate attention and blinded quality against a baseline. Incomplete data or simulated trials cannot establish a speedup. | [Pilot](../src/campaign/pilot.mjs) · [Protocol](pilot.md) | `pilot:neutral pilot` `pilot:missing baseline` |
| R55 | Host | Reconcile separately reported attempts, validation failures, verification, receipts and follow-ups. Hold personal declarations. No portal access or live submission. | [Observations](../src/campaign/observations.mjs) · [Restrictions](../src/campaign/participation.mjs) · [Bridge](../src/interfaces/mcp.mjs) | `observations:host replay` `observations:personal submission` `mcp:host observations` |
| R56 | Host | Advise on bounded parallel review, shared sign-in boundaries, code purposes, form and file mismatches, uncertain actions and loss of focus. Inputs are reported, not observed by the server. | [Form waves](../src/campaign/form-wave.mjs) · [Bridge](../src/interfaces/mcp.mjs) · [CLI](../bin/sprintflare.mjs) | `form-wave:form review` `form-wave:shared sign-in` `form-wave:an application verification` `form-wave:readback catches` `cli:form wave planning` `mcp:host observations` |

## Not certified by these checks

- Live Workday or Simplify credentialed APIs; direct access to a signed-in social profile, password manager, organization SSO, private email, employer account or actual application. The system models distinct permissions and hands these cases back. It has no production delivery adapter.
- A model's judgment, agent compliance, automatic approval, cross-device sync, Windows/Linux native behavior, a remote host's access to local files, or every consumer of a generated configuration. Trust must be established in each chosen client.
- Unrestricted project discovery or exhaustive authorship inference. Professional context is scoped; some claims require a human even with a matching commit or a measured result.
- Live listing freshness, real-world ATS acceptance, aesthetic superiority or interview uplift. Use [the pilot](pilot.md) for the human part. A reported application is not independently verified by this software.
