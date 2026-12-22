import { posix } from 'node:path';
import { distinct } from '../common/safety.mjs';

// These are indicators of architecture, not a build, call graph or test run.
const layers = {
  interface:
    /\b(?:build\(BuildContext|SwiftUI|JSX|ReactDOM|render\(|MaterialApp|ViewModel|createRoot\(|<template>)/,
  service:
    /\b(?:app\.(?:get|route|post)\(|router\.\w+\(|serve\(|Deno\.serve|http\.createServer|FastAPI\(|APIRouter\(|@RestController)/,
  persistence:
    /\b(?:CREATE\s+(?:OR REPLACE )?(?:TABLE|VIEW|FUNCTION)|INSERT INTO|SELECT\s+\w+\s+FROM|supabase\.from\(|prisma\.\w+\.(?:find|create)|sqlite3\.connect)/i,
  analysis:
    /\b(?:simulate\w*\(|predict\(|model\.fit\(|monte.?carlo|pandas|numpy|DataFrame|statistical|evaluateModel)/i,
  validation: /\b(?:safeParse\(|ValidationError|validate\w*\(|JsonSchema|z\.object|pydantic|CHECK\s*\()/,
  reliability:
    /\b(?:retry\w*\(|backoff|AbortSignal\.timeout|CircuitBreaker|onError:|retryDelay|ROLLBACK|Idempotency)/,
  accessibility:
    /\b(?:Semantics\(|accessibilityLabel|aria-(?:label|describedby)|FocusTraversalGroup|accessible=)/,
  automation: /\b(?:stages:|actions\/checkout|RUN npm|COPY.*?\.json|terraform\s*\{)/i,
};
export function outline(path, text, test) {
  const imports = [];
  for (const [, file] of text.matchAll(
    /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|\bexport\s*)['"]([^'"\n]{1,260})['"]/g
  )) {
    if (file.startsWith('.') || (file.endsWith('.dart') && !file.includes(':')))
      imports.push(posix.normalize(posix.join(posix.dirname(path), file)));
    if (file.startsWith('package:') && file.endsWith('.dart'))
      imports.push('lib/' + file.split('/').slice(1).join('/'));
  }
  for (const [, mod] of text.matchAll(/^from\s+([a-zA-Z_.][\w.]{0,150})\s+import\s+/gm)) {
    const clean = mod.replace(/^\.+/, '').replaceAll('.', '/');
    imports.push(clean + '.py', posix.join(posix.dirname(path), clean + '.py'));
  }
  return {
    path,
    test,
    imports: distinct(imports).slice(0, 160),
    layers: Object.entries(layers)
      .filter(([, rx]) => rx.test(text))
      .map(([name]) => name),
  };
}
export function structure(files) {
  const index = new Map(files.map((f) => [f.path, f]));
  const edges = [],
    tested = new Set(),
    linked = new Set();
  for (const file of files)
    for (const request of file.imports) {
      const base = request.replace(/\.js$/, '');
      const hit = [
        request,
        ...['ts', 'tsx', 'js', 'jsx', 'mjs', 'py'].flatMap((ext) => [
          base + '.' + ext,
          base + '/index.' + ext,
        ]),
      ].find((p) => p !== file.path && index.has(p));
      if (!hit) continue;
      const target = index.get(hit);
      if (file.test && !target.test) tested.add(hit);
      for (const a of file.layers)
        for (const b of target.layers) if (a !== b && !file.test && !target.test) linked.add(a + ' → ' + b);
      edges.push({ from: file.path, to: hit, test: file.test });
    }
  const parts = Object.keys(layers)
    .map((name) => {
      const impl = files.filter((f) => !f.test && f.layers.includes(name));
      const examples = impl.filter((f) => tested.has(f.path));
      return {
        name,
        files: impl.length,
        directTestImports: examples.length,
        examples: (examples.length ? examples : impl).slice(0, 2).map((f) => f.path),
      };
    })
    .filter((l) => l.files);
  return {
    layers: parts,
    resolvedImports: edges.length,
    filesImportedByTests: tested.size,
    connections: [...linked],
    examples: edges.filter((e) => e.test && tested.has(e.to)).slice(0, 5),
    interpretation:
      'Static file and import signals only. A test import does not mean coverage or a passing test.',
  };
}
