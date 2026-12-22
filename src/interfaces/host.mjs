import { supportsReview } from './inline.mjs';

// Report only a family, never an arbitrary identifier or a capability
// payload supplied by a client. A protocol declaration is not authorization.
const known = [
  ['codex', /\bcodex\b/],
  ['cursor', /\bcursor\b/],
  ['claude', /\bclaude\b/],
  ['gemini', /\bgemini\b/],
  ['opencode', /\bopencode\b/],
  ['copilot', /\bcopilot\b/],
  ['vscode', /\b(?:vscode|vs code)\b/],
];
export function clientContext(server) {
  const client = server.getClientVersion();
  const display = typeof client?.name === 'string' ? client.name.toLowerCase().replaceAll('_', ' ') : '';
  const family = known.find(([, pattern]) => pattern.test(display))?.[0] || 'other';
  const capabilities = server.getClientCapabilities() || {};
  return {
    family,
    formReview: supportsReview(server),
    roots: !!capabilities.roots,
    note: 'Client declarations are hints only. No roots, personal files, credentials or account contents requested.',
  };
}
