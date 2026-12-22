// Informational attribution only. An agent family never grants permissions.
export const agentFamilies = Object.freeze([
  'codex',
  'claude',
  'cursor',
  'gemini',
  'opencode',
  'copilot',
  'vscode',
  'local',
  'custom',
  'other',
]);

// A coarse, local hint for the person reading draft activity. Never store a
// free-form client name, machine identifier, process ID or input payload.
export const originTag = (via) => (via === 'studio' || agentFamilies.includes(via) ? via : 'other');
