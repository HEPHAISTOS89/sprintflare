import { detectCountries } from '../common/markets.mjs';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { assert, distinct, fold, guardText, hash, key, now, within } from '../common/safety.mjs';
import { canonical, skillCatalog, skillTerms, withheld } from '../campaign/domains.mjs';
import { paperForCountry, RESUME_LANGUAGES } from '../common/markets.mjs';

const SENSITIVE_PATH_RX =
  /(?:^|[\\/])(?:\.ssh|\.gnupg|\.aws|\.kube|\.docker|keychains?|cookies|session storage|browser data|credentials?|secrets?|passwords?|\.env(?:\.[^\\/]+)?)(?:[\\/]|$)/i;

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\bsk-(?:proj-|ant-[a-z0-9]+-)?[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bxox[bpas]-[A-Za-z0-9-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/@]+:[^@\s/]+@[^\s]+/gi,
  /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*['"]?[^\s'"]{8,}['"]?/gi,
];

export function sanitizeCareerText(raw) {
  let text = String(raw || '');
  let redactedSecrets = 0;
  for (const rx of SECRET_PATTERNS) {
    text = text.replace(rx, () => {
      redactedSecrets++;
      return '[REDACTED]';
    });
  }
  return { text, redactedSecrets };
}

export function detectLanguagePreference(raw) {
  const pref = key(raw).match(/^(?:i prefer|je préfère|je prefere|ich bevorzuge|prefiero|ik verkies) (.+)$/u)?.[1];
  if (!pref) return null;
  const map = [
    ['fr', /\b(?:french|français|francais)\b/u],
    ['de', /\b(?:german|deutsch|allemand)\b/u],
    ['es', /\b(?:spanish|español|espanol|espagnol)\b/u],
    ['nl', /\b(?:dutch|nederlands|néerlandais|neerlandais)\b/u],
    ['it', /\b(?:italian|italiano|italien)\b/u],
    ['en', /\b(?:english|anglais|englisch)\b/u],
  ];
  if (!/\b(?:cv|resume|résumé|lebenslauf|currículum|curriculum)\b/u.test(pref)) return null;
  for (const [code, rx] of map) if (rx.test(pref)) return code;
  return null;
}

const catalog = new Set(skillCatalog);

