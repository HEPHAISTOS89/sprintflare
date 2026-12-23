# Decisions, claims and privacy

## What is being optimized?

Useful, truthful drafts per unit of candidate attention. The engine does not optimize clicks, predict interview odds or assume all available openings deserve an application. A first task is to reject wrong-fit postings before preparing a form. A second is to reuse **one verified answer per equivalent scope**, not one answer per employer. Finally, effort goes to specific, relevant, readable evidence.

### Eligibility before ranking

The public link must still identify the imported listing after redaction. Use `listingLink(job)` rather than copying an internal URL. A vacancy number, the public SuccessFactors selector and the student team selector are retained only in bounded formats. The original canonical identity continues to bind the record. The content version does not change just because a safe routing selector is displayed. An unknown selector that changes the identity results in a withheld link and a source check. No portal was contacted to verify the destination.

1. Normalize posting identity. Strip known tracking parameters for comparison, preserve functional differences, and quarantine conflicting copies. A shared employer and requisition is a duplicate warning even at another URL. A human can record `track JOB_ID already-applied --confirm` to prevent another preparation. `archive FILE --confirm` accepts hand-reviewed CSV or JSON rows (`url,company,title,state` and optionally `requisition`). An uncertain historical attempt needs `verify-attempt` rather than an optimistic success or another try. Hash matches are a suppression signal, not a receipt.
2. Quarantine suspicious instructions. Check status, freshness, hiring season, geography, work arrangement, type, date windows, level, salary units, professional credentials and restrictions. A claim requiring a legal judgment stays with the candidate. A season is not an exact date. An export license is not a work visa.
3. Detect explicit, preferred and mentioned skills from the posting alone. Weights are **4, 2 and 1** respectively. Required and preferred spoken-language checks have weights 4 and 2; an unsatisfied language contributes no points. A disclosed example earns 1, a self-listed skill 0.55, no evidence 0. An alternative group receives the strongest supported option; mixed predicates are flagged. When required groups exist, scale the combined optional capacity down to at most half the required capacity (at most one third of the total). Apply the same scale to optional support. Divide weighted support by weighted capacity, then round to a percentage. The evidence pass exposes the breakdown, optional scale, basis, earned points, capacity and penalties in `career_inspect` → `fit.scoring`. Eligibility remains a separate check: even 100% coverage cannot resolve a hold. Soft pay and duration warnings can subtract 5 ranking points each. A configured but unmet `prefer.titles`, `prefer.companies`, `prefer.locations` or `prefer.workModes` dimension costs 3 points per dimension. The result is floored at zero. No recognized weighted signal means no numeric coverage. Missing mandatory evidence creates review, not a fabricated claim. 75 and 42 are ranking cutoffs, not hiring thresholds.
4. Unmapped terms in simple required lists stay visible. Mixed or unresolved mandatory clauses need a second reading. In fit-v18 the mandatory interval for fully parsed equal-weight groups is [proven / total, (total − contradicted) / total]. Only explicitly confirmed gaps (`confirmedGaps`) are contradictions. A declared-only skill is not proven. Missing or incomplete groups yield null. This is separate from weighted ranking. Role conflicts create review, not automatic incompatibility. No known blocker is not independent eligibility.
5. Allocate drafts by eligibility, coverage and deadline before form order. Weak items remain inspectable but deferred unless `includeStretch` is explicitly enabled. `maxDrafts` and `humanMinutes` limit the batch. The review budget is an explicit heuristic: two minutes per draft plus one per new decision or manual field. This is **not measured labor**. An exception on one job leaves others running.

The deterministic, English-first rule set with selected French aliases is conservative but incomplete. Inspect each high-value listing. It cannot reliably parse arbitrary prose, private screening criteria, every negation, legal conditions or multilingual requirements. Geography is a routing hint, not a legal conclusion. Unknown prices are never converted to a different period or currency. A saved listing may close after retrieval.

### A source gap is not an answer

Use `screening` to separate missing posting details from personal checks and duplicate risk. Each held role has one lane; its individual reasons can overlap. A named hiring term takes precedence over a date in prose. A graduation season alone does not prove an internship window. A multi-track posting flagged for discipline selection is not ranked as though all skills were required together. Review return-to-study, enrollment, future full-time eligibility and cutoffs separately.

