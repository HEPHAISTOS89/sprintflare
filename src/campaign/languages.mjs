import { fold, key } from '../common/safety.mjs';
import { languageRecords } from '../profile/background.mjs';

// Only explicit language predicates, never citizenship, name, employer,
// location, repository syntax or the language used in the conversation.
const names =
  'English|French|Spanish|German|Portuguese|Italian|Dutch|Arabic|Mandarin Chinese|Mandarin|Chinese|Cantonese|Japanese|Korean|Hindi|Urdu|Bengali|Swahili|Russian|Turkish|Vietnamese|Polish|Greek|Ukrainian|Romanian|Hebrew|Persian|Thai|Indonesian|Malay|Filipino|Tagalog|Haitian Creole|Swedish|Danish|Norwegian|Finnish|American Sign Language|British Sign Language|français|anglais|espagnol|allemand';
const translated = new Map([
  ['français', 'French'],
  ['anglais', 'English'],
  ['espagnol', 'Spanish'],
  ['allemand', 'German'],
]);
const name = (word) => translated.get(key(word)) || word;
const rx = new RegExp('(?<![\\p{L}])(' + names + ')(?![\\p{L}])', 'giu');
const required =
  /\b(?:required|mandatory|essential|must|need to|minimum|requirement|requires?|requis|exig[eé])\b/i;
const preferred =
  /\b(?:preferred|bonus|plus|asset|desirable|advantage|optional|nice.to.have|ideally|appreciated|a tout|atout|souhait[eé])\b/i;
const fluency =
  /\b(?:fluent(?:ly)?|fluency|bilingual|native|professional|proficiency|proficient|advanced|conversational|intermediate|basic|speaking|spoken|writing|written|reading|listening|speak|read|write|[abc][12]|courant|bilingue)\b/i;
const order = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const spoken = (l) => l.speaking || l.level;
const canSpeak = (level) =>
  ['conversational', 'professional', 'fluent', 'native', 'bilingual', 'advanced'].includes(level);
// No inferred CEFR conversion, writing skill, test credential or "native"
// claim. Unknown and incomplete facets request review, never a guessed no.
export function matchesLevel(value, need) {
  if (need === 'spoken') return canSpeak(value);
  if (need === 'fluent') return ['fluent', 'native', 'bilingual'].includes(value);
  return !!need && value === need;
}
function requirement(text) {
  const cefr = text.match(/\b([abc][12])\b/i)?.[1]?.toUpperCase();
  const facets = [];
  if (/\b(?:speak|speaking|spoken|oral|verbal|orally)\b/i.test(text)) facets.push('speaking');
  if (/\b(?:write|writing|written|écrit)\b/i.test(text)) facets.push('writing');
  if (/\b(?:read|reading)\b/i.test(text)) facets.push('reading');
  if (/\blistening\b/i.test(text)) facets.push('listening');
  const level = /\bnative\b/i.test(text)
    ? 'native'
    : /\b(?:fluent(?:ly)?|fluency|courant)\b/i.test(text)
      ? 'fluent'
      : text.match(/\b(?:professional|advanced|basic|intermediate|conversational)\b/i)?.[0]?.toLowerCase();
  const certification =
    /\b(?:certificate|certified|tested|score|proof|test results?|delf|dalf|ielts|toefl|toeic|cambridge exam)\b/i.test(
      text
    );
  const need = level || (!cefr && facets.length === 1 && facets[0] === 'speaking' ? 'spoken' : undefined);
  const uncertain =
    certification ||
    /\b(?:or|either|bilingual|bilingue|near.native|native.level|not|except|unless)\b/i.test(text);
  return { facets, cefr, need, uncertain };
}
function satisfied(value, { need, cefr, facets, uncertain }) {
  if (!value || uncertain || (!need && !cefr)) return false;
  if (cefr && order.indexOf(value.cefr) < order.indexOf(cefr)) return false;
  if (!need) return facets.length === 0;
  if (facets.length)
    return facets.every((f) => matchesLevel(f === 'speaking' ? spoken(value) : value[f], need));
  return matchesLevel(value.level, need);
}

export function languageChecks(job, profile, snapshots, today) {
  const rows = languageRecords(profile, snapshots, today);
  const candidates = new Map();
  for (const clause of (job.title + '. ' + job.description).split(
    /(?<=[.!?])\s+|[•▪;\n]|,\s*(?=(?:[a-z]+ )?(?:required|preferred)\b)/iu
  )) {
    if (!clause) continue;
    const occurrences = [...clause.matchAll(rx)];
    for (const m of occurrences) {
      const subject = name(m[1]);
      const near = fold(clause.slice(Math.max(0, m.index - 85), m.index + m[0].length + 85));
      if (
        /\b(?:not (?:needed|required|mandatory)|no .{0,25}(?:required|necessary)|not a requirement)\b/i.test(
          near
        )
      )
        continue;
      const adjacent = near.slice(near.toLowerCase().indexOf(m[0].toLowerCase()) + m[0].length);
      if (
        /^\s+(?:team|office|market|laws?|company|clients?|customers?|regulations?|literature|studies|culture|version|content|locales?|translations?|class|department|major|degrees?)\b/i.test(
          adjacent
        )
      )
        continue;
      const direct =
        /^\s*(?:is |are )?(?:a |an )?(?:required|essential|preferred|mandatory|advantage|plus|asset|desirable|atout|requis)\b/i.test(
          adjacent
        );
      if (
        !fluency.test(near) &&
        !direct &&
        !/^(?:required|preferred|languages?)\s*:\s*$/i.test(clause.slice(0, m.index).trim())
      )
        continue;
      const status = preferred.test(near)
        ? 'preferred'
        : required.test(near) || fluency.test(near)
          ? 'required'
          : 'preferred';
      const spec = requirement(near);
      // Multiple levels in one sentence cannot be assigned by proximity.
      if (
        occurrences.length > 1 &&
        (/\b[a-c][12]\b/i.test(near) ||
          (preferred.test(near) && required.test(near)) ||
          /\b(?:fluent|basic|professional)\b.*\b(?:fluent|basic|professional)\b/i.test(near))
      )
        spec.uncertain = true;
      const record = rows.find((l) => !l.legacy && key(l.name) === key(subject));
      const unspecifiedPreference =
        status === 'preferred' && !spec.need && !spec.cefr && !spec.facets.length && !spec.uncertain;
      const ok =
        satisfied(record, spec) ||
        !!(unspecifiedPreference && record && matchesLevel(spoken(record), 'spoken'));
      const check = {
        kind: 'language',
        language: subject,
        status,
        excerpt: near,
        ...(ok ? { evidence: record.id } : {}),
        state: ok ? 'satisfied' : status === 'required' ? 'verify' : 'unknown',
        message:
          (ok
            ? 'Declared level matches'
            : status === 'required'
              ? 'Check language requirement'
              : 'Preferred language to review') +
          ': ' +
          subject,
      };
      const old = candidates.get(key(subject));
      if (!old || (old.status === 'preferred' && status === 'required') || (old.status === status && !ok))
        candidates.set(key(subject), check);
    }
  }
  return [...candidates.values()];
}
