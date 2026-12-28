import { z } from 'zod';
import { withheld } from '../campaign/domains.mjs';
import { designLayers, directionNames } from '../resume/directions.mjs';
import { layouts } from '../resume/composition.mjs';
import { RESUME_LANGUAGES } from '../common/markets.mjs';
import {
  assert,
  cleanPublicUrl,
  distinct,
  fold,
  key,
  guardText,
  hasSecret,
  isoDate,
  parse,
} from '../common/safety.mjs';

const nonempty = (n) => z.string().trim().min(1).max(n).transform(fold).refine(Boolean);
export const identifier = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const link = nonempty(1024).refine((s) => {
  try {
    return !/[\s<>"\\]/.test(s) && !new URL(s).search && cleanPublicUrl(s) === new URL(s).href;
  } catch {
    return false;
  }
});
export const skill = nonempty(52);
export const factSchema = z
  .object({
    id: identifier,
    text: nonempty(460),
    skills: z.array(skill).max(22).default([]),
    source: nonempty(120),
    variants: z
      .object({
        plain: nonempty(460).optional(),
        concise: nonempty(460).optional(),
        outcomes: nonempty(460).optional(),
      })
      .strict()
      .optional(),
    topic: z
      .enum([
        'problem',
        'contribution',
        'decision',
        'challenge',
        'validation',
        'deployment',
        'metric',
        'learning',
      ])
      .optional(),
    reviewedOn: z.string().refine(isoDate).optional(),
    period: nonempty(45).optional(),
    allowed: z.enum(['resume', 'internal']).default('resume'),
    // Optional binding to a reviewed source snapshot (prevents silent re-use).
    project: identifier.optional(),
    action: identifier.optional(),
    document: identifier.optional(),
    snapshot: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict()
  .refine(v => !v.action || !!v.project)
  .refine((v) => Number(!!v.project) + Number(!!v.document) === Number(!!v.snapshot));
const provenance = {
  source: nonempty(120),
  document: identifier.optional(),
  snapshot: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  allowed: z.enum(['resume', 'internal']).default('resume'),
};
const paired = (x) => !!x.document === !!x.snapshot;
const fluency = z.enum([
  'basic',
  'intermediate',
  'conversational',
  'professional',
  'advanced',
  'fluent',
  'native',
  'bilingual',
]);
export const languageSchema = z
  .strictObject({
    id: identifier,
    name: nonempty(45).refine((s) => /^[\p{L}][\p{L}\p{M} .’'-]+$/u.test(s)),
    ...provenance,
    level: fluency.optional(),
    speaking: fluency.optional(),
    writing: fluency.optional(),
    reading: fluency.optional(),
    listening: fluency.optional(),
    cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).optional(),
    expires: z.string().refine(isoDate).optional(),
  })
  .refine((l) => paired(l) && !!(l.level || l.speaking || l.writing || l.reading || l.listening || l.cefr));
const recognition = z
  .strictObject({
    ...provenance,
    category: z.enum(['award', 'honor', 'prize', 'scholarship', 'fellowship', 'grant']),
    status: z.enum(['received', 'finalist', 'nominated', 'applied', 'pending', 'declined']),
    roles: z.array(identifier).max(12).default([]),
  })
  .refine(paired);
const section = z
  .object({
    id: identifier,
    kind: z.enum([
      'employment',
      'project',
      'education',
      'research',
      'volunteering',
      'award',
      'certification',
      'leadership',
      'publication',
      'presentation',
    ]),
    title: nonempty(110),
    organization: nonempty(115),
    dates: nonempty(45).optional(),
    location: nonempty(60).optional(),
    url: link.optional(),
    recognition: recognition.optional(),
    facts: z.array(factSchema).max(60).default([]),
  })
  .strict();
export const awardSchema = section.extend({ kind: z.literal('award'), recognition });
const styleName = z.enum(['technical', 'editorial', 'classic']);
const accent = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const themeRule = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('school'), entry: identifier, accent, style: styleName.optional() }),
  z.strictObject({
    scope: z.literal('employer'),
    company: nonempty(120),
    accent,
    style: styleName.optional(),
  }),
]);
export const themeKey = (r) => r.scope + ':' + (r.scope === 'school' ? r.entry : key(r.company));
export const preferencesSchema = z
  .object({
    // Optional: existing profiles and signed snapshots stay byte-compatible.
    ...Object.fromEntries(designLayers.map(k => [k, z.enum(['auto', ...directionNames]).optional()])),
    layout: z.enum(['auto', ...layouts]).default('auto'),
    entryStyle: z.enum(['auto', 'stacked', 'inline', 'byline']).default('auto'),
    spacing: z.enum(['auto', 'relaxed', 'compact']).default('auto'),
    inspiration: z.enum(['auto', 'school', 'employer', 'profession', 'monochrome']).default('auto'),
    style: z.enum(['auto', 'editorial', 'technical', 'classic']).default('auto'),
    color: z.enum(['auto', 'ink', 'forest', 'cobalt', 'plum']).default('auto'),
    paper: z.enum(['auto', 'letter', 'a4']).default('auto'),
    language: z.enum(RESUME_LANGUAGES).default('en'),
    list: z.enum(['bullet', 'dash', 'numbered']).default('bullet'),
    order: z
      .enum([
        'auto',
        'education',
        'experience',
        'projects',
        'research',
        'publications',
        'leadership',
        'awards',
        'languages',
        'skills',
      ])
      .default('auto'),
    sectionOrder: z
      .array(
        z.enum([
          'education',
          'employment',
          'research',
          'project',
          'publication',
          'presentation',
          'volunteering',
          'leadership',
          'award',
          'certification',
          'skills',
          'languages',
        ])
      )
      .max(12)
      .refine((v) => new Set(v).size === v.length)
      .default([]),
    voice: z.enum(['plain', 'concise', 'outcomes']).default('plain'),
    prioritize: z.array(identifier).max(30).default([]),
    hide: z.array(identifier).max(100).default([]),
    avoid: z.array(nonempty(70)).max(30).default([]),
    maxBullets: z.number().int().min(1).max(4).default(3),
    includeOptionalLinks: z.boolean().default(false),
    // Optional for compatibility with older stored candidate snapshots.
    linkOrder: z
      .array(z.enum(['portfolio', 'github', 'linkedin']))
      .min(1)
      .max(3)
      .refine((v) => new Set(v).size === v.length)
      .optional(),
    optionalFields: z
      .enum(['required-only', 'useful-links', 'useful-evidence'])
      .default('required-only'),
  })
  .strict();
