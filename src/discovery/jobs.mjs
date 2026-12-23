import { internshipTitle } from '../campaign/constraints.mjs';
import { canonical, skillCatalog, skillTerms } from '../campaign/domains.mjs';
import { structuredRows } from './structured.mjs';
import { z } from 'zod';
import { parse as parseCsv } from 'csv-parse/sync';
import { canonicalJobKey, normalizeUrl } from '../../vendor/career-ops/url-key.mjs';
import { decodeEntities } from '../../vendor/career-ops/providers/_html-entities.mjs';
import { htmlToText } from '../../vendor/career-ops/providers/_html-to-text.mjs';
import {
  assert,
  cleanPublicUrl,
  distinct,
  fold,
  guardText,
  hash,
  isoDate,
  key,
  now,
  parse,
  readSmall,
} from '../common/safety.mjs';
export const money = z
  .object({
    min: z.number().nonnegative(),
    max: z.number().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    period: z.enum(['hour', 'month', 'year']),
  })
  .strict()
  .refine((v) => v.min <= v.max && v.max > 0);
const short = z.string().trim().max(380);
export const question = z
  .object({
    label: z.string().trim().min(1).max(700),
    required: z.boolean().nullable().default(null),
    type: z
      .enum(['text', 'long', 'select', 'radio', 'number', 'date', 'checkbox', 'file', 'email', 'url'])
      .default('text'),
    options: z.array(short).max(100).default([]),
    limit: z.number().int().min(1).max(20000).optional(),
    protection: z.enum(['personal', 'location', 'hidden', 'unsupported', 'instruction']).optional(),
    when: z
      .strictObject({
        field: z.number().int().min(0).max(148),
        equals: z.union([z.string().min(1).max(380), z.boolean()]),
      })
      .optional(),
    group: z
      .object({
        kind: z.enum(['employment', 'education', 'project', 'language', 'award']),
        index: z.number().int().min(0).max(99),
      })
      .strict()
      .optional(),
    country: short.optional(),
    city: short.optional(),
    unit: short.optional(),
    currency: short.optional(),
  })
  .strict();
export const jobInput = z
  .object({
    url: z.string().max(3072),
    title: short.min(1),
    company: short.min(1),
    location: short.default(''),
    description: z.string().max(150000).default(''),
    country: short.default(''),
    workplace: short.default(''),
    employment: short.default(''),
    closes: z.string().refine(isoDate).optional(),
    posted: z.string().refine(isoDate).optional(),
    starts: z.string().refine(isoDate).optional(),
    ends: z.string().refine(isoDate).optional(),
    weeks: z.number().int().positive().max(520).optional(),
    pay: money.optional(),
    fields: z.array(question).max(150).default([]),
    requisition: short.optional(),
    status: z.enum(['open', 'unknown', 'closed']).default('unknown'),
    tenant: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_-]{0,71}$/)
      .optional(),
    letter: z.enum(['required', 'optional', 'none']).optional(),
    login: z
      .enum(['none', 'new', 'existing', 'email', 'captcha', 'mfa', 'google', 'microsoft', 'unknown'])
      .default('unknown'),
  })
  .strict();

const employmentAliases = new Map(
  Object.entries({
    fulltime: 'full_time',
    parttime: 'part_time',
    contractor: 'contract',
    contract: 'contract',
    temporary: 'temporary',
    internship: 'internship',
    intern: 'internship',
    stagiaire: 'internship',
    stage: 'internship',
  })
);
const workplaceAliases = new Map(
  Object.entries({ remote: 'remote', telecommute: 'remote', onsite: 'onsite', hybrid: 'hybrid' })
);
const normalizedLabel = (field, choices) =>
  choices.get(key(field).replace(/[\s_\u2010-\u2013-]+/g, '')) || fold(field);

const legacyId = (url) => {
  const identity = canonicalJobKey(url) || normalizeUrl(url);
  return identity ? hash(identity).slice(0, 24) : null;
};

// Greenhouse query IDs can be functional on a custom employer site, but
// cannot override a native posting on an unrelated ATS.
function nativeRoute(url) {
  const u = new URL(url);
  if (/^(?:jobs\.(?:eu\.)?lever\.co|jobs\.ashbyhq\.com|jobs\.smartrecruiters\.com|apply\.workable\.com|[\w-]+\.wd\d+\.myworkdayjobs\.com|[\w-]+\.jobs\.personio\.(?:de|com))$/i.test(u.hostname) && u.searchParams.has('gh_jid')) {
    u.searchParams.delete('gh_jid');
    return u.href;
  }
  return url;
}
const routeId=url=>legacyId(nativeRoute(url));
export { routeId as currentRouteId };

