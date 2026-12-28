<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**Turn your AI agent into your personal career operator.**

Plug Sprintflare into **Claude Code**, **Codex**, **Cursor**, or any MCP agent.<br />
Discover high-fit roles across North America, Europe, UK and Oceania, build verified one-page resumes from your real work,<br />
and pre-fill real applications in your own Chrome browser all the way to **Apply** with your final sign-off.

**[The Problem](#the-problem)** · **[Our Ambition](#our-ambition)** · **[What You Get](#what-you-get)** · **[Setup (Claude, Codex, Cursor & more)](#setup-across-your-ai-agents)** · **[Example Prompts](#example-prompts)** · **[Sample Resumes](#sample-resumes)**

</div>

---

## The Problem

Job searching today forces you into a broken choice:

1. **Do it by hand and burn out:** rewriting your resume for every role, filtering hundreds of noisy listings, repeating the exact same work-authorization, notice-period and salary questions across Workday, Greenhouse, Lever, Welcome to the Jungle and Personio, and losing track of where you already applied.
2. **Use a generic auto-apply bot and burn your reputation:** mass-blasting generic or hallucinated resumes, inventing skills you never used, triggering CAPTCHAs in throwaway browsers, and risking embarrassing double-applications or wrong legal answers.

## Our Ambition

Sprintflare was built around one simple conviction: **you should spend your energy preparing for interviews, not fighting application forms, without ever giving up truth or control.**

Instead of asking you to move your career into another closed SaaS dashboard, Sprintflare plugs directly into the AI agent you already work with every day. Your agent handles the heavy lifting end to end, from understanding your real background to preparing each application in your own Chrome browser, while **every claim stays grounded in your real work and every final Apply click stays yours**.

## What You Get

- **Zero starting from scratch (Career Twin):** with your 1-click approval, Sprintflare can discover your existing Claude/Codex/Cursor notes, your local Git projects (even across multiple personal, school or work emails), and your existing CV PDFs, while stripping out API keys/secrets and flagging private employer repos automatically.
- **Less noise from day one (Negative Memory):** tell your agent what you never want again ("no more PHP", "no consulting agencies", "remote only", "not below 80k EUR") and Sprintflare filters low-fit openings out before you waste a minute on them.
- **Real, role-tailored one-page PDFs:** no stuffed buzzwords, no ugly wall-of-text exports. Sprintflare adapts your real projects and accomplishments to each role, switches automatically between **A4** (Europe, UK, Switzerland, Australia, NZ) and **US Letter** (US, Canada), and supports **EN, FR, DE, ES, NL and IT** resume headings.
- **Built for real Western & European job markets:** handles North America, UK, EU/EEA, Switzerland, Nordics and Oceania out of the box, including `USD`, `CAD`, `GBP`, `EUR`, `CHF`, `AUD`, `NZD`, `SEK`, `DKK`, `NOK` and `PLN`, strict EU vs non-EU legal scoping, and RGPD/privacy protection.
- **Real Chrome pre-fill up to Apply (Host Browser Bridge):** prefers your active Chrome profile signed into the email on your resume so your existing Google/SSO logins and browser autofill just work. Pauses cleanly for logins, 2FA or CAPTCHAs without losing a single typed field, verifies every filled value and PDF attachment, and locks every submission before you confirm **Apply** so you never double-apply.
- **Gets faster with every application:** when a portal asks a new question (notice period, expected salary, work authorization), Sprintflare remembers your confirmed answer and proposes reusing it on the next 50 matching roles.

---

## Sample Resumes

Real one-page PDFs generated from candidate facts across distinct roles and layouts. Every bullet traces back to approved experience; unapproved skills are never fabricated.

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

---

## Setup Across Your AI Agents

Sprintflare works natively with **Claude Code**, **Codex**, **Cursor**, **Claude Desktop**, **VS Code**, **GitHub Copilot**, **Gemini CLI**, and **OpenCode**. You do not need an extra subscription or a separate Sprintflare API key.

### 1. Claude Code & Codex (guided plugin install in chat)

Create an empty private folder for your job search, open **Claude Code** or **Codex** inside it, and paste:

```text
Install Sprintflare here:
https://github.com/HEPHAISTOS89/sprintflare/blob/main/docs/install.md
```

Your agent checks your environment, asks permission before connecting the plugin, and walks you through setting up your profile right inside the conversation.

### 2. Cursor, Claude Desktop, VS Code, Gemini CLI, Copilot & OpenCode

Clone or install Sprintflare, run `npm ci --ignore-scripts`, then generate a ready-to-use private connection kit for your client:

```sh
# Cursor
npm run setup -- cursor

# Claude Desktop / VS Code / Gemini CLI / Copilot / OpenCode
npm run setup -- claude-desktop
npm run setup -- vscode
npm run setup -- gemini
npm run setup -- copilot
npm run setup -- opencode

# Generate kits for all 9 supported hosts at once
npm run setup -- all
```

### 3. Power-user flags (Chrome pre-fill + Career Twin auto-discovery)

Once your personal workspace is initialized, you can enable full browser execution and automatic local memory discovery when generating a bound config for **Codex**, **Claude Code**, or **Cursor**:

```sh
# Example for Codex (swap "codex" for "claude" or "cursor")
node bin/sprintflare.mjs config codex \
  --home "/path/to/your/private-workspace" \
  --bind \
  --personal-review \
  --host-browser \
  --career-twin
```

| Mode | What it unlocks |
| --- | --- |
| Default | Safe search, role scoring, grounded one-page PDFs, grouped Q&A memory, zero external actions. |
| `--personal-review` | Native in-chat review cards to approve profile updates, answers and campaign choices in one click. |
| `--host-browser` | Connects your agent's Chrome browser to Greenhouse, Lever, Ashby, Workday, Welcome to the Jungle, Teamtailor, Personio and more, with identity matching, login/CAPTCHA pause-and-resume, readback verification and anti-duplicate Apply locks. |
| `--career-twin` | Auto-discovers Claude/Codex/Cursor memories, multi-email Git repos and local CVs behind a privacy firewall, tracks incremental updates (Delta Watch), captures Negative Memory, suggests Multi-Persona tracks and promotes reusable answers after each application. |

---

## Example Prompts

Just talk naturally to your agent once Sprintflare is connected.

### Kick off your profile and sync your Career Twin

```text
Scan my local Claude/Codex notes, my Git projects (including my school and work emails),
and my existing CV PDFs. Show me what you found, strip out any private employer details,
and suggest my strongest role personas before saving anything.
```

### Set your rules and find high-fit openings (US, Canada, UK or Europe)

```text
I'm targeting Backend and AI Engineer roles in France, Switzerland, and remote Europe.
Minimum 85,000 EUR/year (or 120,000 CHF in Zurich). No consulting agencies, no PHP.
Show me the best matching openings and flag any visa or skill gaps honestly.
```

### Tailor and compare one-page resumes in English or French

```text
Compare my top 3 shortlisted roles.
Generate a one-page A4 resume in French for the Paris role and an English A4 resume
for the Zurich role using only my verified projects. Show me 3 layout options to pick from.
```

### Pre-fill an application in your Chrome browser up to Apply

```text
Prepare and pre-fill the application for the Backend Engineer role at ExampleCo
using my Chrome profile signed into my resume email.
Pause if there is a login or CAPTCHA, verify every filled field and my attached Resume.pdf,
then show me the final summary and wait for my OK before clicking Apply.
```

### Learn and speed up the next wave

```text
Which reusable answers from today's applications can we save for future roles,
what changed in my local projects since last week, and which 5 roles are ready next?
```

---

## How Far Should the Agent Go?

You choose your comfort level at any time, from pure research to assisted execution:

| Level | Mode | What happens |
| --- | --- | --- |
| **L0** | Research only | Find and score roles, spot blockers and pay ranges. No files written. |
| **L1** | Resume & answers | Generate tailored one-page PDFs and answer recurring questions once. |
| **L2** | Assisted pre-fill | Open the portal in your Chrome profile, fill verified fields and attach `Resume.pdf`. You review and click Apply. |
| **L3** | Guided batch | Run through your shortlisted roles step by step, pausing for logins, CAPTCHAs and your confirmation before every Apply. |
| **L4** | Full approval-gated submit | Same safety checks plus native confirmation dialog and two-phase anti-duplicate Apply lock before recording receipts. |

---

## Documentation & Trust

Everything runs locally on your machine under the MIT license. Want to inspect how Sprintflare verifies every safety boundary, PDF check and test suite?

- [First-use installation guide](docs/install.md)
- [All 9 supported hosts and startup flags](docs/hosts.md)
- [Resume composition and verification](docs/resumes.md)
- [Chrome Review and Host Browser execution](docs/chrome.md)
- [Verification and readiness contract](docs/readiness.md)
