<div align="center">

# <img src="public/mark.svg" alt="" width="34"> Sprintflare

**Compare jobs and tailor your resume in Claude Code or Codex.**

Share your experience once. See which openings fit, what's missing<br />
and how your one-page resume changes from one role to the next.

**[Get started](#get-started)** · [Prompts](#prompts) · [Resumes](#sample-resumes) · [How it works](#how-it-works)

<sub>Private Mac beta · No extra API key · You decide where to apply</sub>

</div>

## Get started

In **Claude Code** or **Codex**, open a new, empty folder on your Mac, outside any Git repository. Paste this message into the chat:

```text
Install the Sprintflare plugin
from HEPHAISTOS89/sprintflare
on GitHub via docs/plugins.md.
Check my existing setup.
Ask before changing settings.
Don't apply for me.
```

Your assistant checks the [private repo](https://github.com/HEPHAISTOS89/sprintflare), Node.js 24.14+, npm and your client. With your permission, it installs the [native plugin](docs/plugins.md). No Sprintflare account or terminal commands to copy.

**Claude Code** enables it for this folder. **Codex** adds it to your user settings, but the server opens your profile only when launched from this folder. Prefer not to change user settings? Ask for the [project-only setup](docs/install.md).

**Already installed, or asked to reopen the folder?** In the same folder, say `Continue my Sprintflare setup`. Your assistant checks for a saved draft instead of starting over.

## Prompts

Use your own words. To select the plugin explicitly, look for `sprintflare:sprintflare` in your agent's Skills.

### Make your first resume

```text
Use my attached resume.
I'm looking for software or
data internships in Canada.
Help me review my profile
and make a one-page PDF for
the first job I share.
```

1. **Review your profile.** No resume yet? Describe your education, work or projects. Check the dates, target countries and job titles before choosing **Activate this local profile** in the chat.
2. **Add one job.** Paste the description and direct link into the review form. Confirm it's open only if you've checked. Choose **Save this posting**.
3. **Check the fit and open your PDF.** Sprintflare flags gaps rather than inventing experience. It may skip a poor fit. A draft can still say *Needs review* if the employer's form hasn't been checked.

### Decide where to spend your time

```text
Compare my saved openings.
Show the three strongest fits.
For each, explain one reason
to apply and one gap to check.
Flag duplicates and deadlines.
```

### Adapt the same experience to two roles

```text
Compare my software and data
internships. Pick the project
that best fits each one.
Make two one-page resumes
using only facts I approved.
```

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/two-jobs-phone.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/two-jobs-still.svg">
  <img width="100%" src="docs/media/two-jobs.svg" alt="Two real resume excerpts. The software internship leads with a TypeScript course planner. The data internship leads with a Python study of bus delays.">
</picture>

Camille’s **[software resume](docs/media/resumes/camille-software.webp)** opens with a course planner. The **[data resume](docs/media/resumes/camille-data.webp)** leads with a study of bus delays. The postings also mention Docker and Tableau. Neither appears on the resumes because Camille never claimed either skill.

<sub>Two real PDF excerpts from one fictional profile. We added the role labels and highlighting.</sub>

### Pick up where you left off

```text
Which drafts are ready?
Group questions I can answer
once. Show me what changed
and what still needs review.
```

<details>
<summary><strong>More prompts: job boards, GitHub and saved answers</strong></summary>

These need separate permissions. They are off at setup.

**[Find openings](docs/discovery.md)**

```text
Plan a search for junior
analyst roles in Toronto.
Show me the sources before
checking any public boards.
```

**[Find evidence in a project](docs/evidence.md)**

```text
Check the GitHub project
I approved for PDF parsing.
Show me the code behind your
suggested resume bullet.
Ask what I personally did.
```

**[Reuse a reviewed answer](docs/workflows.md)**

```text
Which forms ask when I can
start? Reuse my answer only
for the same country, season
and working conditions.
```

This needs a supported form snapshot. A pasted job description isn't a form.

</details>

## Sample resumes

These are [generated from fictional profiles](docs/verification.md#reproduce-the-resume-examples). Select a page to read it at full size.

| [Marketing](docs/media/resumes/marketing.webp) | [Finance](docs/media/resumes/finance.webp) | [Civil engineering](docs/media/resumes/civil.webp) |
| :---: | :---: | :---: |
| [![Marketing resume](docs/media/resumes/marketing.webp)](docs/media/resumes/marketing.webp) | [![Finance resume](docs/media/resumes/finance.webp)](docs/media/resumes/finance.webp) | [![Civil engineering resume](docs/media/resumes/civil.webp)](docs/media/resumes/civil.webp) |
| **[Product](docs/media/resumes/product.webp)** | **[Research](docs/media/resumes/research.webp)** | **[Backend](docs/media/resumes/backend.webp)** |
| [![Product resume](docs/media/resumes/product.webp)](docs/media/resumes/product.webp) | [![Research resume](docs/media/resumes/research.webp)](docs/media/resumes/research.webp) | [![Backend resume](docs/media/resumes/backend.webp)](docs/media/resumes/backend.webp) |

Want a different look? Ask **“Show me other layouts for this role.”** Compare up to six designs, then choose one for the final PDF. [How Sprintflare chooses content and layout](docs/resumes.md)

## How it works

You stay in your agent. The **plugin** brings two things into the chat. The **Skill** guides the conversation. The **MCP server** connects it to tools on your machine. The **local engine** saves reviewed facts, compares roles and checks the rendered PDF. Reconnect to the same workspace to keep your history.

- **You apply.** This installation doesn't sign in, read mail or submit applications. A match score is not a hiring probability.
- **You approve changes.** If your client can't show the review form, the draft stays pending. A chat “yes” cannot activate it.
- **Sprintflare saves your profile locally, not in an encrypted vault.** Your assistant may process shared material online and may have its own costs. Never share passwords, keys or verification codes. [Privacy details](docs/behavior.md#data-boundary)
- **English works best.** Other languages may miss requirements. Resume section titles are in English.

[Native plugins](docs/plugins.md) · [MCP and npx](docs/install.md) · [Other clients](docs/hosts.md) · [Architecture](docs/architecture.md) · [Testing](docs/verification.md) · [V1 limits](docs/release-v1.md)

**Testing the beta?** [Report a problem](https://github.com/HEPHAISTOS89/sprintflare/issues) with your client, the step and what you expected. Leave out your resume, personal details and private paths.

<sub>[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · Includes MIT-licensed parsers and identity helpers from [Career-Ops](https://github.com/career-ops-hq/career-ops/tree/6a45bb60e8911c4016c1dd09c970db76ad9e910c)</sub>
