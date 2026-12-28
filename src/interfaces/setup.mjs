import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { assert, root, within, privateDir, readSmall, atomicSave, hash } from '../common/safety.mjs';
import { Workspace } from '../campaign/workspace.mjs';
import { beginOnboarding } from '../profile/onboarding.mjs';
import { schemaNames } from './schemas.mjs';
import { skillFiles } from './targets.mjs';
import { launchConfig, clientConfig, clientTargets, targetFor, bindWorkspace, validateFlags } from './config.mjs';

export { skillFiles };

// Parse only the value just generated in this process. Never take an
// arbitrary executable, snippet, environment or user-supplied config file.
function generatedProcess(client, source) {
  if (client === 'codex') {
    const lines = source.split('\n');
    assert(
      lines.length === 3 &&
        lines[0] === '[mcp_servers.sprintflare]' &&
        lines[1].startsWith('command = ') &&
        lines[2].startsWith('args = '),
      'Invalid Codex snippet.'
    );
    return { command: JSON.parse(lines[1].slice(10)), args: JSON.parse(lines[2].slice(7)) };
  }
  const parsed = JSON.parse(source);
  if (client === 'opencode') {
    const [command, ...args] = parsed.mcp.servers.sprintflare.command;
    return { command, args };
  }
  const { command, args } = (client === 'vscode' ? parsed.servers : parsed.mcpServers).sprintflare;
  return { command, args };
}
async function probe(client, source, workspace, readOnly, cwd) {
  const { command, args } = generatedProcess(client, source);
  assert(
    command === process.execPath &&
      args[0] === join(root, 'bin', 'sprintflare.mjs') &&
      args[1] === 'mcp' &&
      args[4] === '--workspace-id' &&
      args[5] === workspace.id,
    'Bad generated server binding.'
  );
  const connection = new Client({ name: 'sprintflare-installer', version: '0.1.0' });
  const transport = new StdioClientTransport({
    cwd,
    command,
    args,
    stderr: 'pipe',
    env: { NODE_NO_WARNINGS: '1' },
  });
  transport.stderr?.resume();
  try {
    await connection.connect(transport);
    const { tools } = await connection.listTools();
    const { resources } = await connection.listResources();
    const { prompts } = await connection.listPrompts();
    const inChat = args.includes('--in-chat');
    const browser = args.includes('--host-browser') || !!(inChat && workspace.initialized && workspace.intent);

    assert(prompts.some(p => p.name === 'sprintflare_setup') === args.includes('--onboard'),
      'Wrong first-use prompt.');
    if (args.includes('--onboard')) {
      const setup = await connection.getPrompt({ name: 'sprintflare_setup', arguments: {} });
      assert(setup.messages[0].content.text.includes('career_capabilities'), 'Bad setup prompt.');
    }
    const [start, review] = await Promise.all([
      connection.getPrompt({ name: 'sprintflare_start', arguments: {} }),
      connection.getPrompt({ name: 'sprintflare_review', arguments: {id:'0'.repeat(24)} }),
    ]);
    assert(
      start.messages[0].content.text.includes('career_capabilities') &&
        review.messages[0].content.text.includes('career_inspect'),
      'Bad connection prompt.'
    );
    // Read the schemas from this exact launched process. A populated list
    // alone would miss a malformed or missing resource in a packaged build.
    assert(resources.length === schemaNames.length, 'Wrong number of schemas.');
    for (const kind of schemaNames) {
      const uri = 'sprintflare://schema/' + kind;
      assert(
        resources.some((r) => r.uri === uri),
        'Missing input schema.'
      );
      const { contents } = await connection.readResource({ uri });
      const schema = JSON.parse(contents[0].text);
      assert(
        contents.length === 1 &&
          contents[0].uri === uri &&
          schema.$schema?.includes('2020-12') &&
          (schema.type || schema.anyOf),
        'Invalid input schema.'
      );
    }
    const first = await connection.callTool({ name: 'career_capabilities', arguments: {} });
    assert(!first.isError, 'Could not inspect local server.');
    const caps = JSON.parse(first.content[0].text);
    const names = tools.map((t) => t.name);
    assert(
      connection.getServerVersion().name === 'sprintflare' &&
        caps.bound &&
        caps.initialized === workspace.initialized &&
        caps.onboarding.enabled === !workspace.initialized &&
        caps.workspaceTag === workspace.id.slice(0, 12) &&
        caps.example === workspace.example &&
        caps.mode === (browser ? 'host-mediated' : 'simulation-only') &&
        caps.readOnly === readOnly,
      'Wrong connection context.'
    );
    assert(
      ['sprintflare_start', 'sprintflare_review'].every((name) => prompts.some((p) => p.name === name)) &&
        names.length === new Set(names).size &&
        tools.every(
          (t) => t.inputSchema?.type === 'object' && t.inputSchema.additionalProperties === false
        ) &&
        [
          'environment',
          'context',
          'queue',
          'memory',
          'project',
          'inspect',
          'pending',
          'resume_campaign',
        ].every((key) => names.includes('career_' + key)) &&
        names.includes('career_onboard') === !workspace.initialized,
      'Incomplete protocol discovery.'
    );
    assert(names.includes('career_review') === (inChat || args.includes('--personal-review')),
      'Unexpected personal review permission.');
    assert(names.includes('career_review_setup') === (inChat && !workspace.initialized),
      'Unexpected in-chat review permission.');
    if (args.includes('--onboard')) {
      // This probe has no user interface. Even on a trusted kit it must
      // never elicit a decision or infer consent from a protocol handshake.
      assert(caps.setup?.interface === 'current-agent' &&
        caps.setup.review === (workspace.initialized ? 'closed' : inChat ? 'unsupported' : 'not-enabled'), 'Incorrect review boundary.');
    }
    assert(names.includes('career_review_history') === args.includes('--handoff'), 'Unexpected history review permission.');
    const optional = {
      '--github': 'github',
      '--host-memory': 'host_memory',
      '--boards': 'discover',
      '--lead-list': 'leads',
      '--map-plan': 'map',
      '--allow-import': 'import',
      '--inline-review': 'ask',
      '--share-evidence': 'writing_brief',
      '--share-postings': 'posting',
      '--allow-refresh': 'refresh_projects',

      '--career-twin': 'twin_sync',
    };
    assert(['browser_prepare','browser_plan','browser_verify','browser_commit','mandate']
      .every(name=>names.includes('career_'+name) === browser), 'Browser contract differs from the bound workspace.');
    assert(names.includes('career_session') === (inChat && workspace.initialized), 'Unexpected session permission.');
    for (const [flag, tool] of Object.entries(optional))
      assert(args.includes(flag) === names.includes('career_' + tool), 'Startup and tools disagree.');
    assert(
      readOnly
        ? tools.every((t) => t.annotations?.readOnlyHint === true)
        : names.includes('career_prepare'),
      'Unexpected bridge permissions.'
    );
    return {
      protocol: 'stdio',
      sampleRead: true,
      onboarding: caps.onboarding.enabled,
      inChat,
      historyReview: args.includes('--handoff'),
      tools: tools.length,
      resources: resources.length,
      prompts: prompts.length,
      localWrites: tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name),
      publicReaders: tools
        .filter((t) => t.annotations.openWorldHint && t.name !== 'career_github')
        .map((t) => t.name),
      ...(caps.github && { githubProjects: caps.github.projects.length }),
      ...(caps.hostMemory && { memorySources: caps.hostMemory.sources.length }),
      shareEvidence: caps.shareEvidence,
      sharePostings: caps.sharePostings,
      mode: caps.mode,
      readOnly,
      example: workspace.example,
      workspaceTag: caps.workspaceTag,
    };
  } catch {
    throw new Error(
      'Connection check failed. Verify Node, the workspace binding, dependencies and any approved board settings.'
    );
  } finally {
    await connection.close();
  }
}

