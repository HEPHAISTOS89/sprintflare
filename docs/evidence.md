# From a role to a defensible resume bullet

**Start with the role, not the keywords.** Ask: “What does this job require, what can my projects demonstrate, and what do I still need to confirm?” A correct result may contain no new bullet.

For example, a posting mentions document processing. A project includes a PDF library and a loop extracting text page by page. The import alone would not support a claim. The operation can suggest **“Extracted text from individual PDF pages for document processing.”** It cannot establish who did the work, production use, impact, or permission to disclose it. A candidate who only reviewed that code should decline the suggestion.

## Enable only the source you need

These are **optional** capabilities for an activated personal workspace. They are not available in the example, first-use inbox or read-only connection. Strict access mode blocks reads. Never change access just to resolve a hold. The person administering the workspace creates private JSON files outside the repository and reviews the exact scope. Avoid sensitive names in aliases; a connected model can see aliases and normalized hints.

**Selected GitHub project** — `projects.json`:

~~~json
[
  {
    "id": "reader",
    "repository": "example-org/document-reader",
    "access": "public",
    "ref": "main",
    "paths": ["src/parser", "tests/parser.test.ts"],
    "maxFiles": 12
  }
]
~~~

Replace the illustrative owner, project, ref and paths with reviewed values. Prefer a commit for a reproducible review. Use `"access": "gh"` only with an authorized GitHub CLI session on the engine machine. Do not add tokens to a file, prompt or command. An optional `author` login and `maxCommits` (default 3) check limited recent account matches, not line authorship. File scopes filter **blob contents**; repository metadata, commit listings and a tree index may still cover the repository. No checkout, execution or patch request.

Use a new connection folder, not a new profile. For the personal approval in step 7, include `--personal-review` only if you trust the chosen client to show forms directly to you. Otherwise keep proposals pending. From the engine directory:

~~~sh
node bin/sprintflare.mjs setup codex "/path/to/new-kit" \
  --home "/path/to/existing-workspace" --github "/path/to/projects.json"
~~~

Open the returned kit and follow its `CONNECT.md`. If your agent uses a central configuration instead, inspect `node bin/sprintflare.mjs config codex --bind --home "/path/to/existing-workspace" --github "/path/to/projects.json"`. Do not enable a second server that points at a different candidate. [Other hosts and startup options](hosts.md)

## Ask the agent to review a role

| Step | MCP call | What to check |
| --- | --- | --- |
| 1 | `career_capabilities`, `career_environment`, `career_context` | Correct workspace, actual grants, source aliases and machine. A detected app does not establish a login. |
| 2 | `career_shortlist`, `career_inspect {id}` | Eligibility, open issues, evidence gaps and alternatives. Coverage is not admission or an interview prediction. |
| 3 | `career_github {project:"reader"}` or authorized local refresh | Pinned read, file count, omissions, stale source, available request budget. No changes to the candidate profile. |
| 4 | `career_project {project:"reader",id}`, `career_inspect {id}` | Compare observed signals, wording, skill matches and approved evidence. |
| 5 | `career_pending {view:"projects"}` | Group one action across roles. `affected` and `requiredBy` are opportunities to reuse a fact, not guarantees of page space. |
| 6 | `career_suggest` | Send current references, not free-form claims. The example below uses placeholders. |
| 7 | `career_review {kind:"proposals",ids:["<pending ID>"]}` | Check source, attribution, title, wording and disclosure. You can revise a phrase, accept or discard it. Revised wording needs separate review. The agent cannot accept its own proposal. |
| 8 | `career_inspect {id}`, `career_resume {id}` | Check the **current** fit, `projectEvidence` and the actual PDF. A previously generated document is not automatically rewritten. |

~~~json
{
  "proposal": {
    "kind": "project_phrase",
    "posting": "<posting ID from the group>",
    "project": "reader",
    "phrase": "<phrase ID from the group>",
    "newProject": {"title": "Document reader", "organization": "Personal project"}
  }
}
~~~

Omit `newProject` for an existing project. If multiple projects are linked, use the correct returned `entry` ID. The optional `also` array can add up to 19 distinct suggestions in one transaction. Do not reuse a phrase ID after a source, role or profile change. An approved example can support future matching roles while its evidence remains current. Changing the source invalidates dependent facts when refreshed. A hidden, excluded, confidential or unapproved claim is not a substitute for a missing skill.

**Limits.** GitHub reads are explicit, bounded samples: up to 12 configured projects, 16 files per project by default, at most 60, 260,000 bytes per file and 4 MB of content per scan. The process budget is 128 requests, of which at most 48 are public. Leave room for metadata and author checks. A refusal or throttle can pause later reads. Do not try another account to get around it. Removing a connection limits future reads; review stored evidence separately. Use the local `forget projects ID --confirm` command as the workspace owner to revoke the indexed project. Sent history is not rewritten.

## Bring one note or thread

Use `--host-memory "/path/to/sources.json"` instead of or alongside `--github`. This is **not** access to another agent's service. The engine reads only explicitly named local files; it cannot list cloud conversations or retrieve a thread by URL. Prefer a small, redacted export.

~~~json
[
  {"id":"notes","kind":"claude-memory","file":"/absolute/path/preferences.md"},
  {"id":"exchange","kind":"codex-thread","file":"/absolute/path/selected.jsonl","from":8,"through":40}
]
~~~

Use `codex-memory` or `claude-memory` for Markdown and `codex-thread` or `claude-thread` for supported JSONL exports. Up to 12 distinct files, 32 MiB each; no globs, directory aliases, links, workspace files or model-provided paths. On Unix, use files you own that are not group- or world-writable. Optional line numbers are one-based and inclusive. They bound **extraction**, not filesystem access: the selected file is read locally and a change anywhere invalidates preview IDs. For narrower permission, export only the desired lines to a separate file.

1. `career_host_memory {source:"exchange"}` returns recognized, closed-vocabulary hints and line numbers. A preview does not save them. User statements such as “I use Rust and Go.” or “Je préfère une formulation concise.” can match. Markdown can include simple notes such as “Candidate prefers A4.” A transcript's assistant and tool messages are not candidate assertions. Long, mixed, denied or unsupported wording can be omitted. Inspect conflicts and truncation.
2. `career_host_memory {source:"exchange",stage:["<current hint ID>"]}` proposes up to 20 selected hints. The same normalized hint from another source does not count twice. Staging does not confirm a skill. Corrections, salary, work authorization and consent require their own review paths.
3. After personal review, a listed skill is weaker than a documented example. A rejected hint stays dismissed. Source text and file paths are not returned to the agent; **the selected normalized hints are**. Remove grants from the host configuration and restart to stop future reads. Review already staged suggestions and confirmed profile data separately.

For either workflow, if a tool is missing, stop that branch and continue independent work. Do not bypass a hold by reading raw files, emails or browser data with a more privileged client.
