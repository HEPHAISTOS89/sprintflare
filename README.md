<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**Find jobs that fit. Tailor your resume. Stop answering the same questions.**

An open-source, local-first career workspace for **Claude Code**, **Codex**, and MCP clients.

[Why Sprintflare](#why-sprintflare) · [Sample resumes](#sample-resumes) · [Get started](#get-started) · [What to ask](#what-to-ask) · [Safety & privacy](#safety--privacy) · [Roadmap](#status--roadmap) · [Contributing](#contributing)

</div>

---

Job hunting with general-purpose AI usually means copy-pasting the same resume into dozens of chats, fixing hallucinated skills, and answering the same portal questions over and over.

**Sprintflare** gives your existing coding agent a structured, local SQLite workspace. Bring a resume and a few job links: your agent compares posted requirements against work you have actually done, flags missing evidence, composes a verified one-page PDF for each role, groups repeated form questions, and keeps your approved facts and application history portable across agents.

- **Local-first and private:** runs on your machine with Node.js 24.14+. No Sprintflare account, cloud database, subscription, or extra API key.
- **Zero fabricated skills:** requirements without approved evidence are flagged as gaps, never silently added to your PDF.
- **Portable across agents:** switch between Claude Code, Codex, Cursor, or the CLI without rebuilding your profile or history.
- **Explicit approval gates:** nothing is submitted by default. Every profile change, batch, or form submission requires your approval.

## Why Sprintflare

| Capability | How it works |
| --- | --- |
| **Evidence-grounded resumes** | Every bullet traces back to approved facts from your profile, resumes, or opt-in local project discovery. |
| **20 composable one-page designs** | Native PDFKit vector rendering verified page by page (text extraction, clickable links, printable margins, Letter & A4). |
| **Deduplicated portal questions** | Groups recurring application questions across roles so you decide once per genuinely distinct question. |
| **Host-mediated browser preview** | Prepares forms in your browser with destination, answer, and PDF fingerprint checks before any Apply click. |
| **Verified engineering discipline** | Offline test suite, clean-install packaging checks, and a documented [verification ledger](docs/readiness.md). |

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

### Across professions and layouts

| [Marketing](docs/media/resumes/marketing.webp) | [Finance](docs/media/resumes/finance.webp) | [Civil engineering](docs/media/resumes/civil.webp) |
| :---: | :---: | :---: |
| [![Marketing resume](docs/media/resumes/marketing.webp)](docs/media/resumes/marketing.webp) | [![Finance resume](docs/media/resumes/finance.webp)](docs/media/resumes/finance.webp) | [![Civil engineering resume](docs/media/resumes/civil.webp)](docs/media/resumes/civil.webp) |
| **[Product](docs/media/resumes/product.webp)** | **[Research](docs/media/resumes/research.webp)** | **[Backend](docs/media/resumes/backend.webp)** |
| [![Product resume](docs/media/resumes/product.webp)](docs/media/resumes/product.webp) | [![Research resume](docs/media/resumes/research.webp)](docs/media/resumes/research.webp) | [![Backend resume](docs/media/resumes/backend.webp)](docs/media/resumes/backend.webp) |

## Get started

**Prerequisites:** Node.js `24.14+` and `npm`. Sprintflare has no separate account or API key; your existing agent and model provider keep their own billing and settings.

### 1. Connect to Claude Code or Codex (recommended)

Open an empty, private local folder in **Claude Code** or **Codex** on macOS, then ask:

> Install Sprintflare from HEPHAISTOS89/sprintflare using [the native plugin guide](docs/plugins.md). Check for an existing connection first. Help me review my profile here, then compare two job listings. Don't send anything.

Your agent checks prerequisites, previews every setting it intends to change, and asks for permission before connecting. Where your client supports native forms, you review and activate your profile directly in chat.

Other setups:
- **[Project-only setup](docs/install.md)** (no user-level plugin registration)
- **[Cursor, Claude Desktop, Gemini CLI, VS Code, OpenCode & other MCP clients](docs/hosts.md)**

### 2. Try the offline demo locally (30 seconds)

Want to inspect the resume engine and PDF output first without connecting an agent or using personal data?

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
| **Find opportunities** | "Find summer engineering internships in Canada on my approved boards. Explain the best five and why you ruled out the rest." |
| **Tailor a resume** | "Use my approved projects to tailor a one-page resume to this role. Show me which requirements still lack evidence." |
| **Explore designs** | "Show me five designs for this role keeping the exact same facts. Let me compare them before saving a preference." |
| **Reuse answers** | "Group repeated questions across these applications. Ask me once for each genuinely different decision." |
| **Sync local projects** | "Check my local projects for changes. Show me what you found before adding it to my profile." |
| **Prepare forms** | "Fill these three forms, check the attachments and leave them for me to review." |
| **Delegate safely** | "Keep applying to matching US backend internships, up to ten per day, until I tell you to stop." |
| **Check progress** | "Which applications have receipts, which are uncertain, and which need my help?" |

Use your own words, in your own language. Search coverage depends on configured public sources. Local project and host memory discovery are strictly opt-in.

## Safety & privacy

**Nothing is submitted by default.** Preparing a PDF is completely local. Filling an external portal or uploading a file can share data before you click Apply, so Sprintflare requires both a compatible browser and explicit permission.

- **Single application:** review the final request in a trusted client or submit it yourself.
- **Fixed batch:** approve the exact verified forms, cap, and time window together.
- **Standing rule:** explicitly approve a saved rule once. It runs only while your agent is active and can be paused, inspected, or removed at any time. Any change to your profile or criteria requires fresh review.

Automatic applications are a **browser preview**, not a background daemon. Your agent operates the browser while Sprintflare verifies the reported destination, answers, and PDF SHA-256 fingerprint and logs the attempt before authorizing a click. Sprintflare cannot independently see the browser; missing evidence, new legal terms, CAPTCHAs/MFA, and uncertain outcomes stop for human review. A recorded attempt is never treated as a confirmed receipt.

Your local workspace holds your profile, decisions, and history. Data you share in chat remains subject to your AI client's settings. Automatic submission does not grant email inbox access or permission to create accounts.

## Status & Roadmap

Sprintflare is in **active public preview** and is being improved in the open.

**Solid today:**
- Deterministic, evidence-grounded one-page PDF engine with 20 composable art directions (Letter and A4)
- Local SQLite workspace, approval inbox, question deduplication, and cross-agent handoff (Claude Code, Codex, Cursor, MCP, CLI)
- Opt-in local Git/project discovery with privacy redaction and western/European market support
- Automated test suite, clean-install verification, and readiness checks

**Actively improving (feedback welcome):**
- Expanding real-world ATS portal coverage and edge-case form handling in the browser preview
- Broadening guided native-plugin setup beyond macOS (smoother Linux and Windows flows)
- Adding more localized resume conventions, market rules, and user-requested design presets
- Tightening onboarding friction based on real job-search and internship-search runs

## Contributing

Sprintflare is built to get sharper with real-world job search feedback. If you are looking for an internship or role and hit a rough edge, you can help directly by:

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
