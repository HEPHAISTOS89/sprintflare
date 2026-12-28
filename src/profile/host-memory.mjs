import { constants, openSync, readSync, fstatSync, lstatSync, realpathSync, closeSync } from 'node:fs';
import { isAbsolute, normalize, resolve, basename, dirname } from 'node:path';
import { z } from 'zod';
import { assert, parse, hash, key, fold, guardText, within } from '../common/safety.mjs';
import { canonical, skillCatalog, skillTerms, withheld } from '../campaign/domains.mjs';
import { identifier } from './schema.mjs';
import { detectLanguagePreference, extractAntiPreferences } from './career-twin.mjs';

// Grant one exact document, never an application home or arbitrary glob. Reading
// it is a separate, deliberate call. Nothing in the document is an instruction.
const source = z
  .strictObject({
    id: identifier,
    kind: z.enum(['codex-memory', 'codex-thread', 'claude-memory', 'claude-thread']),
    file: z
      .string()
      .max(2048)
      .refine(
        (s) =>
          isAbsolute(s) &&
          normalize(s) === s &&
          !/[\u0000-\u001f*?]|(?:^|[\\/])(?:\.git|\.ssh|\.gnupg|\.aws|credentials?|secrets?|keychains?|passwords?|cookies|session storage|browser data)(?:[.\\/]|$)/i.test(
            s
          )
      ),
    from: z.number().int().positive().max(500000).optional(),
    through: z.number().int().positive().max(500000).optional(),
  })
  .refine(
    (s) =>
      (s.from ?? 1) <= (s.through ?? 500000) &&
      !basename(s.file).startsWith('.') &&
      !guardText(s.id).length &&
      (s.kind.endsWith('thread') ? /\.jsonl$/i : /\.md$/i).test(s.file)
  );
export const hostMemorySchema = z.array(source).min(1).max(12);
const bytesLimit = 32 * 1024 * 1024;
const sameFile = (a, b) =>
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.mtimeNs === b.mtimeNs &&
  a.ctimeNs === b.ctimeNs &&
  b.isFile() &&
  b.nlink === 1n;
