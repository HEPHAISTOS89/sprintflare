// Make a private npx archive without publishing or embedding node_modules.
import { chmodSync, copyFileSync, constants, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { root } from '../src/common/safety.mjs';
import { pack, sourceBundle } from './source-bundle.mjs';
import { pluginPreviews } from './native-plugin.mjs';

const destination = realpathSync(process.argv[2] || '.');
const payload = sourceBundle();
const { version, files: entries } = payload;
const stage = mkdtempSync(join(tmpdir(), 'sprintflare-bundle-'));
try {
  const metadata = { name: 'sprintflare-installer', private: true, version, license: 'MIT',
    type: 'module', engines: { node: '>=24.14.0' }, bin: { sprintflare: 'scripts/agent-install.mjs' } };
  writeFileSync(join(stage, 'package.json'), JSON.stringify(metadata));
  writeFileSync(join(stage, 'release.json'), JSON.stringify(payload));
  // Preserve relative imports and the native manifests. No generated local
  // launch file, workspace ID, client path or host settings enter this archive.
  const packaged = [
    'LICENSE', 'THIRD_PARTY_NOTICES.md', 'scripts/agent-install.mjs', 'scripts/project-install.mjs',
    'scripts/native-plugin.mjs', 'scripts/register-plugin.mjs', 'src/common/node-version.mjs',
    'src/interfaces/plugin-scope.mjs', 'src/interfaces/targets.mjs',
    'plugins/claude/.claude-plugin/plugin.json', 'plugins/codex/.codex-plugin/plugin.json',
    'plugins/README.md', 'plugins/icon.png', 'plugins/marketplaces/claude.json', 'plugins/marketplaces/codex.json',
    ...pluginPreviews.map(path => 'plugins/' + path),
  ];
  for (const f of packaged) {
    mkdirSync(dirname(join(stage, f)), { recursive: true });
    copyFileSync(join(root, f), join(stage, f));
  }
  for (const file of ['package.json', 'release.json', ...packaged])
    chmodSync(join(stage, file), file === 'scripts/agent-install.mjs' ? 0o755 : 0o644);
  const { filename, integrity, files } = pack(stage);
  if (files.length !== packaged.length + 2 || packaged.some(p => !files.some(f => f.path === p)))
    throw Error('Installer components missing or unexpected.');
  const output = join(destination, filename);
  copyFileSync(join(stage, filename), output, constants.COPYFILE_EXCL);
  console.log(JSON.stringify({ output, integrity, files: entries.length,
    sha256: createHash('sha256').update(readFileSync(output)).digest('hex') }, null, 2));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