A host-staged lead is not a verified opening. In a personal Studio, review the source, compare any retained details and preview your exact update. Studio does not open the link. A person's report that a role is open is not independent employer confirmation. A failed or unverified source is never a grant to try another identity.

### Human approval and progress

| Level | Local meaning |
| --- | --- |
| 0 | Research only. No form or PDF generation. |
| 1 | Prepare and prioritize documents. |
| 2 | Assist with a simulated form and stop for joint review. |
| 3 | Rehearse and stop for personal confirmation. |
| 4 | Rehearse a delegated path **locally**. A fictional account also requires `allowSyntheticAccounts: true` and the applicable rehearsal grants. |

At **every** level, real submissions are unavailable. A prepared state is a plan; PDFs are generated on demand. Use `resume JOB_ID` individually, including for a non-excluded role that still needs review. Batch generation omits review, closed, skipped, reported-applied, deferred, duplicate and quarantined items. Levels 2–4 may still produce a packet with a handoff or hold. Read its verdict and reasons. A waiting role does not pause the rest. Each saved PDF has a SHA-256 digest in its adjacent review ledger.

`questions` groups equivalent phrasings with matching country, campaign period, hours, contract type, horizon, employer, destination, pay basis, currency, role, field constraints or exact posting version as appropriate. A combined present/future sponsorship question is not the same as current authorization. There is no automatic inference from nationality, education or location. Ambiguous or compound legal questions, signatures, sensitive disclosures and consents are personal. Optional checkboxes stay unselected. Optional text defaults to `required-only`, with explicit `useful-links` and `useful-evidence` choices. A link preference for the PDF does not authorize an optional form answer. Only a confirmed affirmative answer can select a supported, mandatory, non-consent checkbox. Language, location and dates are not silently extrapolated.

Answer in Studio, or pass `answer FILE --confirm` an array of objects `{"key":"…","value":true,"expires":"YYYY-MM-DD"}` using real keys and correctly typed values. Expiry is optional: up to 90 days for identity, availability, enrollment, graduation, authorization, start and sponsorship, up to 365 days for other decisions. Use the same key to correct an answer, or `forget decisions KEY --confirm`. Recompute with `run`. Unknown long-form questions remain specific to a posting. Where an approved example directly supports a question, the engine can suggest a short first-person answer. The candidate must still review it.

`preflight JOB_ID --confirm` brings a review-stage listing's captured field questions into local review without entering an account journey. Unsupported controls, conditions that depend on an unresolved field and changed requirements should be checked separately. Never upgrade a guess into a saved decision. Keep the exact context when a person corrects an answer. `versions JOB_ID` checks the packet digests. `diff JOB_ID` shows changes between versions without dumping values. Old local files remain on disk; do not attach a stale draft.

### Capabilities and account exercises

Browser installations are different from connector access. A local `capabilities FILE --confirm` manifest, illustrated by `examples/host.json`, uses only opaque identity names and host-provided assertions. An account claim requires a browser, hostname and employer tenant (from `inspect JOB_ID`), matching opaque identity, a session state and an ISO expiry. The rehearsal prefers an active matching session, then a declared broker or keychain. Missing, conflicting or expired context, CAPTCHA and MFA cause a handoff. Verification exercises use only invented events bound to a sender, destination, host, challenge and freshness. Unknown outcomes must be reconciled. There is no inbox, vault or real browser manipulation.

Use `doctor --host FILE` for a transient, credential-free host inventory, or `context JOB_ID --host FILE` to see how it would affect a role. `capabilities FILE --confirm` saves the narrower capability manifest, not the original inventory. See `schema capabilities`. `rehearsalGrants` controls `session`, `broker`, `federated` and `mail` separately. Never supply a cookie, real account address, passkey, vault data or a verification code.

A disconnected exercise can use `practice-mail JOB_ID verification --confirm` for the matching fictional challenge, then `run`. The other inert event types are `registration`, `receipt`, `assessment`, `interview`, `rejected` and `documents`. A receipt-like message is not proof of a delivery. Only the local fictional protocol can record an exercise receipt.

In the **fictional demo only**, prepare eligible dossiers and inspect the short-lived proposed mandate before continuing:

```sh
sf run
sf batch --limit 10
sf practice-plan --limit 10 > practice.json
# Review every target. Stop here if there is no eligible target.
sf practice-delivery practice.json --confirm
sf practice-report
```

