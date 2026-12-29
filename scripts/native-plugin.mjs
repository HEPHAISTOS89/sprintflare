// Compile a local, user-specific marketplace. Neither host should have to
// resolve plugin-root placeholders, trust a shell, or install npm packages
// at server startup. The checked engine and data live outside plugin caches.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { skillFiles } from '../src/interfaces/targets.mjs';
import { pluginScope } from '../src/interfaces/plugin-scope.mjs';
import { projectDirectory, connectionBytes } from './project-install.mjs';

const inspect = path => lstatSync(path, { throwIfNoEntry: false });
const template = path => connectionBytes(fileURLToPath(new URL('../plugins/' + path, import.meta.url)));
const id = 'sprintflare@sprintflare-private';
const mismatch = 'Plugin catalog differs or belongs to another folder. Preserve it; do not install or overwrite it.';

// Only these local files may enter the gallery. Never resolve paths supplied
// by a manifest or copy arbitrary files from a developer's assets directory.
export const pluginPreviews = Object.freeze([
  'assets/01-search.png', 'assets/02-shortlist.png', 'assets/03-resume.png', 'assets/04-memory.png',
]);

// Native clients also load convention-based hooks, commands and servers.
// Compare the entire directory including unknown entries, not just plugin.json.
function verify(dir, files) {
  const remaining = new Set(files.keys());
  const walk = (path, prefix) => {
    const info = inspect(path);
    assert(info?.isDirectory() && realpathSync(path) === path &&
      (process.platform === 'win32' || (info.uid === process.getuid() && !(info.mode & 0o022))), mismatch);
    for (const item of readdirSync(path, { withFileTypes: true })) {
      const name = prefix + item.name;
      const full = join(path, item.name);
      if (item.isDirectory()) {
        assert([...files.keys()].some(f => f.startsWith(name + '/')), mismatch);
        walk(full, name + '/');
      } else {
        assert(item.isFile() && remaining.delete(name) && connectionBytes(full).equals(files.get(name)), mismatch);
      }
    }
  };
  walk(dir, '');
  assert(remaining.size === 0, mismatch);
}

