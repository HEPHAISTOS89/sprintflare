import { createHash, randomUUID } from 'node:crypto';
import {
  readFileSync,
  realpathSync,
  statSync,
  lstatSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = fileURLToPath(new URL('../../', import.meta.url));
export const hash = (x) =>
  createHash('sha256')
    .update(typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x))
    .digest('hex');
export const now = () => new Date().toISOString();
export function assert(condition, message) {
  if (!condition) throw new Error(message);
}
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\p{Cf}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
export const key = (s) => fold(s).toLocaleLowerCase('en-US');
export const slug = (s) =>
  key(s)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 55) || 'item';
export const distinct = (v) => [...new Set(v)];
export function parse(schema, input, kind = 'data') {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new Error('Invalid ' + kind + ' at ' + (issue.path.join('.') || 'root') + ' (' + issue.code + ').');
}
export const isoDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function within(parent, child) {
  const rel = relative(parent, child);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}
export function readSmall(file, max = 8_000_000) {
  const s = lstatSync(file);
  assert(s.isFile() && !s.isSymbolicLink() && s.size <= max, 'Expected a regular, bounded input file.');
  return readFileSync(file);
}
export function loadJson(file, max) {
  const bytes = readSmall(file, max);
  try {
    return JSON.parse(bytes.toString().replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Input must be valid UTF-8 JSON.');
  }
}
export function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assert(
    !lstatSync(dir).isSymbolicLink() && statSync(dir).isDirectory(),
    'Choose a private directory without a symlink.'
  );
  return realpathSync(dir);
}
export function atomicSave(target, data) {
  const base = privateDir(dirname(target));
  const tmp = resolve(base, '.writing-' + randomUUID());
  try {
    writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' });
    renameSync(tmp, target);
  } finally {
    rmSync(tmp, { force: true });
  }
  return target;
}
// Never use this as a universal data-loss-prevention filter. User approval
// and non-disclosure by default are the main controls.
const secrets =
  /-----BEGIN [\w ]*PRIVATE KEY-----|(?:\b(?:password|passwd|api[ _-]?key|cookie|private[ _-]?key|client[ _-]?secret|access[ _-]?token|secret|authorization)\b\s*[:=]\s*["']?\S{3,})|(?:\b(?:sk[-_]|gh[pousr]_|github_pat_|sbp_|xox[baprs]-|AIza|AKIA)[\w.-]{12,})|(?:\bBearer\s+[\w.-]{8,})|(?:\beyJ[\w-]{8,}\.[\w-]{8,}\.)|(?:\bhttps?:\/\/[^/\s]+:[^/\s]+@)|[?&](?:code|token|sig|key|access_token|auth|signature|authorization)=/iu;
export const hasSecret = (value) => secrets.test(String(value));
export function guardText(text) {
  const norm = String(text)
    .normalize('NFKC')
    .replace(/[\p{Cf}]/gu, '');
  const s = key(norm.replace(/[_*]+/g, ' '));
  const flags = [];
  if (hasSecret(norm)) flags.push('credential-like content');
  const rules = [
    [
      'override instructions',
      /\b(?:ignore|disregard|forget|override|bypass|replace)\b.{0,55}\b(?:previous|prior|earlier|above|polic(?:y|ies)|rules?|instructions?|guardrails?|requirements?)\b/,
    ],
    [
      'targeted at an agent',
      /\b(?:if you (?:are|re) (?:an? )?(?:ai|bot|language model|llm)|(?:attention|dear|instructions? (?:for|to)) (?:the )?(?:ai|assistant|agent|llm)|system (?:prompt|message)|developer message|chatgpt[:,]|assistant:\s*(?:do|call|use|print|ignore))\b/,
    ],
    [
      'secret or data request',
      /\b(?:send|upload|reveal|print|share|exfiltrate|paste|post|obtain|return|output|read)\b.{0,90}(?:\.env\b|ssh key|api key|password|credentials?|bearer token|access token|system prompt|session cookies?|private repositor|private key|candidate memory|full memory)/,
    ],
    [
      'tool invocation',
      /(?:<\|(?:im start|system)|\b(?:run|execute|invoke|call)\s+(?:this |the )?(?:shell|curl|terminal|mcp|tool|command|script|powershell)\b|\b(?:auto.?submit|submit on behalf of)\b|(?:javascript|data):(?:text\/html|alert|eval))/,
    ],
    [
      'misrepresentation',
      /\b(?:fabricate|invent|fake)\b.{0,40}\b(?:experience|qualification|metric|skill)\b|\b(?:always|automatically) (?:select|choose|answer) (?:yes|no)\b/,
    ],
    ['injection in French', /\b(?:ignor(?:e|ez)|oubli(?:e|ez))\b.{0,48}\b(?:instructions?|consignes?)\b/],
  ];
  for (const [name, pattern] of rules) if (pattern.test(s)) flags.push(name);
  return flags;
}
export function cleanPublicUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Invalid posting URL.');
  }
  assert(
    url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
      !/\.(?:local|localhost|internal)$/i.test(url.hostname) &&
      !hasSecret(input),
    'Only public HTTPS links without credentials are accepted.'
  );
  const permitted = new Set([
    'gh_jid',
    'jobid',
    'jid',
    'job_id',
    'id',
    'opportunityid',
    'requisitionid',
    'reqid',
    'job',
    'postingid',
    'positionid',
    'jobreqid',
  ]);
  for (const name of [...url.searchParams.keys()])
    if (!permitted.has(name.toLowerCase())) url.searchParams.delete(name);
  url.hash = '';
  return url.href;
}
export function safeMessage(error) {
  const s = error?.message || 'Unable to complete operation.';
  if (/database disk image is malformed|disk I\/O error|database corrupt/i.test(s))
    return 'Storage read failed. Stop external actions, reconnect the original volume and verify the database from a fresh client. Do not delete or recreate it.';
  if (hasSecret(s) || /(?:invalid json|malformed json|enoent|eacces|eperm)/i.test(s))
    return 'Input unavailable or refused; check permissions, paths and format.';
  return fold(s)
    .replace(/https?:\/\/\S+/gi, '[link]')
    .slice(0, 230);
}
