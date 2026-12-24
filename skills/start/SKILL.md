---
name: start
description: Start, set up or resume Sprintflare after installing its plugin. Use when someone asks to begin with Sprintflare or when its career tools are missing.
license: MIT
---

# Start Sprintflare

The plugin already contains the engine and its connection. Do not clone the repository, run an installer, or add another MCP server.

1. Look for `career_capabilities`. If it is there, call it, then load the main `sprintflare` skill with your skill tool and follow `setup.next`. Without a skill tool, read [its file](../sprintflare/SKILL.md). Continue an existing draft or profile; never start a second one.
2. If only `sprintflare_problem` is there, call it. Explain the problem and its fix in the person's language.
3. If neither is there, the connection did not start. Check `node --version`: Sprintflare needs Node.js 24.14 or later. Say what is missing and get permission before installing anything. Afterwards, ask the person to open a new session and say "Continue my Sprintflare setup".

Speak the person's language. Give one short example of what they can say. Do not apply to any job.