function publish(dir, files) {
  const temp = mkdtempSync(join(dirname(dir), '.native-'));
  try {
    for (const [name, data] of files) {
      const path = join(temp, name);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, data, { mode: 0o600, flag: 'wx' });
    }
    verify(temp, files);
    assert(!inspect(dir), mismatch);
    renameSync(temp, dir);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function nativePlan(client, requested, out, bundle, kitClient) {
  const { folder } = projectDirectory(client, requested, out);
  const scope = pluginScope(folder);
  const catalog = join(out, 'native-' + client);
  const reuse = !!inspect(catalog);
  const claude = client === 'claude';
  const prefix = 'plugins/sprintflare/';
  const manifest = '.' + client + '-plugin/plugin.json';
  const marketplace = claude ? '.claude-plugin/marketplace.json' : '.agents/plugins/marketplace.json';
  const files = new Map([
    [prefix + 'README.md', template('README.md')],
    [prefix + 'assets/icon.png', template('icon.png')],
    [marketplace, template('marketplaces/' + client + '.json')],
    [prefix + manifest, template(client + '/' + manifest)],
  ]);
  const metadata = JSON.parse(files.get(prefix + manifest));
  assert(metadata.version === bundle.version && metadata.name === 'sprintflare', 'Plugin release mismatch.');
  if (!claude) assert.deepEqual(metadata.interface?.screenshots, pluginPreviews.map(path => './' + path),
    'Codex preview paths do not match the packaged gallery.');
  for (const path of pluginPreviews) files.set(prefix + path, template(path));
  for (const name of ['LICENSE', ...skillFiles.map(f => 'skills/sprintflare/' + f)]) {
    const item = bundle.files.find(f => f.path === name);
    assert(item, 'Release is missing the Skill or license.');
    files.set(prefix + name, Buffer.from(item.bytes, 'base64'));
  }
  function checkFolder() {
    assert(projectDirectory(client, requested, out).folder === folder && pluginScope(folder) === scope,
      'The approved folder changed. Do not install.');
    // Allow Claude Code's own local settings, including on a repeated call.
    const settings = join(folder, '.claude');
    if (inspect(settings)) {
      assert(inspect(settings).isDirectory() && readdirSync(settings).every(n => n === 'settings.local.json'),
        'Use a dedicated folder without existing project Skills.');
      const local = inspect(join(settings, 'settings.local.json'));
      assert(!local || (local.isFile() && local.nlink === 1), 'Do not attach through linked project settings.');
    }
    assert(!inspect(join(folder, '.mcp.json')) && !inspect(join(folder, '.codex')) &&
      !inspect(join(folder, '.agents')) &&
      (reuse || readdirSync(folder).every(n => n === '.DS_Store' || n === '.claude')),
      'Choose an empty private project outside Git. Never layer a plugin over a project connection.');
  }
  function bind(tag) {
    // Only take a 32-digit identifier, never a command from a settings file.
    // check-install independently reconstructs and probes the installed kit.
    const config = kitClient === 'codex' ? '.codex/config.toml' : '.mcp.json';
    const text = connectionBytes(join(out, 'clients', config)).toString();
    const binding = text.match(/"--workspace-id",\s*"([a-f0-9]{32})"/)?.[1];
    assert(binding && (!tag || binding.slice(0, 12) === tag), 'Missing or conflicting first-use binding.');
    const args = [join(out, 'engine', 'bin', 'sprintflare.mjs'), 'mcp', '--home', join(out, 'workspace'),
      '--workspace-id', binding, '--onboard', '--in-chat', '--plugin-scope', scope];
    const entry = { command: process.execPath, args };
    const configJSON = { mcpServers: { sprintflare: entry } };
    files.set(prefix + 'servers.json', Buffer.from(JSON.stringify(configJSON, null, 2) + '\n'));
  }
  checkFolder();
  if (reuse) {
    bind();
    verify(catalog, files);
  }
  return {
    folder, catalog, reuse, scope: claude ? 'local' : 'user',
    recheck() {
      checkFolder();
      verify(catalog, files);
    },
    verifyCache(dir, detached = false) {
      const cached = new Map();
      for (const [file, bytes] of files)
        if (file.startsWith(prefix)) cached.set(file.slice(prefix.length), bytes);
      const count = cached.size;
      if (detached) {
        // Claude retains an orphan marker after a local uninstall. It is
        // metadata only, never allowed in a catalog or an enabled plugin.
        assert(claude, mismatch);
        const marker = connectionBytes(join(dir, '.orphaned_at'));
        assert(/^\d{13}$/.test(marker.toString()), mismatch);
        cached.set('.orphaned_at', marker);
      }
      verify(dir, cached);
      return count;
    },
    stage(tag, digest) {
      checkFolder();
      bind(tag);
      assert(createHash('sha256').update(files.get(prefix + 'servers.json')).digest('hex') === digest,
        'The native server configuration differs from the one verified by the engine.');
      if (!reuse) publish(catalog, files);
      verify(catalog, files);
      const local = claude ? ['--scope', 'local'] : [];
      return {
        id, client, folder, catalog, scope: this.scope, reused: reuse, verifiedFiles: files.size,
        skill: 'sprintflare:sprintflare', folderBound: true, registrationPerformed: false,
        // Commands for a trusted agent after permission and collision checks.
        // Never execute an old report or pass arguments through a shell.
        register: [
          [client, 'plugin', 'marketplace', 'add', catalog, ...local],
          [client, 'plugin', claude ? 'install' : 'add', id, ...local, '--json'],
        ],
        inspect: [client, 'plugin', 'list', '--json'],
        uninstall: [client, 'plugin', claude ? 'uninstall' : 'remove', id, ...local, ...(claude ? ['--keep-data'] : [])],
        removeCatalog: [client, 'plugin', 'marketplace', 'remove', 'sprintflare-private', ...local],
      };
    },
  };
}
