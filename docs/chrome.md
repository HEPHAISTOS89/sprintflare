# Chrome Review · optional developer preview

The default MCP server cannot sign in or apply. A separate, opt-in extension lets a person review a local request on the exact active tab in Google Chrome on macOS or Linux. Do not give an agent control of the confirmation UI. This is not a background agent, OAuth mail integration or an automatic ATS driver.

## Connect a private kit

1. Use a durable, trusted local engine and a private personal workspace. If using the private npx installer, see the optional argument array in installation.json. From source: `node bin/sprintflare.mjs chrome-kit "/absolute/new/folder" --home "/absolute/existing/workspace"`. It only creates files. No system, host, browser or trust settings are changed.
2. Read the generated CONNECT.md. The person must review the launcher, extension, permissions, code and client before loading anything. Install only where allowed, on a trusted machine. The launcher depends on this exact runtime, engine location, workspace and extension ID. The key in the manifest is public. An extension ID and a local challenge do not protect against a hostile local process with the same user's privileges.
3. Follow the kit's Google Chrome instructions. Use the same kit in each participating profile, never a copy supplied by a website. Do not replace a different native host. Check the displayed extension ID and allowed origin. There is no network listener, wildcard site permission, cookies permission, background worker or password store.
4. Review and activate your profile personally with `career_review_setup` in the trusted client. Refresh its tool list after activation. Check `career_capabilities.execution.chromeReview`. It indicates local queuing only, not successful extension registration or permission to act.

## Find the right account

- Intake counts distinct text contacts, not account ownership. Before a form write, read the exact, integrity-checked PDF and compare its single address to the approved candidate. Comparisons trim and lowercase addresses but do not strip tags, dots or merge domains. Unknown, ambiguous or inconsistent contacts stop writes. Check aliases and work addresses with the person.
- Chrome reports the primary account for the current profile only. If using Gmail, open the correct inbox and click Review → **Link this tab**. This checks a single visible account label in Gmail's header, not messages. A fresh random challenge limits reuse of comparison values. Only a matched tab number and expiry are kept in session storage for routing. The 30-minute limit is checked before reuse. A changed account or hidden, stale or ambiguous label requires another check. A matching Gmail tab can route a secondary account; it does not override a conflicting Chrome primary for writes.
- For automatic routing, select **Route requests here for 30 minutes** in a participating profile and leave its local tab open. It checks the local queue roughly every 30 seconds while active, not while the browser is closed. Background tab throttling may delay checks. Matching profiles display the next eligible posting in campaign order; otherwise they receive no posting data. Each tab has an opaque session tag. An observed tag and time in `career_browser_status` are historical hints, never identity proof or permission. If several match, choose one. Closing the routing tab stops that watcher. No automatic employer navigation.
- A mailbox label, primary account, password manager entry, employer login, accepted terms and confirmed application are **six different facts**. Use an already authorized mail integration for the exact account and purpose where available. This kit never reads messages or authentication codes, creates an account, authenticates to an employer, or certifies a receipt. An employer login must be checked in the correct account, tenant and posting separately.

## Review one action

Request `career_browser_request` with a listing ID and a single action. CLI equivalent: `node bin/sprintflare.mjs browser-request ID inspect --home DIR`. Each request expires after ten minutes. Use `career_browser_status` or `browser-status ID --home DIR`. Cancel a waiting request with action `cancel`. A cancelled queue entry does not undo already disclosed information.

1. **inspect**: open that exact reviewed HTTPS listing in the matching profile, then click the extension and Inspect fields. The result contains counts of visible controls, required controls, obvious gaps and file inputs. This is not completeness proof. Redirects to a sign-in page with a different address need manual review.
2. **scan**: on eligible pages, review the structure. The candidate's local workspace may receive schema labels and options, never entered field values. Changes to an existing schema are not silently accepted.
3. **fill_form**: only on an open, eligible, direct listing with fill permission, after generating a complete current packet. Review the destination, fields, document and actual page before approving. A site can receive data even before submission.
4. **validate_application**: recheck the entire page, mapped answers and actual file bytes. A separate successful validation is required even after a fill.
5. **submit_application**: a separate submission request, fresh validation and explicit final checkbox and button in the local popup are required. The attempt is recorded before requesting a single browser submission. A changed page or timeout may leave a pending attempt even if no data arrived. Never retry automatically. Require independent employer evidence before recording receipt.

Write support in the Chrome Review extension remains conservative by design: one same-origin form with an unambiguous heading, up to 30 mapped native controls, one Resume.pdf up to 600,000 bytes, label-mapped `<select>` controls, standard CSRF hidden inputs, and blocking of legal waivers/arbitration, inline form event handlers, sensitive questions, authentication and CAPTCHAs. For modern SPA or multi-step employer portals (such as Greenhouse, Lever, Ashby or Workday), enable the `--host-browser` MCP bridge (`career_browser_prepare`, `career_browser_plan`, `career_browser_verify`, `career_browser_commit`), which pairs Sprintflare's verified facts, Resume.pdf and two-phase Apply lock with your host agent's browser while preferring the active Chrome profile matching your resume email. Page checks cannot establish that a site is trustworthy or understand every possible agreement; always review the employer and terms yourself.

## Verify and disconnect

Use the offline Chrome tests in test/execution.test.mjs. They run the actual native process, local launcher, extension scripts, router and an intercepted page, with privileged Chrome APIs replaced by controlled doubles. This is not a signed extension, a live identity check or a real submission.

Close review tabs, remove the extension in participating profiles and remove only the matching native host JSON. Reconcile any pending attempts before discarding the kit. A new build or moved engine needs a reviewed new kit.

Platform references: [Chrome account API](https://developer.chrome.com/docs/extensions/reference/api/identity), [active tab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).