// A redacted URL can point at a board or at an entirely different job.
// Reveal it only when it still identifies the imported listing. This check
// also covers older records with no recoverable public routing parameters.
export function listingLink(job) {
  return job.id && job.url && routeId(job.url) === job.id ? job.url : null;
}
function postingRoute(input, url, id) {
  if (input === url || routeId(url) === id) return url;
  const link = new URL(url);
  const seen = new Set();
  for (const [k, v] of new URL(input).searchParams) {
    if ((k === 'vacancyNo' && /^VN[0-9]{1,12}$/.test(v)) ||
        (k === 'ats' && v === 'successfactors') || (k === 'team' && v === 'STDNT')) {
      if (seen.has(k)) return url;
      seen.add(k);
      link.searchParams.append(k, v);
    }
  }
  return seen.size && routeId(link.href) === id ? link.href : url;
}

export function normalize(input, { provider = 'import', seenAt = now(), synthetic = false } = {}) {
  const raw = parse(jobInput, input, 'listing');
  assert(!raw.starts || !raw.ends || raw.starts <= raw.ends, 'Inconsistent posting dates.');
  for (const [i, f] of raw.fields.entries())
    if (f.when) assert(f.when.field < i, 'A conditional field must follow its controlling field.');
  const url = cleanPublicUrl(nativeRoute(raw.url));
  const separated = decodeEntities(raw.description)
    .replace(/<li(?=[\s>])/gi, ' • <li')
    .replace(/<br\s*\/?>/gi, '\n');
  const visible = htmlToText(separated) || '';
  const description = fold(visible);
  const warnings = distinct(
    [
      raw.title,
      raw.company,
      raw.description,
      description,
      raw.location,
      raw.country,
      raw.workplace,
      raw.employment,
      raw.requisition,
      raw.tenant,
      ...raw.fields.flatMap((f) => [
        f.label,
        f.country,
        f.city,
        f.unit,
        f.currency,
        f.when?.equals,
        ...f.options,
      ]),
    ].flatMap((s) => guardText(s || ''))
  );
  assert(!warnings.includes('credential-like content'), 'Refusing possible secret in listing.');
  // Hash the original functional identity: redacting unknown query keys must not merge unrelated jobs.
  const id = routeId(raw.url);
  assert(id, 'Listing requires a stable public URL.');
  const item = {
    ...raw,
    employment: normalizedLabel(raw.employment, employmentAliases),
    workplace: normalizedLabel(raw.workplace, workplaceAliases),
    title: fold(raw.title),
    company: fold(raw.company),
    location: fold(raw.location),
    url,
    description,
  };
  return {
    ...item,
    ...(legacyId(raw.url)!==id && {previousRoute:legacyId(raw.url)}),
    id,
    // Route selectors are covered by id. Preserve the content version for
    // previously reviewed records, including existing holds and receipts.
    url: postingRoute(raw.url, url, id),
    version: hash(item).slice(0, 20),
    provider,
    seenAt,
    synthetic,
    warnings,
  };
}

import { employerRows } from './feeds.mjs';
export function importListings(path, approvedOrigin) {
  const text = readSmall(path, 40_000_000)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  if (/\.(xml|atom|rss|html?)$/i.test(path)) return employerRows(text, approvedOrigin).map(row=>normalize(row,{provider:'employer-feed'}));
  let rows;
  try {
    rows = path.toLowerCase().endsWith('.txt')
      ? text
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((url) => ({
            url,
            company: new URL(cleanPublicUrl(url)).hostname,
            title: 'Unverified link',
            status: 'unknown',
          }))
      : path.toLowerCase().endsWith('.csv')
        ? parseCsv(text, {
            columns: true,
            skip_empty_lines: true,
            max_record_size: 200000,
            trim: true,
            cast: false,
          })
        : JSON.parse(text);
  } catch {
    throw new Error('Expected a JSON array, CSV with column headers or a TXT list of public HTTPS links.');
  }
  const structured = path.toLowerCase().endsWith('.jsonld');
  if (structured) rows = structuredRows(rows);
  assert(
    Array.isArray(rows) && rows.length > 0 && rows.length <= 10000,
    'Supply between 1 and 10,000 postings.'
  );
  return rows.map((r, i) => {
    try {
      return normalize(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')), {
        provider: structured ? 'jsonld' : 'import',
      });
    } catch (err) {
      throw new Error('Posting ' + (i + 1) + ': ' + err.message);
    }
  });
}

