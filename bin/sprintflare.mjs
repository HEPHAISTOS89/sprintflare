#!/usr/bin/env node
import { isSupportedNode, nodeVersionMessage } from '../src/common/node-version.mjs';

if (!isSupportedNode()) {
  console.error('Sprintflare: ' + nodeVersionMessage());
  process.exit(1);
}

await import('./cli.mjs');
