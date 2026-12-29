# Sprintflare

Compare openings and tailor your resume from facts you approve, in Claude Code or Codex. Start in the private folder you selected for Sprintflare. Say **“Continue my Sprintflare setup”** to review your experience in chat, then add one job and ask for a checked one-page PDF.

- **Choose where to apply.** Compare saved jobs and ask why one fits better.
- **Keep answers accurate.** Review missing facts once. Only compatible questions can reuse them.
- **See the difference.** Ask for two roles and compare the projects highlighted on each page.

## Plugin gallery

These examples use fictional data and an illustrative chat layout. The conversation happens in your own agent, not a separate Sprintflare app.

| Start with a request | Check the shortlist |
| --- | --- |
| ![Ask for engineering jobs in San Francisco with a full-time salary floor and paid internships.](assets/01-search.png) | ![Three roles fit. A fourth falls below the requested full-time salary.](assets/02-shortlist.png) |
| **Tailor a one-page resume** | **Reuse an approved answer** |
| ![SQL, Python and PostgreSQL have evidence. Optional Tableau is left out.](assets/03-resume.png) | ![The candidate saves English for six drafts that ask the same working-language question.](assets/04-memory.png) |

Try asking: **“Compare two jobs I saved. Show me the evidence for each required skill, and ask me once about any shared gaps.”**

## Private installation

Ask your agent to follow the **Native plugins** guide in `docs/plugins.md` from the trusted Sprintflare checkout. It needs local Node.js 24.14+, npm, the matching native client and your permission. The installer combines the host manifest, local server binding and shared Skill into a private catalog. The source templates alone are not installable catalogs. Never share generated catalogs or copy them to a different computer.

Your profile is stored outside the plugin cache. Outside the approved launch folder the server will not open the profile. Reopen the original folder rather than reinstalling. You decide whether to activate a draft. This setup does not connect to mail, log into employer sites or submit applications. Content shared in chat is subject to your agent's data policies.
