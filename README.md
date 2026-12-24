# Sprintflare

**Give your AI agent a memory for your job search.** Find roles worth pursuing, answer recurring questions once, and get a tailored one-page resume for each role.

[Install](#install) · [Try it](#try-it) · [What you can ask](#what-you-can-ask) · [How it works](#how-it-works) · [Verification](#verify-it)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/campaign-still.svg">
  <img width="100%" src="docs/media/campaign.svg" alt="Sprintflare: a disconnected rehearsal grouped 600 questions into two decisions across 300 fictional roles. No applications were sent.">
</picture>

In this [reproducible example](#verify-it), every form asks the **same two questions** in the same context. Different wording, countries or time periods can require separate answers.

**Private V1 testing scope:** [Keyless discovery](docs/discovery.md) · [What passed and what is still open](docs/release-v1.md) · [Measurement protocol](docs/pilot.md)

Try asking: “Show the planned search and sources first. Then explain the strongest three matches, the evidence still missing, and which drafts you deferred.” Sprintflare chooses by fit **before** form convenience. An unknown requirement is not a match. A review-ready draft is not a submission. No provider key, hosted Sprintflare account or extra model is required for this workflow.

## Install

**Start in your agent.** If you have access to the private repository, send this message in Codex, Claude Code or your preferred local agent:

> Install Sprintflare from https://github.com/HEPHAISTOS89/sprintflare using docs/install.md. Set me up here. Tell me what to share, ask only for missing details and let me review the draft. Do not apply.

**Your agent handles the setup.** It checks for an existing workspace, prepares the local connection and verifies which tools are available. You choose what to share. No separate Sprintflare window or terminal steps for the candidate.

**Agent:** “Which resume should I use, and what roles are you looking for?”

**You:** “Use the attached resume. I want product internships in Canada. Remote is a preference.”

**Agent:** “I found your education and projects. Which email should go on applications?”

If the email is already clear, the agent should skip that question. In a trusted client with native forms, review, correct or activate the draft here. You control client permissions. If a form isn't available, the draft stays pending. Say **“Continue my Sprintflare setup”** to pick up where you stopped.

The local runtime needs Node.js **24.14+** and npm. [Installation and recovery for agents](docs/install.md) · [Client support and permissions](docs/hosts.md)

<details>
<summary><strong>Install it yourself from a trusted checkout</strong></summary>

In the repository, choose a new workspace under an existing private directory outside Git. Keep the checkout in place: the generated connection uses it. Example for macOS or Linux:

~~~sh
npm ci --ignore-scripts
npm run setup -- codex --onboard --in-chat --home "$HOME/Sprintflare-workspace"
~~~

Replace `codex` with `claude`, `cursor`, `claude-desktop`, `gemini`, `vscode`, `copilot`, `opencode` or `json`. Omit `--in-chat` for draft-only kits, including `all`. These are configuration targets, not a promise that every host has loaded the integration.

</details>

<details>
<summary><strong>Already have the verified installer? Use npx</strong></summary>

Check the archive digest against the trusted release. Use a clean folder and the verified archive path. This selects one trusted client and a private location under your home directory.

~~~sh
npx --yes --ignore-scripts --package="/path/to/sprintflare-installer-0.1.0.tgz" sprintflare start codex
~~~

This installs a persistent engine and a separate workspace. **No public npm package is required or published by this project.** [Build or check the installer](docs/install.md).

</details>

The installer checks a local process. The agent still needs to connect it to your chosen client and verify the workspace tag there. Some clients only load new tools between sessions.

## Try it

> Use Sprintflare to check this machine. Which tools are connected, what files can you use, and what still needs my permission? Help me draft my profile for review.

A working connection returns the workspace tag, setup state and available tools. The agent checks that the tag matches your kit. **You approve your profile.** The default setup cannot access your inbox, sign in or submit an application.

> Show me what needs my decision. Group identical questions, show the scope of each answer and let me review the changes here.

Your agent can request a review, but cannot supply your decision. **Check the exact wording and affected drafts before saving.** You can pause, reject a suggestion or correct an answer later. Only use a trusted client that presents the forms to you personally. If it cannot, your work stays pending; other roles can continue.

## What you can ask

| Ask your agent | What you get |
| --- | --- |
| “Which of these roles are worth my time?” | A ranked shortlist with missing requirements, constraints and possible duplicates. |
| “Find more like these.” | A [bounded search](docs/workflows.md#discovery) of public boards you enable, or a local import. |
| “Which projects show the skills this job asks for?” | [Local or GitHub evidence](docs/evidence.md), a proposed bullet and its source. Confirm your contribution once; matching drafts can reuse it. |
| “Use my previous notes, but show me what you found.” | Optional [Codex or Claude hints](docs/evidence.md#bring-one-note-or-thread), not a transcript dump. You decide what becomes part of your profile. |
| “Show me what you still need from me.” | Recurring questions grouped by meaning and scope. Other drafts can continue. |
| “Make a research resume and a product resume.” | Different [layouts and evidence](docs/resumes.md), short clickable links and a checked PDF for each supported role. |
| “Pick up where my last agent stopped.” | Saved drafts, decisions and holds in the same private workspace. An uncertain attempt stays on hold. |

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/review-still.svg">
  <img width="100%" src="docs/media/review.svg" alt="An approved summer start date can be reused for matching internships. A fall role needs a separate decision.">
</picture>

## How it works

**Your agent** uses a Skill to choose the next step. **MCP** exposes the allowed tools. **The local engine** checks evidence, builds documents and saves progress. Stay in your agent for setup, reviews and progress. [Native review support](docs/hosts.md#personal-campaign-review) depends on your client and permissions.

| Available locally | Requires a separate connection |
| --- | --- |
| Profile, memory, matching, document checks and disconnected practice | Public job feeds require an explicit source list and read budget. |
| Matching projects to a role without executing their code | GitHub needs a named repository grant. A local note or thread needs an exact file grant. Neither is active at installation. |
| Detection of common apps on the machine running Sprintflare | A browser profile, an open mailbox and an employer login are three different checks. |
| Campaign priorities, recovery and duplicate protection | [Host adapters](docs/hosts.md#execution-and-recovery) are required for account actions, live drafts, verification and delivery. There is no universal live application connector. |

No Sprintflare account, cloud service, model subscription or API key is required. A host you choose may process data remotely or charge for use. Keep one private workspace per candidate. The database is **not encrypted by Sprintflare**. [Privacy and permissions](docs/behavior.md)

## Verify it

From a source checkout with dependencies installed and a local Chrome or Chromium:

~~~sh
npm run check
npm run practice -- 300 4
~~~

The second command rehearses 300 fictional cases in up to four isolated browser contexts. Inspect the question counts, verified documents, uncertain attempts and duplicate holds. **No employer receives anything.** [Verification matrix](docs/readiness.md) · [Test requirements](docs/verification.md) · [Measure a pilot](docs/pilot.md)

[Architecture](docs/architecture.md) · [Installation guide](docs/install.md) · [Chrome Review](docs/chrome.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Sprintflare reuses selected MIT-licensed parsers and identity helpers from [Career-Ops](https://github.com/career-ops-hq/career-ops/tree/6a45bb60e8911c4016c1dd09c970db76ad9e910c). Its campaign engine and permission model are independent.