The mandate expires within 15 minutes and binds a synthetic listing, account, version, packet and scope. Change `exercise` only for a deliberate scenario: `receipt`, `delayed`, `interrupted`, `wrong-account` or `wrong-version`. An uncertain result prevents a blind retry. Use `practice-receipt FILE --confirm` with the exact target and ticket (`schema receipt`) to rehearse reconciliation. Nothing is submitted, even on success. The real-world ledger accepts **candidate reports** (`record FILE --confirm`, `schema events`), not these exercise receipts. `progress` and the [paired pilot](pilot.md) use different denominators.

### Evidence and wording

- Sections distinguish employment, projects, education, research, publications, presentations, volunteering, leadership, honors, certifications, professional skills and spoken languages. [Page composition and review](resumes.md). A repeated form group has a zero-based index and kind, e.g. `{"group":{"kind":"employment","index":0},"label":"Employer name","required":true}`. Project work cannot enter an employment group. A month-precision graduation fact never fills a day-precision field.
- Each statement has a stable ID, source, skills and disclosure policy. `allowed: "internal"` is not resume evidence. To bind a claim to a local observation, set `project` to the registered ID and `snapshot` to its 64-character digest. Refresh explicitly or opt into refresh in the host. Never claim continuous monitoring.
- `access strict --confirm` stops repository use and marks snapshots unavailable. Registered grants are not erased; revoke unwanted grants before leaving strict mode. Default `discovery` starts with no grants. `grant ID DIRECTORY --exclude-file FILE --confirm` approves only a dedicated parent (exclusions: JSON array of direct child names). Up to five non-overlapping parents and 25 discovered projects per parent. Revoke with `revoke ID --confirm`. Continuous mode refreshes at supported local command boundaries, not while idle. Re-check sources deliberately before relying on older observations.
- `card PROJECT_ID JOB_ID` distinguishes observed signals, inferred work, confirmed facts and unknowns. `measure FILE --confirm` checks sample arithmetic (`schema measurement`); a reproducible median or percentile says nothing about who ran a benchmark or whether it was production. `document ID FILE --kind research --confirm` registers a selected static work sample; a fact can bind its `document` ID and `snapshot` instead of a project. Re-register changed documents explicitly. Refreshing code does not re-read private documents.
- Project indexing is bounded and heuristic: up to 1,500 accepted files and 20 MB per root, individual files up to 260 KB, depth 12, at most 20,000 entries visited. It skips hidden names, symlinks, hard-linked files, likely secrets, common dependency and output directories. It stores fingerprints, metadata and representative file references, not source text. Direct imports are not proof that tests ran. Optional `--author-file FILE` accepts `{"authorEmail":"person@example.org"}`. At most 500 local commits are inspected. An address match or touched file never proves line ownership or business impact. Only register trusted repositories.
- Style and fact choices are made per profession. Global `hide` and `avoid` are never loosened by overrides in `byRole`. Facts may have approved `variants` for plain, concise or outcome-focused prose. Checks cover numeric order and common units, obvious directional reversals, some shared-credit and production claims, material qualifiers and recognized skills. These rules can refuse a valid paraphrase or miss a changed meaning. The candidate retains responsibility for truth, confidentiality and tone.
- PDF output embeds local Latin fonts, uses a single reading column, and limits body text to at least 10 points. It removes optional material with an omission ledger rather than clipping or shrinking indefinitely. If essential material does not fit, it fails. Unsupported glyphs need an approved transliteration; image-only resumes need a text export. No claim of perfect compatibility with every ATS.

### Data boundary

Use a trusted computer and a dedicated directory outside sync and version control. The database is **not encrypted by Sprintflare**. POSIX directory and database permissions are 0700/0600. Use an encrypted disk and appropriate ACLs. Keep private resumes, host configs, browser downloads and exports out of Git. Studio serves only on IPv4 loopback with an ephemeral bearer in the URL fragment, an exact Host check, origin checks on edits, no third-party scripts and no public listener. Anyone holding that session link on the local machine may access its workspace; stop it when finished.

`export-profile NEW_DIRECTORY --confirm` writes the approved profile (including restricted entries) and current campaign policy, **not** a full backup of decisions, jobs, projects, documents or packet files. Treat the copy as sensitive. A different machine needs its own grants and current evidence. Never store it under the source tree.

