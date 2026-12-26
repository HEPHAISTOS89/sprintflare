# Product contract and architecture

## Outcome

Improve the number of **truthful, candidate-approved dossiers per hour of candidate effort**, without reducing the quality of the shortlist, writing or answers. A candidate who usually manages ten applications a day is not helped by 300 irrelevant PDFs. The next useful unit is an accurate, relevant folder with a clear stopping point. A rehearsal, a candidate report and an independently verified delivery are three different things.

The first validation cases are students and people in technology. A profile can have no repository, no code, no paid experience, no awards, no external links or no public identity beyond the contact details the person supplied. Professional documents and approved typed facts are first-class inputs. Role packs, a fallback and one custom pack support broader use. US, Canada, UK and France are initial exercise markets. Content and interface are English. This is not a universal geography, translation or professional-licensing engine.

## Responsibility map

One host can perform all nine roles. These are responsibilities, **not** nine model sessions, paid services or autonomous workers.

| Role | Input → owned decision | Verification |
| --- | --- | --- |
| Campaign strategist | Candidate constraints, spending limits and preferences → hard exclusions vs. soft priorities and review capacity | Compare exact, uncertain and contradictory offers; enforce both draft and minute budgets. |
| Career analyst | Confirmed profile, authorized code and document observations → claims with disclosure and provenance | Hide a project, change a document or revoke a root: its stale or private facts no longer support a new packet. |
| Opportunity scout | Approved public boards, lists and exports → normalized jobs, origins, status and duplicates | Test six bounded public GET readers and ten offline formats (four import-only); distinguish a lead, a partial response and a verified listing snapshot. |
| Eligibility reviewer | Posting wording, dates, place, terms and precise decisions → exclude, review or continue | Distinguish a right to work from a present or future sponsorship question. Never derive a legal answer from geography. |
| Recruiter | Posted requirements → weighted coverage and missing examples | Required, preferred, alternatives and mentions differ; compare one profile across roles and several profiles for one role. |
| Writer and page designer | Approved career evidence, personal tastes and job → natural draft, separate sections and fitted page | Compare monochrome body layouts, prevent silently changed metrics, check links, actual PDF text and omissions. |
| Quality reviewer | Packet, current dependencies and candidate review → actionable holds and version state | Tamper a file or change a single shared date. Detect the change, rebuild affected open packets, preserve reported history. |
| Application operator | Field schema and permitted capabilities → grouped questions, resumable steps and handoffs | Exercise disconnected dynamic forms, lost connections, delayed messages, wrong accounts and an uncertain completion. No real action path. |
| Outcome analyst | Candidate-reported time, quality and subsequent events → denominators, blind comparisons and decisions | Reject duplicate reports, distinguish attempts from confirmed outcomes and demonstrate that synthetic trials cannot pass a real pilot. |

## Runtime boundaries

[Native plugins](plugins.md) are adapters, not new engines. A trusted installer produces one private marketplace per client. With explicit registration permission the selected client's own CLI installs the shared Skill and an MCP launch entry. It checks the installed files against the staged catalog. The engine and workspace live outside plugin caches. Before opening that workspace, the server checks its launch folder; a mismatched folder gets only a disconnected status. A project-only kit or a CLI remains an alternative.

```text
Host agent + optional Skill   CLI                         Local Studio
         │ MCP stdio          │                         loopback + token
         └────────────────────┴────────────────────────────────┘
                       campaign / Workspace
    ┌───────────────────────┼───────────────────────────┐
    │                       │                           │
approved sources      candidate-owned state      execution policy
public readers        typed profile + consent    forms and exceptions
isolated parsers      evidence snapshots         simulated sessions
identity + status     scoped decisions           fictional mail events
requirements          page composition           disconnected receipts
    └───────────────────────┼───────────────────────────┘
      SQLite transactions + private versioned files + review log
```