// A richer public read must not collide with the identical list item.
// A thinner follow-up cannot renew the age of fields it did not check.
export function enrichmentDirection(previous, next) {
  if (
    previous.provider !== next.provider ||
    previous.synthetic ||
    next.synthetic ||
    previous.status !== 'open' ||
    next.status !== 'open' ||
    previous.warnings.length ||
    next.warnings.length
  )
    return 0;
  const extra =
    previous.provider === 'greenhouse'
      ? 'fields'
      : previous.provider === 'smartrecruiters'
        ? 'description'
        : null;
  if (!extra || !!previous[extra].length === !!next[extra].length) return 0;
  const signature = ({ version, seenAt, [extra]: omit, ...rest }) => hash(rest);
  if (signature(previous) !== signature(next)) return 0;
  if (previous[extra].length || Date.parse(previous.seenAt) > Date.parse(next.seenAt)) return -1;
  return 1;
}

export function uniqueListings(rows) {
  const jobs = new Map(),
    repeated = [];
  for (const item of rows) {
    const existing = jobs.get(item.id);
    if (!existing) jobs.set(item.id, item);
    else {
      const changed = existing.version !== item.version;
      repeated.push({ id: item.id, changed });
      if (changed) {
        // Never silently choose between conflicting applications that happen to share a URL.
        const fuller = item.description.length > existing.description.length ? item : existing;
        jobs.set(item.id, {
          ...fuller,
          warnings: distinct([
            ...existing.warnings,
            ...item.warnings,
            'conflicting copies of the same listing',
          ]),
        });
      }
    }
  }
  return { jobs: [...jobs.values()], repeated };
}

export function titleMatches(title, phrase) {
  const term = key(phrase);
  if (!term) return false;
  if (['intern','internship','internships','stage','stagiaire'].includes(term)) return internshipTitle(title);
  const aliases = {
    pm: /\b(?:apm|product manage(?:rs?|ment)|chef de produit)\b/i,
    'product manager': /\b(?:apm|product manage(?:rs?|ment)|chef de produit)\b/i,
    'product management': /\b(?:apm|product manage(?:rs?|ment)|chef de produit)\b/i,
    'software engineer': /\b(?:swe|software engineer(?:ing|s)?|ingénieur logiciel)\b/i,
    'software engineering': /\b(?:swe|software engineer(?:ing|s)?|ingénieur logiciel)\b/i,
    swe: /\b(?:swe|software engineer(?:ing|s)?|ingénieur logiciel)\b/i,
    ml: /\b(?:ml|machine learning|apprentissage automatique)\b/i,
    'machine learning': /\b(?:ml|machine learning|apprentissage automatique)\b/i,
    fullstack: /\bfull[ -]?stack\b/i,
    'full stack': /\bfull[ -]?stack\b/i,
    ai: /\b(?:ai|artificial intelligence|intelligence artificielle)\b/i,
    backend: /\bback[ -]?end\b/i,
    frontend: /\bfront[ -]?end\b/i,
  };
  if (term === 'pm' && /\bPM\b/i.test(title.replace(/\b\d{1,2}(?::\d\d)?\s*pm\b/gi, ''))) return true;
  if (Object.hasOwn(aliases, term)) return aliases[term].test(title);
  if (['java','rust','scala','data','react','sql','marketing'].includes(term) || term.length < 4) {
    const quoted = term.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    return new RegExp('(?<![\\p{L}\\p{N}+#])' + quoted + '(?![\\p{L}\\p{N}+#])', 'iu').test(title);
  }
  return key(title).includes(term);
}
// Resolve catalog aliases and nested terms once per description. Ordinary
// keywords (e.g. an industry or employer term) remain literal, local searches.
export function keywordFilter(terms) {
  const skills = new Set(terms.map(canonical).filter(s => skillCatalog.includes(s)));
  const words = terms.filter(t => !skills.has(canonical(t)));
  return job => {
    const text = job.title + ' ' + job.description;
    return words.some(word=>titleMatches(text,word)) ||
      (skills.size > 0 && skillTerms(text).some(s => skills.has(s)));
  };
}
export function findListings(jobs, { query = '', limit = 100 } = {}) {
  const phrases = query.split('|').map(key).filter(Boolean);
  return jobs
    .filter((j) => !phrases.length || phrases.some((p) => titleMatches(j.title, p)))
    .slice(0, limit);
}
