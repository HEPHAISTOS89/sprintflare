/**
 * Read-only, explicitly registered project roots. No project code, package
 * manager, build, Git filter, dependency or repository hook is executed.
 * Observations describe files, not ownership or personal proficiency.
 */
import { implementationText, findActions } from './actions.mjs';
import { canonical, withheld } from '../campaign/domains.mjs';
import { outline, structure } from './structure.mjs';
import {
  readdirSync,
  lstatSync,
  realpathSync,
  openSync,
  closeSync,
  readFileSync,
  fstatSync,
  constants,
  existsSync,
} from 'node:fs';
import { resolve, join, relative, basename, extname, parse, sep } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { assert, distinct, guardText, hasSecret, hash, now, within } from '../common/safety.mjs';

const ignoreDir =
  /^(?:\.|vendor$|work$|out$|pods$|coverage$|__pycache__|__snapshots__|node_modules$|bower_components$|dist$|tmp$|logs?$|artifacts$|generated$|fixtures$|secrets?$|private$|data$|cache$|backups?$|build$|output$|target$|android-sdk$|deriveddata$|venv$)/i;
const ignoreFile =
  /(?:^\.|(?:^|[-_.])(?:key|keys|cookie|token|secret|secrets|api[-_]?key|auth|credential[s]?|password|prod|production|firebase[_-]?options|google[-_]?services|private|certificate|personal|\.?env)(?:[-_.]|$)|(?:\.min|\.generated|\.g|\.freezed|\.bundle|\.lock)\.)/i;
const langs = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cjs': 'JavaScript',
  '.html': 'HTML',
  '.css': 'CSS',
  '.scss': 'CSS',
  '.lua': 'Lua',
  '.hs': 'Haskell',
  '.ex': 'Elixir',
  '.cc': 'C++',
  '.hpp': 'C++',
  '.svelte': 'Svelte',
  '.vue': 'Vue.js',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.py': 'Python',
  '.dart': 'Dart',
  '.kt': 'Kotlin',
  '.swift': 'Swift',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.rb': 'Ruby',
  '.sql': 'SQL',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.c': 'C',
  '.sh': 'Shell',
  '.php': 'PHP',
  '.scala': 'Scala',
  '.r': 'R',
};
const docName =
  /^(?:readme|architecture|design|decisions|testing|benchmarks?|performance|changelog|deployment)\.md$/i;
const manifest =
  /^(?:package\.json|pubspec\.yaml|requirements\.txt|pyproject\.toml|go\.mod|cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|dockerfile|compose\.ya?ml|docker-compose\.ya?ml|main\.tf|terraform\.tf|jenkinsfile)$/i;