- [src/discovery](../src/discovery) accepts **data**, not executable instructions. The public reader owns endpoint selection, bounds and permissions. Selected upstream providers receive an injected page reader. An untrusted job cannot select a new network target or access candidate data.
- [src/profile](../src/profile) owns the approval boundary, typed evidence, source refresh and scoped overrides. Host memory can propose a correction, not approve itself. Origins and raw contacts do not need to go to a model just to compute fit.
- [src/campaign](../src/campaign) evaluates hard constraints before weighted analysis. It reuses cached evaluations tied to the job, date, policy, evidence and applicable decisions. It never caches a session or question decision as a fit score. One held opportunity does not hold the rest.
- [src/resume](../src/resume) separates selection, ordering, visual inspiration, body composition, glyph fitting, PDF rendering, independent readback and packet versioning. The same approved content can generate different shapes, without hiding text or transferring another applicant's facts. [Design guide](resumes.md).
- [src/simulation](../src/simulation) implements deterministic exercises. A host capability is an input to planning, not a delegated secret. Delivery exercises require an internally marked fictional listing with an invalid domain, an eligible packet and a time-limited local mandate. No live send adapter exists.
- [src/interfaces](../src/interfaces) exposes the same state through an allowlisted MCP surface and local Studio. Only the more privileged local CLI can register paths, open a first-use inbox or change grants. A single trusted client may be configured for [native first-use review](hosts.md#first-use-and-recovery) and [personal campaign review](hosts.md#personal-campaign-review). After activation, the same client can request decisions by kind and ID. The engine holds a revision across the private preview and save. Only the person chooses in the client; the model cannot pass an activation or approval argument. The standalone dashboard and CLI remain operator alternatives. An unverified host lead can be checked locally; Studio cannot fetch a URL. A host with separate terminal permissions is **not** constrained by MCP alone.
- [src/common/store.mjs](../src/common/store.mjs) uses a private workspace per identity. Concurrent writes use transactions and revision checks. Earlier packet folders are retained with digests. They are not tamper-proof storage and do not substitute for backups.

## Evidence and decisions

The [evidence path](evidence.md) has three distinct states. Local scans and named GitHub reads produce **observations** using the same static analyzer. A job match can generate a **proposal** tied to an operation, the project snapshot, the effective candidate profile and the role version. Personal review creates a **fact** which can support matching and document selection. A removed or unavailable source stops supporting its facts. Known exclusions also apply to aliases. Recheck the selected evidence on the rendered page instead of treating approval as a promise of inclusion.

Selected host-memory files use a separate, closed vocabulary. Only the normalized hints selected for review become pending proposals. Matching hints from different clients share a pending decision. Acceptance of a skill creates a listed skill, not evidence of a personal contribution. A change to preferences, wording or eligibility is not an execution grant. A model saying “continue” can resume authorized work, not change the mandate or erase uncertainty.

## Orchestration under failure

The shortlist remains sorted by fit. After evidence, duplicate and eligibility checks, fit tier, score and deadline allocate draft capacity before the scheduling lane breaks ties. Stretch cases are deferred unless explicitly enabled. The lane controls execution of the chosen set. The default `direct-first` policy favors no-account forms, then matching sessions, unknowns requiring inspection, sign-in, verification, new accounts and human gates. The `ranked` override retains match order. A portal or employer is not a session. Scope is checked by employer, tenant, identity, browser, expiry and conflicts. A reported session is advisory only. No execution preference unlocks a connector or changes the simulation boundary.


The durable records are authoritative; an offset or chat transcript is not. [Setup](../src/interfaces/setup.mjs) verifies a host launch before creating a private kit. A workspace binding rejects a different database under the same path. Capability negotiation is advisory, never permission. Explicit opt-ins and the active policy constrain the tools. A read-only server also opens the store read-only.

The [queue](../src/campaign/queue.mjs) derives eligible work from current inputs and packet state. A selection pins the workspace, input generation, UTC day and job IDs. Draft workers [claim a job](../src/campaign/reservations.mjs) in a short transaction, render outside the lock and check the owner, lease, prior version and input generation on publication. A stale worker cannot publish over a newer result. Up to four such leases can coexist per local workspace. Leases expire after 120 seconds. Three abandoned attempts hold that item for explicit review. A failed document does not block an unrelated role.

[Impact preview](../src/campaign/impact.mjs) projects corrections into open and retained history before the write. The UI checks the revision again before approval. [Studio](studio.md) reads the same state, separately polling a bounded work summary, not every PDF or candidate file. Client labels do not identify a person or prove a connection. Use local storage with reliable SQLite locking, not multiple machines updating a synced folder. This is local concurrency, not distributed scheduling or an always-on worker.

Local host integrators can use [createFormReviewer](../src/campaign/form-wave.mjs) with a host-owned **read-only** callback. Share one instance across a browser surface. It calls the reader only for independent inspections, draft checks or rereads selected by the same planner as MCP. A reader gets only `{id, action}`; map that ID to your own authorized, verified tab. Return `read-back`, `mismatch`, `busy` or `timeout` after settling. An exception or unknown value becomes a mismatch without returning provider text. Each wave waits for its readers, refuses concurrent reentry and reduces capacity after any fault. There is no automatic retry, distributed lock, imposed timeout or sandbox for callbacks. Set host time limits and finish cleanup before returning. Access, file selection, final review and manual holds are **not** dispatched. Read `plan.next` separately from `readings`.

Supply recent history on the first call or after restart; the instance retains observations in memory. Later calls need not resupply history. A newly reported external failure also slows the next wave. Provide current tracks independently and retain all unresolved discrepancies. This optional JavaScript API does not expose callbacks to MCP clients. The disconnected lab uses its own simulated controls to exercise the scheduler. A browser extension, host grant or isolated test does not create permission to use real employer sites.

## Why not a full fork?

[Career-Ops at 6a45bb60](https://github.com/career-ops-hq/career-ops/tree/6a45bb60e8911c4016c1dd09c970db76ad9e910c) is the pinned upstream. Sprintflare reuses a small attributed source selection, **not** a patched upstream agent runner. See [provenance](../THIRD_PARTY_NOTICES.md) and the [full file manifest](../vendor/manifest.json). The intent is to keep useful parsing work, avoid a private service dependency and own the independent campaign and consent model.

| Decision | Trade-off and check |
| --- | --- |
| Reuse parsers, not a full upstream fork | Less initial coverage than the whole upstream catalogue. Explicit provider list and exact-source digest checks prevent implying parity. |
| Local engine, not a hosted agent account | No mandatory provider or subscription. No implicit sync between machines. A second client must use the same workspace to share history. |
| Typed scopes, not approximate question equality | Some similar-sounding questions still require review. Tests prioritize avoiding a wrong reused answer over maximizing autofill. |
| Measured layout, not free-form model HTML | Less unconstrained visual freedom. The facts, reading order, glyphs, links and body size can be tested. |
| Receipts and holds, not blind retries | An uncertain result may need a person. No automatic retry after an ambiguous completion. |
| Human validation, not self-scoring | Faster rendering is not proof of a better application. The [paired pilot](pilot.md) separates product value from mechanical throughput. |

## Delivery scope and next gates

- **Available locally:** source discovery and import, evidence, context, matching, profiles, questions, versioned documents, reporting, CLI, MCP, optional Studio, capability planning and simulations. See [verification](verification.md) for executable conditions, including what counts as a failed check.
- **Validation before expanding:** review actual drafts with candidates. Measure attention, not just runtime. Require an error-free, acceptable comparison before claiming better quality or speed. Test each target host and platform independently.
- **Not enabled in the default clients:** interactive employer forms, authenticating as an applicant, vault or inbox integration, real uploads, delegated submissions and independent receipt verification. An extension would need a separately authorized provider, a platform-specific permission model, domain and account binding, human handoff, auditable idempotency and recovery tests. A future mandate would have to constrain each action separately. A global “submit” toggle is not a launch strategy.

The library's [execution boundary](hosts.md#execution-and-recovery) is optional. Its native form adapter works with host-supplied pages, not a general ATS session. Release tests use disconnected browser fixtures and intercepted requests. Public question checks, logged host actions and fixture deliveries have different provenance. Do not substitute browser automation or a host's unrelated capabilities for a missing production integration.
