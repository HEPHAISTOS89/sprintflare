#!/usr/bin/env node
// Private, dependency-free npx bootstrap. The distribution is built by bundle.mjs.
// Never bind an MCP client to this process or to a disposable npm cache.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, basename, dirname, join, isAbsolute, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { registerPlugin, checkHost } from './register-plugin.mjs';
import { nativePlan } from './native-plugin.mjs';
import { projectPlan, selectClient } from './project-install.mjs';

const checksum = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function destinationFor(destination, resume = false) {
  assert(destination && isAbsolute(destination) && !/[\x00-\x1f\x7f]|\$\{|\{(?:env|file):/i.test(destination),
    'Choose an absolute new directory under a private, existing parent.');
  const path = resolve(destination);
  const parent = realpathSync(dirname(path));
  const target = join(parent, basename(path));
  for (let p = parent; ; p = dirname(p)) {
    assert(!existsSync(join(p, '.git')) && !/^(_npx|node_modules)$/i.test(basename(p)),
      'Keep your installation outside Git projects and transient package trees.');
    if (p === dirname(p)) break;
  }
  const existing = lstatSync(target, { throwIfNoEntry: false });
  assert(!existing || (resume && existing.isDirectory() && realpathSync(target) === target &&
    (process.platform === 'win32' || ((existing.mode & 0o077) === 0 && existing.uid === process.getuid()))),
    'Destination already exists. Do not overwrite a workspace.');
  return target;
}

// Apply the release guard before reading checkout files and again at unpack.
export function checkReleasePath(path) {
  assert(typeof path === 'string' && /^[a-zA-Z0-9._/-]+$/.test(path) &&
    path.split('/').every(part => part && !part.startsWith('.') &&
      !/^(?:node_modules|private|work|outputs)$/i.test(part)) &&
    !/\.(?:db|sqlite3?)(?:-(?:wal|shm|journal))?$|\.(?:pdf|docx?|xlsx?|csv|pem|key|p12|log)$/i.test(path),
    'Unexpected private, generated or unsafe release path. Use a clean source checkout.');
}

export function validatePayload(entries) {
  const names = new Set();
  for (const { path, digest, bytes } of entries) {
    checkReleasePath(path);
    assert(!names.has(path.toLowerCase()), 'Duplicate release path.');
    names.add(path.toLowerCase());
    assert(checksum(Buffer.from(bytes, 'base64')) === digest, 'Release file failed verification.');
  }
  for (const name of ['package.json','package-lock.json','bin/sprintflare.mjs','skills/sprintflare/skill.md'])
    assert(names.has(name), 'Incomplete release.');
}

// The agent can repeat start after a disconnect. No command, path or
// dependency is taken from an editable report or from the user's draft.
function privateFile(file) {
  const info = lstatSync(file);
  assert(info.isFile() && info.nlink === 1 && realpathSync(file) === file &&
    (process.platform === 'win32' || info.uid === process.getuid()),
    'Installation changed. Preserve the original and pause.');
  return readFileSync(file);
}

// Detect accidental changes to the installed runtime, including packages,
// before invoking it on resume. This local receipt is not a signature or
// protection against someone controlling the user's entire account.
function engineStamp(engine) {
  const rows = [];
  for (const entry of readdirSync(engine, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    const name = relative(engine, file);
    if (entry.isSymbolicLink()) {
      const target = relative(engine, realpathSync(file));
      assert(name.includes(sep + '.bin' + sep) && !isAbsolute(target) &&
        target.startsWith('node_modules' + sep), 'Unexpected link in the installed engine.');
      rows.push(JSON.stringify([name, 'link', target]));
    } else {
      assert(entry.isFile(), 'Unexpected file in the installed engine.');
      rows.push(JSON.stringify([name, checksum(privateFile(file))]));
    }
  }
  return checksum(rows.sort().join('\\n'));
}

function handoff(state, client) {
  const resume = state === 'awaiting-review';
  return {
    interface: 'current-agent', client, state,
    instruction: 'Stay in this agent. Check the actual Skill, career_capabilities, workspaceTag and career_environment. Do not send the person to a terminal or a separate window.',
    next: state === 'active' ? 'Read career_context and personalReview in career_capabilities. Request career_review only for decisions the person wants to review here. Never set up the same profile again.' :
      resume ? 'Offer career_review_setup for the existing draft. Do not request a second copy of the resume.' :
      'Use the attached material only if permitted. Ask once for missing essentials, checkOnly first, stage once and request personal review here.',
    exampleReply: state === 'active' ? 'Show me what is ready.' : resume ? 'Show me my saved draft here.' :
      'Use my attached resume. I am looking for entry-level marketing roles in London.',
    stop: 'The person controls trust and all native review choices. If unavailable, preserve the original workspace and pending draft. Never infer consent.',
  };
}

function archive() {
  return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'release.json'), 'utf8'));
}

