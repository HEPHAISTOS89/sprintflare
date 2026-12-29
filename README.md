<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**Find jobs that fit. Tailor your resume. Stop answering the same questions.**

An open-source, local-first career workspace for **Claude Code**, **Codex**, and MCP clients.

[Why Sprintflare](#why-sprintflare) · [Features](#features) · [Get started](#get-started) · [What to ask](#what-to-ask) · [Safety & privacy](#safety--privacy) · [Sample resumes](#sample-resumes) · [Roadmap](#status--roadmap) · [Contributing](#contributing)

</div>

---

Job hunting with general-purpose AI usually means copy-pasting the same resume into dozens of chats, fixing hallucinated skills, and answering the same portal questions over and over.

**Sprintflare** gives your existing coding agent a structured, local SQLite workspace for **full-time roles, internships, contracts, and career transitions across tech and non-tech fields**. Search and filter thousands of listings across your approved boards, tailor a verified one-page PDF for each role, reuse answers across applications, prepare browser forms with strict approval gates, and keep your entire career history portable across agents.

- **Local-first and private:** runs on your machine with Node.js 24.14+. No Sprintflare account, cloud database, subscription, or extra API key.
- **Zero fabricated skills:** requirements without approved evidence are flagged as gaps, never silently added to your PDF.
- **Portable across agents:** switch between Claude Code, Codex, Cursor, or the CLI without rebuilding your profile or history.
- **Explicit approval gates:** nothing is submitted by default. Every profile change, batch, or form submission requires your approval.

## Why Sprintflare

Most job-search tools either lock your data in a paid cloud SaaS, pad your resume with unverified buzzwords, or spam hundreds of generic applications. Sprintflare treats your job search like a disciplined local engineering workflow: **verified facts in, transparent ranking, tailored one-page PDFs out, and human approval before anything leaves your machine.**

## Features

### 1. Search, filter, and rank across thousands of jobs
- Discover and normalize opportunities across configured public job boards, exports, and company portals (supporting Western and European markets, currencies, and ATS formats).
- Filter by your exact criteria: role titles, seniority and contract type (full-time, senior, mid-level, new grad, contract, or internship), countries and cities, remote/hybrid/on-site work mode, pay floor, eligibility rules, and companies or skills to avoid.
- Deduplicate cross-posted listings and rank the best matches transparently, explaining why the top roles fit and why the rest were ruled out.

### 2. Evidence-grounded resume tailoring (20 composable designs)
- Compare each posting against work you have actually done and approved, highlighting missing requirements as honest evidence gaps instead of inventing skills.
- Render crisp, single-page vector PDFs with native PDFKit (Letter and A4 auto-selected by market), verified page by page for text extraction, clickable links, and printable margins.
- Choose from **20 distinct art directions** or mix layers (header, typography, section layout, entry style, monochrome or contrast-checked accent color) without changing your facts. See [Sample resumes](#sample-resumes) below.

### 3. Local Career Twin and portable memory
- Store your approved profile, projects, decisions, negative preferences, and application history in one local SQLite workspace.
- Optionally scan local Git repositories and resumes to surface new work and project updates for your review, with built-in privacy redaction for secrets and internal code.
- Switch freely between Claude Code, Codex, Cursor, Claude Desktop, Gemini CLI, VS Code, OpenCode, or the standalone CLI without starting over.

### 4. Smart question deduplication
- Detect and group repeated screening questions across applications (work authorization, sponsorship, start dates, relocation, compensation expectations).
- Answer once for each genuinely distinct decision and reuse approved answers consistently across portals.

### 5. Browser form preparation and approval gates (preview)
- Fill application forms and attach the exact tailored resume inside your browser while checking the reported destination, answers, and PDF SHA-256 fingerprint before authorizing an Apply click.
- Pause automatically for CAPTCHAs, MFA, missing evidence, new legal terms, or uncertain outcomes.
- Choose your level of control: single application review, a fixed pre-approved batch with caps, or an explicit standing rule that can be paused or removed anytime.

### 6. End-to-end campaign tracking
- Track every opportunity across its full lifecycle: shortlisted, missing evidence, ready to review, prepared, awaiting confirmation, or receipt logged.
- Keep attempts clearly separated from confirmed receipts so you always know which applications succeeded, which are uncertain, and which need your attention.

## Get started

**Prerequisites:** Node.js `24.14+` and `npm`. No Sprintflare account, subscription, or extra API key required; your existing agent keeps its own settings and billing.

### Option 1: Claude Code or Codex (fastest)

Open an empty, private local folder on macOS and paste this prompt into your agent:

```text
Install and set up Sprintflare from https://github.com/HEPHAISTOS89/sprintflare using docs/plugins.md.
Then help me set up my profile and compare two job postings. Do not submit anything.
```

Your agent checks prerequisites, previews every change before touching settings, and asks for your approval. Where supported, you review and activate your profile directly in chat.

[Preview the plugin workflow](https://github.com/HEPHAISTOS89/sprintflare/blob/main/plugins/README.md#plugin-gallery) · Prefer not to register a plugin? Use the **[project-only setup](docs/install.md)** instead.

### Option 2: Cursor, Claude Desktop, Gemini CLI, VS Code, OpenCode & other MCP clients

**Either** ask your agent directly:

```text
Install and set up Sprintflare for this client from https://github.com/HEPHAISTOS89/sprintflare using docs/hosts.md.
Then help me set up my profile. Do not submit anything.
```

**Or** generate a ready-to-use local kit in 3 commands (never edits your global config):

```sh
git clone https://github.com/HEPHAISTOS89/sprintflare.git
cd sprintflare && npm ci --ignore-scripts
npm run setup -- cursor   # or: claude-desktop, gemini, vscode, copilot, opencode, json, all
```

This creates a verified private folder with the matching MCP config, local Skill, and a short `CONNECT.md` walkthrough. See **[all supported clients](docs/hosts.md)** for details.

### Option 3: Try the offline demo in 30 seconds (no agent needed)

Want to test the one-page PDF engine locally without connecting an agent or using personal data?

```sh
git clone https://github.com/HEPHAISTOS89/sprintflare.git
cd sprintflare
npm ci --ignore-scripts
npm run compare
```

`npm run compare` renders three fictional candidates for the same role into one-page PDFs and a combined `Compare-profiles.pdf` locally, with zero network calls. You can also explore the simulated campaign workspace via CLI:

```sh
node bin/sprintflare.mjs demo --home .sprintflare/example
node bin/sprintflare.mjs list --home .sprintflare/example
```

See [Working with Sprintflare](docs/workflows.md) for the full CLI and workspace walkthrough.

## What to ask

| Your goal | Try asking your agent |
| --- | --- |
| **Find & filter jobs** | "Find full-time backend or product roles in Europe or remote above my salary floor. Explain the best five and why you ruled out the rest." |
| **Tailor a resume** | "Use my approved experience and projects to tailor a one-page resume to this role. Show me which requirements still lack evidence." |
| **Explore designs** | "Show me five designs for this role keeping the exact same facts. Let me compare them before saving a preference." |
| **Reuse answers** | "Group repeated questions across these applications. Ask me once for each genuinely different decision." |
| **Sync local projects** | "Check my local projects for changes. Show me what you found before adding it to my profile." |
| **Prepare forms** | "Fill these three forms, check the attachments and leave them for me to review." |
| **Delegate safely** | "Keep applying to matching full-time roles or internships on my approved boards, up to ten per day, until I tell you to stop." |
| **Check progress** | "Which applications have receipts, which are uncertain, and which need my help?" |

Use your own words, in your own language. Search coverage depends on configured public sources. Local project and host memory discovery are strictly opt-in.

## Safety & privacy

**Nothing is submitted by default.** Preparing a PDF is completely local. Filling an external portal or uploading a file can share data before you click Apply, so Sprintflare requires both a compatible browser and explicit permission.

- **Single application:** review the final request in a trusted client or submit it yourself.
- **Fixed batch:** approve the exact verified forms, cap, and time window together.
- **Standing rule:** explicitly approve a saved rule once. It runs only while your agent is active and can be paused, inspected, or removed at any time. Any change to your profile or criteria requires fresh review.

Automatic applications are a **browser preview**, not a background daemon. Your agent operates the browser while Sprintflare verifies the reported destination, answers, and PDF SHA-256 fingerprint and logs the attempt before authorizing a click. Sprintflare cannot independently see the browser; missing evidence, new legal terms, CAPTCHAs/MFA, and uncertain outcomes stop for human review. A recorded attempt is never treated as a confirmed receipt.

Your local workspace holds your profile, decisions, and history. Data you share in chat remains subject to your AI client's settings. Automatic submission does not grant email inbox access or permission to create accounts.

## Sample Resumes

<sub>All sample candidates, companies, and universities are fictional.</sub>

### Same facts. Twenty different designs.

Camille is applying for a software internship. **Precision** puts section labels in the margin, **Editorial** gives projects more room, and **Blueprint** makes the timeline easy to follow. These are renders of the actual PDFs.

<a href="docs/designs.md">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/media/designs/trio-phone.webp">
    <img width="100%" src="docs/media/designs/trio.webp" alt="Camille's resume in Precision, Editorial and Blueprint. Open the full gallery.">
  </picture>
</a>

**[Browse all 20 designs →](docs/designs.md)** · [Precision](docs/media/designs/precision.webp) · [Editorial](docs/media/designs/editorial.webp) · [Blueprint](docs/media/designs/blueprint.webp)

> Show me five designs for my resume. Keep the facts the same. Then try the header from Heritage with the section layout from Precision.

Ask Claude Code or Codex to save your favorite for one kind of job. Trying a design never modifies your profile.

### One profile, adapted to two different roles

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/two-jobs-phone.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/two-jobs-still.svg">
  <img width="100%" src="docs/media/two-jobs.svg" alt="Two real resume excerpts. The software internship leads with a TypeScript course planner. The data internship leads with a Python study of bus delays.">
</picture>

Camille's **[software resume](docs/media/resumes/camille-software.webp)** leads with a TypeScript course planner. The **[data resume](docs/media/resumes/camille-data.webp)** leads with a Python study of bus delays. Even though the job postings mention Docker and Tableau, neither appears on either PDF because Camille never approved them.

### Across professions, seniority levels, and layouts

Sprintflare works across full-time roles, internships, and career changes in both technical and non-technical fields:

| [Marketing](docs/media/resumes/marketing.webp) | [Finance](docs/media/resumes/finance.webp) | [Civil engineering](docs/media/resumes/civil.webp) |
| :---: | :---: | :---: |
| [![Marketing resume](docs/media/resumes/marketing.webp)](docs/media/resumes/marketing.webp) | [![Finance resume](docs/media/resumes/finance.webp)](docs/media/resumes/finance.webp) | [![Civil engineering resume](docs/media/resumes/civil.webp)](docs/media/resumes/civil.webp) |
| **[Product](docs/media/resumes/product.webp)** | **[Research](docs/media/resumes/research.webp)** | **[Backend](docs/media/resumes/backend.webp)** |
| [![Product resume](docs/media/resumes/product.webp)](docs/media/resumes/product.webp) | [![Research resume](docs/media/resumes/research.webp)](docs/media/resumes/research.webp) | [![Backend resume](docs/media/resumes/backend.webp)](docs/media/resumes/backend.webp) |

## Status & Roadmap

Sprintflare is in **active public preview** and is being improved in the open.

**Solid today:**
- Deterministic, evidence-grounded one-page PDF engine with 20 composable art directions (Letter and A4)
- Local SQLite workspace, approval inbox, question deduplication, and cross-agent handoff (Claude Code, Codex, Cursor, MCP, CLI)
- Opt-in local Git/project discovery with privacy redaction and Western/European market support
- Automated test suite, clean-install verification, and readiness checks

**Actively improving (feedback welcome):**
- Expanding real-world ATS portal coverage and edge-case form handling in the browser preview
- Broadening guided native-plugin setup beyond macOS (smoother Linux and Windows flows)
- Adding more localized resume conventions, market rules, and user-requested design presets
- Tightening onboarding friction based on real full-time, contract, and internship job-search runs

## Contributing

Sprintflare is built to get sharper with real-world job search feedback. Whether you are applying for full-time roles, contracts, or internships, you can help directly by:

- **Opening an issue** with broken ATS form patterns, layout bugs, missing market/currency rules, or rough onboarding moments
- **Suggesting design directions** or sharing where a one-page PDF layout struggled with your real career history
- **Submitting a pull request** with tests for new adapters, market rules, or resume improvements

### Local verification

Before opening a pull request, run the test suite and verification checks locally:

```sh
npm ci --ignore-scripts
npm test
npm run check
```

## Documentation

- [Native plugins for Claude Code & Codex](docs/plugins.md)
- [Project-only setup](docs/install.md)
- [MCP kits for Cursor, Claude Desktop, Gemini CLI, VS Code & OpenCode](docs/hosts.md)
- [All 20 resume art directions](docs/designs.md) · [Resume engine & checks](docs/resumes.md)
- [Workflows & CLI guide](docs/workflows.md) · [How browser applications work](skills/sprintflare/references/browser.md)
- [Architecture](docs/architecture.md) · [Verification guide](docs/verification.md) · [Readiness ledger](docs/readiness.md)
- [MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
