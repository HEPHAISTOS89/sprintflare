# An individual page, not a mail merge

The page is a composition of approved facts, a reading order, typography, a layout, the shape of each entry, spacing, list marks, paper and one accent. These are independent choices. A person may want a centered academic byline for research and a left-hand date column for operations. There is no demographic classifier, random shuffle, name hash, logo download or requirement to have a portfolio.

## Try the generator

[See 20 art directions on one fictional resume](designs.md) · [Combine layers by name](workflows.md#art-direction)

Ask for up to five suggestions with `directions: "recommended"`, every direction with `"all"`, or a shortlist with `["precision", "heritage"]`. These opt-in designs add two dense recipes to the four standard ones; they will not drop facts to fit the page. The six underlying structures remain available separately.

> Show me alternative layouts for this role. Compare the evidence each one keeps and let me review any change before saving it.

Use `career_designs` for a trial, `career_suggest` for a proposed `preferences` change and `career_review` with kind `proposals` for your decision. A role-specific preference overrides the default. Regenerate the final PDF with `career_resume` after approval. Checking the actual PDF is separate from approving a style.

### Optional developer exercises

From the source checkout, use `npm run compare` for three fictional applicants considered for **the same Data Analyst role**. Input files live in [examples/comparison](../examples/comparison). No example sets a first section. The examples show a student, an experienced analyst, and a career switcher. The three-page `Compare-profiles.pdf`, single-page PDFs, editable Markdown and review ledger are local.

For the **same candidate and posting**, use this terminal exercise. It has no network or application step:

```sh
sf() { node bin/sprintflare.mjs "$@" --home .sprintflare/example; }
sf demo
sf list --query "Backend Engineer"
# Copy the ID of the active Juniper Freight role from the list.
sf outline JOB_ID
sf designs JOB_ID --monochrome
```

Open the named folder under the selected workspace. Use `Compare-layouts.pdf` to browse the results by bookmark. This private copy preserves the text, clickable labels and geometry of each accepted preview. Its name, digest and page count are recorded in `book`. It is not an application file. Each successful variant is also a separate one-page PDF; `index.json` reports body font size in points, space cuts, skill gaps, number of supporting statements and link counts. `matchingEvidence` compares the full editable content including links and the supporting records, not merely a count of statements. If it is false, check what was cut. A layout might preserve more evidence than another. Unfit variants are reported as unavailable, never disguised as successful files.

The agent can request `career_designs` with `id`, optional `monochrome` and an optional `trial` object. This creates a private preview folder and returns relative handles, not the PDF bytes. Each gallery is a separate snapshot, **not** an accepted dossier; remove old galleries separately.

### Try a style before remembering it

```sh
sf designs JOB_ID --style editorial --entry-style inline --spacing compact --list dash
```

The analogous MCP input uses `{"id":"…","trial":{"style":"editorial","entryStyle":"inline","spacing":"compact","list":"dash"}}`. Allowed trial settings are `style`, `entryStyle`, `spacing`, `list`, `paper`, `inspiration` and `color`. The CLI uses `--entry-style`. The `--monochrome` flag overrides the trial accent. Content, voice, link visibility and fact selection cannot be changed by these settings. Space constraints can still change what fits.

Compare the actual examples, not just totals. Check whether an alternative layout preserves more evidence without introducing gaps, losing links or making the page harder to read. A trial does not change the saved profile.

## How it composes a page

1. **Relevance.** Read the posting before selecting examples. Use approved claims and eligible snapshots, preserve limitations, then weight the match of each bullet against required, preferred and mentioned skills. A statement can have a pre-approved `plain`, `concise` or `outcomes` variant. The engine does not invent achievements, perform a generative rewrite in the background, or copy the posting into a hidden keyword block.
2. **Structure.** Current study and limited work history can put Education first. Several matching roles favor Experience. Independent work may lead when it demonstrates more of the requested skills. Research roles can surface Research and Publications; directly requested language evidence can rise. The decision uses visible evidence and qualifications, not a name, email, age or address. Time and location inform eligibility and paper, not personal taste.
3. **Content boundaries.** Every entry has exactly one kind. Education, experience, projects, research, leadership, certifications, volunteering, awards, publications, presentations, skills and languages have separate headings. Empty groups disappear. The form sees typed records, **not** the order on the page. A product remains a project, even if it leads the resume.
4. **Design.** The local [composition engine](../src/resume/composition.mjs) proposes a body based on the number and length of examples, dated positions, section count and profession. A saved layout wins. Its [typesetter](../src/resume/layout.mjs) measures the actual glyphs and tries four densities. Automatic mode tries alternative arrangements before removing optional content. It keeps the chosen layout in explicit mode. A layout preference is repeatable, not a guarantee of uniqueness across candidates.
5. **Proof.** Confirm section order, relevant exclusions, ink, numbers, grammatical voice and every link. The PDF is read back with a different library; verified text must agree with the planned text after whitespace normalization. Geometry checks enforce separation between runs and sections, page boundaries and a 10-point body floor. A separate test rasterizes the six monochrome bodies and compares ink below the header. No commercial ATS is involved.

### Body compositions

| `layout` | What changes below the header |
| --- | --- |
| `axis` | Full line length, side rules flowing from labels, dates aligned at the far edge. |
| `margin` | Each section name sits in a narrow margin, next to its own content. |
| `timeline` | A leading gutter places dates beside each entry with a vertical trace. |
| `folio` | Centered section breaks, balanced rules and affiliations with dates on separate bylines for longer entries. |
| `ledger` | Narrow bands, compact rows, in-line affiliations where they fit. |
| `chapter` | Larger headings and indented evidence blocks with a fine vertical keyline. |

Each uses one logical reading stream. Side labels and dates are not an independent sidebar. In particular, a wrapped title cannot have a date inserted into its middle in extracted text. Use `axis` for a simple conventional reading flow. Comparisons are not claims about employer preferences.

### Remembering human taste

Set approved defaults under `preferences` and patches under `byRole`. The following is a fragment, not a complete profile:

```json
{
  "preferences": {
    "layout": "auto", "style": "auto", "entryStyle": "auto", "spacing": "auto",
    "order": "auto", "paper": "auto", "inspiration": "auto", "color": "auto",
    "list": "bullet", "voice": "plain", "includeOptionalLinks": true,
    "optionalFields": "required-only"
  },
  "byRole": {
    "research": {
      "layout": "folio", "style": "classic", "entryStyle": "byline",
      "sectionOrder": ["education", "research", "publication", "award"],
      "spacing": "relaxed", "list": "dash"
    },
    "backend": {"layout": "axis", "style": "technical", "entryStyle": "inline"}
  }
}
```

- `sectionOrder` specifies a non-repeating prefix of typed section keys; remaining visible sections follow. `order` is a simpler lead choice. `hide` excludes IDs; `avoid` excludes terms and destinations. The global restrictions survive a role override. `prioritize` raises relevant approved IDs, but does not authorize private claims or waive the one-page limit. `maxBullets` still applies.
- `style` selects `technical`, `classic` or `editorial` typography. `entryStyle` selects `stacked`, `inline` when space allows, or `byline`. The Timeline date gutter wins over an inline date. `spacing` can be `relaxed` or `compact`. These settings also accept `auto`. Lists can use `bullet`, `dash` or `numbered`. Paper defaults to A4 for FR and GB, Letter otherwise, with explicit overrides.
- `sf intake reference.pdf` can recognize recurring list markers, paper size and certain layouts from first-page geometry. `sf taste reference.pdf --role research` proposes just the visual changes in that workspace. Use a text PDF the person deliberately chose. A centered heading alone is insufficient. Ambiguous references may yield only paper and list cues, or none at all. No automatic approval, identity import, graphic copying or color inference. Use `sf proposals` to inspect and `sf review ID accept --confirm` only after review.
- To restore adaptive behavior in a saved role, set the relevant preference back to `auto`. Choose a default via a reviewed `preferences` proposal. For an approved school or employer accent, use a `theme` proposal or the profile's `themes` array:

```json
[
  {"scope":"school","entry":"studies","accent":"#B93A22","style":"technical"},
  {"scope":"employer","company":"Linden Transit","accent":"#12664D","style":"classic"}
]
```

The school reference is an existing education ID, not an inferred affiliation. Employer names must match exactly after whitespace and case normalization. **Monochrome** requests grayscale. Otherwise an explicit personal color (ink, forest, cobalt, plum) overrides the accent. Automatic inspiration checks the exact employer, then the visible primary or sole school, then the profession. `inspiration` may restrict the cue to `school`, `employer` or `profession`. A supplied hex color is darkened if needed for at least 6:1 computed contrast on white. Both the source and printable color are recorded. Use one small accent, not multiple brand palettes or a logo. The engine never treats an advertisement as design authority.

## Recognitions and spoken languages

```json
{
  "languages": [
    {"id":"fr","name":"French","speaking":"fluent","writing":"professional","source":"Candidate assessment"}
  ],
  "entries": [
    {"id":"prize","kind":"award","title":"Research poster prize","organization":"Example College","dates":"2026",
     "recognition":{"category":"prize","status":"received","roles":["research","data"],"source":"Award notice"}}
  ]
}
```

Use `award` for an honor, prize, scholarship, fellowship, grant or award. `received` is eligible for award-received questions. `nominated` and `finalist` can be shown only with those stages made explicit. `applied`, `pending`, `declined` and unconfirmed recognition entries are withheld. A leadership position is a `leadership` entry, not an award.

Use structured language records for spoken-language questions. `level`, `speaking`, `writing`, `reading`, `listening` and `cefr` are different declarations. No programming language, name, geographical inference or translation of a fluency label into a CEFR score. An optional `expires` date limits reuse. Plain strings from older profiles are display only. The posting parser recognizes a bounded set of language predicates; unknown, compound or certification-based cases need personal review. Both structured languages and recognitions can be internal or bound to an approved document snapshot. Neither should be added merely to fill space.

## Links and omissions

Put clean, approved HTTPS destinations in `profile.links` (portfolio, github, linkedin) or `entries[].url`. With `includeOptionalLinks: true`, short labels and entry titles carry the destination. No raw URLs in the rendered resume. Pasted schemes, paths and long bare hosts in visible copy are rejected rather than silently rewriting a fact. Links with queries, fragments or credentials are refused. No link is visited. The editable Markdown naturally contains the target **inside** the link definition. PDF readback checks each rectangle and destination. Review the destination yourself.

The ledger lists facts shown, status of recognitions, languages, formatting, omitted items, editing notes and remaining skill gaps. A sparse page receives a note, not filler. Excess optional examples may be removed. If the protected content still cannot fit, use a shorter approved variant or re-prioritize; do not shrink the applicant's experience into unreadable text.
