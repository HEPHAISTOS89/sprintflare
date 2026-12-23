# Working with Sprintflare

[Quick start](../README.md) · [Installation](install.md) · [Host setup](hosts.md)

Run these examples from a trusted source checkout after installing dependencies.

## Try the local demo

After installing dependencies, run this from the source directory:

```sh
npm run preview
```

Follow the private localhost link printed by the terminal. Do not share the link. Stop with Ctrl+C. Preview uses a separate fictional workspace at `.sprintflare/example`. Try these paths:

- **Opportunities → Ready → Backend Engineer.** Choose the Juniper Freight example, inspect a requirement, then **Compare layouts → Fine-tune this page**. Change the shape of the entries without rewriting their claims. Nothing is remembered until a person approves it.
- **Activity.** Prepare a few folders. Distinguish blocked drafts from missing posting details and open a recent save.
- **Decisions.** Answer a repeated question once. Related roles update together; another country or horizon has a different answer. No one can accept terms on your behalf.
- **Memory.** Choose a profession, change one resume taste, review the proposal in Decisions, then regenerate the PDF.

Prefer to work without Studio? Here is the same fictional workspace through the CLI:

```sh
node bin/sprintflare.mjs demo --home .sprintflare/example
node bin/sprintflare.mjs list --query "Juniper" --home .sprintflare/example
node bin/sprintflare.mjs config codex --home .sprintflare/example
```

The last command prints configuration. It does not change the host. After connecting, try: *“Use Sprintflare to compare the best two opportunities, show missing evidence and produce a monochrome design comparison for the best fit. Do not send anything.”* Try `npm run compare` to see the **same role for three different people** without an agent, a profile or a browser. It prints the path to `Compare-profiles.pdf`. Keep the demo separate from real data.

## Start a real, private workspace

Use a separate private directory outside version control. The following shell examples are for macOS/Linux. On Windows set the same SPRINTFLARE_HOME variable in your shell. The shortcut `sf` below is just a function; a package installation also provides the `sprintflare` executable.

```sh
sf() { node bin/sprintflare.mjs "$@"; }
export SPRINTFLARE_HOME="/absolute/path/to/a/new/private-workspace"
sf doctor
sf intake "/absolute/path/to/your-resume.pdf"
sf schema profile
```

1. Prepare your own **English** profile, using `examples/candidate.json` as a shape, not as your content. A text PDF or exported profile in TXT/Markdown can be inspected locally. Add `--private` only in a trusted terminal to see extracted text. Intake is a hint, never approval. Do not include confidential material, secrets or a fabricated metric.
2. Review `examples/campaign.json`. A new policy defaults to level 1; this fictional example explicitly exercises level 4. Set preferred titles, location, period, work mode, comparable pay floor and review budget. `sf schema policy` prints all fields.
3. Approve the reviewed inputs locally. One directory belongs to one candidate. Repeating init with that identity updates the profile. The source files remain yours.

```sh
sf init --profile /private/profile.json --policy /private/policy.json --confirm
sf import /private/jobs.json
sf list --limit 10
sf inspect JOB_ID
sf run
sf questions
sf studio
```

Review `examples/jobs.json` for the normalized job and field formats. CSV accepts simple scalar columns such as `company,title,url,location,description,status`. For arrays, pay ranges and questions use JSON. A URL alone does not verify the posting. Imported jobs default to status unknown. An updated version of an existing job may need an explicit reviewed `import FILE --replace --confirm`. Use `sf import FILE.jsonld` for a local Schema.org JobPosting or `sf archive FILE --confirm` for reviewed historical URLs and requisitions (`sf schema history`).