function guide(target, check) {
  const skill = target.skill + '/sprintflare';
  if (check.onboarding) return [
    '# Set up Sprintflare in ' + target.name,
    '',
    '> Set up my profile here. Use only the material I choose, tell me what to share, and ask only for missing facts. Show me the draft before using it. Do not send applications.',
    '',
    '## Instructions for the agent',
    '',
    'Handle setup in this conversation. Never ask the person to open a separate app or run a command. Give one concrete example of a natural reply in their language.',
    'Use ' + target.config + ' and ' + skill + '/SKILL.md for this specific client. Before adding any setting, explain it, get permission and preserve existing settings. Never approve a trust prompt. Keep this folder private.',
    'Check career_capabilities and career_environment in the actual client. Expect workspace tag ' + check.workspaceTag + '. A probe alone does not mean the host is connected.',
    'Follow setup.next. Use career_onboard with checkOnly to find missing details before staging. Never replace a pending profile.',
    check.inChat
      ? 'Use career_review_setup for a requested review in a trusted client with native forms. The client sees the draft only after a separate personal choice. The agent cannot supply that choice. If the form is unavailable or cancelled, preserve the draft.'
      : 'This connection is draft-only. If the person wants to review in chat, offer to configure an in-chat kit for one trusted client with the same workspace. Do not upgrade access silently.',
    ...(check.historyReview ? ['A separate history review is available after activation. Import only on personal request and direct review.'] : []),
    ...(check.inChat ? ['After activation check personalReview. On request, use career_review for grouped answers, suggestions, postings, links and campaign decisions. Only the person can approve in the client. Leave unsupported or cancelled decisions pending.'] : []),
    'Check initialization on this same workspace before continuing. If storage becomes unavailable, recheck the original connection when it returns. Never recreate or replace it.',
    '',
    '## Connection check',
    '',
    'A local protocol client checked ' + check.tools + ' tools, ' + check.resources + ' schemas and ' + check.prompts + ' prompts. No host settings, accounts, employer forms or application permissions were changed.',
    '',
  ].join('\n');
  return [
    '# Sprintflare for ' + target.name,
    '',
    'This private folder contains a launch configuration and operating instructions, not a copy of the candidate database. Keep it off Git, shared storage and unapproved remote hosts.',
    '',
    '## Connect',
    '',
    '1. Inspect ' +
      target.config +
      ' and ' +
      skill +
      '/SKILL.md. The absolute paths point at the checked Node installation, program and workspace. Regenerate the kit if you move them.',
    target.manual
      ? '2. Merge the sprintflare server entry into your local client configuration. Preserve all other settings. Restart the client. The skill is a reference unless this client has a compatible skill loader.'
      : '2. Open this folder as a dedicated local project. Review its configuration and approve the server only if you recognize it. If the host does not read project settings, merge only the sprintflare entry in its private settings. Do not replace your settings file.',
    '3. Check for career_capabilities and career_queue. Ask which workspace is connected. Expect ' +
      (check.example ? 'fictional data' : 'a personal workspace') +
      ', tag ' +
      check.workspaceTag +
      ' and ' +
      (check.readOnly ? 'read-only access.' : 'local preparation access.'),
    '4. Try: “Use Sprintflare to compare two suitable roles, explain unresolved requirements and group questions. Do not send anything.”',
    '',
    '## Review in the current agent',
    '',
    'Check career_capabilities, career_pending and career_memory. Only request a personal decision when authorized and available. Do not open a separate window, issue commands to the candidate or supply any approval. Leave unavailable reviews pending.',
    '',
    '## What was checked',
    '',
    'The supplied command started a local MCP server. A protocol client saw ' +
      check.tools +
      ' tools, ' +
      check.resources +
      ' schemas and ' +
      check.prompts +
      ' prompts. It validated the advertised tool inputs and startup options, read every schema and rendered both prompts. No model turn, employer request, user permission or client install was performed by this check.',
    ...(check.githubProjects
      ? [
          'GitHub: ' +
            check.githubProjects +
            ' selected project(s). An explicit career_github call reads the approved scope. No checkout or automatic disclosure.',
        ]
      : []),
    ...(check.memorySources
      ? [
          'Host memory: ' +
            check.memorySources +
            ' selected source(s). Use career_host_memory by alias. Review any skill or preference personally.',
        ]
      : []),
    'The server cannot submit applications. Neither this kit nor a read-only MCP grant limits a host’s independent terminal, browser or file permissions.',
    'No automatic approval. Do not grant a model direct access to private data folders, authentication or confirmation commands.',
    '',
    'To disconnect, close the client and remove just this server and skill from any settings you merged. Removing this kit does not delete the underlying workspace. Never disclose personal information to a new host without permission.',
    '',
  ].join('\n');
}
export async function setupClient(client = 'all', destination, home, options = {}) {
  if (client !== 'all') targetFor(client);
  validateFlags(options);
  assert(!(options['in-chat'] || options['personal-review']) || client !== 'all', 'Choose one trusted client for personal review.');
  if (options['personal-review']) assert(home, 'Choose a personal workspace.');
  if (options.onboard) beginOnboarding(home);
  const path = resolve(home || '.sprintflare/example');
  if (!home) {
    assert(
      !options.github && !options['host-memory'] && !options['allow-public'] && !options['allow-import'],
      'Use an initialized private workspace for discovery.'
    );
    const demo = new Workspace(path);
    try {
      demo.demo();
    } finally {
      demo.close();
    }
  }
  const workspace = bindWorkspace(path, !!options.onboard);
  assert(
    !workspace.example || (!options['personal-review'] && !options['host-browser'] && !options['career-twin'] && !options.github && !options['host-memory'] && !options['allow-public'] && !options['allow-import']),
    'Use a private workspace for discovery.'
  );
  const targets = client === 'all' ? Object.keys(clientTargets) : [client];
  const verified = [];
  for (const name of targets) {
    // macOS temporary folders can be reached as both /var and /private/var.
    // Bind exactly the path used for subsequent trusted rechecks.
    const source = clientConfig(name, realpathSync(path), { ...options, bind: true });
    verified.push({ name, source, check: await probe(name, source, workspace, !!options['read-only']) });
  }
  // Only create a new directory. A pre-existing folder, config or symlink
  // is never merged, cleaned up or replaced on the caller's behalf.
  const data = realpathSync(path);
  if (!destination)
    assert(!within(data, realpathSync('.')), 'Choose a destination outside the private workspace.');
  const parent = destination
    ? realpathSync(dirname(resolve(destination)))
    : privateDir(resolve('.sprintflare-kits'));
  assert(!within(data, parent), 'Keep connection files outside the private data directory.');
  let folder;
  if (destination) {
    folder = resolve(destination);
    mkdirSync(folder, { mode: 0o700 });
  } else folder = mkdtempSync(join(parent, client + '-'));
  try {
    if (client !== 'all') return writeKit(folder, verified[0]);
    atomicSave(join(folder, '.gitignore'), '*\n');
    const kits = verified.map((entry) => {
      const sub = join(folder, entry.name);
      mkdirSync(sub, { mode: 0o700 });
      return writeKit(sub, entry);
    });
    atomicSave(
      join(folder, 'CONNECT.md'),
      [
        '# Choose one host',
        '',
        workspace.initialized
          ? 'Start with the chosen private host kit. Never publish machine-specific files.'
          : 'Ask your agent: “Set up Sprintflare here. Tell me what you need and guide my review in this conversation.” These base kits are draft-only. The agent should prepare personal review for one trusted client if requested.',
        '',
        ...kits.map((k) => '- [' + targetFor(k.client).name + '](' + k.client + '/CONNECT.md)'),
        '',
      ].join('\n')
    );
    return {
      folder,
      kits: kits.map((k) => ({ client: k.client, configuration: k.configuration, tools: k.checked.tools })),
      instructions: 'CONNECT.md',
      example: workspace.example,
      readOnly: !!options['read-only'],
      protocolChecked: kits.length,
      onboarding: !workspace.initialized,
      hostSettingsChanged: false,
      hostRuntimeVerified: false,
    };
  } catch (e) {
    rmSync(folder, { recursive: true, force: true });
    throw e;
  }
}
function writeKit(folder, { name: client, source, check }) {
  const target = targetFor(client);
  const manifest = {};
  const put = (relative, bytes) => {
    const file = join(folder, relative);
    atomicSave(file, bytes);
    manifest[relative] = hash(bytes);
    assert(hash(readSmall(file)) === manifest[relative], 'Connection kit read-back failed.');
  };
  put('.gitignore', '*\n');
  put(target.config, source + '\n');
  for (const relative of skillFiles) {
    put(
      target.skill + '/sprintflare/' + relative,
      readSmall(join(root, 'skills', 'sprintflare', relative))
    );
  }
  put('CONNECT.md', guide(target, check));
  atomicSave(join(folder, 'check.json'), JSON.stringify({ client, check, manifest }, null, 2) + '\n');
  return {
    client,
    folder,
    configuration: target.config,
    skill: target.skill + '/sprintflare/SKILL.md',
    instructions: 'CONNECT.md',
    action: check.onboarding
      ? 'Stay in the current agent. Follow the setup guide and verify the live workspace tag before collecting details.'
      : target.manual
      ? 'Merge just the server entry after review.'
      : 'Open the new folder as a local project and review the trust prompt.',
    checked: check,
    hostSettingsChanged: false,
    hostRuntimeVerified: false,
  };
}

