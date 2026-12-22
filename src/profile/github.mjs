import { z } from 'zod';
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, parse as parsePath } from 'node:path';
import { promisify } from 'node:util';
import { assert, hash, guardText, parse } from '../common/safety.mjs';
import { identifier } from './schema.mjs';
import { analysisVersion, projectFile, analyzeProject } from './projects.mjs';

// Permission belongs to the host configuration, never to a posting or an MCP
// argument. A model supplies one opaque project ID; no URL or token input.
const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const ref = z
  .string()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9][\w./-]*$/)
  .refine((x) => !x.includes('..') && !x.endsWith('/') && !x.includes('//'));
const repository = z
  .string()
  .max(140)
  .refine((s) => {
    const [owner, repo, ...rest] = s.split('/');
    return !rest.length && login.test(owner) && !!repo && /^[\w.-]{1,100}$/.test(repo) && !/^\.+$/.test(repo);
  });
const grant = z
  .strictObject({
    id: identifier,
    repository,
    ref: ref.optional(),
    access: z.enum(['public', 'gh']).default('public'),
    paths: z.array(ref).min(1).max(40).optional(),
    author: z.string().regex(login).optional(),
    maxCommits: z.number().int().min(1).max(10).default(3),
    maxFiles: z.number().int().min(1).max(60).default(16),
  })
  .refine((row) => row.access !== 'public' || row.maxFiles + 3 + (row.author ? 1 + row.maxCommits : 0) <= 48);
export const githubSchema = z
  .array(grant)
  .min(1)
  .max(12)
  .refine(
    (list) => new Set(list.map((x) => x.id)).size === list.length && !guardText(JSON.stringify(list)).length
  );
