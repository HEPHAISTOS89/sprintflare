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