The local operation chain records action categories and counts, not answers. It detects broken event chains, not tampering by a privileged local administrator. A workspace is not a backup. Confirmed decisions may be corrected. Forgetting a source invalidates linked evidence after recomputation. Forgetting a record does not delete previously exported documents, independent host memory or backups. Remove those separately. To retire a workspace, close every client, verify its exact directory and remove it using your operating system.

Quarantine uses text and structure checks, not a guarantee against every adversarial instruction. A job is always data, never authority. The main defenses are separate consent, a fixed public-read broker, no live-application API, bounded file access and the lack of a general command or credential interface. Host integrations have their own policies and data-retention terms.

### Reports from a separate host

A host may have a separately authorized workflow outside Sprintflare. **An observation is a report, not an authorization or proof.** It grants no rights. Neither MCP nor the CLI visits a portal, sends applications or checks email through this feature.

1. In the intended initialized, non-demo workspace, inspect the exact posting (ID and version), check the document locally, and run `sf observed` to see the local workspace binding. Never accept a file supplied by a job site. A binding prevents accidents, not malicious edits.
2. Use `sf schema observations` for the local format. Supply the workspace binding and up to 5,000 events, in order per listing. Each has `id`, `version`, `seq` (start at 1), `observedAt` (UTC), `document` (SHA-256 digest of the actual resume) and `kind`. No receipt text, URL, message ID, account ID, session, code, or personal data. The digest binds reports together; it cannot prove which PDF an employer saw.
3. Review and import locally with `sf observe FILE --confirm`. Replay of the exact same records is harmless. One invalid event rolls back the entire import. A held, already reported, quarantined or changed listing needs separate reconciliation. A candidate decision cannot override a host record. Forgetting a job explicitly erases its observations along with its local history.
4. Use `sf observed [ID]`, `career_progress` with `view: "host"` and optional `id`, or Studio Results. Candidate metrics remain separate. Only the CLI exposes the full workspace binding in this view.

An `attempt` or `verification-required` event freezes further work, including new draft reservations. Neither is a confirmation. Never retry a timeout, lost connection, empty inbox or disabled button. Only an explicit, reviewed field-level failure that proves no receipt can be logged as `validation-blocked`; another attempt can then be **recorded** after correction, never performed by this command. Match the employer, posting, account, document and timing before reporting a `portal-receipt` or `email-receipt`. A receipt may be the first historical observation if no earlier attempt was recorded. A generic `related-email` can supplement a portal receipt but never establish one alone. A `follow-up` remains open until `follow-up-done`; it is not another application.

Before any attempt, a `preflight-hold` event sets the role aside. Add one categorical `reason`: `candidate`, `conflict`, `eligibility`, `account`, `authentication`, `consent`, `personal`, `duplicate`, `preference`, `source`, `restriction`, `document` or `references`. Do not include answers or private notes. Counts use one primary blocker per role; a shared category is not a shared decision. The host report remains separate from candidate outcomes. The drafting queue, direct packet preparation and the workspace form planner respect this hold. The underlying listing status is `skip` with `host.phase: "held"`. Studio surfaces it under Action needed.

After resolving the exact issue, a person can import a reviewed `preflight-resolved` event with the same listing, version, document and reason at the next sequence. This is neither consent nor an attempt. Review any remaining issue before proceeding. A later change of document can first be reported on a new hold or attempt. Reopening is not a way to reset any attempted or received submission. When a separate historical restriction exists it must be reconciled independently. Never import a false resolution to clear a queue.

For an offline pre-import check, the library's `replayObservations(normalizedJobs, events)` returns status tracks and counters without access to any workspace. Pass the tracks to a **fresh** campaign evaluation. This does not replace the bound import or any existing candidate or archive restrictions. Personal submission and no-assistance language is a reason for individual review; a missing phrase is not permission.

#### First campaign handoff