Read [external host reports](behavior.md#reports-from-a-separate-host) separately from rehearsals and candidate attestations. An unresolved attempt stops further work on the same listing.

If a trusted host has already worked through a campaign, use a [separately chosen native history review](hosts.md#first-use-and-recovery) or, as an operator alternative, `sf studio --home DIR --handoff FILE` for a first import. Review the profile first, then the reports. Jobs and their matching holds and receipts appear together, never as a queue of new applications. The file stays outside the repository.

In a personal Studio workspace, **Memory → Professional websites** lets you review and edit your public links, order and optional form policy. Named fields keep the right type. General slots prefer portfolio, GitHub, then LinkedIn unless you choose another order. Optional links require permission. Resume links stay behind short, readable labels.

## Discovery

No network is needed for demo, local review, ranking, resume rendering, or the test suite after installation. Public reads are opt-in. Choose and inspect your board allowlist before use.

```sh
sf scan --boards examples/boards.json --allow-public --pages 1 --limit 100 --query "software|data"
sf leads internships --allow-public --query "machine learning|backend" --limit 50
sf leads graduates --allow-public --limit 20
sf board-plan --limit 10
sf replay /private/authorized-board-response.json
```

| Source | Implemented boundary |
| --- | --- |
| [Greenhouse](https://docs.greenhouse.io/job-board.html) · [Lever](https://github.com/lever/postings-api) · [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) · [SmartRecruiters](https://developers.smartrecruiters.com/docs/posting-api) | GET to fixed public listing endpoints. Optional `--details 1` to `10` for SmartRecruiters details, `--questions 1` to `10` for public Greenhouse field schemas. Reads are bounded; inspect partial, failed and rejected counts. |
| Workable · Workday | Fixed Workable public widget, or advertised Workday sitemap plus budgeted public JobPosting pages. See [discovery limits](hosts.md#bounded-discovery-after-profile-review). No credentialed ATS API. |
| iCIMS · BambooHR · SAP SuccessFactors · UKG | Local snapshots only. Supply one `[board, payload]` pair as in `fixtures/boards/public-shapes.json`. Workday accepts a list or authorized public jobPostingInfo detail. No session discovery or live Workday crawler. |
| [SimplifyJobs internships](https://github.com/SimplifyJobs/Summer2027-Internships) · [new graduates](https://github.com/SimplifyJobs/New-Grad-Positions) | Two public GitHub lists, or `sf leads FILE` for an authorized local snapshot. Active, visible rows are unverified **leads**, not proof of availability or a private Simplify API. No third-party job corpus is distributed. |

The board plan groups public list leads by recognized employer board. It makes **zero** requests. Verify each employer and board independently before adding a spec to an allowlist. Conflicting identities are withheld. In a personal Studio, use **Add a posting** or **Check source** to review an individual lead; a pasted link is not followed.

Queries are local title filters. Add --keywords to filter titles and descriptions, with `|` alternatives, not an exhaustive search of the internet. No private hiring API is assumed. Read only sources you may use. Stop on blocking or access restrictions. Never route around them. A stale record needs a recheck, and an omitted record on a partial page does not prove a closure.

## Personalization and evidence

There is no implicit disk scan. `sf access` reports the current grants. Start with one trusted root or a work sample. Discovery starts with no authorized parent directory. An optional `sf grant team "/dedicated/project-parent" --confirm` authorizes that scope. A local continuous mode refreshes during supported commands, not in the background.

```sh
sf roots "/chosen/project-parent"
sf index project_id "/chosen/project-root" --confirm
sf projects --private
sf card project_id JOB_ID --private
sf document study "/chosen/research-note.pdf" --kind research --confirm
sf refresh
sf run --allow-refresh
sf brief JOB_ID --private
sf outline JOB_ID
sf designs JOB_ID --monochrome
sf resume JOB_ID
sf batch --limit 10
sf versions JOB_ID
sf progress
```

The scanner observes allowlisted source files, selected manifests, static imports, architectural layers, test references and optional Git author metadata. It does not execute a project. Confirm the person's contribution and disclosure rights. A matching signal suggests where to look; it cannot raise a fit score until approved. A snapshot-bound claim stops being usable after a refresh changes or loses its source.

For a selected online repository, or a single local Codex or Claude source, use the [evidence guide](evidence.md). Check the pending project queue before asking the same question on several roles. A host hint remains a proposal; a reviewed project fact is a separate decision.

The profession packs cover software, backend, mobile, platform, machine learning, data, research, product, finance, marketing and civil engineering. There is also a general fallback and a custom pack. US, Canada, UK and France are the four exercised starter markets, not an assertion of complete legal or linguistic coverage.

### A designed page, not a template with a different color

`sf designs JOB_ID` builds **six different page bodies**, individual previews and a bookmarked comparison PDF. Each successful page is measured, checked for overlaps and read back independently. A design that cannot fit is reported as unavailable. Compare retained evidence as well as appearance. Never send the comparison copy.

```sh
sf designs JOB_ID --style editorial --entry-style inline --spacing compact --list dash
sf taste "/chosen/reference.pdf" --role research
sf proposals
```

A visual reference can **suggest** some settings, not overwrite the profile. Candidates can approve distinct choices by profession. The [design guide](resumes.md) covers content-based reading order, typed honors, spoken languages, print-safe school or employer accents and short, embedded links. The engine selects authorized statements and approved rewrites. A connected agent can propose better language; a person still verifies accuracy and tone.

### Continue when one case is blocked

Use `sf context` to see missing capabilities, `sf screening` to separate individual checks from missing job details and possible duplicates, `sf questions` for grouped decisions and `sf preflight JOB_ID --confirm` to preview questions for a role on review without advancing it. Record answers in Studio or in an explicit `sf answer FILE --confirm`. Re-run `sf run`. A later correction invalidates affected drafts, not previously reported history. `sf batch --limit 10 --offset 0` prepares eligible packets. A dossier may still have holds.

For resumable work across agents, use `sf queue` instead of a moving offset. Save a specific ready page in a new private file:

```sh
sf queue --status ready --limit 5 > /private/new-page.json
sf prepare-next --selection /private/new-page.json
sf queue
```

Only run the second command for a nonempty selection you intend to prepare. A replay cannot spill over into other jobs. To move on automatically, use `sf prepare-next --limit 5` instead. An input change invalidates an old selection. Inspect a blocked item before `sf retry JOB_ID --confirm`. Use `sf impact FILE` before `sf answer FILE --revision N --confirm` with the revision returned by that preview.

Open `resumes/JOB_ID/v0001` in the private workspace. Check `review.json`, `Resume.pdf`, `Resume.md`, `Answers.json` and the conditional `Cover-letter.md`. `sf diff JOB_ID` compares two verified versions. For a portable copy of the approved profile and policy only, use `sf export-profile NEW_DIRECTORY --confirm`. Treat exports as private. Storage is not encrypted by this application. [Permissions, simulations and data lifecycle](behavior.md).

## Plug in an agent

```sh
sf config codex
sf config claude
sf config cursor
sf mcp
```

The first three commands print host-specific configuration without editing your machine. The fourth is a stdio server, not an interactive prompt. Connect a compatible client to the same private workspace. Install `skills/sprintflare` separately if your host supports Agent Skills. See [Host setup](hosts.md) for permissions, cloud limits and tool contracts.

**No model or API key is required.** Host subscriptions, infrastructure or model calls you choose independently may cost money. Sprintflare itself does not call a model or estimate a human's true application speed.
