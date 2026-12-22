import { agentFamilies } from '../common/agents.mjs';
import { z } from 'zod';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { assert, guardText, parse, now, hash } from '../common/safety.mjs';

export const browser = z.enum(['chrome', 'edge', 'safari', 'firefox', 'brave', 'chromium', 'in-app', 'sandbox']);
const hostAgent = z.enum(['standalone', ...agentFamilies]);
const abilities = [
  'mail',
  'gmail',
  'outlook',
  'drive',
  'github',
  'linkedin',
  'simplify',
  'browser',
  'computer-use',
  'password-manager',
  'os-keychain',
  'local-files',
  'host-memory',
  'onepassword',
  'bitwarden',
  'chrome-passwords',
  'google-sso',
  'microsoft-sso',
];
const counts = z.strictObject({
  tools: z.number().int().nonnegative(),
  servers: z.number().int().nonnegative(),
  skills: z.number().int().nonnegative(),
  extensions: z.number().int().nonnegative(),
});
const portal = z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/);
const opaque = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{1,42}$/);
const account = z
  .object({
    browser,
    host: portal,
    tenant: opaque,
    identity: opaque,
    session: z.enum(['active', 'signed-out', 'unknown']),
    expires: z.string().datetime(),
    saved: z.boolean().default(false),
  })
  .strict();
export const surfacesSchema = z
  .object({
    agent: hostAgent.default('standalone'),
    reported: counts.optional(),
    browsers: z.array(browser).max(8).default([]),
    identity: opaque.default('applicant'),
    connectors: z.array(z.enum(abilities)).max(30).default([]),
    accounts: z.array(account).max(350).default([]),
  })
  .strict();
export function surfaces(input = {}) {
  const data = parse(surfacesSchema, input, 'capability manifest');
  assert(!guardText(JSON.stringify(data)).length, 'Never put credentials in capabilities.');
  if (data.connectors.some((c) => ['gmail', 'outlook'].includes(c))) data.connectors.push('mail');
  if (data.connectors.some((c) => ['onepassword', 'bitwarden', 'chrome-passwords'].includes(c)))
    data.connectors.push('password-manager');
  data.connectors = [...new Set(data.connectors)];
  return data;
}
const binNames = {
  chrome: {
    darwin: '/Applications/Google Chrome.app',
    linux: '/usr/bin/google-chrome',
    win32: 'Google/Chrome/Application/chrome.exe',
  },
  edge: {
    darwin: '/Applications/Microsoft Edge.app',
    linux: '/usr/bin/microsoft-edge',
    win32: 'Microsoft/Edge/Application/msedge.exe',
  },
  brave: {
    darwin: '/Applications/Brave Browser.app',
    linux: '/usr/bin/brave-browser',
    win32: 'BraveSoftware/Brave-Browser/Application/brave.exe',
  },
  chromium: {
    darwin: '/Applications/Chromium.app',
    linux: '/usr/bin/chromium',
    win32: 'Chromium/Application/chrome.exe',
  },
  safari: { darwin: '/Applications/Safari.app' },
  firefox: {
    darwin: '/Applications/Firefox.app',
    linux: '/usr/bin/firefox',
    win32: 'Mozilla Firefox/firefox.exe',
  },
};
// Deliberately fixed, system-wide locations only. Do not walk home directories,
// PATH, process lists, vaults or browser stores. Missing is not proof of absence.
const apps = {
  codex: { darwin: '/Applications/Codex.app' },
  claude: { darwin: '/Applications/Claude.app' },
  cursor: { darwin: '/Applications/Cursor.app', linux: '/usr/bin/cursor', win32: 'Cursor/Cursor.exe' },
  vscode: { darwin: '/Applications/Visual Studio Code.app', linux: '/usr/bin/code',
    win32: 'Microsoft VS Code/Code.exe' },
  outlook: { darwin: '/Applications/Microsoft Outlook.app' },
  onepassword: { darwin: '/Applications/1Password.app', linux: '/usr/bin/1password',
    win32: '1Password/1Password.exe' },
  bitwarden: { darwin: '/Applications/Bitwarden.app', linux: '/usr/bin/bitwarden',
    win32: 'Bitwarden/Bitwarden.exe' },
};