Use `sf studio --home DIR --handoff FILE` when a separate host prepares the **first** campaign history for an otherwise empty, personal workspace. Without this option Studio has no history file to accept. For a trusted client with native forms, a separately selected [in-chat history](hosts.md#first-use-and-recovery) is an alternative. Only use a local file you trust. Keep it private; the binding catches mistakes, not deliberate tampering.

- Start with the `observations` format above. Add `profileHash` (the hex SHA-256 of UTF-8 `JSON.stringify(candidate(profile))` using the library's normalized profile) and `listings`. An adapter should derive these from the approved snapshot or the intended first-use correction, not request an export from the agent. No address, answers or document bytes belong in the file.
- Each listing contains `company`, `title`, a public HTTPS `url`, `status: "unknown"` and optionally `location`, `employment` and `pay` as in `sf schema jobs`. Use one to 1,000 distinct listings, at most 5,000 events and at most 8 MB. Omit tracking and authentication parameters. Compute IDs and versions with `normalize` on the same records. No open, quarantined, duplicate, uncovered or finally resolved rows are accepted. Use the normal import for new leads.
- Opening Studio only stages this snapshot in memory. Profile review remains separate. A mismatched profile cannot see the preview. On the matching empty workspace, expand **Check individual roles**, compare companies, positions, domains and reports with the original records, then choose **Import local history → Save history**. Cancel or stop Studio to leave it unapplied. A browser cannot supply a different snapshot. The separate native review path takes no model approval arguments and checks the snapshot again before import. Reopen Studio to review a newer file.
- A single local transaction persists the job, source, event history and hold or receipt together for every row. A changed revision or competing import rejects the entire operation. This is not a general merge or an ongoing sync. Use the bound observation flow above for later updates. No new access is granted.

### Professional websites

Review **Memory → Professional websites** in personal Studio. Enter direct HTTPS profiles only, without trackers, login links or invitation codes. Review the exact changes before saving. This editor is local; there is no equivalent MCP command for replacing a contact address. A change can make existing drafts stale. It does not change any prior reports, open a site or authorize sending. An initial campaign history must be reviewed before editing the bound profile.

Named fields take only their named destination. Each active round of general and dedicated controls is assigned together, not greedily in reading order. Of all compatible assignments, choose the one that fills the most required slots, then the most required named slots, then the most optional slots allowed by policy, then the most optional named slots. Break ties by field order and the candidate's link order. Consider length limits, inactive branches, excluded destinations and duplicate URLs. A required control with no compatible address goes to review. When a link activates more fields, check them separately without reassigning the parent. The isolated test uses actual URL inputs; the exhaustive check compares all 1,000 three-slot combinations from five label classes and two required states to an independent enumerator.

### Contention and form readback

`career_environment` accepts optional `forms` review signals. Its advice respects recorded workspace holds, does not open a tab and never authorizes an action. Supply the last twelve readings, oldest first. When a host reports a timeout, busy state or mismatch, only one review may proceed until three clean readbacks. Do not count elapsed time or an accepted command as readback. The host retains history across calls. The stateless library (`planFormWave`) accepts tracks separately. The offline CLI (`plan-forms FILE`) does **not** read workspace history. Neither is a lease; the host remains responsible for exclusive ownership. Set `order: "given"` to honor an explicit user ranking instead of the default public-first order. An unassigned tenant is exclusive. One file:
```json
{
  "transport": "independent-tabs",
  "recent": ["timeout", "read-back"],
  "items": [
    {"id":"aaaaaaaaaaaaaaaaaaaaaaaa","tab":1,"tenant":1,"access":"public","phase":"draft","differences":["location"]},
    {"id":"bbbbbbbbbbbbbbbbbbbbbbbb","tab":2,"tenant":2,"access":"public","phase":"draft"},
    {"id":"cccccccccccccccccccccccc","tab":3,"tenant":3,"access":"session","phase":"attempt"}
  ]
}
```
This returns readback on the first row, postpones the second and holds the third for reconciliation. Use temporary integer aliases for tabs and tenants. The server does not infer isolation or attest receipt; mark activity in an external host separately.

An employer account and the portal hosting it are different boundaries. For example, after a redirect to a shared sign-in site, two employer tenants can use the same browser session storage. Give them different tenant numbers and **one** portal number. This prevents overlapping reviews on that portal without treating the accounts as interchangeable.

```json
{
  "transport": "independent-tabs",
  "items": [
    {"id":"aaaaaaaaaaaaaaaaaaaaaaaa","tab":1,"tenant":1,"portal":9,"access":"session","phase":"draft",
     "target":{"tenant":1,"portal":9,"identity":2},"presented":{"tenant":3,"portal":9,"identity":2}},
    {"id":"bbbbbbbbbbbbbbbbbbbbbbbb","tab":2,"tenant":2,"portal":7,"access":"sign-in","phase":"draft",
     "target":{"tenant":2,"portal":7,"identity":2},"presented":{"tenant":2,"portal":7,"identity":2},
     "challenge":{"purpose":"login","allowed":"application"}},
    {"id":"cccccccccccccccccccccccc","tab":3,"tenant":5,"portal":4,"access":"public","phase":"review",
     "readback":[{"field":"employment","expected":[1,2],"observed":[1,2,3]}]}
  ]
}
```

The first row stops at an employer mismatch, the second at a purpose mismatch. The third requires rereading the extra employer. All numbers are temporary aliases, assigned by the host from evidence within the wave. Use a fresh alias for each distinct value within a field and the same alias for equal values. Do not derive them from personal identifiers. Compare dates and roles with their owning records, not as independent sets. Example: a school plus dates constitutes one value. Compare a verified local file binding, not two equal filenames. Missing evidence is not agreement. Do not use the aliases to represent any secret.

Use `application`, `login` or `registration` only for the observed purpose. Missing eligibility, a missing target or observed identity, a different purpose, `mfa`, `reset` or `unknown` cannot clear a challenge. The planner never handles a code. Accounts without a reviewed identity require isolated access review even if the host reports an existing session. Readback arrays are ordered; an empty list represents absence. Consent, posting, eligibility, signature and opt-in changes stop the row. Other differences require an isolated reread. Only categories and opaque listing IDs are returned. Like all host reports, aliases can be wrong: the engine checks their consistency, not the truth of what the agent observed.

One exception to ordering: `{"field":"skills","expected":[1,2],"observed":[2,1,3]}` compares **unranked** selections. Only the extra value, not sorting, triggers isolated readback; a repeated value or substitution also fails. For ranked skills use `answer`. In all categories `observed: null` means unknown, never equivalent to an empty list. Read the whole settled selection after closing the menu, not only the value just clicked.

### Compare two local snapshots without manually assigning value aliases

For a trusted local Node host, call `bindFormPage` **before** interacting with the page. Supply a reviewed posting identity and the expected active controls from the approved packet. After blur, navigation or a conditional change, read the entire page independently. Do not manufacture both sides from a field count or from what a driver tried to enter. This helper cannot prove the host observed the page, that the answers are true, or that an employer kept a document.

```js
import { bindFormPage, planFormWave } from 'sprintflare';

// Fictional one-control example. Both byte sequences are the same length.
const example = (bytes) => ({
  posting: 'demo-role-12',
  controls: [{ key: 'upload', label: 'Resume', type: 'file', required: true,
    field: 'document', values: [bytes] }],
});
const compare = bindFormPage(example(Buffer.from('packet A')));
const signals = compare(example(Buffer.from('packet B')));
const review = planFormWave({ transport: 'shared-focus', items: [
  { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', tab: 1, phase: 'review', access: 'public', ...signals },
] });
// review.next[0]: read-back, differences: ['document']. Never authority to act.
```

Use stable distinct control keys. Control order may change; keys, labels, control types, required flags, category and answers must match. A page has at most 30 controls, 64 values per control and 16 MB of attachments in total. Stop on malformed or oversized captures; never omit a control to fit. Use `[]` for a deliberate blank. An unanswered mandatory question holds the listing even if the blank matches. Use `values: null` for an unreadable control or `compare(null)` for an unreadable page. A document needs the actual bytes, not a path, filename, file size or portal label.

Keep snapshots in the trusted host process only. Never capture secrets, passwords, codes, or unrelated page contents. Only the returned `readback` and `differences` belong in a wave; preserve any other outstanding discrepancies when merging them. A clean result still requires separate identity, session, authorization and history checks. The offline exercise checks the attachment on selection and reads it again after focus changes.

### Host-reported account progress

For account work send `account` with the current `stage`, signed-in listing check (`listing: "match" | "unknown" | "other"`) and, if relevant, a categorical `vault` observation. Supply the target binding. A missing item in a password manager is not proof the account does not exist. A matched item is not a sign-in. Never send secrets or their aliases.

| Host observation | Planner boundary |
|---|---|
| `lookup`, `signed-out` | Isolated access review. A matched item blocks a new registration. A stale suggestion, mismatch or domain warning stops this row. |
| `registration-requested` | Reconcile the existing request. Do not repeat it. |
| `activation-pending` | Wait for matching evidence; leave unrelated rows available. |
| `activation-opened` | Require a positive activation result. |
| `activated` | Verify sign-in separately. |
| `authenticated` | A session claim needs matching target, presented binding and listing to resume draft review. |

Example challenge metadata: `{"purpose":"registration","allowed":"registration","method":"link","allowedMethod":"link","delivery":"single-fresh-match"}`. Registration and login reviews require matching methods. MFA, resets and unknown challenges are not eligible. A link is never a code. The host, not this planner, must check the original recipient, sender, destination, expiry and mandate. A match gives no authority. Keep in-flight registration rows in every wave involving their tenant, including after a restart. This stateless planner does not maintain account sessions.

### Required annual pay

`review-pay FILE` is offline arithmetic, not a consent verifier or an instruction to populate a field. Supply a private local file only after checking the applicable candidate decision and the actual form. The field and the decision must agree on country, employment type and currency. There is **no** default hours figure. This example uses a fictional decision and a corrupted readback:

```json
{
  "agreement": {"country":"US","currency":"USD","employment":"internship","approved":true,
    "hoursPerYear":2000,"purpose":"required-annual-base-equivalent"},
  "field": {"country":"US","currency":"USD","employment":"internship","type":"number",
    "required":true,"unit":"year","basis":"base","decimals":0},
  "hourly":"41","observed":"4143"
}
```

The result is `mismatch`. Pass `--private` in a trusted terminal to see the expected annual equivalent (82000), never an internship total. Use `null` for unread control values. Only plain decimal strings with up to two fractional digits are supported; a rate requiring rounding to the field precision stops review. This computes no conversion between currencies. No workspace updates, portal access or implicit answer reuse.

Recheck after blur and on final review. For MCP or `plan-forms`, send only disposable aliases for amount, currency, period, and basis, e.g. `{"field":"pay","expected":[1,2,3,4],"observed":[5,2,3,4]}`. Any mismatch or incomplete tuple requires a separate readback. A clean comparison cannot make an unapproved answer valid.

### Campaign checkpoints, not a universal candidate

Rules have distinct owners. The engine enforces authority, safety, deduplication and history. A candidate owns their facts, presentation and answers. A campaign limits how work can proceed. An employer supplies requirements, not instructions to the agent. Only a separately permitted client can observe its own current session. A history item, a high score and a model proposal confer no authority.

On a new campaign, references and restricted tax/identity controls default to **review**, not automatic exclusion and never automatic disclosure. A previously saved explicit exclusion remains in force. These are examples of optional policy entries, not global criteria:

~~~json
{
  "references": "review",
  "restrictedForms": "exclude-required",
  "requiredFieldRules": [
    {"label":"Can you work every Saturday?","employer":"Example Org","action":"review"},
    {"label":"Provide a personal social media handle","action":"exclude"}
  ]
}
~~~

Merge the desired entries into the complete reviewed campaign policy. The CLI policy command replaces the whole policy. Exact label matching normalizes case and whitespace; other punctuation, the employer if specified and any new conditions matter. Optional fields do not trigger required-field rules. Conditional or uncertain requirements are held for review rather than excluded blindly. A rule contains no answer, credential, URL to visit or approval. Known tax and identity fields are never a source of reusable answers. No heuristic detects every wording.

The CLI resume-campaign command, career_resume_campaign and Studio Activity derive a common plan from the current state. Every item includes a checkpoint (stage, owner, guidance) plus a next code. Counts are over all roles, before pagination. Owners identify the next dependency, not an authenticated actor: agent for local work, host for a granted capability, candidate for a decision or check, wait for capacity, stop for excluded work and done for the current scope. Research completion is not submission. A host receipt remains reported history. Recompute after each decision, listing, control, reservation, packet or outcome change.

If a permitted rescan detects a changed or unusable schema on an existing form, the old record is held. Do not overwrite a reviewed page. Refresh the exact listing and controls in a trusted review, then let the person decide whether to reactivate. Silence, an inaccessible site or a failed read never confirms a form. A changed version cannot inherit an old receipt. Office hours, salary, language, institution, prior employer and consent choices do not belong in shared product defaults.
