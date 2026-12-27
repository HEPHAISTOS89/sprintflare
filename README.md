<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**The local autonomous career pipeline plugin for your AI agent.**

Plug Sprintflare into **Claude Code**, **Codex**, **Cursor**, or any MCP agent.<br />
Search roles by your rules, mine real proof from your code and GitHub, remember your answers,<br />
compose verified one-page PDFs, and prefill applications all the way to **Apply** with your sign-off.

**[Pipeline](#the-end-to-end-pipeline)** · **[Get started](#get-started)** · **[Prompts](#prompts)** · **[Resumes](#sample-resumes)** · **[Browser & Apply](#autonomy-levels-and-browser-execution)** · **[Architecture](#architecture)**

<sub>Local SQLite engine · Zero extra API key · Node.js 24.14+ · Zero fabricated skills · MIT License</sub>

</div>

---

## Why Sprintflare

Most job-search tools fall into two traps: generic resume templates that ignore your actual work, or reckless auto-apply scripts that hallucinate skills and blast low-fit applications.

Sprintflare takes a different approach. Instead of building another hosted wrapper, it turns **the AI agent you already use** into a stateful, evidence-backed career operator running locally on your machine:

- **End-to-end pipeline in one workspace:** from discovering openings and filtering hard constraints to mining real project evidence, remembering recurring form answers, generating role-tailored PDFs, and preparing browser forms for final review.
- **Grounded in real code, not invented buzzwords:** static analysis of your approved local repositories, pinned GitHub repos, work samples, and agent memory notes. Every claim traces back to a reviewed source and invalidates automatically if the source changes.
- **Your agent brings the model, Sprintflare brings the engine:** no extra subscription or LLM API key. All state, scoring, deduplication, PDF layout measurement, and safety checks run deterministically in local SQLite.
- **Human-in-the-loop up to Apply:** structured native review forms inside your chat, five explicit autonomy levels (L0 to L4), and a final approval gate before any submission leaves your machine.

## The end-to-end pipeline

```text
  1. DISCOVER & FILTER         2. MINE REAL EVIDENCE        3. RANK & TRIAGE
  28,474 ATS board pointers    Approved local repos,        Hard constraints first,
  + live public ATS readers    pinned GitHub commits,       weighted skill coverage,
  + SimplifyJobs & feeds       work samples & chat hints    dedup & attention budget
              │                            │                            │
              └────────────────────────────┼────────────────────────────┘
                                           ▼
  6. PREFILL & GATED APPLY     5. VERIFIED 1-PAGE PDF       4. SCOPED MEMORY
  Chrome Review extension      6 glyph-measured layouts,    Answer recurring questions
  or Playwright adapter:       independent PDF readback,    once per country, season,
  inspect -> fill -> apply     >=10pt floor, SHA-256 pack   contract & currency scope
```

| Stage | What Sprintflare does | Mode |
| --- | --- | --- |
| **Profile & Persistent Memory** | Stores reviewed background, skills, links, visual preferences by profession, and scoped Q&A answers with expiry dates. | **Core (default)** |
| **Ranking, Screening & Queue** | Evaluates hard constraints before weighted skill scoring, catches duplicates and prompt injections, and manages multi-client draft leases. | **Core (default)** |
| **Tailored 1-Page Resumes** | Selects relevant approved facts per role, renders across 6 monochrome layouts, and re-reads the generated PDF to verify text, links, and geometry. | **Core (default)** |
| **Keyless Job Discovery** | Searches a 28,474-board registry and live public endpoints (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Personio, SimplifyJobs) plus offline JSON/CSV/RSS/JSON-LD feeds. | **Opt-in** ([guide](docs/discovery.md)) |
| **Local Code, GitHub & Host Memory** | Statically scans approved local project directories, reads pinned GitHub repos, and extracts normalized hints from selected Claude/Codex memory files. | **Opt-in** ([guide](docs/evidence.md)) |
| **Browser Prefill, Validation & Apply** | Queues `inspect`, `scan`, `fill_form`, `validate_application`, and human-gated `submit_application` via the Chrome Review extension or an embeddable Playwright adapter. | **Developer Preview** ([guide](docs/chrome.md)) |

## Get started

### Claude Code or Codex (native plugin, one message)

Open a new, empty local folder outside any Git repository in **Claude Code** or **Codex**, and paste:

```text
Install the Sprintflare plugin
from HEPHAISTOS89/sprintflare
on GitHub via docs/plugins.md.
Check my existing setup.
Ask before changing settings.
Don't apply for me.
```

Your agent checks Node.js 24.14+, npm, and your client, then asks for permission before registering the [native plugin](docs/plugins.md). No separate Sprintflare account, API key, or manual terminal copy-paste required.

- **Claude Code** enables the plugin at local project scope for that folder.
- **Codex** registers the plugin in your user settings, while keeping the workspace locked to that launch folder.
- Prefer no user-level plugin registration? Ask for the [project-only setup](docs/install.md).
- Already installed or reopened the folder? Say `Continue my Sprintflare setup` to resume your saved draft.

### Cursor, Gemini CLI, VS Code, Copilot, Claude Desktop, OpenCode, or CLI

Sprintflare speaks standard MCP over stdio and ships a kit generator for **9 hosts** (`codex`, `claude`, `claude-desktop`, `cursor`, `gemini`, `copilot`, `vscode`, `opencode`, `json`). After `npm ci --ignore-scripts`:

```sh
npm run setup -- cursor
```

See [Agent setup](docs/hosts.md) for all targets, startup flags (public boards, GitHub, local project refresh, host memory), and standalone CLI workflows.

## Prompts

Speak naturally in your agent chat (or select the `sprintflare:sprintflare` skill explicitly).

### 1. Onboard your profile and tailor your first resume

```text
Use my attached resume.
I'm looking for software or data internships in Canada.
Help me review my profile and generate a one-page PDF
for the first opening I share.
```

Your agent extracts missing details, opens a native in-chat review form to activate your local profile, checks job eligibility and skill gaps, and generates a verified one-page PDF packet (`Resume.pdf`, `Resume.md`, `Answers.json`, and `review.json`).

### 2. Adapt the same profile to two completely different roles

```text
Compare my software and data internships.
Pick the project that best fits each one.
Make two one-page resumes using only facts I approved.
```

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/two-jobs-phone.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/two-jobs-still.svg">
  <img width="100%" src="docs/media/two-jobs.svg" alt="Two real resume excerpts. The software internship leads with a TypeScript course planner. The data internship leads with a Python study of bus delays.">
</picture>

Camille's **[software resume](docs/media/resumes/camille-software.webp)** leads with a TypeScript course planner. The **[data resume](docs/media/resumes/camille-data.webp)** leads with a Python study of bus delays. The postings also mention Docker and Tableau; neither appears on either PDF because Camille never approved those skills.

<sub>Two real PDF excerpts generated from one fictional profile (role labels and highlights added for clarity).</sub>

### 3. Discover openings, mine project evidence, and reuse scoped answers

```text
Plan a search for backend and platform roles in Toronto.
Show me the matching ATS boards before running any public read.
```

```text
Inspect my approved GitHub repo and local project folder for PDF parsing.
Show me the exact code behind each suggested resume bullet,
and ask what I personally built before adding it.
```

```text
Compare my saved openings and show the three strongest fits.
Group recurring application questions I can answer once,
and reuse my answers only for matching country, season, and contract rules.
```

```text
Which drafts are ready, what changed since my last session,
and which blockers still need my decision?
```

## Sample resumes

Six real one-page PDFs [reproduced from fictional profiles](docs/verification.md#reproduce-the-resume-examples) across distinct professions and measured body layouts (`axis`, `margin`, `timeline`, `folio`, `ledger`, `chapter`). Select any page to inspect it at full size.

| [Marketing](docs/media/resumes/marketing.webp) | [Finance](docs/media/resumes/finance.webp) | [Civil engineering](docs/media/resumes/civil.webp) |
| :---: | :---: | :---: |
| [![Marketing resume](docs/media/resumes/marketing.webp)](docs/media/resumes/marketing.webp) | [![Finance resume](docs/media/resumes/finance.webp)](docs/media/resumes/finance.webp) | [![Civil engineering resume](docs/media/resumes/civil.webp)](docs/media/resumes/civil.webp) |
| **[Product](docs/media/resumes/product.webp)** | **[Research](docs/media/resumes/research.webp)** | **[Backend](docs/media/resumes/backend.webp)** |
| [![Product resume](docs/media/resumes/product.webp)](docs/media/resumes/product.webp) | [![Research resume](docs/media/resumes/research.webp)](docs/media/resumes/research.webp) | [![Backend resume](docs/media/resumes/backend.webp)](docs/media/resumes/backend.webp) |

Want a different geometry? Ask **"Show me other layouts for this role."** Sprintflare renders up to six monochrome or accent layouts side by side, checks whether each preserves all supporting evidence, and remembers your preferred style per role. [How composition and PDF verification work](docs/resumes.md)

## Autonomy levels and browser execution

Sprintflare models the full application lifecycle across **five explicit autonomy levels** in your campaign policy, so you choose how far the agent goes:

| Level | Scope |
| --- | --- |
| **L0** | Research, discovery, filtering, and fit analysis only. No PDFs or form actions. |
| **L1 (default)** | Shortlist, group pending questions, and generate verified role-tailored one-page resume packets and `Answers.json`. |
| **L2** | Assist with form inspection, schema capture, and prefill, then stop for joint human review. |
| **L3** | Full prefill and post-blur validation (re-checking entered answers and exact uploaded PDF bytes), stopping before submission. |
| **L4** | Human-gated submission with a single-use approval, pre-recorded attempt state (no blind retries on timeout), and receipt reconciliation. |

### Browser execution today (`Developer Preview`)

The default plugin installation runs in local preparation mode and does not sign into accounts, read your mailbox, or submit applications on its own.

When you explicitly opt in, Sprintflare includes two browser execution paths:

1. **[Chrome Review extension + Native Messaging host](docs/chrome.md):** verifies your Chrome/Gmail profile via cryptographic nonce, routes queued postings to the active tab, and walks through `inspect` -> `scan` -> `fill_form` -> `validate_application` -> `submit_application`. Submission requires an L4 policy, fresh readback validation, and a trusted manual checkbox + click in the local popup.
2. **[Embeddable Playwright / host adapter](docs/hosts.md#execution-and-recovery):** programmatic `nativeFormPortal`, `bindFormPage` byte-level attachment verification, and `createFormReviewer` wave orchestration for trusted local hosts.

**Current scope boundary:** automated form writes are intentionally narrow today (single static same-origin `multipart/form-data` native HTML forms, up to 30 native controls, one `Resume.pdf`, no auth/CAPTCHA/MFA). Complex dynamic ATS portals such as Workday and custom SPA flows are not yet supported for automatic filling and require manual completion or future dedicated ATS adapters.

## Architecture

Sprintflare separates **untrusted inputs** (job listings, public feeds, scraped forms), **observations** (scanned repos, GitHub commits, agent memory notes), **proposals** (model suggestions), and **approved facts** (human-confirmed profile and scoped answers).

```text
  AI Agent (Claude Code / Codex / Cursor / MCP Host) + Sprintflare Skill
                         │  MCP stdio (27-30+ tools, native form elicitation)
                         ▼
               Local Sprintflare Engine (Node.js 24, ESM)
    ┌────────────────────┼────────────────────┬────────────────────┐
    │                    │                    │                    │
  Discovery          Evidence & Memory    Resume Typesetter    Execution & Preflight
  28,474 ATS index   Local code scanner   6 measured layouts   Form schema scanner
  6+ public readers  Pinned GitHub read   PDFKit + pdfjs-dist  Scoped Q&A resolver
  Offline imports    Host memory hints    Link & >=10pt proof  Chrome Review preview
    └────────────────────┴────────────────────┴────────────────────┘
                                  │
             Private local SQLite workspace (WAL, inode-pinned,
             transactional revisions, SHA-256 versioned dossiers)
```

### Privacy and safety guarantees

- **No silent approval:** an agent can stage proposals via `career_suggest`, never approve its own changes. Native MCP elicitation forms require direct human selection.
- **Fail-closed local storage:** each workspace is bound to a single candidate directory (`0700`/`0600` permissions, inode and database identity checks). Storage is local and unencrypted at the application layer, so use disk encryption and never share passwords, tokens, or verification codes with your agent.
- **Prompt-injection defense:** job descriptions, form labels, code comments, and memory excerpts are treated as untrusted data and screened before evaluation.
- **Language note:** English is the primary supported language for requirement parsing and resume section headers.

## Documentation

- [Native plugins (Claude Code & Codex)](docs/plugins.md) · [Project-only setup](docs/install.md) · [All 9 MCP hosts & startup flags](docs/hosts.md)
- [Keyless job discovery](docs/discovery.md) · [Code, GitHub & memory evidence](docs/evidence.md) · [Resume composition & layouts](docs/resumes.md)
- [Chrome Review extension (Developer Preview)](docs/chrome.md) · [Workflows & CLI reference](docs/workflows.md)
- [Architecture](docs/architecture.md) · [Decisions, scoring & privacy](docs/behavior.md) · [Verification & test matrix](docs/verification.md) · [V1 checklist & limits](docs/release-v1.md)

## Contributing and feedback

Found a bug or testing with a new MCP host? [Open an issue](https://github.com/HEPHAISTOS89/sprintflare/issues) with your client, the step, and what you expected (please leave out private resumes, personal details, and local paths).

To run the full local verification suite from a source checkout (requires Node.js 24.14+):

```sh
npm ci --ignore-scripts
npm test
npm run check
```

---

<sub>[MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · Includes MIT-licensed ATS parsers and identity helpers from [Career-Ops](https://github.com/career-ops-hq/career-ops/tree/6a45bb60e8911c4016c1dd09c970db76ad9e910c)</sub>
