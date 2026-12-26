// Make a private npx archive without publishing or embedding node_modules.
import { chmodSync, copyFileSync, constants, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { root } from '../src/common/safety.mjs';
import { pack, sourceBundle } from './source-bundle.mjs';

const destination = realpathSync(process.argv[2] || '.');
const payload = sourceBundle();
const { version, files: entries } = payload;
const stage = mkdtempSync(join(tmpdir(), 'sprintflare-bundle-'));
try {
  const metadata = { name: 'sprintflare-installer', private: true, version, license: 'MIT',
    type: 'module', engines: { node: '>=24.14.0' }, bin: { sprintflare: 'agent-install.mjs' } };
  writeFileSync(join(stage, 'package.json'), JSON.stringify(metadata));
  writeFileSync(join(stage, 'release.json'), JSON.stringify(payload));
  for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'scripts/agent-install.mjs', 'scripts/project-install.mjs'])
    copyFileSync(join(root, f), join(stage, basename(f)));
  // Git preserves the executable bit, not the original read mask. Normalize
  // only these public distribution files, inside the private temporary tree.
  for (const file of ['package.json', 'release.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'agent-install.mjs', 'project-install.mjs'])
    chmodSync(join(stage, file), file === 'agent-install.mjs' ? 0o755 : 0o644);
  const { filename, integrity } = pack(stage);
  const output = join(destination, filename);
  copyFileSync(join(stage, filename), output, constants.COPYFILE_EXCL);
  console.log(JSON.stringify({ output, integrity, files: entries.length,
    sha256: createHash('sha256').update(readFileSync(output)).digest('hex') }, null, 2));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
