# Sprintflare for Claude Code and Codex

Use the [install message](../README.md#get-started) in a new, private folder on your Mac. Your assistant checks for a previous setup, explains **which settings will change**, then asks permission. You decide whether to trust the plugin and what to share. There is no separate Sprintflare app or API key.

| Client | What the approved install changes | Where to use it |
| --- | --- | --- |
| Claude Code | Adds a private marketplace and enables the plugin at **local project** scope. The client also keeps its own plugin cache. | Reopen the selected folder. |
| Codex | Adds a private marketplace and plugin to **your Codex user settings**. Its Skill can appear in other projects. | Only a server launched from the selected folder opens the workspace. |

Prefer **no user-level plugin registration**? Ask for the [project connection](install.md) instead. Other agents can use the [MCP kits](hosts.md). Pick **one** route per client. None of these routes submits applications.

See the [plugin gallery](https://github.com/HEPHAISTOS89/sprintflare/blob/main/plugins/README.md#plugin-gallery) for four examples with fictional data. Both generated plugins include the same images in their README. Codex also receives them through its plugin manifest. They illustrate the workflow, not an additional interface.

**Already using Sprintflare?** Ask: “Check my current Sprintflare connection and Skill against this checkout. Report any missing or changed guides. Don't change my settings or profile.” A direct MCP connection is not a native plugin. A working setup should not be replaced just to get the previews.

## For the installing agent

### 1. Find the right environment

- First check for the Sprintflare Skill, plugin and server in **this client**. Prefer a working connection. Compare the selected workspace tag, then resume the saved state. If the client reports `outside-plugin-folder`, return to the original folder. Do not collect information, add a second connection, change directories behind the person's back or reset a profile.
- If a previous installation, an unavailable drive, a custom `SPRINTFLARE_HOME`, a disabled plugin or a different client is involved, [check before resuming](install.md#resume-dont-reset). This is not an upgrade or migration tool. A new install on another drive is not a recovery procedure.
- For a requested read-only check, compare the active Skill with `skills/sprintflare/`: `SKILL.md`, `agents/openai.yaml`, and the five guides in `references/` (onboarding, campaign, browser, writing, exceptions). Distinguish a missing file from a locally edited one. Report the difference, not personal configuration values. If the catalog, cached plugin or Skill differs, stop before replacing it. Preserve the existing profile and any local changes; do not add a second binding.
- Use a trusted, clean checkout of `HEPHAISTOS89/sprintflare` (at the selected revision) or a verified local installer archive below. Keep any checkout separate from the chat folder. Do not run code from an employer or job listing. Check for local Node.js 24.14+, npm and the trusted **absolute executable** of the active client (`claude` or `codex`). Do not replace global software, edit a shell profile, ask for keys or infer the active client just because a binary exists.
- The chat folder must be empty on first use, owned by the person, outside Git, synced storage and the installation. Use the original absolute path even while running the installer from elsewhere. Remote sessions without access to that machine cannot install this plugin there.

### 2. Preview the change

From the trusted checkout, use the real paths instead of the placeholders below. Choose **one** client. Run this yourself; the person should not have to paste shell commands.

~~~sh
# Claude Code
npm --silent --ignore-scripts start -- claude --plugin "/absolute/chat-folder" --register-with "/absolute/bin/claude" --dry-run

# Codex
npm --silent --ignore-scripts start -- codex --plugin "/absolute/chat-folder" --register-with "/absolute/bin/codex" --dry-run
~~~

A single active client may also be detected from the agent session when the client argument is omitted. Check the returned `client`, `out`, `existing`, `plugin.folder`, `plugin.scope` and `plugin.sharedInstallation`. Preflight does **not** run the client, check its live settings, stage a catalog or create a database. npm can use its cache.

Explain the scope in the table above. The private runtime, catalog and workspace default to `~/.sprintflare-private`. For a second compatible client on the same release, explain that it will see the **same** profile, draft and decisions. Confirm that the person wants this. Never share across candidates.

### 3. Register once, with permission

Only after permission for **that client and scope**, repeat the selected command with `--confirm` **instead of** `--dry-run`. The first install may download locked dependencies. It does not install any global packages.

1. Sprintflare checks its installed engine, the shared Skill, workspace identity and exact MCP launch command. It builds a private local marketplace for this client with a pinned executable and server path. A template, a GitHub URL alone or a copied catalog from another machine is not an installable release.
2. With `--register-with`, the installer uses the native CLI's plugin commands. It checks the catalog source, plugin name, version, scope, cached files and server binding. A matching registration is reused. An interrupted catalog-only install can resume. Changed entries or unexpected files stop the installation. Do not overwrite, re-enable or remove other entries to force it through.
3. Require `plugin.registrationVerified: true`. A matching existing install can report `registrationPerformed: false`. Registration is **not** proof the running chat loaded the tools. Never accept a client's trust prompt for the person. If a command fails, check for partial registration before retrying the same approved setup. Keep the workspace and catalog.

Without `--register-with`, `--confirm` only prepares and checks the catalog. It does not run the manager. Do not run commands from an old receipt. Do not stack a project kit or a second MCP entry on top of a plugin.

<details>
<summary>Use a verified local npx archive instead of a checkout</summary>

Compare its SHA-256 with the digest delivered separately by the owner. From a clean directory, replace the command prefix through `start --` above with:

~~~sh
npx --yes --ignore-scripts --package="/absolute/sprintflare-installer-0.1.0.tgz" sprintflare start
~~~

Keep the client, paths and permission steps unchanged. There is no public npm install. Never use bare `npx sprintflare`. The plugin runs the durable engine, not a package cache.

</details>

### 4. Verify in the conversation

Refresh the client if needed. Otherwise let the person reopen the same folder and say **“Continue my Sprintflare setup.”**

- Check for the Skill `sprintflare:sprintflare`. Claude Code can prefix the MCP tool names with the plugin namespace. Use the current client's Sprintflare server, not an unrelated tool with a similar name.
- Call `career_capabilities`. Require `bound: true`, `example: false`, `mode: simulation-only` before activation (an activated profile may expose `host-mediated` tools; this is not permission to send), and a `workspaceTag` equal to `verification.workspaceTag`. Then use `career_environment`. Stop on a mismatch or missing connection. The CLI check does not prove an active desktop conversation.
- Follow the [first-use guide](../skills/sprintflare/references/onboarding.md). Check a new profile before staging it; don't collect a saved draft again. The person reviews and activates it via the client's own form. If the form is unavailable, leave the draft pending. On an active profile, offer to compare a job and make a checked PDF. Do not request credentials, sign in, send applications or enable optional readers.

## Remove the plugin, keep the profile

Only if requested, verify the matching ID, scope and catalog path with the client's plugin list. In the original folder, remove **only** the matching entry:

~~~sh
# Claude Code
claude plugin uninstall sprintflare@sprintflare-private --scope local --keep-data

# Codex
codex plugin remove sprintflare@sprintflare-private
~~~

If the person also wants the unused catalog detached, verify no other entry depends on it, then use `claude plugin marketplace remove sprintflare-private --scope local` or `codex plugin marketplace remove sprintflare-private`. Check the lists again. This does not delete Sprintflare's engine, profile or drafts. Do not remove the installation, workspace or unrelated settings.

## Packaging and evidence

The [Claude Code manifest](https://code.claude.com/docs/en/plugins/manifest-reference) and [local marketplace](https://code.claude.com/docs/en/plugins/create-marketplace) use `.claude-plugin/`. The [Codex package](https://developers.openai.com/plugins/build/plugins) uses `.codex-plugin/plugin.json` and `.agents/plugins/marketplace.json`. Both include the same Skill and point to the same local engine. No server credentials, machine paths or workspace IDs belong in the distributable.

The folder check is an accidental access guard, not a sandbox against someone who controls the local account. Moving or replacing the selected folder, Node executable or installation can break the binding. See [client checks](verification.md#client-checks) for what has and has not been tested.