// A recheck must never execute a command, read an arbitrary path or enable
// discovery from an editable kit. Regenerate each expected first-use entry
// from this trusted runtime and the selected local workspace instead.
export async function checkInstall(client, folder, home, inChat = false, handoff, pluginFolder) {
  validateFlags({ onboard: true, 'in-chat': inChat, handoff });
  assert(!inChat || client !== 'all', 'Choose one trusted client for personal review.');
  const targets = client === 'all' ? Object.keys(clientTargets) : [client];
  const kits = realpathSync(folder), data = realpathSync(home);
  const { openStore } = await import('../common/store.mjs');
  const db = openStore(data, { readOnly: true });
  let workspace, pending;
  try {
    workspace = bindWorkspace(data, !db.get('profile'));
    workspace.intent = !!(db.get('intent') || db.get('dispatch'));
    pending = !!db.get('intake');
    assert(!workspace.example, 'Do not use an example for a private installation check.');
  } finally { db.close(); }
  const results = [];
  for (const name of targets) {
    const target = targetFor(name);
    const dir = client === 'all' ? join(kits, name) : kits;
    const bytes = relative => {
      const path = join(dir, relative);
      assert(realpathSync(path) === path, 'Unexpected linked kit component.');
      return readSmall(path);
    };
    const expected = launchConfig(name, process.execPath, [
      join(root, 'bin', 'sprintflare.mjs'), 'mcp', '--home', data, '--workspace-id', workspace.id,
    ], { bind: true, onboard: true, 'in-chat': inChat, handoff });
    assert(bytes(target.config).toString() === expected + '\n',
      name + ': configuration changed. Check runtime, path, permissions and workspace. No command from the file was run.');
    const checked = JSON.parse(bytes('check.json'));
    assert(checked.client === name && checked.check.workspaceTag === workspace.id.slice(0, 12),
      name + ': wrong workspace or kit.');
    const verify = relative => assert(hash(bytes(relative)) === checked.manifest[relative],
      name + ': kit component changed. Rebuild in a new folder.');
    for (const file of ['CONNECT.md', '.gitignore', target.config]) verify(file);
    // The manifest and guide may both have been changed. Reconstruct every
    // instruction from this engine. Only the original numeric counts can
    // differ after the profile is activated and the inbox closes.
    const { tools, resources, prompts } = checked.check;
    assert([tools, resources, prompts].every(n => Number.isSafeInteger(n) && n > 0 && n < 1000),
      'Invalid connection probe counts.');
    const trusted = guide(target, {
      onboarding: true, workspaceTag: workspace.id.slice(0, 12), inChat, historyReview: !!handoff,
      tools, resources, prompts,
    });
    assert(bytes('CONNECT.md').toString() === trusted && bytes('.gitignore').toString() === '*\n',
      'The first-use guide differs from the trusted engine. Do not follow it.');
    for (const relative of skillFiles) {
      const file = target.skill + '/sprintflare/' + relative;
      verify(file);
      assert(hash(bytes(file)) === hash(readSmall(join(root, 'skills', 'sprintflare', relative))),
        name + ': installed Skill does not match the engine.');
    }
    // Probe the exact stdio command that the native package will carry.
    // Reconstruct it from the verified binding, never from marketplace files.
    let check, nativeDigest;
    if (pluginFolder) {
      assert(inChat && !handoff && ['codex', 'claude'].includes(client), 'Invalid plugin check.');
      const { pluginScope } = await import('./plugin-scope.mjs');
      const { command, args } = generatedProcess(name, expected);
      args.push('--plugin-scope', pluginScope(pluginFolder));
      const source = launchConfig('json', command, args, {}) + '\n';
      check = await probe('json', source, workspace, false, pluginFolder);
      nativeDigest = hash(source);
    } else check = await probe(name, expected, workspace, false);
    assert(!check.publicReaders.length && !check.shareEvidence && !check.sharePostings,
      'First-use connection unexpectedly grants extra access.');
    results.push({ client: name, project: dir, ...(nativeDigest && { nativeDigest }), manualMerge: !!target.manual, skillFiles: skillFiles.length,
      tools: check.tools, prompts: check.prompts, resources: check.resources, sampleRead: check.sampleRead });
  }
  return { workspaceTag: workspace.id.slice(0, 12), state: workspace.initialized ? 'active' :
    pending ? 'awaiting-review' : 'needs-profile', inChat, verifiedConnections: results.length, clients: results,
    hostSettingsChanged: false, hostRuntimeVerified: false, externalActions: 0,
    next: 'In the chosen client check the Sprintflare Skill and career_capabilities. Compare workspaceTag and follow setup.next in this conversation. Do not ask the person to run commands.' };
}
