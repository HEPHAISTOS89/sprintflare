# Host browser execution (identity-first up to Apply)

Use this playbook only when `career_capabilities.execution.hostBrowser` is `true` and your host agent has a real browser tool (Chrome DevTools MCP, browser extension, native IDE browser, or Playwright MCP). Sprintflare supplies verified facts, the exact `Resume.pdf` path, post-blur readback verification, and the atomic anti-duplicate Apply lock. Your host browser executes DOM interactions.

## 1. Choose the right browser (identity ladder)

Call `career_browser_prepare` with `{ id }` first. It verifies that `Resume.pdf` is current and intact, confirms the email printed on the PDF matches the approved profile, and returns `identity.expectedEmail` plus `identity.selectionLadder`:

1. **Active Chrome profile signed into `identity.expectedEmail` (highest priority):** prefer the user's open Chrome session linked to their resume email. Existing Google/SSO logins, Workday accounts, and browser password-manager autofill reduce CAPTCHAs and avoid password handling.
2. **Dedicated persistent Chrome profile for job applications:** acceptable if signed into `identity.expectedEmail`.
3. **Isolated clean browser (Playwright fallback):** allowed **only** when `identity.allowIsolatedFallback` is `true` and the portal is a public direct form with no login, SSO, or account step.

Before typing a single character, verify that the active Chrome profile or open inbox matches `identity.expectedEmail`. If a different profile is active (for example a school or work account), report `profileEmailStatus: "different"` and switch profiles before proceeding.

## 2. Inspect, authenticate, and plan each step

Open `target.url` in the selected browser, wait for the page to settle, and inspect the visible form controls (including React comboboxes, custom selects, and embedded ATS iframes). Call `career_browser_plan` with `id`, `stamp`, `observedUrl`, `step`, `identity`, `authState`, and `fields`.

Handle the returned `status` strictly:

- `switch-browser-profile`: stop immediately and ask the candidate to switch to the Chrome profile linked to `expectedEmail`.
- `authenticate`: when `authState` is `signed-out`, `sso-available`, or `account-required`, ask the candidate before triggering Google/SSO or Chrome's native password-manager autofill for `expectedEmail`. Never copy, log, or send raw passwords or OTP codes into Sprintflare. After sign-in settles, confirm the employer, posting title, and signed-in email, then call `career_browser_plan` again.
- `human-checkpoint`: when `authState` is `captcha` or `mfa`, keep all already-entered values intact on the open Chrome tab, ask the candidate to complete the CAPTCHA or 2FA check directly in Chrome, and call `career_browser_plan` once cleared. Never use automated CAPTCHA bypass tools.
- `needs-answers`: present the grouped questions in `ask[]` once (with any evidence-backed `draft` clearly labeled as a suggestion). For reusable campaign questions, record approved answers via `career_review` or `career_learn_from_execution`; for newly discovered live questions answered explicitly by the candidate, pass them in `candidateAnswers` on the next `career_browser_plan` call. You may already fill approved controls in `fill[]`.
- `planned` or `manual-review`: fill every item in `fill[]` using the exact value or `filePath` (`Resume.pdf`), leave `skip[]` empty, and ask the candidate to review/complete any required `manual[]` items (legal waivers, signatures, demographic disclosures, or sensitive fields) directly on the page.

## 3. Blur, read back, and verify before advancing or applying

After filling a step, blur every modified control so SPA state (Greenhouse, Lever, Ashby, Workday) settles. Independently read back the displayed values from the DOM (never echo what you tried to type) and confirm `Resume.pdf` is actually attached.

Call `career_browser_verify` with `settledFields`, `attachmentVerified`, `formValid`, and `hasNextStep`:

- `mismatch`: fix only the listed mismatched or missing controls, blur again, and re-verify.
- `step-verified`: click Next/Continue to advance multi-step portals (such as Workday), wait for the next step to settle, and loop back to `career_browser_plan` with `step + 1`.
- `ready-for-approval`: stop before clicking Apply. Show the candidate the structured `summary` (employer, role, URL, email, `Resume.pdf` hash, filled count, and manual items) and ask for explicit confirmation to submit.

## 4. Two-phase Apply lock and receipt recording

Never click Apply/Submit without explicit candidate confirmation in the conversation.

1. Immediately after the candidate confirms, call `career_browser_commit` with `{ id, submitToken, phase: "lock", confirmedByCandidate: true }`. If the client supports native review forms, the candidate also confirms in the native dialog.
2. Only when `career_browser_commit` returns `{ status: "locked", canClickApply: true }`, click the Apply/Submit button **once**.
3. Observe the settled result page and call `career_browser_commit` with `phase: "finish"` and the exact observed `outcome`:
   - `portal-receipt`: clear employer confirmation page or application ID.
   - `verification-required` or `verification-code-required`: portal asks to confirm via email link or code; guide the candidate using their matching inbox for `expectedEmail`.
   - `validation-blocked`: explicit visible field error proving the portal rejected the form without submitting.
   - `uncertain`: timeout, disconnect, or ambiguous redirect. Leave the attempt locked for manual reconciliation; never click Apply a second time automatically.
4. If the candidate declines before clicking Apply, call `career_browser_commit` with `phase: "cancel"` so no attempt is recorded.

## 5. Career Twin auto-discovery and Post-Apply Learning Loop

When `career_capabilities.execution.careerTwin` is `true`:

- Use `career_twin_sync` with `applyConsent: false` first to discover local Claude/Codex/Cursor memories, multi-email Git repos and local resumes behind the local Confidentiality Firewall. Show the candidate the discovered summary (including redacted secret counts, internal-org repos, Negative Memory anti-preferences and suggested Multi-Persona tracks) and call `career_twin_sync` with `applyConsent: true` once confirmed to enable incremental Delta Watch updates.
- After `career_browser_commit` (`phase: "finish"`) returns reusable `learnings[]`, ask the candidate in one message which items to keep and call `career_twin_promote` with the approved `ids` or `dismiss` list.

