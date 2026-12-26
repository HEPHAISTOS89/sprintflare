# Lead setup in the current conversation

Use this guide when the person asks for setup or resumption, not during a read-only check. **You do the technical work.** Speak the person's language. Tell them what you found, what one decision or detail you need and how they could answer. Do not give them installation commands, ask them to find a database or send them to another window.

## Connect before collecting anything

1. Prefer an existing connection. Read `career_capabilities` first. If `outside-plugin-folder`, stop without intake or repair. Ask the person to reopen the original folder. Otherwise check `career_environment`. Compare the workspace tag with the selected kit. Never repurpose a demo, switch candidates, start over because of an error or use the terminal to expand an existing grant.
2. If not connected, use docs/plugins.md for a native plugin, or docs/install.md for an explicitly selected project connection. Never stack both in one client. For a plugin, check the namespaced Skill `sprintflare:sprintflare` and the live tag even after the manager confirms registration. From a clean private checkout the guided start needs no checkout dependency install. Preflight the original, empty private chat folder before asking to attach it. Never merge settings or approve project trust. Select the current client, private location and a compatible runtime yourself when authorized. Check for an existing installation before creating anything. Register only the requested entry and Skill, with the person's permission for settings changes. Leave trust prompts to the person. Verify from **this client**, not just the installer's test process.
3. If connection is pending, use the client's own refresh when supported. If the client cannot refresh during a conversation, preserve the selection and give a short resume phrase: “Continue my Sprintflare setup.” Never claim a configuration file proves the client loaded it.
4. If storage disappears, wait for the original location to become available, then recheck `career_capabilities` and the tag. If a fresh read still fails, pause. Never delete, repair, recreate, redirect, silently reinstall or replay a write. A missing drive may need the person's physical help, not a command.

## Ask once, with an example

Read `career_capabilities.setup`. For `active`, skip intake. For an existing draft, **do not ask for another resume**. Otherwise explain that shared material and the private review go through the selected client. Only use the files, excerpts or host memory the person explicitly permits. Do not search a disk, browser profile, mailbox or credentials. Never ask for login codes, tokens or keys.

If starting from scratch, say something like:

> Which resume or background should I use, and what work are you looking for? For example: “Use my attached resume. I want junior analyst roles in Canada. Remote is a preference, not a requirement.”

If a resume and goal are already present, summarize the proposed scope and ask only about genuine gaps. Example: “I found your education and target roles. Which email should go on your applications?” Examples are not candidate facts. Do not ask for a GitHub account, salary or employer history when not needed.

1. Read `sprintflare://schema/profile` and `sprintflare://schema/policy`. A draft needs the person's resume name, application email and at least one real entry with a title, organization and kind. Assign stable short IDs yourself. Keep projects, research, education, paid work, languages and distinctions separate. A fact needs a source. Do not invent accomplishments, dates, proficiency, authorship, work eligibility or permission to publish.
2. Distinguish preferences from hard constraints. A pay floor needs currency, period and strictness. Prefer document preparation (level 1) unless the person wants a different scope. No level grants external access.
3. Call `career_onboard` with a partial `profile`, `policy` and `checkOnly: true`. This saves nothing. Resolve correctable formatting and ID issues yourself. Ask for only remaining facts together. Adapt `exampleReply` to the person’s language, using only unresolved fields. Never save the example or its placeholders. Omit unavailable optional details. Once ready and requested, stage exactly once without `checkOnly`. Recheck the same workspace after a lost reply.

## Let the person decide here

- `review-ready`: call `career_review_setup` with **no arguments** for the requested review. The first native prompt lets the person choose whether this host may display private details. The person can compare a pending date correction, check the complete draft, correct a detail, leave it for later, discard it or activate it. Never simulate the client, supply a choice, read the private draft back, click for them or turn a chat “yes” into approval.
- `corrected`: the updated draft is still unapproved. Offer the fresh review without repeating intake. If a structural change is needed, explain that only the person can discard it, then use the permitted context to propose the corrected version.
- `paused`, `unsupported`, `review-paused` or an interrupted review: the draft stays put. Do not repeatedly trigger forms, open a browser, collect approval in text or tell the person to run anything. A draft-only connection needs a separately authorized in-chat kit for this workspace. A client without trusted forms cannot activate; offer to resume in a compatible client only if the person wants to.
- `discarded`: do not recreate the draft automatically. Ask what should change.
- `active`: verify `initialized` and the same tag with `career_capabilities`, then read `career_context`. State what is ready and what still requires permission. An optional, separately configured `career_review_history` is for a selected first campaign only. Do not treat profile activation as consent to import, search, use accounts or apply.

After activation and any history decision, follow `personalReview.status`. Offer the native `career_review` workflow for requested changes. Never use setup approval to authorize later decisions.

End with one useful next example: “Compare these two roles with my profile. Explain any gaps. Do not send anything.”
