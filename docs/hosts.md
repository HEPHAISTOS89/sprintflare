# Agent setup

The local Node process is the integration boundary. MCP is a protocol for a host, not a promise that every model can run programs. A CLI and an [Agent Skill](https://agentskills.io/specification) are available when a host has no MCP client. Installing Sprintflare does not install or modify a host.

## Generate a private kit

After `npm ci --ignore-scripts` in the source directory:

```sh
npm run setup -- cursor
npm run setup -- all
npm run setup -- claude --read-only --home "/absolute/path/to/existing-workspace"
npm run setup -- codex --onboard --home "/absolute/path/to/new-private-directory"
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

`--onboard` starts a **new** personal workspace in an existing, private parent directory, outside the source tree and Git. It is incompatible with extra grants. A candidate may authorize a model to draft one proposed profile and policy with `career_onboard`. No other client can replace the pending draft. The host cannot activate it, read it back through that tool, or replace an approved profile. Inspect the full private proposal in Studio or a personal terminal:

```sh
node bin/sprintflare.mjs onboarding --private --home "/absolute/path/to/new-private-directory"
node bin/sprintflare.mjs onboarding DRAFT_ID accept --confirm --home "/absolute/path/to/new-private-directory"
```

Replace `accept` with `reject` to discard the draft. Check `career_capabilities` again after review. Reconnect for the normal 16-tool surface; adding discovery later requires a new approved configuration. Do not expose private review commands to a host.

**Correct a proposed date before first use.** If an existing entry has the wrong dates, `suggest-dates FILE` can stage one change for the person without displacing the pending first profile. Use a private JSON file with exactly `draft` (the pending ID), `entry` (the entry ID), `before` (the original text), and `after` (the proposed date). The new date can be a year, a three-letter English month and year, or an ordered range such as `Sep 2024 – May 2026`. No general profile changes, decision, grants or links are accepted. The original draft remains intact and cannot be activated until the pending suggestion has been reviewed.

The person can choose which date to keep in Studio or use `review-dates CORRECTION_ID apply|dismiss --confirm` in a trusted terminal. The ID and side-by-side dates are in the private view only. Either choice creates a fresh **unapproved** draft ID, invalidating old approvals. Check all three sections again. Rejecting the entire draft erases its suggestion. These commands do not change an activated profile, past documents or an external portal.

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
| `career_pending` · `career_suggest` | Group questions by meaning, or use `view: "screening"` and optional `lane: "check"`, `"source"` or `"duplicate"` to inspect held offers. Separately stage an answer, preference, fact or rewrite. The host cannot approve it over MCP. |
| `career_rehearse` | Save local checkpoints. No account, browser or application mutation. |
| `career_designs` | Generate private page previews and one bookmarked comparison file. Accepts an optional visual-only `trial` and `monochrome`; see [page design](resumes.md). |
| `career_resume` · `career_batch` | Write one verified local packet or up to 25 ranked packets per call with `offset`. Return handles and checks, not PDF bytes. |
| `career_queue` · `career_prepare` | Inspect outstanding drafts or claim up to 25 in an MCP call. A pinned selection avoids drifting into another job on replay. |
| `career_progress` | Report candidate outcomes, packet history, or separate external observations with `view: "host"`. No mailbox or employer access. |

An initialized default connection exposes **16 tools**. Read-only exposes 10 by default. An open first-use inbox adds only `career_onboard` to the normal 16. All seven separate opt-ins on an initialized writable connection give 23. The core tools omit arbitrary file and web access. They still return **career information**, including decision scopes, employer names and in some cases evidence IDs. Review the host's data policy before connecting. Grant additional tools with the following flags at configuration time, for example `node bin/sprintflare.mjs config codex --bind --home .sprintflare/example --inline-review`. Or add the flags **after** the server's `mcp` argument in the printed config:

| Startup opt-in | Extra capability |
| --- | --- |
| `--boards ABSOLUTE_FILE --allow-public` | `career_discover`, fixed board list, one page per board per call. Add `--questions 2` for up to two public Greenhouse field schemas (0–10). |
| `--lead-list internships --allow-public` or `--lead-list graduates --allow-public` | `career_leads`, a fixed public GitHub list of leads. |
| `--allow-import` | `career_import` accepts up to 25 typed leads per call, never an arbitrary path, trusted open status or an update to an existing listing. No network request. |
| `--inline-review` | `career_ask` can pass up to eight eligible decision **keys** to a host supporting MCP form elicitation. The client must present the questions and obtain the person's response; the tool cannot pass the answers. |
| `--share-evidence` | `career_writing_brief`, disclosable excerpts, career guidance, skill gaps and answer drafts. This may send approved career details to the chosen model host. |
| `--share-postings` | `career_posting`, bounded untrusted listing excerpts and public URL. |
| `--allow-refresh` | `career_refresh_projects`, plus refresh before rehearsal or PDF generation, limited to previously registered roots. |

A host form is a trust boundary. Only grant inline review to a client you trust to involve the candidate. It covers simple scoped relocation, start dates and seasonal availability only. Do not retry a declined prompt. Missing support, stale state and sensitive decisions require another review path. Use Studio or the local CLI if the host cannot present that form.

No MCP method exists to activate or replace a profile, register a path, enable a grant, read an arbitrary URL, retrieve secrets, accept a proposal, run the delivery exercise or submit. Thirteen read-only input schemas are exposed at `sprintflare://schema/TYPE`: `profile`, `policy`, `jobs`, `boards`, `capabilities`, `proposal`, `events`, `measurement`, `history`, `mandate`, `receipt`, `votes` and `comparison`. The matching CLI command is `schema TYPE`. Structural schemas complement, not replace, business validation.

## Memory is not an invisible data import

A host can use relevant information it is already allowed to see. It sends a specific proposal; the candidate reviews it. There is no direct read of Codex, Claude, LinkedIn, GitHub, email, password manager or browser databases. A local checkout or an authorized profile export can serve as input.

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

For the CLI, save only the inner proposal object and use `suggest FILE`. Inspect it in Studio or with `proposals` in a trusted terminal. `review ID accept --confirm` applies it; `review ID reject --confirm` discards it. Confirmations are specific to their profile version and context. Stale proposals must be reviewed again. To accept several compatible profile edits together, save an array of up to 100 specific reviewed IDs and use `review-set FILE --confirm`. The transaction rejects answer proposals, overlaps and mixed profile revisions. An approval in one workspace does not give another agent access to that workspace.

The MCP restriction is not a sandbox for agents with independent shell access. Do not grant a model write access to private storage or commands that represent human consent. A person should control initialization, confirmation, and every change to an integration's permissions.