const technology = [
  ['scikit-learn', /\bfrom sklearn[.\s]|\bimport sklearn\b/],
  ['PyTorch', /\btorch\.(?:nn|optim|tensor|no_grad)\b/],
  ['TensorFlow', /\b(?:tensorflow|tf)\.(?:keras|Tensor|data)\b/],
  ['NumPy', /\b(?:numpy|np)\.(?:array|arange|mean|std|dot|linalg)\b/],
  ['pandas', /\b(?:pandas|pd)\.(?:read_csv|DataFrame|read_sql|read_excel)\b/],
  ['LangChain', /\b(?:from|import) langchain(?:_core|_community)?\b/],
  ['LangGraph', /\bStateGraph\s*\(|from langgraph\./],
  ['OpenCV', /\bcv2\.\w+\(/],
  ['GraphQL', /\b(?:GraphQLSchema|ApolloClient|ApolloServer|useQuery)\s*\(/],
  ['SQLite', /\b(?:sqlite3\.connect|new DatabaseSync|sqlite3_open)\s*\(/],
  ['Redis', /\b(?:redis\.(?:get|set|Redis|from_url)|new Redis)\s*\(/],
  ['MongoDB', /\b(?:MongoClient|mongoose\.connect)\s*\(/],
  ['Django', /\bfrom django\./],
  ['Flask', /\bFlask\(/],
  ['Spring Boot', /@SpringBootApplication\b|\bSpringApplication\.run\(/],
  ['Kafka', /\b(?:KafkaProducer|KafkaConsumer|KafkaTemplate)\b/],
  ['Spark', /\b(?:pyspark|SparkSession\.builder)\b/],
  ['Flutter', /package:flutter\/|\bextends (?:Stateless|Stateful)Widget\b/],
  ['React', /from ['"]react['"]|\buse(?:State|Memo|Effect|Ref)\(/],
  ['Three.js', /from ['"]three(?:\/[^'"]*)?['"]|new THREE\./],
  ['Next.js', /from ['"]next\/|getServerSideProps/],
  ['TypeScript', /\b(?:interface|type) [A-Z]\w*(?:<.*?>)?\s*(?:=|\{)/],
  ['Supabase', /supabase\.(?:from|auth|rpc)|@supabase\/|Supabase\.instance/i],
  ['PostgreSQL', /postgres(?:ql)?|jsonb(?:_|\b)|\bplpgsql\b|psycopg/iu],
  [
    'REST APIs',
    /\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\(|@(?:Get|Post|Put)Mapping|@app\.(?:get|post)\b/,
  ],
  ['FastAPI', /\bFastAPI\(/],
  ['Docker', /^\s*FROM [\w./-]+:/m],
  ['AWS', /aws-sdk|boto3|\bAWS::/],
  ['Kubernetes', /kubernetes-client|\bkubeconfig|client-go\/kubernetes/],
  [
    'Machine learning',
    /torch\.(?:nn|optim)|from (?:sklearn|transformers|tensorflow)|model\.(?:fit|predict)\(/,
  ],
  [
    'Testing',
    /\b(?:test|it|testWidgets|describe|expect|assertEquals|assertThat)\s*\(|\bdef test_|\bfunc Test[A-Z]|@Test\b/,
  ],
  ['Concurrency', /Promise\.all(?:Settled)?\(|Future\.wait\(|asyncio\.gather\(|\bgo func\(/],
  ['SQL transactions', /\bBEGIN TRANSACTION\b|\bcommit\(\)|\brollback\(\)|\btransaction\s*\(/i],
  [
    'Data structures',
    /\b(?:new\s+(?:Map|Set|WeakMap|Queue|PriorityQueue)|HashMap|LinkedHashMap|ArrayDeque|PriorityQueue|defaultdict|heapq|adjacencyList)\b/,
  ],
  [
    'Object-oriented programming',
    /\b(?:abstract class|class \w+(?:<[^;]{1,40}>)?\s+(?:extends|implements)\s+|interface \w+\s+extends )/,
  ],
  [
    'Evidence tracing',
    /\b(?:EvidenceGraph|evidenceId|sourceSpan|claimId|sourceOffset|evidenceRefs|proofGraph)\b/i,
  ],
  [
    'Dependency tracking',
    /\b(?:dependentsOf|invalidate\w*|dependencyGraph|dependencyIds|affectedClaims|directDependencies|propagate\w*)\b/i,
  ],
  ['Document processing', /\b(?:pdfjs|pdfjsLib|PDFDocument|extractText|parsePDF|DOMParser)\b/i],
  ['Information retrieval', /cosineSimilarity|cosine_similarity|\bBM25|rerank(?:er|ing)|vectorSearch/i],
  ['Simulation', /monte.?carlo|simulate(?:Scenario|Trial|Run)\b|random\.(?:normal|uniform)\(/i],
  ['MCP', /modelcontextprotocol|McpServer\(/],
  ['Data pipelines', /read_csv\(|\.groupby\(|\.groupBy\(|pyspark/],
  ['Query indexes', /\bCREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+CONCURRENTLY)?\b/i],
  ['Query plans', /\bEXPLAIN\s+(?:\([^)]{0,80}\)\s*)?(?:ANALYZE|SELECT)\b/i],
  ['Database migrations', /\bALTER\s+TABLE\b|migrate\.(?:up|down)\(/i],
  ['SQL views', /\bCREATE\s+(?:OR REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\b/i],
  ['Connection pooling', /new (?:Pool|ConnectionPool)\(|createPool\(|asyncpg\.create_pool/],
  ['Idempotency', /idempotency[_-]?key|\bON CONFLICT\b/i],
  ['Failure recovery', /\brollback\b|backoff\s*\(|retryDelay|retryWhen\(/i],
  ['Instrumentation', /performance\.now\(|time\.perf_counter\(|Histogram\.observe|\.recordDuration\(/],
  ['Infrastructure as code', /\bresource "[\w-]+" "|terraform\s*\{/],
  ['CI/CD', /gitlab-ci|github\/workflows|actions\/checkout@|^stages:/m],
];
export function validateRoot(input) {
  const dir = resolve(input);
  assert(lstatSync(dir).isDirectory() && !lstatSync(dir).isSymbolicLink(), 'Use a real project directory.');
  const safe = realpathSync(dir);
  assert(
    !within(safe, homedir()) &&
      safe !== parse(safe).root &&
      (!safe.startsWith('/Volumes/') || safe.split('/').length > 3) &&
      !['Downloads', 'Desktop', 'Documents', 'Users', 'Library', 'Volumes', 'Windows'].includes(
        basename(safe)
      ),
    'Choose a project or a dedicated project parent, not a system or personal folder.'
  );
  return safe;
}
export function discoverRoots(path, { excluded = [] } = {}) {
  const base = validateRoot(path);
  const found = [];
  for (const child of readdirSync(base, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 500)) {
    if (
      excluded.includes(child.name) ||
      !child.isDirectory() ||
      child.isSymbolicLink() ||
      ignoreDir.test(child.name) ||
      ignoreFile.test(child.name) ||
      guardText(child.name).length ||
      /[\u0000-\u001f]/.test(child.name)
    )
      continue;
    try {
      const names = readdirSync(join(base, child.name));
      if (names.some((n) => n === '.git' || manifest.test(n))) found.push(child.name);
    } catch {
      /* Inaccessible entries stay outside discovery. */
    }
  }
  return found;
}
function contributionHistory(dir, email) {
  if (!email || !existsSync(join(dir, '.git'))) return { state: 'not_requested', paths: new Set() };
  assert(/^[^\s<>@]+@[^\s<>@]+$/.test(email), 'Supply one exact author address.');
  if (lstatSync(join(dir, '.git')).isSymbolicLink() || !lstatSync(join(dir, '.git')).isDirectory())
    return { state: 'unavailable', paths: new Set() };
  // Avoid spawning a repository-controlled binary: no current-directory entry in PATH.
  const safePath = (process.env.PATH || '')
    .split(process.platform === 'win32' ? ';' : ':')
    .filter((p) => p && resolve(p) === p && !within(dir, p))
    .join(process.platform === 'win32' ? ';' : ':');
  const res = spawnSync(
    'git',
    [
      '--no-pager',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=' + join(dir, '.no-hooks'),
      '-c',
      'log.showSignature=false',
      'log',
      '--max-count=500',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--format=%x1e%ae',
      '--name-only',
      '-z',
      'HEAD',
      '--',
      '.',
    ],
    {
      cwd: dir,
      encoding: 'utf8',
      timeout: 8000,
      maxBuffer: 4_000_000,
      env: {
        PATH: safePath,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
        GIT_NO_LAZY_FETCH: '1',
        ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
      },
    }
  );
  if (res.status !== 0) return { state: 'unavailable', paths: new Set() };
  let commits = 0;
  const paths = new Set();
  for (const block of res.stdout.split('\x1e')) {
    const [who, ...names] = block.split('\0');
    if (who.trim().toLowerCase() !== email.toLowerCase()) continue;
    commits++;
    for (const name of names) if (name.trim()) paths.add(name.trim());
  }
  return { state: 'last_500_local_commits', commits, paths };
}

// The same source gate applies to both directory entries and remote trees.
// Remote paths are never resolved against the local file system.
export function projectFile(rel) {
  if (
    typeof rel !== 'string' ||
    !rel ||
    rel.length > 500 ||
    /[\\:\u0000-\u001f\u007f]/.test(rel) ||
    hasSecret(rel) ||
    guardText(rel).length
  )
    return null;
  const parts = rel.split('/'),
    name = parts.pop();
  if (
    !name ||
    ignoreFile.test(name) ||
    parts.length > 12 ||
    parts.some((part) => !part || part === '..' || ignoreDir.test(part) || ignoreFile.test(part))
  )
    return null;
  const language = langs[extname(name).toLowerCase()],
    isDoc = docName.test(name),
    isManifest = manifest.test(name);
  if (!language && !isDoc && !isManifest) return null;
  const test = /(^|\/)(__tests__|test[s]?|spec)(\/|$)|[._-](?:spec|test)[._-]|(?:^|\/)test_/.test(rel);
  return { name, language, isDoc, isManifest, test };
}

export const analysisVersion = 3;
export function inspectProject(path, { authorEmail, maxFiles = 1500, maxBytes = 20_000_000 } = {}) {
  const dir = validateRoot(path),
    history = contributionHistory(dir, authorEmail);
  const queue = [dir],
    inputs = [];
  const skipped = { excluded: 0, oversize: 0, unsafe: 0, unreadable: 0 };
  let bytes = 0,
    visited = 0,
    limited = false;
  outer: while (queue.length) {
    const folder = queue.shift();
    if (!within(dir, realpathSync(folder))) throw new Error('Directory changed while indexing.');
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      );
    } catch {
      skipped.unreadable++;
      continue;
    }
    for (const e of entries) {
      if (++visited > 20000 || inputs.length >= maxFiles) {
        limited = true;
        break outer;
      }
      const f = join(folder, e.name);
      const rel = relative(dir, f).split(sep).join('/');
      if (e.isSymbolicLink() || hasSecret(rel) || guardText(rel).length || /[\u0000-\u001f]/.test(rel)) {
        skipped.excluded++;
        continue;
      }
      if (e.isDirectory()) {
        if (!ignoreDir.test(e.name) && rel.split('/').length <= 12) queue.push(f);
        else skipped.excluded++;
        continue;
      }
      if (!e.isFile() || !projectFile(rel)) {
        skipped.excluded++;
        continue;
      }
      let fd, code;
      try {
        if (!within(dir, realpathSync(f))) throw new Error('Outside root');
        fd = openSync(f, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        const st = fstatSync(fd);
        if (st.nlink > 1 || st.size > 260_000) {
          skipped.oversize++;
          continue;
        }
        if (bytes + st.size > maxBytes) {
          limited = true;
          break outer;
        }
        code = readFileSync(fd, 'utf8');
        bytes += Buffer.byteLength(code);
      } catch {
        skipped.unreadable++;
        continue;
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
      inputs.push({ rel, code });
    }
  }
  return analyzeProject(inputs, { history, skipped, limited, bytes });
}

// Keep only classifications, line numbers, source digests and deterministic
// draft templates. Never persist file contents, commit messages or authors.
export function analyzeProject(inputs, { history, skipped, limited, bytes, remote }) {
  const documents = [],
    inventory = [],
    files = [],
    observations = [],
    languages = {};
  const actions = [];
  let testFiles = 0;
  for (const { rel, code } of inputs) {
    const type = projectFile(rel);
    if (
      !type ||
      code.includes('\0') ||
      code.includes('\uFFFD') ||
      hasSecret(code) ||
      guardText(code).length
    ) {
      skipped.unsafe++;
      continue;
    }
    const { name, language, isDoc, isManifest, test } = type;
    const digest = hash(code),
      authorTouched = history.paths.has(rel);
    if (isDoc) documents.push({ kind: name.split('.')[0].toLowerCase(), path: rel, digest });
    if (test) testFiles++;
    if (!isDoc) files.push(outline(rel, code, test));
    if (language) languages[language] = (languages[language] || 0) + 1;
    inventory.push([rel, digest, authorTouched]);
    const evidence = (label, kind, line) =>
      observations.push({ label, kind, path: rel, line, digest, authorTouched });
    if (language) evidence(language, test ? 'test' : 'source', 1);
    const body = language ? implementationText(code, language) : code;
    const kind = isDoc ? 'documentation' : isManifest ? 'declaration' : test ? 'test' : 'implementation';
    for (const [label, rx] of technology) {
      const m = rx.exec(body);
      if (m) evidence(label, kind, body.slice(0, m.index).split('\n').length);
    }
    if (!language || isDoc || isManifest) continue;
    for (const action of findActions(body, language, test)) {
      for (const skill of action.skills) evidence(skill, kind, action.line);
      actions.push({ ...action, path: rel, digest, authorTouched });
    }
  }
  const best = new Map();
  for (const action of actions) {
    const prior = best.get(action.key);
    if (!prior || (!prior.authorTouched && action.authorTouched)) best.set(action.key, action);
  }
  const groups = distinct(observations.map((o) => o.label))
    .map((label) => {
      const group = observations.filter((o) => o.label === label);
      const examples = group.sort(
        (a, b) =>
          Number(b.authorTouched) - Number(a.authorTouched) ||
          Number(b.kind === 'implementation') - Number(a.kind === 'implementation')
      );
      const ordinary = distinct(
        group.filter((g) => ['source', 'implementation'].includes(g.kind)).map((g) => g.path)
      );
      return {
        label,
        files: distinct(group.map((g) => g.path)).length,
        signal: ordinary.length > 1 ? 'corroborated' : ordinary.length ? 'observed' : 'supporting',
        touched: distinct(group.filter((g) => g.authorTouched).map((g) => g.path)).length,
        examples: examples.slice(0, 3),
      };
    })
    .sort((a, b) => b.files - a.files || a.label.localeCompare(b.label));
  return {
    scannedAt: now(),
    snapshot: hash(remote ? [remote.binding, remote.commit, inventory] : inventory),
    analysisVersion,
    ...(remote && { remote }),
    actions: [...best.values()],
    fileCount: inventory.length,
    bytes,
    languages,
    testFiles,
    skipped,
    incomplete: limited || skipped.unreadable > 0 || skipped.oversize > 0 || skipped.unsafe > 0,
    history: { state: history.state, commits: history.commits, pathsChecked: history.pathsChecked },
    documents,
    structure: structure(files),
    signals: groups,
    review:
      'File-level evidence only. Verify authorship, impact and disclosure rights before using any claim.',
  };
}

// An evidence gap can point to a project to inspect, but it is not a skill.
// Do not upgrade coverage, propose a metric, or expose source paths here.
export function evidenceHints(evaluation, projects, preferences, documents = []) {
  const hints = [];
  const wanted = new Set(
    evaluation.requirements.filter((r) => r.support !== 'example').map((r) => canonical(r.skill))
  );
  for (const project of projects) {
    if (
      project.unavailable ||
      preferences.hide.includes(project.id) ||
      withheld(project.id, preferences.avoid)
    )
      continue;
    for (const signal of project.signals) {
      if (
        !wanted.has(canonical(signal.label)) ||
        signal.signal === 'supporting' ||
        withheld(signal.label, preferences.avoid)
      )
        continue;
      hints.push({
        project: project.id,
        snapshot: project.snapshot,
        skill: signal.label,
        files: signal.files,
        authorTouched: signal.touched,
        signal: signal.signal,
        requiresConfirmation: true,
      });
    }
  }
  for (const doc of documents) {
    if (preferences.hide.includes(doc.id) || withheld(doc.id, preferences.avoid)) continue;
    for (const skill of doc.possibleSkills) {
      if (!wanted.has(canonical(skill)) || withheld(skill, preferences.avoid)) continue;
      hints.push({
        document: doc.id,
        snapshot: doc.snapshot,
        skill,
        signal: 'mentioned in a document',
        requiresConfirmation: true,
      });
    }
  }
  return hints;
}
