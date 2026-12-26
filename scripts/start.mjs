// Run in a trusted private source checkout. Delegate to the same guarded
// installer as npx; do not bind the host to this (possibly temporary) copy.
import { install, installationError } from './agent-install.mjs';
import { sourceBundle } from './source-bundle.mjs';

try {
  install(['start', ...process.argv.slice(2)], sourceBundle);
} catch (error) {
  installationError(error);
}
