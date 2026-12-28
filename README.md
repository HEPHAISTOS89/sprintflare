<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**Find jobs that fit. Tailor your resume. Stop answering the same questions.**

A private career workspace for **Claude Code** and **Codex**. Also available through MCP and the CLI.

[Get started](#get-started) · [What to ask](#what-to-ask) · [Sample resumes](#sample-resumes) · [What gets sent](#what-gets-sent)

</div>

Bring a resume and a few job links. Sprintflare helps your agent compare requirements with work you've actually done, flag missing evidence and prepare a one-page PDF for each role. Change agents without starting over: the same local workspace keeps your approved facts and application history.

## Get started

**Private beta** · Open an empty, private folder in Claude Code or Codex on your Mac. With access to this repository, ask:

> Install Sprintflare from HEPHAISTOS89/sprintflare using [the native plugin guide](docs/plugins.md). Check for an existing connection first. Help me review my profile here, then compare two job listings. Don't send anything.

The agent checks local prerequisites (Node.js 24.14+ and npm), explains the settings it will change, and asks before connecting. Review your profile in chat where the client supports native forms. No separate Sprintflare account, subscription or API key. Your existing agent and providers may have their own costs.

[Project-only setup](docs/install.md) · [Cursor, Claude Desktop and other MCP clients](docs/hosts.md) · [Private npx bundle](docs/install.md)

## What to ask

| Your goal | Try asking your agent |
| --- | --- |
| Find opportunities | “Find summer engineering internships in Canada on my approved boards. Explain the best five and why you ruled out the rest.” |
| Improve a resume | “Use my approved projects to tailor a one-page resume to this role. Show me which requirements still lack evidence.” |
| Reuse answers | “Group repeated questions across these applications. Ask me once for each genuinely different decision.” |
| Update your profile | “Check my local projects for changes. Show me what you found before adding it to my profile.” |
| Prepare forms | “Fill these three forms, check the attachments and leave them for me to review.” |
| Delegate | “Keep applying to matching US backend internships, up to ten per day, until I tell you to stop.” |
| Check progress | “Which applications have receipts, which are uncertain, and which need my help?” |

Use your own words, in your own language. Search coverage depends on configured sources. Local project and memory discovery is optional.

## What gets sent

**Nothing is submitted by default.** Preparing a PDF is local. Filling a portal or uploading a file can share data before you click Apply. Your agent needs a compatible browser and permission to do that.

- **One application:** review the final request in a trusted client or finish it yourself.
- **A fixed batch:** approve the exact verified forms, budget and end time together.
- **Future matches:** explicitly approve a saved rule once. It applies while your agent is running, across sessions, until disabled. Ask to pause, resume, inspect or remove it. A new profile or changed criteria require review.

Automatic applications are a **browser preview**, not a background service. The agent operates the browser; Sprintflare checks the reported destination, answers and PDF fingerprint and records the attempt before authorizing a click. It cannot independently see the browser. Missing evidence, new terms and uncertain outcomes need review. A recorded attempt is not a confirmed receipt.

Your local workspace holds your profile, decisions and history. Information shared with your agent is subject to that client's settings. Automatic submission does not grant inbox access or permission to create accounts.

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

Ask Claude Code or Codex to save your favorite for one kind of job. Trying a design doesn't change your profile.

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

[How applications work](skills/sprintflare/references/browser.md) · [Resume checks](docs/resumes.md) · [Verification evidence](docs/readiness.md) · [License](LICENSE)
