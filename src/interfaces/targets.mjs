// Plain data shared by the zero-dependency bootstrap and the installed engine.
export const clientTargets = Object.freeze({
  codex: { name: 'Codex', config: '.codex/config.toml', skill: '.agents/skills' },
  claude: { name: 'Claude Code', config: '.mcp.json', skill: '.claude/skills' },
  'claude-desktop': {
    name: 'Claude Desktop',
    config: 'claude_desktop_config.json',
    skill: 'skills',
    manual: true,
  },
  cursor: { name: 'Cursor', config: '.cursor/mcp.json', skill: '.cursor/skills' },
  gemini: { name: 'Gemini CLI', config: '.gemini/settings.json', skill: '.gemini/skills' },
  copilot: { name: 'Copilot', config: '.mcp.json', skill: '.github/skills' },
  vscode: { name: 'VS Code (editor-managed)', config: '.vscode/mcp.json', skill: '.github/skills' },
  opencode: { name: 'OpenCode v2', config: 'opencode.json', skill: '.opencode/skills' },
  json: { name: 'Compatible MCP host', config: 'mcp.json', skill: 'skills', manual: true },
});

export const skillFiles = Object.freeze([
  'SKILL.md', 'agents/openai.yaml', 'references/onboarding.md', 'references/campaign.md',
  'references/browser.md', 'references/writing.md', 'references/exceptions.md',
]);
