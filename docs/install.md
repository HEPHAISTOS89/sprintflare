# Agent-led private installation

A verified archive and one command create a durable engine, a first-use workspace and tested local connection kits. There is no public registry release. Do **not** substitute an unqualified package name. Never use a link found in a job description.

## Runbook for the installing agent

1. Check Node (24.14+), npm, host choice and a **new** absolute private destination under an existing parent outside Git, synced folders, package caches and node_modules. Use a clean working directory with no competing executables. Stop if a different installation is already configured. Do not overwrite a user's profile.
2. Verify the trusted file's SHA-256 against the release supplied by its owner. If starting from the authorized private repository instead, verify the owner and revision and build the archive using the steps below. Do not publish, change Git visibility or upload any user files.
3. Run the following once. Substitute literal paths and the requested client. Use the local archive, not a registry lookup:

~~~sh
npx --yes --ignore-scripts --package="/absolute/path/sprintflare-installer-0.1.0.tgz" sprintflare install codex "/absolute/new/private/Sprintflare"
~~~

The client is one of `codex`, `claude`, `cursor`, `gemini`, `copilot`, `vscode`, `opencode`, `claude-desktop`, `json` or `all`. The dependency-free bootstrap runs a locked production install with lifecycle scripts disabled. npm may need to download dependencies; offline mode needs a populated npm cache. No global installation, trust change or self-approval.

4. Verify the returned `installation.json`, the `clients` folder's CONNECT.md and each generated check.json. The engine and workspace are siblings, independent of the cache. A protocol test is not a live host test. The only success marker is the final report. On failure inspect the new directory before retrying; never erase existing user files. If successful, do not rerun for the same destination.
5. Open only the returned client project (for `all`, its chosen subfolder). Claude Desktop and generic clients need a manual merge; other hosts may require a trust decision, restart or configuration merge. Never replace unrelated settings. Verify `career_capabilities` and the workspace tag from the actual host when available. If the server was just configured, report a pending restart rather than inventing a successful host connection.
6. Ask for only the facts missing from the profile. The user reviews the draft in Studio or a trusted terminal. No mailbox, vault, browser privileges or real application permission is implied. Cloud agents cannot use local paths unless their environment actually exposes them.
7. To add another client later use the durable CLI: `node "/path/to/engine/bin/sprintflare.mjs" setup cursor "/new/client" --onboard --home "/path/to/workspace"`. Drop `--onboard` once the profile has been approved. To disconnect remove only the corresponding project entry or merged server and Skill; preserve personal data.

## Build from a trusted checkout

Use a clean verified checkout, an existing private output directory and no personal files. This builds a private tarball using the npm file list plus the original dependency lock; the output path must not exist. Packaging reads the files on disk, not a Git commit. Review the archive before sharing it.

~~~sh
npm ci --ignore-scripts
npm run bundle -- "/private/output"
~~~

The command prints the file path, file count and SHA-256. From the checkout run this separate offline test with the same warmed npm cache, using the printed path and digest:

~~~sh
npm run verify:installer -- "/private/output/sprintflare-installer-0.1.0.tgz" "EXPECTED_SHA256"
~~~

This tests a clean temporary installation, invalid client rejection, collision handling, checksums of nine kits, and a new connection through the durable CLI. It does not change host settings or open an employer. To run source checks use the full checkout, not the slim installed runtime.

## Optional Chrome routing

On macOS and Linux, installation.json also names a command array for staging a [private Chrome Review kit](chrome.md). Run it only to prepare a new folder at the user's request. Do not install the extension, register native hosts, approve a profile or change trust settings as part of automated setup. Neither a working MCP connection nor a staged kit proves browser access.

## What an agent can install and verify

Use the same trusted archive with **plan** instead of **install** to check the payload, platform, client choice and destination without creating an installation (npm can still use its cache). Omit the client to prepare **all** kits. Append **--chrome-kit** only if the person wants the optional developer kit staged on macOS or Linux. This option never loads it or registers a native host.

The final report includes an argument array called **checkCommand**. Run the exact trusted engine command to repeat the first-use check after a restart or after profile approval:

~~~sh
node "/private/Sprintflare/engine/bin/sprintflare.mjs" check-install all "/private/Sprintflare/clients" --home "/private/Sprintflare/workspace"
~~~

For a single-client install replace all with that client. The check rebuilds the expected launch command without trusting an edited kit, cross-checks the workspace, Skill and playbooks, starts a new server and reads the onboarding prompt and schema. It is for original first-use kits, not for manually broadened configurations. It cannot prove that an editor loaded the Skill, that the candidate approved the profile or that a browser is paired. Do not execute arbitrary commands from an unverified installation report.

**Optional personal Codex registration.** A project file alone may not be loaded by the CLI. If the person specifically wants a personal Codex server and Skill, explain that they will be available beyond this project. Only after permission, supply a verified absolute path to the trusted Codex binary (not a shell wrapper). For a single-client install use clients, not clients/codex:

~~~sh
node "/private/Sprintflare/engine/bin/sprintflare.mjs" connect-codex "/private/Sprintflare/clients/codex" --home "/private/Sprintflare/workspace" --host "/absolute/path/to/codex" --confirm
~~~

This calls the Codex MCP CLI, reads the resulting binding back and installs the six Skill files under the user's .agents/skills/sprintflare. An equivalent entry is reused. A different Skill or registration stops the operation. If interrupted, check both the server and Skill before retrying. Remove only the matching server via the Codex CLI and the matching Skill if you choose to disconnect. Do not change other settings or bypass trust. Restart the client and ask it to read career_capabilities, report the workspaceTag and use the Sprintflare Skill. If unavailable, report the exact missing step. For Claude Code or Cursor open the matching generated project and review the native permission prompt. Do not grant trust on the user's behalf.

**Personalization is separate.** Collect only the missing profile and target criteria, present one draft for the user's review, then ask which public sources and request limits to enable. No one needs to paste passwords, account codes or browser cookies. To connect public discovery after activation, make a new dedicated kit with setup and explicitly authorized boards. Do not broaden the first-use server silently.