const sha = (x) => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
const base = 'https://api.github.com';
const maximum = 8 * 1024 * 1024;
const run = promisify(execFile);
function installedCLI() {
  // Never look in the working directory or accept an executable from MCP.
  const choices =
    process.platform === 'win32'
      ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')]
      : ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh', '/snap/bin/gh'];
  const installed = choices.find((x) => existsSync(x));
  assert(installed, 'Install the official GitHub CLI or use a permitted public source.');
  return realpathSync(installed);
}
async function readAPI(path, access, signal) {
  if (access === 'gh') {
    // Use the owner's existing GitHub CLI session. No token command, prompt,
    // environment token, shell, Git, redirect supplied by a repo, or checkout.
    const exe = installedCLI();
    const env = {
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      GH_PAGER: 'cat',
      PATH: process.platform === 'win32' ? '' : '/usr/bin:/bin',
    };
    for (const k of [
      'HOME',
      'USERPROFILE',
      'LOCALAPPDATA',
      'APPDATA',
      'SystemRoot',
      'DBUS_SESSION_BUS_ADDRESS',
      'XDG_RUNTIME_DIR',
    ])
      if (process.env[k]) env[k] = process.env[k];
    const { stdout } = await run(
      exe,
      [
        'api',
        '--hostname',
        'github.com',
        '--method',
        'GET',
        '-H',
        'Accept: application/vnd.github+json',
        path,
      ],
      { cwd: parsePath(exe).root, env, signal, timeout: 14000, maxBuffer: maximum, windowsHide: true }
    ).catch((error) => {
      const refused = /\bHTTP (?:403|429)\b|rate limit exceeded/i.test(error.stderr || '');
      throw Object.assign(new Error('GitHub CLI read refused.'), { paused: refused });
    });
    return JSON.parse(stdout);
  }
  const response = await fetch(base + path, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Sprintflare-project-review' },
  });
  if (!response.ok || response.redirected || Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel();
    throw Object.assign(new Error('GitHub read refused.'), { status: response.status });
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    assert(length <= maximum, 'GitHub response too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function scoped(path, paths) {
  return !paths || paths.some((p) => path === p || path.startsWith(p + '/'));
}
function priority(path) {
  const f = projectFile(path);
  if (!f) return 10;
  if (f.isDoc) return 4;
  if (f.isManifest) return 3;
  if (f.test) return 2;
  return /^(?:src|lib|app|packages|server|backend|frontend)\//.test(path) ? 0 : 1;
}
// A bounded first sample should not be monopolized by a single subfolder.
// Paths are a read scope, never evidence of a skill.
function orderFiles(entries) {
  const seen = new Map();
  for (const file of entries.sort((a, b) => a.path.localeCompare(b.path, 'en'))) {
    const group = file.priority + ':' + file.path.slice(0, file.path.lastIndexOf('/') + 1);
    file.position = seen.get(group) || 0;
    seen.set(group, file.position + 1);
  }
  return entries.sort((a, b) => a.priority - b.priority || a.position - b.position);
}

async function scan(config, get, old) {
  const binding = hash(config);
  const repo = await get('');
  assert(
    repo.full_name?.toLowerCase() === config.repository.toLowerCase() &&
      Number.isSafeInteger(repo.id) &&
      repo.id > 0 &&
      (config.access === 'gh' || repo.private === false),
    'Check the approved repository and access mode.'
  );
  const identity = hash(repo.id);
  assert(
    !old || old.remote.identity === identity,
    'Repository identity changed. Review this source separately.'
  );
  const branch = ref.parse(config.ref ?? repo.default_branch);
  const [head] = await get('/commits?per_page=1&sha=' + encodeURIComponent(branch));
  const commit = head?.sha,
    root = head?.commit?.tree?.sha;
  assert(sha(commit) && sha(root) && (!sha(branch) || branch === commit), 'Commit could not be pinned.');
  if (old && !old.unavailable && old.analysisVersion === analysisVersion && old.remote.commit === commit)
    return old;
  const tree = await get('/git/trees/' + root + '?recursive=1');
  assert(
    tree.sha === root && Array.isArray(tree.tree) && typeof tree.truncated === 'boolean',
    'Invalid tree.'
  );
  const skipped = { excluded: 0, oversize: 0, unsafe: 0, unreadable: 0 };
  const names = new Set(),
    candidates = [];
  for (const item of tree.tree) {
    if (
      item.type !== 'blob' ||
      !['100644', '100755'].includes(item.mode) ||
      !projectFile(item.path) ||
      !scoped(item.path, config.paths)
    ) {
      skipped.excluded++;
      continue;
    }
    assert(
      !names.has(item.path) && sha(item.sha) && Number.isSafeInteger(item.size) && item.size >= 0,
      'Invalid tree entry.'
    );
    names.add(item.path);
    if (item.size > 260000) {
      skipped.oversize++;
      continue;
    }
    candidates.push({ ...item, priority: priority(item.path) });
  }
  orderFiles(candidates);
  let limited = tree.truncated || candidates.length > config.maxFiles;
  const history = { state: 'not_requested', paths: new Set() };
  if (config.author) {
    const recent = await get(
      '/commits?sha=' + commit + '&author=' + config.author + '&per_page=' + config.maxCommits
    );
    assert(Array.isArray(recent) && recent.length <= config.maxCommits, 'Invalid contribution list.');
    history.state = 'github_recent_account_matches';
    history.commits = 0;
    const matches = (entry) =>
      sha(entry.sha) && entry.author?.login?.toLowerCase() === config.author.toLowerCase();
    const account = new Set(recent.filter(matches).map((entry) => entry.sha));
    history.commits = account.size;
    // Commit details can contain patches for files outside the read grant.
    // Use only scoped commit listings, never patches or a checkout.
    const checks = account.size ? candidates.slice(0, Math.min(config.maxCommits, config.maxFiles)) : [];
    for (const file of checks) {
      const changes = await get(
        '/commits?sha=' +
          commit +
          '&path=' +
          encodeURIComponent(file.path) +
          '&author=' +
          config.author +
          '&per_page=' +
          config.maxCommits
      );
      assert(
        Array.isArray(changes) && changes.length <= config.maxCommits,
        'Invalid scoped contribution list.'
      );
      if (changes.some((entry) => matches(entry) && account.has(entry.sha))) history.paths.add(file.path);
    }
    history.pathsChecked = checks.length;
  }
  const inputs = [];
  let bytes = 0;
  for (const item of candidates.slice(0, config.maxFiles)) {
    if (bytes + item.size > 4_000_000) {
      limited = true;
      break;
    }
    const blob = await get('/git/blobs/' + item.sha);
    assert(
      blob.sha === item.sha &&
        blob.encoding === 'base64' &&
        blob.size === item.size &&
        typeof blob.content === 'string' &&
        /^[a-zA-Z0-9+/=\r\n]*$/.test(blob.content),
      'Invalid blob.'
    );
    const buf = Buffer.from(blob.content, 'base64');
    assert(buf.length === item.size, 'Incomplete blob.');
    bytes += buf.length;
    inputs.push({ rel: item.path, code: buf.toString('utf8') });
  }
  const report = analyzeProject(inputs, {
    history,
    limited,
    skipped,
    bytes,
    remote: { binding, identity, commit },
  });
  assert(report.fileCount, 'No reviewable files in this GitHub scope.');
  return { ...report, id: config.id };
}

// One flight per process, capped reads even on error. No untrusted response
// text, branch, path, contributor, repository name or private URL crosses MCP.
export function githubReader(w, input, request = readAPI) {
  const configs = parse(githubSchema, input, 'GitHub source list');
  const sources = new Map(configs.map((row) => [row.id, row]));
  let pending = false,
    paused = false,
    remaining = 128,
    publicRemaining = 48;
  function granted(id) {
    const cfg = sources.get(id);
    assert(
      cfg &&
        !w.db.readOnly &&
        !w.db.get('demo') &&
        w.db.get('profile') &&
        !w.db.get('onboarding') &&
        w.access().mode !== 'strict' &&
        !w.db.get('roots', id) &&
        !w.db.get('github-revoked', id),
      'Use an authorized GitHub source in an initialized workspace.'
    );
    const old = w.db.get('projects', id);
    assert(!old || old.remote?.binding === hash(cfg), 'Choose another project ID for a different source.');
    return cfg;
  }
  return {
    capabilities() {
      return {
        projects: configs.filter((c) => !w.db.get('github-revoked', c.id)).map((c) => c.id),
        remaining,
        publicRemaining,
        pending,
        paused,
        scope: 'Reviewed repositories only. No checkout or automatic publication.',
      };
    },
    async read(id) {
      assert(!paused, 'GitHub reads paused. Review the provider response before reconnecting.');
      assert(!pending, 'A GitHub review is in progress.');
      const cfg = granted(id);
      const old = w.db.get('projects', id),
        revision = w.db.revision();
      const budget = cfg.maxFiles + 3 + (cfg.author ? cfg.maxCommits + 1 : 0);
      assert(
        remaining >= budget && (cfg.access !== 'public' || publicRemaining >= budget),
        'GitHub session budget exhausted. Review the limit before another read.'
      );
      pending = true;
      const until = AbortSignal.timeout(90000);
      let calls = 0;
      try {
        const get = async (suffix) => {
          until.throwIfAborted();
          assert(++calls <= budget, 'Request budget exhausted.');
          granted(id);
          remaining--;
          if (cfg.access === 'public') publicRemaining--;
          return request(
            '/repos/' + cfg.repository + suffix,
            cfg.access,
            AbortSignal.any([until, AbortSignal.timeout(15000)])
          );
        };
        const next = await scan(cfg, get, old);
        granted(id);
        if (next === old) {
          assert(w.db.revision() === revision, 'Workspace changed. Refresh the source.');
        } else
          w.db.write(
            'project.github',
            () => {
              granted(id);
              w.db.set('projects', id, next);
            },
            revision
          );
        return {
          id,
          source: 'github',
          pinned: true,
          changed: old?.snapshot !== next.snapshot,
          files: next.fileCount,
          incomplete: next.incomplete,
          history: next.history,
          snapshot: next.snapshot,
          requests: calls,
          approved: false,
          storedRawSource: false,
        };
      } catch (error) {
        if (error?.paused || [403, 429].includes(error?.status)) paused = true;
        // An offline or revoked ref must not silently continue to support CV facts.
        if (old && !old.unavailable)
          w.db.write('project.unavailable', () => {
            const current = w.db.get('projects', id);
            if (current?.snapshot === old.snapshot && current.scannedAt === old.scannedAt)
              w.db.set('projects', id, { ...old, unavailable: true });
          });
        throw new Error(
          'GitHub review incomplete. Check owner permissions, source ID, connection and API budget. No new evidence accepted.'
        );
      } finally {
        pending = false;
      }
    },
  };
}