export function extractAntiPreferences(raw) {
  const { text, redactedSecrets } = sanitizeCareerText(raw);
  const avoidSkills = new Set();
  const avoidCompanies = new Set();
  let workMode = null;
  let payFloor = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = fold(rawLine).replace(/^[-*•]\s+/, '').trim();
    if (!line || line.length > 400 || guardText(line).length) continue;

    // 1. Avoided technologies / skills
    const negSkill =
      /\b(?:no longer want|don['’]t want|do not want|stopped using|never want|avoid|no more|sick of|done with|hate|je ne veux plus|j['’]en ai marre d[e']|plus faire d[e']|éviter|pas de|ich möchte nicht mehr|kein(?:e)? lust auf)\b/iu.test(
        line
      );
    if (negSkill) {
      for (const term of skillTerms(line)) {
        const c = canonical(term);
        if (catalog.has(c)) avoidSkills.add(c);
      }
    }

    // 2. Avoided employers / employer categories (e.g. ESN, specific company)
    const compMatch = line.match(
      /(?:(?:avoid|never apply to|no|pas de|je ne veux pas travailler chez|éviter|nicht bei)\s+|pas d['’]\s*)(ESN|SSII|consulting firms?|[A-Z][A-Za-z0-9& .-]{1,40})(?:[.,!]|$)/iu
    );
    if (compMatch) {
      const candidate = compMatch[1].trim();
      if (candidate.length >= 2 && !catalog.has(canonical(candidate))) avoidCompanies.add(candidate);
    }

    // 3. Work mode preference
    if (
      /\b(?:remote only|full[- ]?remote|100% remote|uniquement en télétravail|télétravail uniquement|nur remote)\b/iu.test(
        line
      )
    )
      workMode = 'remote';
    else if (/\b(?:hybrid only|hybride uniquement|nur hybrid)\b/iu.test(line)) workMode = 'hybrid';
    else if (/\b(?:onsite only|on-site only|présentiel uniquement)\b/iu.test(line)) workMode = 'onsite';

    // 4. Minimum pay floor
    const floorMatch = line.match(
      /(?:not below|at least|minimum|min|pas en dessous de|au moins|mindestens)\s*(?:(USD|EUR|GBP|CHF|CAD|AUD|NZD|SEK|DKK|NOK|PLN|\$|€|£)\s*)?(\d[\d,.'’ ]{1,12}k?)\s*(USD|EUR|GBP|CHF|CAD|AUD|NZD|SEK|DKK|NOK|PLN|€|£|\$)?(?:\s*(?:\/|per|par|pro)\s*(year|yr|an|année|jahr|month|mois|monat|hour|hr|heure))?/iu
    );
    if (floorMatch) {
      const sym = (floorMatch[1] || floorMatch[3] || '').toUpperCase();
      const currency = { '€': 'EUR', '£': 'GBP', '$': 'USD' }[sym] || (/^[A-Z]{3}$/.test(sym) ? sym : null);
      const rawNum = floorMatch[2].trim();
      const mult = /k$/i.test(rawNum) ? 1000 : 1;
      const num = Number(rawNum.replace(/k$/i, '').replace(/[,.'’ ]/g, '')) * mult;
      const rawPeriod = (floorMatch[4] || 'year').toLowerCase();
      const period = /^h/.test(rawPeriod) ? 'hour' : /^m/.test(rawPeriod) ? 'month' : 'year';
      if (currency && Number.isFinite(num) && num >= 10) {
        payFloor = { value: num, currency, period };
      }
    }
  }

  return {
    avoidSkills: [...avoidSkills],
    avoidCompanies: [...avoidCompanies],
    workMode,
    payFloor,
    redactedSecrets,
  };
}

function safeFileStat(filePath) {
  try {
    if (SENSITIVE_PATH_RX.test(filePath)) return null;
    const st = lstatSync(filePath);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 8 * 1024 * 1024) return null;
    return st;
  } catch {
    return null;
  }
}

function listMarkdownFiles(dir, maxDepth = 3, maxFiles = 30, depth = 0, out = []) {
  if (depth > maxDepth || out.length >= maxFiles || !existsSync(dir)) return out;
  let entries;
  try {
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink()) return out;
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (out.length >= maxFiles) break;
    const full = join(dir, entry.name);
    if (SENSITIVE_PATH_RX.test(full)) continue;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (/^(?:node_modules|\.git|dist|build|cache|logs?)$/i.test(entry.name)) continue;
      listMarkdownFiles(full, maxDepth, maxFiles, depth + 1, out);
    } else if (entry.isFile() && /\.(?:md|mdc)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function normalizeName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function githubHandleFromUrl(url) {
  const m = String(url || '').match(/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)(?:\/|$)/i);
  return m ? m[1].toLowerCase() : null;
}

function parseRemoteOwner(remoteUrl) {
  const m = String(remoteUrl || '').match(
    /(?:github\.com|gitlab\.com|bitbucket\.org)[:/]([^/\s]+)\/([^/\s.]+?)(?:\.git)?$/i
  );
  if (!m) return { host: null, owner: null, repo: null };
  const hostMatch = String(remoteUrl).match(/(github\.com|gitlab\.com|bitbucket\.org)/i);
  return {
    host: hostMatch ? hostMatch[1].toLowerCase() : null,
    owner: m[1].toLowerCase(),
    repo: m[2],
  };
}

function gitRun(cwd, args) {
  const res = spawnSync(
    'git',
    ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args],
    { cwd, encoding: 'utf8', timeout: 3000, maxBuffer: 512 * 1024 }
  );
  return res.status === 0 ? (res.stdout || '').trim() : '';
}

function buildAuthorIdentity({ profile, extraEmails = [], globalGitEmail = '', globalGitName = '' }) {
  const emails = new Set();
  const names = new Set();
  const addEmail = (e) => {
    const clean = String(e || '').trim().toLowerCase();
    if (clean && clean.includes('@')) emails.add(clean);
  };
  const addName = (n) => {
    const clean = normalizeName(n);
    if (clean && clean.length >= 2) names.add(clean);
  };
  if (profile?.email) addEmail(profile.email);
  for (const e of extraEmails) addEmail(e);
  addEmail(globalGitEmail);

  if (profile?.name) addName(profile.name);
  if (profile?.givenName && profile?.familyName) addName(profile.givenName + ' ' + profile.familyName);
  addName(globalGitName);

  const githubHandle = githubHandleFromUrl(profile?.links?.github);
  if (githubHandle) {
    emails.add(githubHandle + '@users.noreply.github.com');
    addName(githubHandle);
  }
  return { emails, names, githubHandle };
}

const FILE_EXT_SKILLS = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.mjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.swift': 'Swift',
  '.dart': 'Dart',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.sql': 'SQL',
  '.tf': 'Terraform',
};

function sniffRepoSkills(repoDir) {
  const found = new Set();
  const inspectDir = (dir, depth = 0) => {
    if (depth > 2 || found.size >= 12) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (/^(?:\.|node_modules|vendor|dist|build|target|venv|__pycache__)$/i.test(entry.name)) continue;
        inspectDir(join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        if (/^dockerfile$/i.test(entry.name) || /^docker-compose\.ya?ml$/i.test(entry.name))
          found.add('Docker');
        const ext = extname(entry.name).toLowerCase();
        if (FILE_EXT_SKILLS[ext]) found.add(FILE_EXT_SKILLS[ext]);
        if (depth === 0 && entry.name === 'package.json') {
          try {
            const pkg = JSON.parse(readFileSync(join(dir, entry.name), 'utf8'));
            const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
            if (deps.includes('react')) found.add('React');
            if (deps.includes('next')) found.add('Next.js');
            if (deps.includes('pg') || deps.includes('postgres')) found.add('PostgreSQL');
            if (deps.includes('redis') || deps.includes('ioredis')) found.add('Redis');
            if (deps.includes('playwright')) found.add('Testing');
          } catch {
            // ignore malformed manifest
          }
        }
      }
    }
  };
  inspectDir(repoDir, 0);
  return [...found].map(canonical).filter((s) => catalog.has(s));
}

export function inspectGitRepo(repoDir, identity) {
  const headCommit = gitRun(repoDir, ['rev-parse', 'HEAD']);
  if (!headCommit) return null;
  const localEmail = gitRun(repoDir, ['config', '--local', 'user.email']).toLowerCase();
  const localName = normalizeName(gitRun(repoDir, ['config', '--local', 'user.name']));
  const remoteUrl = gitRun(repoDir, ['remote', 'get-url', 'origin']);
  const remote = parseRemoteOwner(remoteUrl);

  const emails = new Set(identity.emails);
  const names = new Set(identity.names);
  if (localEmail && localEmail.includes('@')) emails.add(localEmail);
  if (localName) names.add(localName);

  const log = gitRun(repoDir, ['log', '-n', '80', '--format=%ae|%an|%ad', '--date=short']);
  if (!log) return null;

  const lines = log.split('\n').filter(Boolean);
  let candidateCommits = 0;
  const allAuthors = new Set();
  const matchedEmails = new Set();
  const matchedBy = new Set();
  let firstDate = null;
  let lastDate = null;

  for (const line of lines) {
    const [rawEmail = '', rawName = '', date = ''] = line.split('|');
    const em = rawEmail.trim().toLowerCase();
    const nm = normalizeName(rawName);
    if (em) allAuthors.add(em);

    let matched = false;
    if (em && emails.has(em)) {
      matched = true;
      matchedBy.add('email');
      matchedEmails.add(em);
    } else if (
      identity.githubHandle &&
      em.endsWith('@users.noreply.github.com') &&
      em.includes(identity.githubHandle)
    ) {
      matched = true;
      matchedBy.add('noreply');
      matchedEmails.add(em);
    } else if (nm && names.has(nm)) {
      matched = true;
      matchedBy.add('name');
      if (em) matchedEmails.add(em);
    }

    if (matched) {
      candidateCommits++;
      if (!lastDate || date > lastDate) lastDate = date;
      if (!firstDate || date < firstDate) firstDate = date;
    }
  }

  const remoteOwned =
    !!identity.githubHandle && !!remote.owner && remote.owner === identity.githubHandle;
  if (remoteOwned) matchedBy.add('remote-owner');

  if (candidateCommits === 0 && !remoteOwned) return null;

  const confidentiality =
    remote.owner && identity.githubHandle && remote.owner !== identity.githubHandle
      ? 'internal-org'
      : remote.host && !remoteOwned && allAuthors.size > 1
        ? 'internal-org'
        : 'personal-public-candidate';

  return {
    id: hash(realpathSync(repoDir)).slice(0, 16),
    name: basename(repoDir),
    path: realpathSync(repoDir),
    headCommit,
    matchedBy: [...matchedBy],
    matchedEmails: [...matchedEmails],
    candidateCommits,
    totalSampledCommits: lines.length,
    soloAuthor: allAuthors.size <= 1,
    firstDate,
    lastDate,
    confidentiality,
    remoteOwner: remote.owner,
    skills: sniffRepoSkills(repoDir),
  };
}

function findGitRepos(roots, maxDepth = 3, maxRepos = 25) {
  const repos = [];
  const seen = new Set();
  const walk = (dir, depth = 0) => {
    if (depth > maxDepth || repos.length >= maxRepos || !existsSync(dir)) return;
    let real;
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) return;
      real = realpathSync(dir);
    } catch {
      return;
    }
    if (seen.has(real) || SENSITIVE_PATH_RX.test(real)) return;
    seen.add(real);
    if (existsSync(join(real, '.git'))) {
      repos.push(real);
      return;
    }
    let entries;
    try {
      entries = readdirSync(real, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (repos.length >= maxRepos) break;
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (/^(?:\.|node_modules|vendor|dist|build|Library|Applications|Movies|Music|Pictures)$/i.test(entry.name))
        continue;
      walk(join(real, entry.name), depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return repos;
}

const RESUME_FILE_RX =
  /(?:^|[\s._-])(?:cv|resume|résumé|curriculum[-_ ]?vitae|lebenslauf)(?:$|[\s._-])/i;

function findLocalResumes(roots, maxFiles = 15) {
  const found = [];
  for (const dir of roots) {
    if (!existsSync(dir)) continue;
    let entries;
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) continue;
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (found.length >= maxFiles) break;
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      if (!/\.(?:pdf|md)$/i.test(entry.name) || !RESUME_FILE_RX.test(entry.name)) continue;
      const full = join(dir, entry.name);
      const st = safeFileStat(full);
      if (!st) continue;
      found.push({
        id: hash(full).slice(0, 16),
        name: entry.name,
        path: realpathSync(full),
        ext: extname(entry.name).toLowerCase(),
        size: st.size,
        mtimeMs: Math.round(st.mtimeMs),
      });
    }
  }
  return found;
}

function extractMemorySkills(raw) {
  const { text } = sanitizeCareerText(raw);
  const skills = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = fold(rawLine).replace(/^[-*•]\s+/, '').replace(/[.!]$/, '');
    if (!line || line.length > 400 || guardText(line).length) continue;
    const claim = line
      .replace(/^(?:the )?(?:user|candidate) (?:has )?(?:uses|used|works with) /i, 'I use ')
      .replace(/^(?:the )?(?:user|candidate) prefers /i, 'I prefer ');
    const tech = claim.match(
      /^(?:I (?:use|used|know|work with|worked with|am proficient in|have (?:experience (?:with|in)|used|worked with))|je (?:ma[iî]trise|connais|travaille avec)|j['’](?:utilise|ai (?:utilisé[e]?|travaillé avec)))\s+(.+)$/iu
    );
    if (!tech) continue;
    for (const tag of tech[1].split(/\s*(?:,\s*(?:(?:and|et)\s+)?|;|\s+(?:and|et)\s+)\s*/i)) {
      const c = canonical(tag);
      if (catalog.has(c)) skills.add(c);
    }
  }
  return [...skills];
}

export function discoverLocalSources({
  homeDir = homedir(),
  workspaceHome = '',
  memoryRoots = null,
  projectRoots = null,
  resumeRoots = null,
  extraEmails = [],
  profile = null,
  includeGit = true,
  includeResumes = true,
} = {}) {
  const memCandidates = [];
  if (memoryRoots) {
    for (const root of memoryRoots) {
      for (const file of listMarkdownFiles(root, 3, 40)) {
        memCandidates.push({ agent: 'custom', path: file });
      }
    }
  } else {
    const agentSpecs = [
      ['claude', join(homeDir, '.claude', 'CLAUDE.md'), false],
      ['claude', join(homeDir, '.claude', 'projects'), true],
      ['codex', join(homeDir, '.codex', 'AGENTS.md'), false],
      ['codex', join(homeDir, '.codex', 'memories'), true],
      ['cursor', join(homeDir, '.cursor', 'rules'), true],
      ['cursor', join(homeDir, '.cursor', 'memories'), true],
    ];
    for (const [agent, target, isDir] of agentSpecs) {
      if (!existsSync(target)) continue;
      if (!isDir) {
        if (safeFileStat(target)) memCandidates.push({ agent, path: target });
      } else {
        for (const file of listMarkdownFiles(target, 3, 25)) {
          if (agent === 'claude' && !/[\\/]memory[\\/]/i.test(file) && basename(file) !== 'CLAUDE.md')
            continue;
          memCandidates.push({ agent, path: file });
        }
      }
    }
  }

  const memories = [];
  const allSkills = new Set();
  const avoidSkills = new Set();
  const avoidCompanies = new Set();
  const languages = new Set();
  let workMode = null;
  let payFloor = null;
  let totalRedactedSecrets = 0;

  for (const { agent, path: file } of memCandidates) {
    if (workspaceHome && within(workspaceHome, file)) continue;
    const st = safeFileStat(file);
    if (!st) continue;
    let raw;
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const { text, redactedSecrets } = sanitizeCareerText(raw);
    totalRedactedSecrets += redactedSecrets;
    const contentHash = hash(text);
    const skills = extractMemorySkills(text);
    const anti = extractAntiPreferences(text);
    for (const s of skills) allSkills.add(s);
    for (const s of anti.avoidSkills) avoidSkills.add(s);
    for (const c of anti.avoidCompanies) avoidCompanies.add(c);
    if (anti.workMode && !workMode) workMode = anti.workMode;
    if (anti.payFloor && !payFloor) payFloor = anti.payFloor;
    for (const line of text.split(/\r?\n/)) {
      const lang = detectLanguagePreference(line);
      if (lang) languages.add(lang);
    }
    memories.push({
      id: hash(realpathSync(file)).slice(0, 16),
      agent,
      name: basename(file),
      path: realpathSync(file),
      size: st.size,
      mtimeMs: Math.round(st.mtimeMs),
      contentHash,
      redactedSecrets,
      skills,
      antiPreferences: anti,
    });
  }

  // Remove avoided skills from suggested skills
  for (const neg of avoidSkills) allSkills.delete(neg);

  let projects = [];
  if (includeGit) {
    const globalGitEmail = gitRun(homeDir, ['config', '--global', 'user.email']);
    const globalGitName = gitRun(homeDir, ['config', '--global', 'user.name']);
    const identity = buildAuthorIdentity({ profile, extraEmails, globalGitEmail, globalGitName });
    const roots = projectRoots || [
      join(homeDir, 'Developer'),
      join(homeDir, 'Projects'),
      join(homeDir, 'Code'),
      join(homeDir, 'src'),
    ];
    for (const repoDir of findGitRepos(roots)) {
      if (workspaceHome && within(workspaceHome, repoDir)) continue;
      const info = inspectGitRepo(repoDir, identity);
      if (info) projects.push(info);
    }
  }

  const resumes = includeResumes
    ? findLocalResumes(
        resumeRoots || [join(homeDir, 'Documents'), join(homeDir, 'Downloads'), join(homeDir, 'Desktop')]
      )
    : [];

  return {
    memories,
    projects,
    resumes,
    signals: {
      skills: [...allSkills],
      avoidSkills: [...avoidSkills],
      avoidCompanies: [...avoidCompanies],
      workMode,
      payFloor,
      languages: [...languages],
    },
    firewall: {
      redactedSecrets: totalRedactedSecrets,
      internalOrgRepos: projects.filter((p) => p.confidentiality === 'internal-org').length,
      sensitivePathsExcluded: true,
    },
  };
}

const PERSONA_CLUSTERS = [
  {
    role: 'backend',
    label: 'Backend / Distributed Systems',
    style: 'technical',
    skills: ['Python', 'Go', 'Rust', 'Java', 'Node.js', 'PostgreSQL', 'SQL', 'REST APIs', 'Docker', 'Redis', 'Kafka', 'FastAPI'],
  },
  {
    role: 'machine',
    label: 'AI / Machine Learning Engineer',
    style: 'technical',
    skills: ['Python', 'PyTorch', 'TensorFlow', 'scikit-learn', 'NumPy', 'pandas', 'LangChain', 'LangGraph', 'SQL'],
  },
  {
    role: 'mobile',
    label: 'Mobile Engineer',
    style: 'technical',
    skills: ['Swift', 'Kotlin', 'Dart', 'Flutter', 'TypeScript', 'React', 'Testing'],
  },
  {
    role: 'platform',
    label: 'Platform / Infrastructure',
    style: 'technical',
    skills: ['Docker', 'Kubernetes', 'Terraform', 'AWS', 'Linux', 'Go', 'Python', 'CI/CD'],
  },
  {
    role: 'software',
    label: 'Full-Stack / Product Software',
    style: 'editorial',
    skills: ['TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'HTML', 'CSS', 'PostgreSQL', 'Testing'],
  },
  {
    role: 'data',
    label: 'Data / Analytics Engineer',
    style: 'classic',
    skills: ['SQL', 'Python', 'PostgreSQL', 'pandas', 'Spark', 'Tableau', 'Airflow'],
  },
];

export function suggestPersonas({ profile, policy = {}, discovery = null }) {
  const skillSet = new Set([
    ...(profile?.skills || []).map(canonical),
    ...(profile?.entries || []).flatMap((e) => e.facts.flatMap((f) => f.skills.map(canonical))),
    ...(discovery?.signals?.skills || []).map(canonical),
    ...(discovery?.projects || []).flatMap((p) => p.skills.map(canonical)),
  ]);
  const avoided = new Set([
    ...(profile?.preferences?.avoid || []).map(canonical),
    ...(discovery?.signals?.avoidSkills || []).map(canonical),
  ]);
  for (const a of avoided) skillSet.delete(a);

  const scored = PERSONA_CLUSTERS.map((cluster) => {
    const matched = cluster.skills.filter((s) => skillSet.has(canonical(s)));
    const matchingProjects = (discovery?.projects || [])
      .filter((p) => p.skills.some((s) => matched.includes(canonical(s))))
      .map((p) => p.name);
    return { cluster, matched, matchingProjects };
  })
    .filter((x) => x.matched.length >= 2)
    .sort((a, b) => b.matched.length - a.matched.length);

  const markets = policy?.countries?.length ? policy.countries : ['US'];
  const primaryPaper = markets.some((c) => paperForCountry(c) === 'a4') ? 'a4' : 'letter';

  const spokenLanguages = distinct([
    ...(discovery?.signals?.languages || []),
    ...(profile?.languages || [])
      .map((l) => {
        const n = key(l.name);
        if (n.includes('french') || n.includes('français')) return 'fr';
        if (n.includes('german') || n.includes('deutsch') || n.includes('allemand')) return 'de';
        if (n.includes('spanish') || n.includes('español')) return 'es';
        if (n.includes('dutch') || n.includes('nederlands')) return 'nl';
        if (n.includes('italian') || n.includes('italiano')) return 'it';
        if (n.includes('english') || n.includes('anglais')) return 'en';
        return null;
      })
      .filter((c) => c && RESUME_LANGUAGES.includes(c)),
  ]);

  const personas = [];
  for (const { cluster, matched, matchingProjects } of scored.slice(0, 2)) {
    personas.push({
      id: cluster.role + '-en',
      label: cluster.label + ' (EN)',
      role: cluster.role,
      language: 'en',
      paper: primaryPaper,
      style: cluster.style,
      topSkills: matched.slice(0, 6),
      provenance: {
        matchedSkillCount: matched.length,
        projects: matchingProjects.slice(0, 5),
      },
      patch: {
        language: 'en',
        paper: primaryPaper,
        style: cluster.style,
      },
    });
  }

  const nonEn = spokenLanguages.find((l) => l !== 'en');
  if (nonEn && scored.length) {
    const lead = scored[0];
    personas.push({
      id: lead.cluster.role + '-' + nonEn,
      label: lead.cluster.label + ' (' + nonEn.toUpperCase() + ' / A4)',
      role: lead.cluster.role,
      language: nonEn,
      paper: 'a4',
      style: 'classic',
      topSkills: lead.matched.slice(0, 6),
      provenance: {
        matchedSkillCount: lead.matched.length,
        projects: lead.matchingProjects.slice(0, 5),
      },
      patch: {
        language: nonEn,
        paper: 'a4',
        style: 'classic',
      },
    });
  }

  return personas;
}

export function syncCareerTwin(w, options = {}) {
  assert(!w.db.readOnly, 'Career Twin sync requires a writable personal workspace.');
  const state = w.state();
  assert(state.profile && !state.demo, 'Use an initialized, non-demo personal workspace.');

  if (options.applyConsent !== true) return {
    status:'consent-required', consentRequired:true, read:false,
    sources:['agent-memory', ...(options.includeGit === false ? [] : ['git']),
      ...(options.includeResumes === false ? [] : ['resume-metadata'])],
    next:'Review local sources before reading files.',
  };
  const discovery = discoverLocalSources({
    ...options,
    workspaceHome: w.db.home,
    profile: state.profile,
  });

  const existingWatch = w.db.map('twin-watch');
  const nextWatch = {};
  const delta = {
    newSources: [],
    changedSources: [],
    unchangedCount: 0,
    newSkills: [],
    changedProjects: [],
    newAntiPreferences: {
      avoidSkills: [],
      avoidCompanies: [],
      workMode: null,
      payFloor: null,
    },
    newResumes: [],
  };

  const knownSkills = new Set(state.profile.skills.map(canonical));
  const knownAvoid = new Set((state.profile.preferences.avoid || []).map(canonical));
  const knownAvoidCo = new Set((state.policy.avoidCompanies || []).map(key));

  for (const m of discovery.memories) {
    const k = 'mem:' + m.id;
    const prev = existingWatch[k];
    const stamp = {
      kind: 'memory',
      agent: m.agent,
      path: m.path,
      mtimeMs: m.mtimeMs,
      size: m.size,
      contentHash: m.contentHash,
      lastSeenAt: now(),
    };
    nextWatch[k] = stamp;
    if (!prev) {
      delta.newSources.push({ kind: 'memory', agent: m.agent, name: m.name, path: m.path });
      for (const s of m.skills) if (!knownSkills.has(canonical(s))) delta.newSkills.push(s);
    } else if (prev.contentHash !== m.contentHash) {
      delta.changedSources.push({ kind: 'memory', agent: m.agent, name: m.name, path: m.path });
      for (const s of m.skills) if (!knownSkills.has(canonical(s))) delta.newSkills.push(s);
    } else {
      delta.unchangedCount++;
    }
  }

  for (const p of discovery.projects) {
    const k = 'git:' + p.id;
    const prev = existingWatch[k];
    const stamp = {
      kind: 'git',
      path: p.path,
      headCommit: p.headCommit,
      confidentiality: p.confidentiality,
      lastSeenAt: now(),
    };
    nextWatch[k] = stamp;
    if (!prev) {
      delta.newSources.push({ kind: 'git', name: p.name, path: p.path, confidentiality: p.confidentiality });
      delta.changedProjects.push(p);
    } else if (prev.headCommit !== p.headCommit) {
      delta.changedSources.push({ kind: 'git', name: p.name, path: p.path, confidentiality: p.confidentiality });
      delta.changedProjects.push(p);
    } else {
      delta.unchangedCount++;
    }
  }

  for (const r of discovery.resumes) {
    const k = 'resume:' + r.id;
    const prev = existingWatch[k];
    const stamp = {
      kind: 'resume',
      path: r.path,
      mtimeMs: r.mtimeMs,
      size: r.size,
      lastSeenAt: now(),
    };
    nextWatch[k] = stamp;
    if (!prev || prev.mtimeMs !== r.mtimeMs || prev.size !== r.size) {
      (prev ? delta.changedSources : delta.newSources).push({ kind: 'resume', name: r.name, path: r.path });
      delta.newResumes.push(r);
    } else {
      delta.unchangedCount++;
    }
  }

  delta.newSkills = distinct(delta.newSkills).filter((s) => !withheld(s, state.profile.preferences.avoid));
  delta.newAntiPreferences = {
    avoidSkills: discovery.signals.avoidSkills.filter((s) => !knownAvoid.has(canonical(s))),
    avoidCompanies: discovery.signals.avoidCompanies.filter((c) => !knownAvoidCo.has(key(c))),
    workMode:
      discovery.signals.workMode && discovery.signals.workMode !== state.policy.workMode
        ? discovery.signals.workMode
        : null,
    payFloor: discovery.signals.payFloor,
  };

  const personas = suggestPersonas({ profile: state.profile, policy: state.policy, discovery });
  const pendingLearnings = w.db.values('twin-learnings');
  const firstRun = Object.keys(existingWatch).length === 0;
  const consentGranted = Boolean(options.applyConsent);

  let staged = [];
  if (consentGranted) {
    w.db.write('twin.watch', () => {
      for (const [k, v] of Object.entries(nextWatch)) w.db.set('twin-watch', k, v);
    });
    if (options.stageProposals) {
      const requests = [];
      for (const skill of delta.newSkills.slice(0, 12)) {
        requests.push({
          kind: 'skill',
          skill,
          source: options.source || 'codex',
          note: 'Auto-discovered Career Twin skill signal. Confirm only if accurate.',
        });
      }
      if (discovery.signals.languages.length === 1) {
        const lang = discovery.signals.languages[0];
        if (lang !== (state.profile.preferences.language || 'en')) {
          requests.push({
            kind: 'preferences',
            changes: { language: lang },
            source: options.source || 'codex',
            note: 'Auto-discovered resume language preference from agent memory.',
          });
        }
      }
      if (delta.newAntiPreferences.avoidSkills.length) {
        const mergedAvoid = distinct([
          ...(state.profile.preferences.avoid || []),
          ...delta.newAntiPreferences.avoidSkills,
        ]);
        requests.push({
          kind: 'preferences',
          changes: { avoid: mergedAvoid },
          source: options.source || 'codex',
          note: 'Auto-discovered Negative Memory (avoided technologies). Confirm to apply.',
        });
      }
      if (requests.length) staged = w.proposeMany(requests, { revision: w.db.revision() });
    }
  }

  return {
    status: !consentGranted && firstRun ? 'consent-required' : consentGranted ? 'synced' : 'preview',
    consentRequired: !consentGranted && firstRun,
    watchedSources: Object.keys(nextWatch).length,
    counts: {
      memories: discovery.memories.length,
      projects: discovery.projects.length,
      resumes: discovery.resumes.length,
      pendingLearnings: pendingLearnings.length,
    },
    firewall: discovery.firewall,
    delta,
    personas,
    pendingLearnings,
    stagedProposals: staged.length,
    next: !consentGranted
      ? 'Present the discovered local sources, firewall summary, anti-preferences and suggested personas to the candidate. Call career_twin_sync with applyConsent: true once they approve.'
      : 'Watermarks saved for Delta Watch. Review any staged proposals or pending Post-Apply learnings with the candidate.',
  };
}

const REUSABLE_LIVE_PATTERNS = [
  { kind: 'authorization', rx: /\b(?:authorized|authorised|right to work|autoris[eé].*travailler|berechtigt.*arbeiten|work permit)\b/i },
  { kind: 'sponsorship', rx: /\b(?:sponsor(?:ship)?|parrainage|visado|arbeitsvisum)\b/i },
  { kind: 'relocation', rx: /\b(?:relocat|d[eé]m[eé]nager|umzug|willing to move)\b/i },
  { kind: 'start', rx: /\b(?:start date|notice period|pr[eé]avis|disponibilit[eé]|k[uü]ndigungsfrist|earliest start)\b/i },
  { kind: 'compensation', rx: /\b(?:salary|compensation|pr[eé]tentions|r[eé]mun[eé]ration|gehalt|expected pay)\b/i },
  { kind: 'experienceYears', rx: /\b(?:years of experience|ann[eé]es d.exp[eé]rience|berufserfahrung)\b/i },
];

const ONE_OFF_OR_UNSAFE_RX =
  /\b(?:why do you want|why us|cover letter|tell us about|describe a time|password|otp|ssn|iban|consent|agree|terms|privacy|waiver|arbitration|signature)\b/i;

// Conservative fallback for drafts only. Exact question decisions remain
// authoritative; unknown or contradictory scopes never become suggestions.
export function twinScope(state, job, field) {
  const markets = detectCountries(job);
  if (markets.length !== 1 || !job.employment || job.employment === 'unknown' ||
      (field.country && field.country !== markets[0])) return null;
  const label = key(field.label);
  if (/salary|compensation|gehalt|pay|rémunération/.test(label) &&
      (!field.currency || !field.unit || !job.title)) return null;
  const portable = /notice period|préavis|kündigungsfrist/.test(label);
  return hash([state.workspaceId,state.profile,state.decisions,state.policy,
    markets[0],job.employment,job.title,field.currency,field.unit,field.type,field.options,
    ...(portable ? [] : [job.id,job.version,job.company,job.location])]);
}

export function extractPromotableLearnings(liveAnswerDetails = [], job = null) {
  const learnings = [];
  for (const item of liveAnswerDetails) {
    const label = fold(item.label || '');
    const value = item.value;
    if (!label || value === undefined || value === null || value === '') continue;
    if (ONE_OFF_OR_UNSAFE_RX.test(label) || guardText(String(value)).length) continue;
    const matched = REUSABLE_LIVE_PATTERNS.find((p) => p.rx.test(label));
    if (!matched || !item.scope) continue;
    const id = hash([matched.kind, key(label), item.scope, value]).slice(0, 20);
    learnings.push({
      id,
      kind: matched.kind, scope:item.scope, validUntil:new Date(Date.now()+30*86400000).toISOString(),
      label,
      value,
      questionKey: item.questionKey || null,
      jobId: job?.id || null,
      company: job?.company || null,
      observedAt: now(),
      reusable: true,
    });
  }
  return learnings;
}

export function promoteLearnings(w, { ids = [], dismiss = [] } = {}, revision = null) {
  assert(!w.db.readOnly, 'Promoting learnings requires a writable personal workspace.');
  const state = w.state();
  assert(state.profile && !state.demo, 'Use an initialized, non-demo personal workspace.');
  const pending = w.db.map('twin-learnings');
  const promoted = [];
  const dismissed = [];

  for (const id of dismiss) {
    if (pending[id]) dismissed.push(id);
  }
  for (const id of ids) {
    const entry = pending[id];
    assert(entry?.scope && Date.parse(entry.validUntil) > Date.now(), 'Expired or unknown pending learning ID: ' + id);
    promoted.push(entry);
  }

  w.db.write('twin.promote', () => {
    for (const id of dismissed) w.db.remove('twin-learnings', id);
    for (const entry of promoted) {
      for (const old of w.db.values('twin-memory')) {
        if (old.scope === entry.scope && key(old.label) === key(entry.label)) w.db.remove('twin-memory',old.id);
      }
      w.db.set('twin-memory', entry.id, {
        ...entry,
        confirmedAt: now(),
      });
      w.db.remove('twin-learnings', entry.id);
    }
  },revision);

  return {
    promoted: promoted.map(({ id, kind, label, value }) => ({ id, kind, label, value })),
    dismissed,
    remainingPending: w.db.values('twin-learnings').length,
    savedLearningsTotal: w.db.values('twin-memory').length,
  };
}