function detected(entries, probe, platform) {
  return Object.entries(entries)
    .filter(([, paths]) => {
      if (!paths[platform]) return false;
      return platform === 'win32'
        ? ['C:\\Program Files', 'C:\\Program Files (x86)'].some((base) =>
            probe(join(base, paths[platform]))
          )
        : probe(paths[platform]);
    })
    .map(([name]) => name);
}

export function environment(input = {}, probe = existsSync, platform = process.platform) {
  const caps = surfaces(input);
  const installed = detected(binNames, probe, platform);
  const observed = {
    scope: 'engine-machine',
    platform,
    nodeMajor: Number(process.versions.node.split('.')[0]),
    browsers: installed,
    applications: detected(apps, probe, platform),
    method: 'standard-locations-only',
    candidateDevice: 'unconfirmed',
  };
  const suggested = (priority, fallback) => priority.find((k) => caps.connectors.includes(k)) || fallback;
  const plan = {
    jobDiscovery: suggested(['simplify'], 'allowlisted public board or file'),
    workSamples: suggested(
      ['github', 'local-files', 'drive'],
      'provide an approved project or document export'
    ),
    careerHistory: suggested(['host-memory', 'linkedin', 'drive'], 'provide approved profile excerpts'),
    mailbox: suggested(['gmail', 'outlook', 'mail'], 'candidate handoff'),
    identity: suggested(
      ['onepassword', 'bitwarden', 'chrome-passwords', 'password-manager', 'os-keychain'],
      'candidate sign-in'
    ),
    browser:
      caps.connectors.includes('browser') && caps.browsers.length
        ? 'check exact employer session'
        : 'disconnected exercise only',
  };
  return {
    platform,
    installed,
    observed,
    declared: {
      browsers: caps.browsers,
      connectors: caps.connectors,
      sessions: caps.accounts.length,
      counts: caps.reported,
    },
    reported: caps.reported,
    plan,
    agent: caps.agent,
    providedBrowsers: caps.browsers,
    connectors: caps.connectors,
    sessionClaims: caps.accounts.length,
    privacy:
      'Installation is not authorization. No browser profile, cookies, credentials or messages were inspected.',
  };
}
export function realm(job) {
  // Account isolation includes the employer, not just a shared ATS hostname.
  return {
    host: new URL(job.url).hostname,
    tenant: 'employer-' + hash([job.company.toLowerCase(), job.tenant || null]).slice(0, 14),
  };
}
export function selectRoute(job, caps, { at = now(), unavailable = [] } = {}) {
  const { host, tenant } = realm(job);
  const available = caps.browsers.filter(
    (b) => !unavailable.includes(b) && (b === 'sandbox' || caps.connectors.includes('browser'))
  );
  const scoped = caps.accounts.filter(
    (a) =>
      a.identity === caps.identity &&
      a.host === host &&
      a.tenant === tenant &&
      available.includes(a.browser) &&
      Date.parse(a.expires) > Date.parse(at)
  );

  const active = scoped.filter((a) => a.session === 'active');
  const match = active[0] || scoped.find((a) => a.saved) || scoped[0];
  const browser = match?.browser || available[0] || 'sandbox';
  const vault =
    [
      'onepassword',
      'bitwarden',
      ...(browser === 'chrome' ? ['chrome-passwords'] : []),
      ...(!caps.connectors.includes('chrome-passwords') ? ['password-manager'] : []),
      'os-keychain',
    ].find((c) => caps.connectors.includes(c)) || null;
  const conflict = active.some((a) =>
    scoped.some((b) => b.browser === a.browser && b.session === 'signed-out')
  );
  const identityConflict = caps.accounts.some(
    (a) =>
      a.host === host &&
      a.tenant === tenant &&
      a.identity !== caps.identity &&
      available.includes(a.browser) &&
      a.session === 'active' &&
      Date.parse(a.expires) > Date.parse(at)
  );
  return {
    browser,
    alternatives: [...new Set(available.filter((b) => b !== browser))],
    session: match?.session || 'unknown',
    saved: !!match?.saved,
    vault,
    mail: caps.connectors.includes('mail'),
    mailProvider: ['gmail', 'outlook', 'mail'].find((c) => caps.connectors.includes(c)) || null,
    conflict: conflict || identityConflict,
    mode: 'simulation-only',
  };
}

