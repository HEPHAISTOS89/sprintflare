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
