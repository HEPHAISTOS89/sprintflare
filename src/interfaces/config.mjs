import { resolve, join } from 'node:path';
import { root, assert } from '../common/safety.mjs';
import { openStore } from '../common/store.mjs';
import { isOnboarding } from '../profile/onboarding.mjs';

// Paths are literal argv entries. Host-side config expansion (even without
// a shell) would make the generated command differ from the checked one.
function literal(path) {
  assert(
    typeof path === 'string' &&
      path.length > 0 &&
      !/[\u0000-\u001f\u007f]|\$\{|\{(?:env|file):/i.test(path),
    'Use a literal path without control characters or host variables.'
  );
  return path;
}
export const clientTargets = Object.freeze({
  codex: { name: 'Codex', config: '.codex/config.toml', skill: '.agents/skills' },
  claude: { name: 'Claude Code', config: '.mcp.json', skill: '.claude/skills' },
  'claude-desktop': {
    name: 'Claude Desktop',
    config: 'claude_desktop_config.json',
    skill: 'skills',
    manual: true,
  },
  cursor: { name: 'Cursor', config: '.cursor/mcp.json', skill: '.cursor/skills' },
  gemini: { name: 'Gemini CLI', config: '.gemini/settings.json', skill: '.gemini/skills' },
  copilot: { name: 'Copilot', config: '.mcp.json', skill: '.github/skills' },
  vscode: { name: 'VS Code (editor-managed)', config: '.vscode/mcp.json', skill: '.github/skills' },
  opencode: { name: 'OpenCode v2', config: 'opencode.json', skill: '.opencode/skills' },
  json: { name: 'Compatible MCP host', config: 'mcp.json', skill: 'skills', manual: true },
});
export function targetFor(client) {
  assert(Object.hasOwn(clientTargets, client), 'Choose ' + Object.keys(clientTargets).join(', ') + '.');
  return clientTargets[client];
}
export function bindWorkspace(home, onboard = false) {
  const db = openStore(home, { readOnly: true });
  try {
    const initialized = !!db.get('profile');
    assert(
      onboard ? isOnboarding(db) : initialized,
      'Initialize a private workspace before connecting. For a first-use draft, use setup --onboard.'
    );
    return { id: db.workspaceId, example: !!db.get('demo'), initialized };
  } finally {
    db.close();
  }
}
export function validateFlags(options) {
  if (options.handoff !== undefined) assert(options['in-chat'] === true && typeof options.handoff === 'string' && !!options.handoff,
    'First-use history requires a separate file and a trusted in-chat client.');
  assert(!options['in-chat'] || options.onboard === true, 'In-chat setup requires a bound first-use connection.');
  for (const [flag, min] of [['pages', 1], ['details', 0]]) {
    const value = options[flag];
    if (value !== undefined)
      assert(options.boards && options['allow-public'] && /^(?:[0-9]|10)$/.test(value) && Number(value) >= min,
        'Choose a valid discovery budget with approved boards.');
  }
  if (options.onboard)
    assert(
      ![
        'read-only',
        'inline-review',
        'personal-review',
        'allow-import',
        'allow-refresh',
        'allow-public',
        'boards',
        'github',
        'host-memory',
        'lead-list', 'map-plan',
        'questions',
        'share-postings',
        'share-evidence',
      ].some((k) => options[k] !== undefined && options[k] !== false),
      'First-use connections must have no additional grants.'
    );
  if (options['read-only'])
    assert(
      ![
        'inline-review',
        'personal-review',
        'allow-import',
        'allow-refresh',
        'allow-public',
        'boards',
        'github',
        'host-memory',
        'lead-list', 'map-plan',
        'questions',
      ].some((k) => options[k] !== undefined && options[k] !== false),
      'Read-only connections cannot be combined with mutation or discovery grants.'
    );
  assert(
    !options['allow-public'] || options.boards || options['lead-list'] || options['map-plan'],
    'Select a fixed public source before enabling public reads.'
  );
  assert(
    options.boards === undefined || (typeof options.boards === 'string' && options.boards),
    'Provide a board file.'
  );
}

// Print only. Never edit host configuration, launch a model, register a
// network service or assume a cloud machine can use desktop paths.
export function clientConfig(client, home, options = {}) {
  targetFor(client);
  validateFlags(options);
  const command = literal(process.execPath);
  const args = [literal(join(root, 'bin', 'sprintflare.mjs')), 'mcp', '--home', literal(resolve(home))];
  if (options.bind === true) args.push('--workspace-id', bindWorkspace(home, !!options.onboard).id);
  return launchConfig(client, command, args, options);
}
export function launchConfig(client, command, args, options) {
  if (options.onboard === true) {
    assert(options.bind === true, 'First-use connections must bind the workspace.');
    args.push('--onboard');
    if (options['in-chat'] === true) args.push('--in-chat');
    if (options.handoff) args.push('--handoff', literal(resolve(options.handoff)));
  }
  if (options['personal-review'] === true) {
    assert(options.bind === true, 'Personal review requires a bound workspace.');
    args.push('--personal-review');
  }
  if (options['read-only'] === true) args.push('--read-only');
  for (const flag of [
    'inline-review',
    'allow-import',
    'share-evidence',
    'share-postings',
    'allow-refresh',
  ]) {
    if (options[flag] === true) args.push('--' + flag);
  }
  if (options.github !== undefined) {
    assert(
      options.bind === true && typeof options.github === 'string' && !!options.github,
      'Bind a personal workspace and provide an approved GitHub source file.'
    );
    args.push('--github', literal(resolve(options.github)));
  }
  if (options['host-memory'] !== undefined) {
    const file = options['host-memory'];
    assert(
      options.bind === true && typeof file === 'string' && !!file,
      'Bind a personal workspace and provide an approved host memory source file.'
    );
    args.push('--host-memory', literal(resolve(file)));
  }
  const list = options['lead-list'];
  assert(!list || ['internships', 'graduates'].includes(list), 'Choose a supported public list.');
  if (options.boards || list || options['map-plan']) {
    assert(options['allow-public'] === true, 'Use --allow-public to enable public sources.');
    args.push('--allow-public');
    if (options.boards) args.push('--boards', literal(resolve(options.boards)));
    if(options['map-plan']) args.push('--map-plan',literal(resolve(options['map-plan'])));
    if (list) args.push('--lead-list', list);
  }
  for (const k of ['pages', 'details']) if (options[k] !== undefined) args.push('--' + k, String(options[k]));
  if (options.questions !== undefined) {
    assert(
      options.boards && /^(?:[0-9]|10)$/.test(options.questions),
      'Choose a public board and a question read limit from 0 to 10.'
    );
    args.push('--questions', String(options.questions));
  }
  if (client === 'copilot')
    return JSON.stringify(
      { mcpServers: { sprintflare: { type: 'stdio', command, args, tools: ['*'] } } },
      null,
      2
    );
  if (client === 'vscode')
    return JSON.stringify({ servers: { sprintflare: { type: 'stdio', command, args } } }, null, 2);
  if (client === 'opencode')
    return JSON.stringify(
      { mcp: { servers: { sprintflare: { type: 'local', command: [command, ...args] } } } },
      null,
      2
    );
  if (client === 'codex')
    return (
      '[mcp_servers.sprintflare]\ncommand = ' + JSON.stringify(command) + '\nargs = ' + JSON.stringify(args)
    );
  return JSON.stringify(
    { mcpServers: { sprintflare: { ...(client === 'claude' ? { type: 'stdio' } : {}), command, args } } },
    null,
    2
  );
}
