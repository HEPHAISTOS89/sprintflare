// A native plugin can be visible outside the selected project. Check the
// actual launch directory before opening storage, even for a read-only call.
// This is a routing guard, not a sandbox against a compromised local account.
import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';

export function pluginScope(folder) {
  const path = realpathSync(folder);
  const dir = statSync(path, { bigint: true });
  if (!dir.isDirectory() || (process.platform !== 'win32' &&
    (dir.uid !== BigInt(process.getuid()) || (dir.mode & 0o022n) !== 0n)))
    throw Error('Choose a personally owned folder that others cannot write to.');
  return createHash('sha256').update(JSON.stringify([path, String(dir.ino), String(dir.birthtimeNs)])).digest('hex');
}

export function matchesPluginScope(scope) {
  try { return pluginScope(process.cwd()) === scope; }
  catch { return false; }
}

// Do not disclose the approved folder, profile, workspace tag or capabilities
// in an unrelated project. Never reroute a missing connection to a new DB.
export async function disconnectedPlugin() {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const server = new McpServer({ name: 'sprintflare', version: '0.1.0' });
  server.registerTool('career_capabilities', {
    description: 'Check whether this project can access Sprintflare. No workspace is open.',
    annotations: { readOnlyHint: true },
  }, async () => ({
    content: [{ type: 'text', text: JSON.stringify({
      bound: false, initialized: false, mode: 'disconnected',
      setup: { state: 'outside-plugin-folder',
        next: 'Return to the original approved folder. Do not collect data, reinstall or create a new profile.' },
    }) }],
  }));
  await server.connect(new StdioServerTransport());
}
