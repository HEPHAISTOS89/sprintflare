# Agent setup

For Claude Code and Codex, start with the [native plugins](plugins.md). Use the options below for other clients or a connection without a marketplace. Do not install both paths in one client.

The local Node process is the integration boundary. MCP is a protocol for a host, not a promise that every model can run programs. A CLI and an [Agent Skill](https://agentskills.io/specification) are available when a host has no MCP client. Sprintflare does not install an AI client. [Guided setup](install.md) can add a checked project connection to an empty folder in Claude Code or Codex after explicit permission. The kit generator below never edits existing host settings.

## Generate a private kit

After `npm ci --ignore-scripts` in the source directory:

```sh
npm run setup -- cursor
npm run setup -- all
npm run setup -- claude --read-only --home "/absolute/path/to/existing-workspace"
npm run setup -- codex --onboard --in-chat --home "/absolute/path/to/new-private-directory"
```

These are alternatives. An unqualified setup uses the fictional example unless `SPRINTFLARE_HOME` is set. Choose the corresponding subdirectory for an all-host kit. Follow **CONNECT.md**. The command writes a new folder under `.sprintflare-kits` or a non-existing destination explicitly supplied after the client name. It does **not** change any host settings. It runs the generated command, connects a protocol probe and checks the workspace, tool, resource and prompt lists. `check.json` records the result plus a file manifest. An agent still needs permission to run local programs and read a Skill.

| Target | Configuration in the kit | Local Skill directory |
| --- | --- | --- |
| `codex` | `.codex/config.toml` | [`.agents/skills`](https://developers.openai.com/codex/skills/) |
| `claude` | `.mcp.json` | [`.claude/skills`](https://code.claude.com/docs/en/skills) |
| `claude-desktop` | `claude_desktop_config.json`, merge the entry manually | Reference only unless supported |
| `cursor` | `.cursor/mcp.json` | [`.cursor/skills`](https://cursor.com/docs/context/skills) |
| `gemini` | `.gemini/settings.json` | [`.gemini/skills`](https://geminicli.com/docs/cli/skills/) |
| `copilot` | Workspace-root `.mcp.json` for [agent-managed configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | `.github/skills` |
| `vscode` | `.vscode/mcp.json` for editor-managed `servers` | `.github/skills` |
| `opencode` | `opencode.json`, local `mcp.servers` shape for v2 | [`.opencode/skills`](https://opencode.ai/docs/skills/) |
| `json` | `mcp.json`, merge the entry manually | Reference, adapt to the host |

Do not replace existing configuration files. For a host that reads trusted projects, open only the selected kit. If project support is unavailable or pending, review the settings and merge only the named entry into a permitted private scope. Do not disable an approval boundary. Verify the program path, selected folder and workspace tag. The kit is pinned to the original database: it fails closed if a different workspace is placed at that path. A tag is an identifier, not a secret or permission. Regenerate after relocating software or changing grants.

### First use and recovery

Ask the agent to handle the [installation](install.md) and guide setup in its own interface. `sprintflare_setup` is the first-use MCP prompt. The Skill gives the agent example wording, not a script for the person to type. The client may need to load or refresh its tools before it can continue.

**Draft-only versus trusted review.** `--onboard` alone permits one proposed profile in a new private workspace or an existing first-use inbox. It cannot replace a pending or active profile. The agent can check an incomplete draft with `career_onboard` using `checkOnly: true`; no partial data is saved. If a draft is already present, skip intake. Use `--onboard --in-chat` only for a single client the person trusts to present the review. It does not grant source discovery, filesystem scanning, account access or external delivery. The two modes are deliberately not interchangeable in `check-install`.

**Review in the client.** The agent calls `career_review_setup` with no arguments. The server asks the person directly through [MCP form elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation). First the person chooses whether to display the full private draft in this client. Only then can they compare pending dates, check the entries, claims, sources, disclosure choices, search limits and presentation, correct a detail, activate or discard. Each correction yields a fresh unapproved version. Discard takes a second choice. Tool results do not contain the private review text. Refresh `career_capabilities` and `career_context` in the same connection. After activation the inbox closes and clients can refresh their tool list without re-enrollment.

**Trust boundary.** A client capability is not proof of human presence. The client receives the review data, may retain it and can supply responses; some clients support [automatic elicitation hooks](https://code.claude.com/docs/en/hooks#elicitation). Only enable this flow on a trusted personal client with direct human decisions and no automated responses. Never approve from model text or through a different client on the person's behalf. A missing form, invalid response, timeout, changed draft or cancellation cannot activate a profile. Keep the draft; do not send the person to a command or external window. Independent operator interfaces remain available by choice.

**Storage.** Bound stdio sessions release connections while idle. In the same process a returning workspace must still match the original directory, file identity, permissions and binding. A recheck verifies storage after connection errors. No write is automatically retried. If an executable itself is on a missing device, reconnecting the device is a prerequisite. A newly launched client must still check its tag. A tag is not authentication.

**Optional first history.** Only when the person separately chooses a trusted local handoff, pin `--handoff FILE` on the single `--onboard --in-chat` connection during setup and use that same argument during registration and checks. The path cannot come from a tool call. Before profile activation nothing can be imported. On a matching empty campaign, `career_review_history` requests a distinct personal review of roles and host-reported outcomes. It does not add relationship declarations, perform external actions or independently verify any receipt. An old report or a changed file must not authorize a new attempt. See [first campaign handoff](behavior.md#first-campaign-handoff).

**Operator alternatives.** The person can independently choose the [local dashboard](studio.md) or a trusted terminal. A pending date suggestion can still be staged via `suggest-dates FILE` using the draft ID, entry ID, original dates and proposed dates. Resolving it always creates a new unapproved draft. Those interfaces are not a fallback for the model to approve its own proposals.

Check `career_capabilities.host` for coarse client family and negotiated features, not proof of user identity, actual roots, logged-in websites or installed extensions. For a cross-client handoff, match the tag, call `career_context`, read `career_pending` and load the current `career_queue`. Use `career_queue({status:"ready",limit:5})` and pass its **selection** to `career_prepare({selection:…})`. If the response gets lost, reuse that selection. Do not substitute a fresh batch. A changed input, workspace or day requires a new review. Studio's Activity view shows current reservations and recent saves, not general client presence.

## Print configuration without a kit

From the project directory, with a private workspace already initialized, run:

```sh
node bin/sprintflare.mjs config codex --bind --home "/absolute/path/to/workspace"
node bin/sprintflare.mjs config claude --bind --home "/absolute/path/to/workspace"
node bin/sprintflare.mjs config cursor --bind --home "/absolute/path/to/workspace"
```

Use `--bind` to verify and pin a workspace, and `--read-only` to prevent Sprintflare mutations. To practice, start `npm run preview` once, then use the absolute path of `.sprintflare/example`. The snippets use absolute executable paths and argument arrays, including on volumes with spaces. Regenerate after moving the source, upgrading Node or moving a workspace.

- **[Codex MCP](https://developers.openai.com/codex/mcp/):** merge the printed TOML into the appropriate local configuration. As an alternative, use `codex mcp add sprintflare -- /absolute/node /absolute/sprintflare/bin/sprintflare.mjs mcp --home /private/workspace`, quoting paths with spaces. Verify with `codex mcp get sprintflare`.
- **[Claude Code MCP](https://code.claude.com/docs/en/mcp):** merge the JSON server entry in your chosen private scope. Respect host approvals. Keep machine-specific paths out of shared repository settings.
- **[Cursor-compatible MCP JSON](https://cursor.com/docs/context/mcp):** merge the server entry into your client's MCP settings. Field support and enterprise policies depend on the host. Reopen the tool list after configuration.
- **Claude Desktop, [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/), [VS Code](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) and [OpenCode](https://opencode.ai/docs/mcp-servers/):** generate `config claude-desktop`, `config gemini`, `config vscode` or `config opencode` and check the shape against your installed client before merging. Snippets are not end-to-end model certification.
- **Other compatible hosts:** use `config json`. The process speaks MCP over stdio; stdout is reserved for protocol frames.
- **Cloud/remote:** a remote host cannot reach a desktop disk, a browser session or a local credential broker through an absolute path. Install and explicitly provision a separate private workspace in that runtime if permitted. There is no remote bridge, background daemon, cloud synchronization or credential forwarding. Never expose Studio as a network service.

For a host supporting [skills](https://developers.openai.com/codex/skills/), point its skill loader at the included `skills/sprintflare` directory or copy that directory into an approved personal skills location. The skill is an operating guide, not a substitute for the server or CLI.

## Test the connection

Ask the agent:

> Use Sprintflare to report capabilities and group pending questions. Compare the best two eligible opportunities, explain unsupported requirements and produce one verified draft for the strongest match. Do not send anything or visit a live form.

Clients that support MCP prompts can request `sprintflare_start` for a read-only overview or `sprintflare_review` with a listing `id` for a focused review. Neither prompt grants a capability.

Start with `career_capabilities`. Confirm the workspace is initialized and you have selected real or fictional data intentionally. A second client using the same directory should see the same confirmed decisions. Each host still has separate permissions, context size and behavior.

| Tool | What it can do |
| --- | --- |
| `career_capabilities` | List active limits and connection settings. |
| `career_context` | Reconcile supported professional evidence, approved roots, exceptions and a proposed next action. Optional job `id`. |
| `career_environment` | Accept an advisory, typed inventory of already-visible tool names, supported browsers and non-secret session claims. No actual browser inspection. |
| `career_memory` | Use `limit` and `offset`; follow `page.nextOffset` only while `page.revision` matches. Return summary counts, preference settings, decision scopes and sanitized project signals. No raw contacts, source trees or current answer values. |
| `career_project` | Compare a registered project with an optional listing. Counts and approved IDs, not raw code or local paths. |
| `career_shortlist` · `career_inspect` | Read rankings, reasons, evidence IDs, field states and simulated gates. |
| `career_pending` · `career_suggest` | Group questions by meaning. Check `review` before elicitation. Use `view: "projects"` for matched project phrases, or use `view: "screening"` and optional `lane: "check"`, `"source"` or `"duplicate"` to inspect held offers. Separately stage an answer, preference, fact or rewrite. The agent cannot approve it. The person can use native review. |
| `career_rehearse` | Save local checkpoints. No account, browser or application mutation. |
| `career_designs` | Generate private page previews and one bookmarked comparison file. Accepts an optional visual-only `trial` and `monochrome`; see [page design](resumes.md). |
| `career_resume` · `career_batch` | Write one verified local packet or up to 25 ranked packets per call with `offset`. Return handles and checks, not PDF bytes. |
| `career_queue` · `career_prepare` | Inspect outstanding drafts or claim up to 25 in an MCP call. A pinned selection avoids drifting into another job on replay. |
| `career_progress` | Report pilot readiness with `view: "pilot"`, candidate outcomes, packet history, or separate external observations with `view: "host"`. No mailbox or employer access. |

## Personal campaign review

Guided `start` kits keep `career_review` in the same trusted connection after activation. Check `career_capabilities.personalReview` before use; finish a separately pinned history first. The tool accepts a kind and optional opaque IDs **only**. The client first asks to show the private data, then presents each change and the final decision. Use only with direct human input, never an automated form handler. Missing native forms leave work pending. Cancellation and concurrent changes cannot authorize a write. No external actions, trust dialogs, passwords, signatures, MFA or employer mandates can be approved with this tool.

See [all selectors and examples](../skills/sprintflare/references/campaign.md#personal-campaign-review). A guided connection can add a posting manually in personal forms; that does not enable model imports or public network access. A dedicated existing campaign may use `--personal-review` on a bound writable personal connection, including one with separate discovery permissions. No review permission is inferred from `--inline-review`, read-only access or a draft-only kit.

A demo or unbound default connection exposes **27 tools**. A bound writable personal profile adds two [Chrome Review](chrome.md) queue tools, for 29. Read-only exposes 14 by default. A draft-only inbox adds `career_onboard` to the normal 27; a trusted in-chat inbox also adds `career_review_setup` and `career_review` (the latter stays gated until activation). An explicitly selected initial history adds `career_review_history`. Check the negotiated tool list rather than inferring additional permissions from a client name. Discovery of the tools does not read those sources or prove live permissions. The setup probe checks the generated stdio process, its requested options and tool input shapes, reads all schemas and renders all prompts (two core prompts and a third on first-use connections). It does not contact providers or exercise employer actions. The core tools omit arbitrary file and web access. They still return **career information**, including decision scopes, employer names and in some cases evidence IDs. Review the host's data policy before connecting. Grant additional tools with the following flags at configuration time, for example `node bin/sprintflare.mjs config codex --bind --home .sprintflare/example --inline-review`. Or add the flags **after** the server's `mcp` argument in the printed config:

| Startup opt-in | Extra capability |
| --- | --- |
| `--boards ABSOLUTE_FILE --allow-public` | `career_discover`, fixed board list, one page per board by default. Use --pages 1–10 and --details 0–10 to bound deeper reads. Add `--questions 2` for up to two public Greenhouse field schemas (0–10). |
| `--lead-list internships --allow-public` or `--lead-list graduates --allow-public` | `career_leads`, a fixed public GitHub list of leads. |
| `--allow-import` | `career_import` accepts up to 25 typed leads per call, never an arbitrary path, trusted open status or an update to an existing listing. No network request. |
| `--personal-review` | `career_review` for native human review on one existing bound campaign. |
| `--host-browser` | `career_browser_prepare`, `career_browser_plan`, `career_browser_verify` and `career_browser_commit` to drive the host agent's own browser (preferring the active Chrome profile matching the resume email) with post-blur readback verification and two-phase anti-duplicate Apply locks. Requires a bound writable personal workspace. |
| `--career-twin` | `career_twin_sync` and `career_twin_promote` for auto-discovered Claude/Codex/Cursor memories, multi-email Git repos, local CVs, Confidentiality Firewall, Negative Memory, Delta Watch, Multi-Persona suggestions and Post-Apply learning promotion. Requires a bound writable personal workspace. |
| `--inline-review` | `career_ask` can pass up to eight eligible decision **keys** to a host supporting MCP form elicitation. The client must present the questions and obtain the person's response; the tool cannot pass the answers. |
| `--share-evidence` | `career_writing_brief`, disclosable excerpts, career guidance, skill gaps and answer drafts. This may send approved career details to the chosen model host. |
| `--share-postings` | `career_posting`, bounded untrusted listing excerpts and public URL. |
| `--github ABSOLUTE_FILE` | `career_github` reads a named [GitHub project](evidence.md) at one commit with a bounded file sample. Requires a bound, writable personal connection. |
| `--host-memory ABSOLUTE_FILE` | `career_host_memory` previews or stages selected normalized [local file hints](evidence.md#bring-one-note-or-thread) by alias, not a general host history search. |
| `--allow-refresh` | `career_refresh_projects`, plus refresh before rehearsal or PDF generation, limited to previously registered roots. |

The separate `--inline-review` grant for campaign answers is not a setup permission. It covers simple scoped relocation, start dates and seasonal availability only. Do not retry a declined prompt. Missing support, stale state and sensitive decisions require another review path. Keep those decisions pending until the person requests a review in a trusted capable client.

No MCP tool argument can authorize activation, replace a profile, register a path, enable a grant, read an arbitrary URL, retrieve secrets, accept a proposal, run the delivery exercise or directly submit from a stock connection. Sixteen read-only input schemas are exposed at `sprintflare://schema/TYPE`: `profile`, `policy`, `jobs`, `boards`, `capabilities`, `proposal`, `events`, `observations`, `github`, `host-memory`, `measurement`, `history`, `mandate`, `receipt`, `votes` and `comparison`. The matching CLI command is `schema TYPE`. Structural schemas complement, not replace, business validation.

## Memory is not an invisible data import

A host can use relevant information it is already allowed to see. It sends a specific proposal; the candidate reviews it. Separate, explicit grants enable [selected GitHub reads or narrowly extracted local Codex and Claude notes and thread exports](evidence.md). No account-wide chat history, LinkedIn account, inbox, password manager or browser database is read by these tools. A local checkout or authorized profile export can also serve as input.

```json
{
  "proposal": {
    "source": "claude",
    "kind": "preferences",
    "role": "finance",
    "changes": {"style": "classic", "list": "dash", "color": "ink"}
  }
}
```

For the candidate, use `career_suggest` and request `career_review` with kind `proposals` and the pending ID. The person checks the change before accepting it.

For the optional CLI, save only the inner proposal object and use `suggest FILE`. Inspect it with `proposals` in a trusted terminal. `review ID accept --confirm` applies it; `review ID reject --confirm` discards it. Confirmations are specific to their profile version and context. Stale proposals must be reviewed again. To accept several compatible profile edits together, save an array of up to 100 specific reviewed IDs and use `review-set FILE --confirm`. The transaction rejects answer proposals, overlaps and mixed profile revisions. An approval in one workspace does not give another agent access to that workspace.

The MCP restriction is not a sandbox for agents with independent shell access. Do not grant a model write access to private storage or commands that represent human consent. A person should control initialization, confirmation, and every change to an integration's permissions.

## Execution and recovery

The standard stdio clients have no control over a browser or inbox. An advertised action without an adapter returns a hold or `host-required`; tool presence, a saved policy and a successful rehearsal are **not** grants. The application workspace must be initialized by its owner. Check `career_capabilities.execution` and the workspace tag first.

| Tool | Input and boundary |
| --- | --- |
| `career_resume_campaign` | Optional limit and offset. Returns ordered next steps and counts, not a worker or a new attempt. |
| `career_browser_request`, `career_browser_status` | Optional local requests and status on bound writable personal connections. No direct access to Chrome from MCP. Each step is reviewed independently. |
| `career_scan_forms` | 1–25 distinct listing IDs. The default source is stored. With configured Greenhouse boards and a question limit, source public reads the matching schemas by GET only; no arbitrary destinations. A call is bounded by that limit and a cooldown. Host scans require a separate grant. Missing schemas can be captured; mismatches require review, never automatic replacement. |
| `career_resolve_questions` | Exact IDs. Considers campaign policy, review budget and scoped facts. Reports unknown groups and manual indexes, not entered values. A zero count on a held or unevaluated form does not mean completion. |
| `career_learn_from_execution` | Key and proposed value only. The candidate reviews it separately. The existing correction and expiry rules apply. |
| `career_account_status`, `career_authenticate`, `career_verify_email` | ID only. The trusted host controls any session, credentials, mail or identity verification. It must establish the intended purpose, sender, recipient and freshness before action. No raw messages, passwords or codes. |
| `career_fill_form`, `career_validate_application` | ID only. Exact, current, reviewed packet; one resume, complete mapping, at most 30 controls. The host rereads settled values and bytes. Unsupported conditional controls, signature fields and pay tuples are held. |
| `career_submit_application`, `career_verify_submission` | ID only. A separate short-lived approval for dispatch. Persist an attempt before calling the host. Check a receipt against identity, listing version and document. No automatic retry on lost responses. |

### First check the machine, then the account

Call `career_environment` with no arguments. `capabilities.observed` describes only the computer running the engine. It checks standard application locations, not home directories, history, password files or messages. An absent entry means *not detected*. `machine.localFiles` counts approved sources; `machine.client` describes the protocol peer; `machine.adapters` lists actual bindings. An optional inventory supplies hints only. A remote agent does not thereby acquire access to a laptop.

Three additional tools are registered only with compatible host bindings. All receive opaque posting IDs, never selectors, credentials or addresses. See [the executable host tests](../test/execution.test.mjs).

| Companion | Contract |
| --- | --- |
| `career_browser_profiles` | Assign `portal.directory = browserDirectory({profiles, preferred})`. Each view has a supported `family`, dedicated `page`, exact HTTPS `url`, account-only `selector`, synchronous revocable `authorized()` and optional `primary(expected, signal)` returning matched, different or unknown. Only pair a trusted active-account header, not user content. A one-based preferred slot suppresses fallback. A unique matching view is not proof of mailbox read access or an employer login. |
| `career_create_account` | Separate grants for browser_profiles, account_status and create_account. The host proves absence on the exact company, tenant, origin, posting, version and identity. `nativeRegistration({lookup, accountStatus})` supports only prefilled email-only signup. Lookup pins the reviewed job, page, mailbox page, address, URL, action, exact visible notice and authorization function. Enforce all navigation and network restrictions outside the page. The engine durably reserves the origin and tenant before dispatch. On any uncertainty, reconcile manually; no second registration. Activation, passwords, legal notices and MFA are not covered. |
| `career_fill_forms` | The native adapter uses a separate page context for each public role. A custom host must supply a stable, synchronous `isolationKey(target)` plus scan, fill and readback. Two to four IDs, separate fill_form grants. Shared contexts are held. No parallel credentials, final actions or bulk submission. |

The paired view is passed only to the trusted host as the target's private `mailbox` handle for matching registration and mail steps. Revalidate it before using it. Neither a DOM header nor a selector can authenticate a sender. The host is responsible for provider authentication, permission changes, purpose, mailbox scope and preventing redirects. Reconnect and repeat preflight after any client, account or device change.

### Embedding contract

Use the library in a **trusted local process** with an independently selected, bound workspace, not a dynamic plugin loader. Supply `{ bound: true, portal }` to `createBridge` or `serveMcp`. Never pass a browser connection string, page selector, file, grant or destination from a model. Onboarding, demo and read-only connections refuse an adapter. The adapter and its host are trusted code, not a sandbox.

- The host stores a grant **after** independent review. Its synchronous `grant(id, action)` retrieves a previously pinned `{stamp, expires}` or nothing. Never mint it on demand. Use `executionStamp(state, job, action)` when the candidate approves the precise target, policy, identity and packet. Action names omit the career prefix; a host schema read uses `scan`. Use a short ISO expiry (maximum one hour), revoke it on cancellation, and retain separate approval for an account action or a submission. No grant tool exists.
- For a simple native page, review `inspectNativeForm(page, job)` privately, including form text and destination. Construct `nativeFormPortal({lookup, grant, verifySubmission})` with a synchronous lookup returning the pinned `{job, page, seal}` for each ID. Supply a trusted, dedicated browser page with the Playwright page interface and enforce route isolation in the host. This narrow adapter checks one native multipart form and a same-origin action. It does not open a browser, sign in, approve agreements, manage mail or guarantee that a page has no autosave or client-side effects. Do not attach it to an untrusted, shared, dynamic or unsupported site.
- A custom adapter supplies `scan(target, signal)` returning `{posting, fields}`, `fill_form(target, approvedPage, signal)`, `validate_application(target, signal)` returning a fresh independent page for the local comparator, and `submit_application(target, signal)`. It must lock the exact tab and tenant, enforce the target at action time, honor cancellation, and never auto-retry or follow a changed destination. Authenticated forms also require `sessionMatches` returning true. A receipt callback must return the exact posting ID, version, document SHA-256 and positive identityMatched and received flags from actual evidence. A generic email is insufficient. Account operations require separate host implementations. See the [intercepted browser exercise](../test/execution.test.mjs).
- If a request might have left the host, the durable state is reconciliation, not success. Receipt evidence remains host-reported. The default kits never enable these actions and do not include a production adapter for any employer or password manager.

### Application links after dispatch

The built-in stdio service does not read mail. An embedding can combine the existing portal with
`nativeApplicationMail({read, confirm})`. Only use an isolated, script-free view of one authenticated
message. Block service workers, extensions, subresources, redirects **before network access** and every
destination except the pinned initial GET at the host boundary. This adapter checks the page and response;
it is not a network sandbox. Do not pass an actual shared inbox tab. No privileged link goes to the model,
server response, journal, logs or a screenshot. Never use an email to issue its own grant.

1. A separately granted `verify_submission` read returns the matching posting, version, document,
   identityMatched, `received: false, verificationRequired: true, method: "link"`. This persists a
   verification requirement. Already-received submissions and follow-ups do not qualify.
2. Pin a fresh `verify_email` grant to the new state. Its private `application` object has
   `purpose: "application-confirmation"`, sender, recipient, employer, document, sequence (the requirement's
   seq), path and linkDigest (SHA-256 of the complete privately reviewed destination). Require the same
   HTTPS origin as the listing, an exact path ending in verify or confirm, optionally suffixed with
   -application, and a single opaque token parameter. Unsupported formats need manual review.
3. The host's `read(target, signal)` is read-only and returns all matching `{page, proof}` pairs.
   Proof includes posting, version, document, identityMatched, employer, authenticated sender
   (`sender` and `senderAuthenticated: true`), recipient, purpose, receivedAt and expires (ISO UTC).
   Reject ambiguity. Mail must follow the submission attempt and be at most fifteen minutes old.
   The view must have a single direct link labelled Verify or Confirm [your/my] application.
4. An atomic `verification-dispatched` record precedes any click. The host's
   `confirm(page, target, signal)` independently checks the result and returns the matching posting,
   version, document, identityMatched, purpose and `confirmed: true` only on explicit confirmation.
   Reconcile with a newly granted `verify_submission` read; never repeat the click on timeout.
   This is separate from the account-only verification callback. No automatic live grant is installed.

### Scoped connections

Only when a candidate confirms both facts, their reviewed **private** profile can include
`noCurrentConnections: {confirmed: "YYYY-MM-DD", postings: {"<24-char listing ID>": "Exact Employer"}}`.
Use only the IDs in the authorized batch. This matches simple, affirmative, mandatory binary questions
about knowing current employees or having relatives there. A saved answer overrides the batch denial.
Remove or adjust the map if the facts change. New IDs, third parties, former employees, agreements,
financial relationships, conditional wording and broader conflicts must be reviewed separately.

### Application-only codes

The host may instead attest a pending application with `method: "application-code"`.
This is not sign-in, password recovery, MFA, an agreement, a CAPTCHA or authorization for any of them.
Keep the message and the code **inside** the trusted host. Bind its private grant as above, but replace
path and linkDigest with `method: "application-code"` and a fresh, opaque `challengeId` (16–120 URL-safe
characters, unrelated to the code). Never store, hash or send a short code to Sprintflare.

- `inspectApplicationCode(target, signal)` must be read-only. Return an array of matching proofs
  as in step 3, plus method, challengeId, actionCount: 1, the exact HTTPS origin, applicationOnly: true
  and formUnchanged: true. Return no link or code. A generic acknowledgement cannot satisfy this check.
- After the durable lock, `confirmApplicationCode(target, challengeId, signal)` must recheck the exact
  pending form, identity, action, issuer and expiry. Use only its supported visible controls. For segmented
  fields check the segment count, settled values inside the host and the enabled final action. Never resend
  a form, request a new code or switch to a different challenge. Return the same matching confirmation
  as step 4, with challengeId, origin and redirected: false. A positive result still needs a receipt.
- These are optional host callbacks, not a built-in mail client. No callback means no action.

Studio's history preview offers this as an optional, initially unchecked confirmation for **all** listed
roles. A history file cannot supply the answer. Cancel leaves the profile untouched. Forgetting a posting
removes its entry; forgetting the final posting drops the rule. A prior rule is never silently replaced.

## Bounded discovery after profile review

Use your own approved selection of public boards. The following template is for a new project folder. It does not grant browser or submission access. Never treat a source suggestion as permission.

~~~sh
node bin/sprintflare.mjs setup cursor "/private/new-search-client" --home "/private/approved-workspace" --allow-public --boards "/private/approved-boards.json" --pages 3 --details 3 --questions 1 --lead-list internships
~~~

For an audit without ingestion, call `career_discover` or `career_leads` with `auditOnly: true`. This still contacts the configured public sources. To target exact job IDs on the supported live boards, set the host-side `only` list (1–100 distinct provider IDs). The board index can contain unrelated postings; details and ingestion are restricted to selected matches. Missing IDs are not evidence of a closure. Stop on a throttle; do not bypass provider controls.

The example format is in [expanded boards](../examples/boards-expanded.json). Confirm each employer and site. See [keyless discovery](discovery.md). The operator chooses up to 500 authorized boards, 25 per wave, 1–10 pages per paginated provider (default 1 on MCP), up to 10 shared detail reads and a separate budget for Greenhouse questions. Workday needs a positive detail budget and reads only explicitly published sitemaps and matching public job pages. Never guess an employer API. A Workday listing remains unverified until reviewed. A Workday site can consume the detail budget before SmartRecruiters enrichment; split large sets. A 429, unsupported response or missing sitemap is not an empty board.

Use career_capabilities to check discoveryBudget. With career_discover, query matches titles, keywords matches titles or descriptions, and | separates alternatives. Both filters are local. The MCP result caps the selected rows at 1,000 per call. Report partial boards, incomplete descriptions, rejected rows and truncation. A public list is not an application or proof of eligibility. Cross-client inspection of the first-use installation is described in [installation](install.md).


## Agent-directed browser access

After a new profile is activated, a trusted in-chat connection can request `career_session` for selected postings or Career Twin. Check discovery again after activation. A bound standalone client can opt into `--host-browser` and/or `--career-twin`. Do not edit installed client files behind the candidate's back. Older preparation-only workspaces retain their restrictions. Native forms must be supported for new approvals.

[Browser contract and examples](../skills/sprintflare/references/browser.md). `career_mandate` controls only host-browser dispatch. It does not grant an embedded adapter, Chrome popup, mail or account access. The host supplies observed form data, including the digest of the selected file, and performs the actual action. The MCP server cannot verify a dishonest browser client or run a campaign after the agent stops.