// Tool names, not tool results. A host MAY supply this inventory if available;
// it neither grants scopes nor proves that the active account is the candidate.
const namesOnly = z
  .array(z.string().regex(/^[a-zA-Z0-9][\w.:-]{0,129}$/))
  .max(200)
  .default([]);
export const hostContext = z.strictObject({
  skills: namesOnly,
  servers: namesOnly,
  extensions: namesOnly,
  tools: z
    .array(z.string().regex(/^[a-zA-Z][\w.:-]{0,129}$/))
    .max(250)
    .default([]),
  browsers: z.array(browser).max(8).default([]),
  agent: hostAgent.default('other'),
  identity: opaque.default('applicant'),
  accounts: z.array(account).max(50).default([]),
});
const connectorRules = [
  ['gmail', /(?:^|_)gmail(?:_|$)/],
  ['outlook', /(?:^|_)outlook(?:_|$)/],
  ['drive', /(?:^|_)google_drive(?:_|$)/],
  ['simplify', /(?:^|_)simplify(?:jobs)?(?:_|$)/],
  ['computer-use', /(?:^|_)(?:cua_repl|computer_use)(?:_|$)/],
  ['onepassword', /(?:^|_)(?:onepassword|1password)(?:_|$)/],
  ['bitwarden', /(?:^|_)bitwarden(?:_|$)/],
  ['chrome-passwords', /(?:^|_)(?:chrome|google)_password_manager(?:_|$)/],
  ['google-sso', /(?:^|_)google_sso(?:_|$)/],
  ['microsoft-sso', /(?:^|_)microsoft_sso(?:_|$)/],
  ['mail', /(?:^|_)(?:gmail|email|outlook|mail|mailbox)(?:_|$)/],
  ['browser', /(?:^|_)(?:browser|chrome|playwright|edge|cua_repl|computer_use)(?:_|$)/],
  ['password-manager', /(?:^|_)(?:password_manager|onepassword|1password|bitwarden)(?:_|$)/],
  ['os-keychain', /(?:^|_)(?:keychain|credential_manager)(?:_|$)/],
  ['github', /(?:^|_)github(?:_|$)/],
  ['linkedin', /(?:^|_)linkedin(?:_|$)/],
  ['local-files', /(?:^|_)(?:filesystem|local_files|file_reader)(?:_|$)/],
  ['host-memory', /(?:^|_)(?:memory|host_memory|recall)(?:_|$)/],
];
export function hostInventory(input) {
  const { tools, skills, servers, extensions, ...rest } = parse(hostContext, input, 'host inventory');
  assert(
    !guardText(JSON.stringify([tools, skills, servers, extensions])).length,
    'Do not include secrets or tool output in the inventory.'
  );
  const names = [...tools, ...servers, ...extensions].map((t) => t.toLowerCase().replace(/[.:-]+/g, '_'));
  const connectors = connectorRules.filter(([, rx]) => names.some((n) => rx.test(n))).map(([name]) => name);
  return surfaces({
    ...rest,
    connectors,
    reported: {
      tools: tools.length,
      servers: servers.length,
      skills: skills.length,
      extensions: extensions.length,
    },
  });
}