export const preferencePatch = z.strictObject(
  Object.fromEntries(
    Object.entries(preferencesSchema.shape).map(([k, v]) => [
      k,
      (v instanceof z.ZodDefault ? v.removeDefault() : v).optional(),
    ])
  )
);
export const roleKey = z.enum([
  'mobile',
  'platform',
  'machine',
  'backend',
  'data',
  'research',
  'product',
  'finance',
  'marketing',
  'civil',
  'software',
  'general',
  'custom',
]);
export const rolePreferences = preferencePatch.omit({ optionalFields: true }).extend({
  headline: nonempty(115).optional(),
  summary: nonempty(370).optional(),
});
export const profileSchema = z
  .object({
    name: nonempty(90),
    givenName: nonempty(70).optional(),
    familyName: nonempty(70).optional(),
    email: z.string().trim().email().max(130),
    phone: nonempty(36).optional(),
    city: nonempty(70).optional(),
    headline: nonempty(115).optional(),
    summary: nonempty(370).optional(),
    languages: z
      .array(z.union([nonempty(50), languageSchema]))
      .max(24)
      .default([]),
    links: z
      .object({ github: link.optional(), portfolio: link.optional(), linkedin: link.optional() })
      .strict()
      .default({}),
    skills: z.array(skill).max(180).default([]),
    educationDate: z.string().refine(isoDate).optional(),
    primaryEducation: identifier.optional(),
    educationMonth: z
      .string()
      .regex(/^20\d\d-(?:0[1-9]|1[0-2])$/)
      .optional(),
    currentStudy: z
      .object({
        level: z.enum(['bachelor', 'master', 'doctorate', 'other']),
        enrolled: z.boolean(),
        through: z.string().refine(isoDate),
      })
      .strict()
      .optional(),
    experienceYears: z.number().int().min(0).max(80).optional(),
    // A candidate-approved negative fact, not an employer-independent default.
    // Pin every listing and employer. Do not copy it to other candidates or roles.
    noCurrentConnections: z.strictObject({
      confirmed: z.string().refine(isoDate),
      postings: z.record(z.string().regex(/^[0-9a-f]{24}$/), nonempty(150))
        .refine((ids) => Object.keys(ids).length > 0 && Object.keys(ids).length <= 1000),
    }).optional(),
    entries: z.array(section).min(1).max(120),
    preferences: preferencesSchema.prefault({}),
    themes: z.array(themeRule).max(100).default([]),
    byRole: z.partialRecord(roleKey, rolePreferences).default({}),
  })
  .strict();
