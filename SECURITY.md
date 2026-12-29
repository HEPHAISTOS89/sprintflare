# Security Policy

Sprintflare handles sensitive personal career data locally (resumes, local SQLite workspaces, optional Git project scans, and browser form previews). Security and user control are core design boundaries.

## Supported Versions

| Version | Supported |
| --- | --- |
| `main` / `0.1.x` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through [GitHub Security Advisories](https://github.com/HEPHAISTOS89/sprintflare/security/advisories/new).

Include as much detail as possible:
- A clear description of the issue and potential impact
- Steps to reproduce or a minimal proof of concept
- Your OS, Node.js version, and client (Claude Code, Codex, Cursor, CLI, etc.)

You can expect an acknowledgment within a few days, followed by a fix timeline once confirmed.

## Scope Notes

We are especially interested in reports involving:
- Unauthorized file reads/writes outside the configured workspace or path traversal
- Bypassing explicit human approval gates or read-only boundaries
- Accidental leakage of secrets, credentials, or private local files into generated PDFs or tool outputs
- Unsafe browser inspection or form-submission authorization mismatches

## Maintainer privacy checks

Use a GitHub-provided noreply address for commits. Run `npm run privacy` in a full
clone to check history, tracked files, reviewed sample content and the npm file list.
CI also scans history with Gitleaks 8.30.0. The three historical exceptions are
restricted to the original commit, file, rule and line; never exempt an entire test directory.

Before changing a demo profile, generated preview or other binary, check its contents
(including embedded metadata) and confirm that contact information is fictional.
Review the diff against the fixture. Only then replace that file's SHA-256 in
`.github/reviewed-samples.json`. These checks detect changes, not a person's identity.

For local prevention, install Gitleaks and add `node scripts/privacy.mjs --push`
to a pre-push hook that receives Git's original stdin. CI runs after upload;
it cannot prevent the initial public disclosure. Never paste a blocked value into a report.
