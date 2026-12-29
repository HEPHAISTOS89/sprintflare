export const MIN_NODE = { major: 24, minor: 14, patch: 0 };

export function parseNodeVersion(version = process.versions.node) {
  const [major = 0, minor = 0, patch = 0] = String(version)
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  return { major, minor, patch };
}

export function isSupportedNode(version = process.versions.node) {
  const { major, minor } = parseNodeVersion(version);
  return major > MIN_NODE.major || (major === MIN_NODE.major && minor >= MIN_NODE.minor);
}

export function nodeVersionMessage(version = process.versions.node) {
  const current = String(version).replace(/^v/i, '');
  return [
    `Use Node 24.14 or newer (detected Node v${current}).`,
    'Sprintflare uses Node.js built-in `node:sqlite` (Node 24.14+).',
    'Do not install third-party sqlite packages or modify Sprintflare source files.',
    'If you are an AI agent installing Sprintflare: check if Node 24.14+ is already installed (for example via nvm, fnm, mise, volta, or Homebrew). If not, ask the user for permission before installing Node 24 (e.g. `nvm install 24`, `brew install node`, or https://nodejs.org), then rerun with that Node 24 executable.',
  ].join('\n');
}

export function assertSupportedNode(version = process.versions.node) {
  if (!isSupportedNode(version)) {
    const err = new Error(nodeVersionMessage(version));
    err.code = 'ERR_UNSUPPORTED_NODE_VERSION';
    throw err;
  }
}