export function install(argv, load = archive) {
  const [command, ...rest] = argv;
  const guided = command === 'start';
  const { positionals: params, values, tokens } = parseArgs({ args: rest, allowPositionals: true,
    options: { 'chrome-kit': { type: 'boolean' }, project: { type: 'string' }, plugin: { type: 'string' },
      'register-with': { type: 'string' }, confirm: { type: 'boolean' }, 'dry-run': { type: 'boolean' } }, tokens: true });
  const { project, plugin: native, confirm, 'chrome-kit': chrome, 'dry-run': dry } = values;
  assert(tokens.filter(t => t.kind === 'option' && ['project', 'plugin'].includes(t.name)).length <= 1,
    'Choose a single project folder. Nothing installed.');
  assert(project === undefined || (guided && project && (dry || confirm)),
    'Use start --project ABSOLUTE_FOLDER with --dry-run first or --confirm after permission.');
  assert(native === undefined || (guided && native && (dry || confirm)),
    'Use start --plugin ABSOLUTE_FOLDER with --dry-run first or --confirm after permission.');
  const host = values['register-with'];
  assert(host === undefined || (native && host && tokens.filter(t => t.name === 'register-with').length === 1),
    'Native registration requires --plugin and one trusted CLI path.');
  assert(!confirm || ((project || native) && !dry), 'Confirmation is only for attaching a project or preparing a plugin.');
  assert(!dry || guided, 'Use plan for a non-guided install.');
  const [client, destination, ...extra] = guided
    ? [selectClient(params[0]), params[1] ?? join(homedir(), '.sprintflare-private'), ...params.slice(2)]
    : params.length === 1 ? ['all', params[0]] : params;
  const flags = guided ? ['--in-chat'] : [];
  assert(!guided || (client !== 'all' && !chrome), 'Choose one trusted client. Browser access is separate.');
  const supported = ['darwin', 'linux'].includes(process.platform);
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert(major > 24 || (major === 24 && minor >= 14), 'Use Node 24.14 or newer.');
  assert(['install','plan','start'].includes(command) && !extra.length && destination,
    'Use sprintflare start [CLIENT] [PRIVATE_DIRECTORY] [(--project|--plugin) FOLDER (--dry-run|--confirm)] [--register-with ABSOLUTE_CLI] or plan|install [CLIENT|all] PRIVATE_DIRECTORY [--chrome-kit].');
  assert(!chrome || supported, 'Chrome staging requires macOS or Linux. Omit --chrome-kit for the local engine.');
  const bundle = load();
  assert(client === 'all' || bundle.clients.includes(client), 'Unknown client. Choose ' + bundle.clients.join(', ') + ' or all.');
  validatePayload(bundle.files);
  const out = destinationFor(destination, guided);
  const engine = join(out, 'engine');
  const workspace = join(out, 'workspace');
  const kits = join(out, 'clients');
  if (guided && process.env.SPRINTFLARE_HOME) {
    assert(resolve(process.env.SPRINTFLARE_HOME) === workspace && existsSync(join(out, '.workspace-started')),
      'SPRINTFLARE_HOME already selects a workspace. Check that connection. Do not create a replacement.');
  }
  const npm = process.env.npm_execpath;
  assert(npm && isAbsolute(npm) && basename(npm) === 'npm-cli.js', 'Run via npm start, npm exec or npx.');
  const targets = client === 'all' ? bundle.clients : [client];
  const prompts = {
    install: ['Private destination', 'Host choice (defaults to all kits)', 'Optional Chrome staging (off by default)'],
    firstUse: ['Approved resume or facts', 'Application email', 'Target roles and constraints', 'Personal profile review'],
    later: ['Approved public sources and limits', 'Only unresolved answers and requested access'],
    never: ['Passwords', 'Session cookies', 'Mailbox codes', 'Secret API keys'],
  };
  if (command === 'plan') {
    console.log(JSON.stringify({ version: bundle.version, action: 'plan', platform: process.platform, node: process.versions.node,
      targets, out, filesVerified: bundle.files.length, prompts, chromeSupported: supported, stageChrome: chrome,
      hostSettingsChanged: false, hostRuntimeVerified: false, installationCreated: false }, null, 2));
    return;
  }
  const marker = join(out, '.sprintflare-start.json');
  const enrolled = join(out, '.workspace-started');
  const receipt = join(out, 'installation.json');
  const release = checksum(JSON.stringify(bundle.files.map(f => [f.path, f.digest])));
  const signature = name => JSON.stringify({ client: name, out, version: bundle.version, node: process.execPath, release });
  let kitClient = client;
  const returning = guided && existsSync(out);
  const write = (file, contents) => writeFileSync(file, contents, { flag: 'wx', mode: 0o600 });
  if (returning) {
    const current = existsSync(marker) && privateFile(marker).toString();
    // A second native client is a separate, explicit opt-in. Only share an
    // already enrolled, verified installation; never rewrite the first kit.
    if (native && existsSync(receipt) && existsSync(enrolled))
      kitClient = ['claude', 'codex'].find(name => current === signature(name));
    if (native && kitClient === client && existsSync(receipt)) {
      assert(!JSON.parse(privateFile(receipt)).project,
        'A project connection already exists for this client. Resume it; do not add a competing plugin.');
    }
    assert(kitClient && current === signature(kitClient),
      'Another installation or version is present. Preserve it. Do not create a second workspace.');
  }
  if (project) assert(!existsSync(join(out, 'native-' + client)),
    'A native plugin kit already exists. Do not add a second project connection.');
  const attach = project && projectPlan(client, project, out, bundle.files);
  const plugin = native && nativePlan(client, native, out, bundle, kitClient);
  if (host) checkHost(client, host);
  if (dry) {
    console.log(JSON.stringify({ action: 'preflight', client, platform: process.platform,
      node: process.versions.node, version: bundle.version, out, existing: returning,
      ...(plugin && { plugin: { folder: plugin.folder, catalog: plugin.catalog, scope: plugin.scope,
        existingCatalog: plugin.reuse, sharedInstallation: kitClient !== client,
        registrationRequested: Boolean(host), registrationPerformed: false } }),
      ...(attach && { project: attach.folder, config: attach.config, skills: attach.skills, existingProject: attach.reuse }),
      installationCreated: false, hostSettingsChanged: false, hostRuntimeVerified: false,
      next: 'Preflight only. Verify the full installation and the connection in this client before using a profile.' }, null, 2));
    return;
  }
  if (!returning) {
    mkdirSync(out, { mode: 0o700 });
    write(join(out, '.gitignore'), '*\n');
    if (guided) write(marker, signature(client));
  }
  const completed = returning && existsSync(receipt);
  const started = returning && existsSync(enrolled);
  assert(!returning || !existsSync(engine) || started,
    'Installation stopped before runtime verification. Preserve this folder for inspection.');
  const run = (cwd, args) => execFileSync(process.execPath, args,
    { cwd, timeout: 240_000, encoding: 'utf8', stdio: ['ignore','pipe','pipe'], windowsHide: true });
  if (returning && existsSync(engine)) {
    for (const f of bundle.files) assert(checksum(privateFile(join(engine, f.path))) === f.digest,
      'Installed program changed. Keep the original data and pause.');
    assert(realpathSync(join(engine, 'node_modules')) === join(engine, 'node_modules'),
      'Missing or linked dependency directory.');
  } else {
    assert(!completed && !started && !existsSync(workspace) && !existsSync(kits), 'Missing engine. Preserve all existing data.');
    // Only install dependencies in a new, product-owned tree. An interrupted
    // install never runs npm ci against an existing user's dependency tree.
    const build = mkdtempSync(join(out, '.install-'));
    for (const { path, bytes } of bundle.files) {
      const file = join(build, path);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, Buffer.from(bytes, 'base64'),
        { flag: 'wx', mode: path.startsWith('bin/') ? 0o700 : 0o600 });
    }
    try {
      run(build, [npm, 'ci', '--ignore-scripts', '--omit=dev', '--no-fund',
        '--no-audit', '--include=optional', '--workspaces=false']);
    } catch {
      throw Error('Dependencies unavailable. No workspace was created. Check package access before resuming.');
    }
    assert(!lstatSync(engine, { throwIfNoEntry: false }), 'Conflicting engine. Do not overwrite it.');
    renameSync(build, engine);
  }
  const cli = join(engine, 'bin', 'sprintflare.mjs');
  if (completed || started) {
    assert(started && privateFile(enrolled).toString() === engineStamp(engine),
      'Runtime files changed. Do not run the altered installation or replace its workspace.');
    assert(
      existsSync(workspace) && realpathSync(workspace) === workspace && existsSync(join(workspace, 'campaign.sqlite')),
      'The original workspace is unavailable. Do not recreate or replace it.');
  } else {
    assert(!existsSync(workspace) && !existsSync(kits), 'Existing workspace. Do not merge or replace it.');
    if (guided) write(enrolled, engineStamp(engine));
  }
  if (!completed && !existsSync(kits)) {
    try {
      const result = JSON.parse(run(engine, [cli, 'setup', client, kits, '--onboard', '--home', workspace, ...flags]));
      assert(result.folder === kits && !result.hostSettingsChanged && !result.hostRuntimeVerified);
      assert(client === 'all' ? result.protocolChecked === bundle.clients.length && result.onboarding :
        result.client === client && result.checked.onboarding && result.checked.mode === 'simulation-only');
    } catch {
      throw Error('Connection check interrupted. Preserve the installation and check the original workspace.');
    }
  }
  const checkCommand = [process.execPath, cli, 'check-install', kitClient, kits, '--home', workspace,
    ...flags, ...(plugin ? ['--plugin-folder', plugin.folder] : [])];
  let verification;
  try {
    verification = JSON.parse(run(engine, checkCommand.slice(1)));
    assert(verification.verifiedConnections === targets.length && verification.inChat === guided &&
      (returning || verification.state === 'needs-profile'));
    if (completed) assert(JSON.parse(privateFile(receipt)).verification.workspaceTag === verification.workspaceTag);
  } catch {
    throw Error('Installed files or connection changed. Leave the original profile and settings untouched.');
  }
  const opts = { cwd: engine, timeout: 240_000, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] };
  const chromeCommand = [process.execPath, cli, 'chrome-kit', join(out, 'Chrome'), '--home', workspace];
  let staged;
  if (chrome) {
    try {
      staged = JSON.parse(execFileSync(process.execPath, chromeCommand.slice(1), opts));
      assert(staged.registered === false && !staged.hostRuntimeVerified);
    } catch {
      throw Error('Chrome kit staging failed. Inspect this new folder. Nothing was registered.');
    }
  }
  const connection = attach?.connect(kits);
  const nativeKit = plugin?.stage(verification.workspaceTag, verification.clients[0].nativeDigest);
  if (host) Object.assign(nativeKit, registerPlugin(nativeKit, plugin, bundle.version, host));
  const report = { version: bundle.version, engine: cli, workspace, open: nativeKit?.folder ?? connection?.folder ?? kits, kit: kits,
    prompts, checkCommand, verification,
    ...(guided && { resumed: returning, agent: handoff(verification.state, client) }),
    ...(nativeKit && { plugin: nativeKit, kitClient }),
    ...(!nativeKit && targets.includes('codex') && { optionalCodexRegistration: {
      requiresSeparateApproval: true, registered: false,
      argumentsBeforeHost: [process.execPath, cli, 'connect-codex', client === 'all' ? join(kits, 'codex') : kits,
        '--home', workspace, ...flags, '--host'],
      next: 'Only with personal registration approval, append the trusted absolute Codex CLI path and --confirm. Never approve trust automatically.',
    } }),
    ...(supported ? {
      optionalChromeKit: staged ? { staged: true, folder: staged.folder, registered: false } :
        { staged: false, registered: false, command: chromeCommand },
    } : {}),
    instructions: join(kits, 'CONNECT.md'), client, verifiedConnections: verification.verifiedConnections,
    ...(connection && { project: connection }),
    hostSettingsChanged: Boolean(nativeKit?.registrationPerformed || (connection && !connection.reused)),
    hostRuntimeVerified: false, mode: 'simulation-only',
    next: nativeKit?.registrationVerified ? 'Plugin installed. Stay in plugin.folder. Leave trust to the person. Refresh the client if needed; check the Skill and compare career_capabilities.workspaceTag before onboarding.' :
      nativeKit ? 'Catalog ready, not proof of registration. In plugin.folder, check for conflicting connections. Only with permission use the native host manager, not the project or global MCP installer. Verify the namespaced Skill and matching career_capabilities.workspaceTag in this host.' :
      connection ? 'Stay in project.folder. Let the person decide trust. Refresh the host if needed, compare career_capabilities.workspaceTag with verification.workspaceTag and follow agent.instruction.' : guided ? 'Follow agent.instruction in this client, then agent.next.' : 'Follow the selected private client guide. Keep setup in the agent.' };
  if (!completed) write(receipt, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
export function installationError(e) {
  const hints = {
    EEXIST: 'An installation or setting already exists. Do not overwrite it.',
    EACCES: 'The chosen location is not accessible. Check access without replacing the workspace.',
    ENOENT: 'An expected path is missing. Check the original folder and drive before retrying.',
    ENOSPC: 'Not enough local storage. Preserve the installation and free space before retrying.',
    EROFS: 'The selected storage is read-only. Check the original location before retrying.',
  };
  console.error(e.code && e.code !== 'ERR_ASSERTION'
    ? (hints[e.code] || 'Check the private folder, installer source and options.') : e.message);
  process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { install(process.argv.slice(2)); }
  catch (e) { installationError(e); }
}
