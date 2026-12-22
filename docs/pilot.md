# Measure quality and quantity together

## What counts?

Count a **distinct, reviewed and acceptable** packet once. Count the candidate's time for setup, search, triage, reading, clarifications, writing, corrections, forms, confirmation and recovery. A second render, a duplicate URL, a blocked case, a synthetic receipt and an unreviewed folder are not new successes. An application sent outside this tool is a separate candidate report, not a Sprintflare delivery.

### 1. Label before tuning

Use a dedicated campaign and a separate private workspace. Collect 30 distinct appropriate postings. Avoid previously attempted or skipped roles; include realistic ambiguity and negatives. Record whether you would genuinely apply **before** looking at Sprintflare's scores. Save a reviewed JSON array of 30 records shaped like `{"id":"…","wanted":true}`.

```sh
sf pilot-pool
sf schema votes
sf pilot-plan /private/votes.json --confirm
```

The planner freezes IDs, candidate votes and listing versions. The deterministic split uses IDs, not the votes or input order. Ten records are for calibration, twenty for the comparison. Repeated requisitions and repeated or quarantined IDs do not qualify. This is procedural separation, not a secret holdout: the owner of the local database controls the inputs. Do not inspect the twenty to adjust your campaign.

### 2. Compare the same 20 jobs

Use the calibration ten to settle preferences and review criteria. Then freeze them. Run `sf pilot` to obtain the run digest and holdout IDs. Record time for both the ordinary workflow and the assisted workflow. Include setup in both. Counterbalance which method goes first across jobs; use independent reviewers when possible. Randomize and hide the workflow labels from the reviewer. A different employer, listing version or question is not the same test.

For each job in each method, record an acceptance decision and four 1–5 scores: relevance, factual precision, readability and answer quality. A 1 means unusable, a 3 needs material revision, a 5 is usable as written. Check each fact, permission, commitment, institution, link and answer against the evidence. Count invented facts, disclosures and duplicates independently of the rating. Aggregate minutes for each method.

```sh
sf schema comparison
sf pilot /private/comparison.json
```

Provide the same digest as `run`, truthful flags `prelabelled`, `blinded`, `allTimeIncluded`, two totals named `baseline` and `sprintflare`, and exactly twenty `pairs`. Each total needs `minutes`, `invented`, `disclosed`, `duplicates`. Each pair has the job `id` and two reviews with `accepted`, `relevance`, `precision`, `readability`, `answers`. The scorer rejects mismatched runs, missing pairs and changed listing versions.

### 3. Decision rule

Accepted packets/hour = 60 × accepted packets ÷ total minutes. Relative speed = assisted rate ÷ baseline rate. A zero baseline is not evidence of an infinite improvement.

A promising run must meet **all** of the following:

- No reported invented facts, unauthorized disclosures or duplicate attempts in the assisted arm.
- No desired role hard-excluded; at least 8 desired jobs in a full top 10.
- No decline in any mean quality score or the number of acceptable packets.
- At least twice the nonzero baseline rate, with complete time accounting, prelabelling and blinding.

A fictional run always returns `exercise-only`. A failing comparison calls for a hold. Even a positive real result is `review-with-candidate`, not a causal study, public performance claim or authorization to submit. Track application outcomes separately. To repeat the trial, use a new workspace and new cases.

## Longitudinal records

Use `sf record FILE --confirm` with an array matching `sf schema events`. `effort` needs a unique session label, phase, date and minutes. `selection` records interest. `accepted` references a current, reviewed packet version. `attempted` holds the role until `not-sent` or `confirmed`; none of these events contact an employer. `response`, `assessment`, `request`, `rejected` and `interview` track later candidate reports. Use `sf progress` to inspect denominators and missing evidence. A reported interview does not prove that a font, color or ranking change caused it.