export function candidate(input) {
  const result = parse(profileSchema, input, 'profile');
  assert(
    !result.educationDate ||
      !result.educationMonth ||
      result.educationDate.startsWith(result.educationMonth),
    'Graduation dates disagree.'
  );
  assert(
    !result.primaryEducation ||
      result.entries.some((e) => e.id === result.primaryEducation && e.kind === 'education'),
    'Choose an education entry as the primary degree.'
  );
  assert(
    distinct(result.themes.map(themeKey)).length === result.themes.length,
    'Keep a single design rule per institution or employer.'
  );
  for (const theme of result.themes)
    if (theme.scope === 'school') {
      assert(
        result.entries.some((e) => e.kind === 'education' && e.id === theme.entry),
        'Select a real education entry from this profile.'
      );
    }
  const names = result.languages.map((l) =>
    key(typeof l === 'string' ? l.split(/[\s]*[(,;:–—]/)[0] : l.name)
  );
  assert(distinct(names).length === names.length, 'Resolve conflicting language records first.');
  for (const l of result.languages) {
    if (typeof l === 'string') continue;
    assert(
      !/^(?:python|typescript|javascript|sql|java|c|go|cobol|swift|ruby|php|rust|dart|scala|kotlin|haskell|programming languages?)$/i.test(
        l.name
      ),
      'Put programming languages under skills.'
    );
    for (const [name, value] of Object.entries(l))
      if (['reading', 'writing', 'speaking', 'listening'].includes(name) && l.level) {
        assert(
          !(
            ['native', 'fluent', 'bilingual'].includes(l.level) && ['basic', 'intermediate'].includes(value)
          ),
          'Use separate language skills instead of a conflicting overall level.'
        );
      }
  }
  for (const e of result.entries) {
    assert(e.kind === 'project' || !e.facts.some(f=>f.action), 'Keep project actions under projects.');
    assert(
      !e.recognition || e.kind === 'award',
      'Separate recognition from employment, education and projects.'
    );
    if (!e.recognition) continue;
    const r = e.recognition;
    assert(
      r.roles.every((role) => roleKey.safeParse(role).success),
      'Unknown profession for recognition.'
    );
    if (r.status === 'received') {
      assert(
        !/\b(?:pending|applied (?:for|to)|applicant|submitted|shortlisted|nominated|nominee|finalist|awaiting|declined|not awarded)\b/i.test(
          [e.title, e.organization, ...e.facts.map((f) => f.text)].join(' ')
        ),
        'The stated recognition may be a pending application, nomination or finalist result. Review its status.'
      );
    }
    if (['nominated', 'finalist'].includes(r.status))
      assert(
        !/\b(?:won|winner|received|awarded|recipient)\b/i.test(e.title + ' ' + e.organization) &&
          !e.facts.length,
        'A finalist or nomination may be listed by its precise stage only, never as an award received.'
      );
  }
  const ids = [
    ...result.entries.flatMap((e) => [e.id, ...e.facts.map((f) => f.id)]),
    ...result.languages.filter((l) => typeof l !== 'string').map((l) => l.id),
  ];
  assert(ids.length === distinct(ids).length, 'Profile IDs must be unique across entries and facts.');
  const text = JSON.stringify(result);
  assert(
    !hasSecret(text) && !guardText(text).length,
    'Profile contains prohibited directives or credentials.'
  );
  return result;
}
export function forProfession(profile, code) {
  const override = profile.byRole?.[code];
  if (!override) return profile;
  const { headline, summary, ...local } = override;
  const preferences = { ...profile.preferences, ...local };
  for (const field of ['hide', 'avoid'])
    preferences[field] = distinct([...profile.preferences[field], ...(local[field] || [])]);
  return {
    ...profile,
    headline: headline || profile.headline,
    summary: summary || profile.summary,
    preferences,
  };
}
export function currentSource(f, snapshots) {
  const ref = f.document ? 'document:' + f.document : f.project;
  return !ref || (Object.hasOwn(snapshots, ref) && snapshots[ref] === f.snapshot);
}
export function visibleRecognition(e, profile, snapshots = {}, receivedOnly = false) {
  const r = e.recognition,
    p = profile.preferences;
  return (
    e.kind === 'award' &&
    !!r &&
    r.allowed === 'resume' &&
    currentSource(r, snapshots) &&
    (r.status === 'received' || (!receivedOnly && ['finalist', 'nominated'].includes(r.status))) &&
    !p.hide.includes(e.id) &&
    !p.hide.includes(r.document) &&
    ![e.title, e.organization, e.location, e.dates].some((value) =>
      withheld(value,p.avoid)
    )
  );
}
export function visibleEntry(entry, profile) {
  const { hide, avoid } = profile.preferences;
  return (
    !hide.includes(entry.id) &&
    ![entry.title, entry.organization, entry.location, entry.dates].some((value) =>
      withheld(value,avoid)
    )
  );
}
export function eligibleFacts(profile, snapshots = {}) {
  const valid = (e, f) =>
    (e.kind !== 'award' || visibleRecognition(e, profile, snapshots, true)) &&
    !profile.preferences.hide.includes(f.id) &&
    f.allowed === 'resume' &&
    currentSource(f, snapshots) &&
    !profile.preferences.hide.includes(f.project || f.document) &&
    !withheld(f.project || f.document, profile.preferences.avoid) &&
    !withheld(f.text, profile.preferences.avoid) &&
    !f.skills.some((s) => withheld(s, profile.preferences.avoid));
  return profile.entries
    .filter((e) => visibleEntry(e, profile))
    .flatMap((entry) =>
      entry.facts.filter((f) => valid(entry, f)).map((f) => ({ ...f, entryId: entry.id, kind: entry.kind }))
    );
}
export function workHistory(profile, snapshots = {}) {
  const valid = new Set(eligibleFacts(profile, snapshots).map((f) => f.entryId));
  return profile.entries
    .filter(
      (e) => e.kind === 'employment' && visibleEntry(e, profile) && (!e.facts.length || valid.has(e.id))
    )
    .map(({ title, organization, dates, location }) => ({ title, organization, dates, location }));
}