function exactParent(file) {
  // Reject a directory alias, not just a symlink in the last component.
  // Keep the platform's own temporary-directory aliases usable on macOS.
  const parent = dirname(file);
  const expected =
    process.platform === 'darwin' ? parent.replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1') : parent;
  const actual = realpathSync(parent);
  assert(actual === expected, 'Choose the actual location of the selected file.');
  return actual;
}
function readSelected(file, home) {
  let fd;
  try {
    const parent = exactParent(file);
    const path = resolve(parent, basename(file));
    assert(!within(home, path) && realpathSync(path) === path, 'Invalid memory source.');
    const meta = lstatSync(path, { bigint: true });
    assert(
      meta.isFile() &&
        meta.nlink === 1n &&
        meta.size <= BigInt(bytesLimit) &&
        (process.platform === 'win32' || (meta.uid === BigInt(process.getuid()) && !(meta.mode & 0o022n))),
      'Unsafe memory source.'
    );
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    assert(sameFile(meta, fstatSync(fd, { bigint: true })), 'Source changed.');
    const buffer = Buffer.alloc(Number(meta.size));
    let position = 0;
    while (position < buffer.length) {
      const n = readSync(fd, buffer, position, buffer.length - position, position);
      assert(n > 0, 'Incomplete source.');
      position += n;
    }
    assert(
      sameFile(meta, fstatSync(fd, { bigint: true })) &&
        sameFile(meta, lstatSync(file, { bigint: true })) &&
        exactParent(file) === parent &&
        realpathSync(file) === path,
      'Source changed.'
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new Error(
      'The selected memory source is unavailable, unsafe, too large or changed. Review the local grant.'
    );
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function ownMessages(line, kind) {
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return [];
  }
  if (!record || record.isMeta || record.parent_tool_use_id || record.isSidechain) return [];
  const { payload, message } = record;
  if (kind === 'codex-thread' && record.type === 'event_msg' && payload?.type === 'user_message')
    return typeof payload.message === 'string' ? [payload.message] : [];
  const codex = kind === 'codex-thread';
  const msg = codex ? payload : message;
  if (
    (codex ? record.type !== 'response_item' || msg?.type !== 'message' : record.type !== 'user') ||
    msg?.role !== 'user'
  )
    return [];
  if (!codex && typeof msg.content === 'string') return [msg.content];
  const parts = msg.content;
  if (
    !Array.isArray(parts) ||
    parts.some((p) => p?.type !== (codex ? 'input_text' : 'text') || typeof p.text !== 'string')
  )
    return [];
  return [parts.map((p) => p.text).join(' ')];
}

// Only closed vocabulary, explicitly asserted in a short, standalone statement.
// A name in a transcript, a recruiter quote or a request to learn is not a skill.
const catalog = new Set(skillCatalog);
const brief = (text) =>
  !!text && text.length <= 500 && !/[<>{}@?:]|https?:|[\r\n]/i.test(text) && !guardText(text).length;
function hintsFor(raw, markdown) {
  const text = fold(raw)
    .replace(markdown ? /^[-*•]\s+/ : /^$/, '')
    .replace(/[.!]$/, '');
  const claim = markdown
    ? text
        .replace(/^(?:the )?(?:user|candidate) (?:has )?(?:uses|used|works with) /i, 'I use ')
        .replace(/^(?:the )?(?:user|candidate) prefers /i, 'I prefer ')
    : text;
  const tech = claim.match(
    /^(?:I (?:use|used|know|work with|worked with|am proficient in|have (?:experience (?:with|in)|used|worked with))|je (?:ma[iî]trise|connais|travaille avec)|j['’](?:utilise|ai (?:utilisé[e]?|travaillé avec)))\s+(.+)$/iu
  );
  if (tech) {
    const tags = tech[1].split(/\s*(?:,\s*(?:(?:and|et)\s+)?|;|\s+(?:and|et)\s+)\s*/i);
    if (tags.length > 12) return [];
    const skills = tags.map(canonical);
    if (
      skills.some(
        (s, i) =>
          !catalog.has(s) || (['R', 'C', 'Go'].includes(s) && tags[i] !== s && !/^golang$/i.test(tags[i]))
      )
    )
      return [];
    return [...new Set(skills)].map((skill) => ({ kind: 'skill', skill }));
  }
  const pref = key(claim).match(/^(?:i prefer|je préfère|je prefere) (.+)$/u)?.[1];
  if (!pref) return [];
  const style = pref.match(
    /^(?:(?:a|an|un) )?(?:(?:cv|resume|résumé) )?(technical|classic|editorial|technique|classique|éditorial)(?: (?:cv|résumé|resume))?$/u
  )?.[1];
  const voice = pref.match(
    /^(?:a |un |une )?(?:(?:style|ton|formulation) )?(plain|concise|concis|simple|outcomes)(?: (?:wording|language|bullets|writing))?$/u
  )?.[1];
  const link = pref.match(/^(?:my |mon )?(portfolio|github|linkedin) (?:first|en premier)$/u)?.[1];
  const order = pref.match(
    /^(?:my |mes )?(education|experience|projects|formation|expérience|projets) (?:first|en premier)$/u
  )?.[1];
  let changes;
  if (style)
    changes = {
      style: { technique: 'technical', classique: 'classic', éditorial: 'editorial' }[style] || style,
    };
  else if (voice) changes = { voice: { concis: 'concise', simple: 'plain' }[voice] || voice };
  else if (link)
    changes = { linkOrder: [link, ...['portfolio', 'github', 'linkedin'].filter((k) => k !== link)] };
  else if (order)
    changes = {
      order: { formation: 'education', expérience: 'experience', projets: 'projects' }[order] || order,
    };
  else if (
    /^(?:a4|us letter|letter paper|(?:an? |un )?(?:(?:cv|resume|résumé) (?:a4|letter)|(?:a4|letter) (?:cv|resume|résumé)))$/.test(
      pref
    )
  )
    changes = { paper: pref.includes('a4') ? 'a4' : 'letter' };
  else {
    const lang = detectLanguagePreference(claim);
    if (lang) changes = { language: lang };
  }
  return changes ? [{ kind: 'preferences', changes }] : [];
}
export function hostMemoryReader(w, input) {
  const sources = parse(hostMemorySchema, input, 'host memory configuration');
  assert(
    new Set(sources.map((s) => key(s.id))).size === sources.length &&
      new Set(sources.map((s) => s.file)).size === sources.length,
    'Use distinct aliases and files for host memory.'
  );
  return {
    capabilities: () => ({
      sources: sources.map(({ id, kind }) => ({ id, kind })),
      mode: w.access().mode === 'strict' ? 'disabled-by-mode' : 'allowlist-only',
      disclosure: 'Catalog skills and presentation hints only. Nothing is confirmed automatically.',
    }),
    read({ source: id, stage }) {
      const s = sources.find((x) => x.id === id);
      assert(
        s && w.access().mode !== 'strict' && !w.db.get('demo') && !w.db.readOnly,
        'Check the selected personal memory source and access mode.'
      );
      const { profile, revision } = w.state();
      assert(profile, 'Use a personal profile.');
      const text = readSelected(s.file, w.db.home);
      const markdown = s.kind.endsWith('memory');
      const hints = new Map(),
        explicit = new Set(profile.skills.map(canonical));
      const dismissed = w.db.map('dismissed-hints'),
        basis = hash([profile, s, hash(text)]);
      const settings = new Map();
      const disputed = new Set();
      const seen = new Set();
      let n = 0,
        fenced = false,
        truncated = false;
      for (const row of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
        if (++n > (s.through ?? 500000)) {
          truncated = !s.through;
          break;
        }
        const line = row[0].replace(/\r?\n$/, '');
        if (markdown && /^\s*(?:\x60{3}|~~~)/.test(line)) {
          fenced = !fenced;
          continue;
        }
        if (n < (s.from ?? 1) || fenced || line.length > 32768) continue;
        const messages = (markdown ? [line] : ownMessages(line, s.kind)).filter((msg) => !/[<>]/.test(msg));
        // A withdrawal can include punctuation, multiple lines or explanations.
        // Such text can veto a hint, never generate one or leave this reader.
        // A false negative is preferable to pitching another person's skill.
        for (const msg of messages) {
          if (
            /\b(?:never|do not|don['’]t|haven['’]t|didn['’]t|no longer|stopped using|not (?:used|one of my skills)|remove|exclude|avoid|jamais|n['’]utilise plus|plus utiliser|retire[rz]?|enl[eè]ve[rz]?|sans|pas)\b/i.test(
              msg
            )
          )
            for (const term of skillTerms(msg)) disputed.add(term);
        }
        for (const msg of messages.filter(brief))
          for (const hint of hintsFor(msg, markdown)) {
            if (hint.skill && (explicit.has(hint.skill) || withheld(hint.skill, profile.preferences.avoid)))
              continue;
            const fingerprint = hash(hint);
            if (seen.has(fingerprint) || dismissed[fingerprint]) continue;
            seen.add(fingerprint);
            if (hint.changes) {
              const [k, v] = Object.entries(hint.changes)[0];
              settings.set(k, (settings.get(k) || 0) + 1);
              if (JSON.stringify(profile.preferences[k]) === JSON.stringify(v)) continue;
            }
            if (hints.size === 60) {
              truncated = true;
              continue;
            }
            const ref = hash([s.id, s.kind, basis, fingerprint, n]).slice(0, 24);
            hints.set(ref, { id: ref, line: n, ...hint });
          }
      }
      for (const [id, hint] of hints) if (disputed.has(hint.skill)) hints.delete(id);
      const list = [...hints.values()];
      const conflicts = [...settings].filter(([, count]) => count > 1).map(([k]) => k);
      const antiPreferences = extractAntiPreferences(text);
      const result = {
        source: s.id,
        kind: s.kind,
        hints: list,
        antiPreferences,
        conflicts,
        truncated,
        review: 'Only the candidate can confirm these suggestions. A listed skill is not project evidence.',
      };
      if (stage) {
        assert(
          Array.isArray(stage) &&
            stage.length >= 1 &&
            stage.length <= 20 &&
            new Set(stage).size === stage.length &&
            stage.every((ref) => hints.has(ref)),
          'Unknown or outdated memory hint. Preview again.'
        );
        const chosen = stage.map((ref) => hints.get(ref));
        assert(
          chosen.every((h) => !h.changes || !conflicts.includes(Object.keys(h.changes)[0])),
          'Resolve conflicting preferences personally instead.'
        );
        const requests = chosen.map(({ id, line, ...hint }) => ({
          ...hint,
          source: s.kind.split('-')[0],
          note:
            'Unverified ' +
            s.kind +
            ' hint · ' +
            s.id +
            ' · line ' +
            line +
            '. Confirm only if still accurate.',
        }));
        result.proposals = w.proposeMany(requests, {
          revision,
          hintKeys: chosen.map(({ id, line, ...hint }) => hash(hint)),
        });
      }
      return result;
    },
  };
}
