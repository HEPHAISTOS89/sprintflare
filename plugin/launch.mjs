#!/usr/bin/env node
// Entry point for the Claude Code and Codex plugins. Only Node built-ins may be
// imported statically: Codex copies a plugin without installing its packages,
// and an old Node must still be able to explain what is wrong.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const plugin = dirname(dirname(fileURLToPath(import.meta.url)));
class Problem extends Error {}

function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 14))
    throw new Problem('Sprintflare needs Node.js 24.14 or later. This client started it with ' +
      process.versions.node + '. Update Node.js, then open a new session.');
}

// Claude Code installs the locked packages beside the plugin. Codex does not,
// and it can replace the plugin folder while this process runs. Read the engine
// into memory first, then build a complete copy outside that folder.
function engineRoot() {
  if (existsSync(join(plugin, 'node_modules'))) return plugin;
  let stage;
  try {
    const files = readEngine();
    const digest = createHash('sha256').update([process.platform, process.arch].join());
    for (const [path, bytes] of files) digest.update('\0' + path + '\0' + bytes.length + '\0').update(bytes);
    const parent = join(homedir(), '.cache', 'sprintflare');
    const target = join(parent, digest.digest('hex').slice(0, 32));
    if (existsSync(target)) return target;
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    stage = mkdtempSync(join(parent, '.stage-'));
    for (const [path, bytes] of files) {
      mkdirSync(dirname(join(stage, path)), { recursive: true });
      writeFileSync(join(stage, path), bytes);
    }
    const windows = process.platform === 'win32';
    const beside = join(dirname(process.execPath), windows ? 'npm.cmd' : 'npm');
    const npm = existsSync(beside) ? beside : 'npm';
    // Standard output belongs to the MCP protocol. Never let npm write to it.
    const result = spawnSync(windows ? '"' + npm + '"' : npm,
      ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'],
      { cwd: stage, shell: windows, stdio: 'ignore', timeout: 170_000, windowsHide: true });
    if (result.status !== 0) throw new Error('npm failed');
    try {
      renameSync(stage, target);
    } catch (err) {
      if (!existsSync(target)) throw err; // Another session finished first.
    }
    return target;
  } catch {
    throw new Problem('Sprintflare could not prepare its packages. Check the internet connection, free disk space and that npm works, then open a new session.');
  } finally {
    if (stage) rmSync(stage, { recursive: true, force: true });
  }
}
function readEngine() {
  for (let attempt = 0; ; attempt++) {
    try {
      const names = ['package.json', 'package-lock.json', ...JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8')).files];
      return names.flatMap((name) => statSync(join(plugin, name)).isDirectory()
        ? readdirSync(join(plugin, name), { recursive: true }).map((f) => join(name, f)) : [name])
        .filter((path) => statSync(join(plugin, path)).isFile()).sort()
        .map((path) => [path, readFileSync(join(plugin, path))]);
    } catch (err) {
      if (attempt === 10) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

// Both plugins and the older guided installer share one private workspace.
// Create it only when nothing was there: a missing database may be on a drive
// that is not connected, and must never be replaced by an empty one.
async function connectWorkspace(load) {
  const chosen = process.env.SPRINTFLARE_HOME;
  const home = chosen ? resolve(chosen) : join(homedir(), '.sprintflare-private', 'workspace');
  const { beginOnboarding } = await load('src/profile/onboarding.mjs');
  const { bindWorkspace } = await load('src/interfaces/config.mjs');
  const { openStore } = await load('src/common/store.mjs');
  const database = join(home, 'campaign.sqlite');
  const used = (path) => existsSync(path) && readdirSync(path).length > 0;
  let failure;
  if (!existsSync(database) && !existsSync(home) && (chosen || !used(dirname(home)))) {
    try {
      if (!chosen) mkdirSync(dirname(home), { recursive: true, mode: 0o700 });
      beginOnboarding(home);
    } catch (err) {
      failure = err; // Another session may have created it at the same time.
    }
  }
  for (let attempt = 0; attempt < 15; attempt++) {
    if (existsSync(database)) {
      try {
        const db = openStore(home, { readOnly: true });
        const initialized = !!db.get('profile');
        db.close();
        const workspace = bindWorkspace(home, !initialized);
        if (workspace.example) throw new Problem('The selected folder holds the fictional example. Choose a private Sprintflare folder.');
        return { home, ...workspace };
      } catch (err) {
        if (err instanceof Problem) throw err;
        failure = err;
      }
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Problem('Sprintflare could not open its private folder: ' + home + '. ' + (failure?.message || 'Its database is missing.') +
    ' If it is on an external drive, reconnect it and open a new session. Do not delete or replace the folder.');
}

// Without this, a client only reports that the server failed to start.
function explain(problem) {
  const send = (id, body) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\n');
  const text = problem + ' Explain this in the person\'s language. Do not work around it.';
  createInterface({ input: process.stdin }).on('line', (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const { id, method, params } = message || {};
    if (id === undefined || !method) return;
    if (method === 'initialize')
      send(id, { result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} },
        serverInfo: { name: 'sprintflare', version: 'setup' }, instructions: text } });
    else if (method === 'ping') send(id, { result: {} });
    else if (method === 'tools/list')
      send(id, { result: { tools: [{ name: 'sprintflare_problem',
        description: 'Explain why Sprintflare could not start and how to fix it.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, openWorldHint: false } }] } });
    else if (method === 'tools/call' && params?.name === 'sprintflare_problem')
      send(id, { result: { content: [{ type: 'text', text }] } });
    else send(id, { error: { code: -32601, message: 'Unavailable until Sprintflare starts.' } });
  });
}

try {
  checkNode();
  const root = engineRoot();
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const { home, id, initialized } = await connectWorkspace(load);
  const cli = join(root, 'bin', 'sprintflare.mjs');
  process.argv = [process.execPath, cli, 'mcp', '--home', home, '--workspace-id', id,
    ...(initialized ? ['--personal-review'] : ['--onboard', '--in-chat'])];
  await load('bin/sprintflare.mjs');
} catch (err) {
  const message = err instanceof Problem ? err.message : 'Sprintflare could not start: ' + err.message;
  console.error(message);
  explain(message);
}
