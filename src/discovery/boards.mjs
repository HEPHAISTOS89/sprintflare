import { workdayRoot, readWorkday } from './workday-public.mjs';
import { boardPlan, ashbySlug } from './plan.mjs';
import { greenhouseQuestions, questionBoard } from './questions.mjs';
import { disclosed, publicRows } from './public-row.mjs';
import { z } from 'zod';
import { assert, parse, now, guardText, fold, safeMessage } from '../common/safety.mjs';
import { normalize, uniqueListings, findListings, keywordFilter } from './jobs.mjs';
import greenhouse from '../../vendor/career-ops/providers/greenhouse.mjs';
import lever from '../../vendor/career-ops/providers/lever.mjs';
import ashby from '../../vendor/career-ops/providers/ashby.mjs';
import smartrecruiters, { extractDescription } from '../../vendor/career-ops/providers/smartrecruiters.mjs';
import {
  parseWorkdayResponse,
  locationsFromDetail,
  postedAtFromDetail,
} from '../../vendor/career-ops/providers/workday.mjs';
import { parseBambooHRResponse } from '../../vendor/career-ops/providers/bamboohr.mjs';
import { parseWorkableWidget } from '../../vendor/career-ops/providers/workable.mjs';
import { parseIcimsSearchPage } from '../../vendor/career-ops/providers/icims.mjs';
import { parseCsbJobs } from '../../vendor/career-ops/providers/successfactors.mjs';
import { parseListPage } from '../../vendor/career-ops/providers/ultipro.mjs';

import { personioRows } from './feeds.mjs';
const feeds = ['greenhouse', 'lever', 'ashby', 'smartrecruiters'];
export const LIVE = [...feeds, 'workable', 'workday'];
export const PROVIDERS = [...LIVE, 'icims', 'bamboohr', 'successfactors', 'ukg'];
export const boardSchema = z
  .object({
    provider: z.enum([...PROVIDERS, 'personio']),
    region: z.enum(['de','com']).optional(),
    language: z.enum(['en','de','fr','es','it','nl']).optional(),
    board: z.string().max(91).regex(ashbySlug),
    company: z.string().trim().min(1).max(120),
    site: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/)
      .optional(),
    shard: z
      .string()
      .regex(/^wd[1-9][0-9]{0,2}$/)
      .optional(),
    origin: z.string().max(200).optional(),
    only: z
      .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/))
      .min(1)
      .max(100)
      .optional(),
  })
  .strict()
  .refine(
    (s) => s.provider === 'ashby' || !s.board.includes('.'),
    'Dotted names are limited to Ashby boards.'
  );

function config(spec) {
  const { board, company, provider, origin, site } = parse(boardSchema, spec, 'board');
  assert(
    !spec.only ||
      (LIVE.includes(provider) &&
        new Set(spec.only).size === spec.only.length &&
        (provider !== 'smartrecruiters' || spec.only.every((id) => /^[0-9]{3,25}$/.test(id))) &&
        (provider !== 'greenhouse' || spec.only.every((id) => /^[0-9]{1,20}$/.test(id)))),
    'Use unique public posting references for a supported board.'
  );
  assert(provider === 'personio' || (!spec.region && !spec.language), 'Unsupported board region or language.');
  if (provider === 'personio') assert(!origin && !site && /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(board), 'Invalid Personio tenant.');
  assert(!spec.shard || provider === 'workday', 'Only Workday has a shard.');
  assert(!guardText(company).length, 'Unsafe company name.');
  const base = {
    personio:'https://'+board+'.jobs.personio.'+(spec.region || 'de'),
    greenhouse: 'https://job-boards.greenhouse.io/' + board,
    lever: 'https://jobs.lever.co/' + board,
    ashby: 'https://jobs.ashbyhq.com/' + board,
    smartrecruiters: 'https://careers.smartrecruiters.com/' + board,
    workday: 'https://' + board + '.wd5.myworkdayjobs.com',
    bamboohr: 'https://' + board + '.bamboohr.com',
    workable: 'https://apply.workable.com/' + board,
    icims: 'https://careers-' + board + '.icims.com',
    successfactors: 'https://' + board + '.jobs.hr.cloud.sap',
    ukg: 'https://recruiting.ultipro.com',
  }[provider];
  if (origin) {
    assert(!feeds.includes(provider) && !spec.shard, 'Online board URLs cannot be overridden.');
    assert(
      /^https:\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/.test(origin),
      'Invalid offline origin.'
    );
  }
  const host = origin || base;
  return {
    name: company,
    host,
    careers_url: host + (provider === 'workday' ? '/' + (site || 'External') : ''),
  };
}

// Each shape has its own affirmative test. A missing array is not an empty board.
export async function replayBoard(
  spec,
  document,
  { seenAt = now(), synthetic = false, listed = false } = {}
) {
  const entry = config(spec);
  const { provider: p, board, company } = spec;
  const failures = [];
  let hidden = 0;
  if (feeds.includes(p) || p === 'workable') {
    const filtered = publicRows(p, document, failures);
    document = filtered.doc;
    hidden = filtered.hidden;
  }
  let rows;
  if (p === 'personio') rows = personioRows(document, entry.host, failures);
  else if (feeds.includes(p)) {
    const implementation = { greenhouse, lever, ashby, smartrecruiters }[p];
    // A provider may parse the supplied page but cannot request another URL.
    let used = false;
    rows = await implementation.fetch(entry, {
      offline: true,
      maxPages: 1,
      info: () => {},
      fetchJson: async () => {
        assert(!used, 'This snapshot requires more than one page.');
        used = true;
        return document;
      },
    });
  } else if (p === 'workday' && document?.jobPostingInfo) {
    const info = document.jobPostingInfo;
    const path = info.externalUrl;
    assert(
      typeof path === 'string' &&
        new URL(path).origin === new URL(entry.host).origin &&
        new URL(path).pathname.includes('/job/'),
      'Workday snapshot does not match the configured board.'
    );
    rows = [
      {
        title: info.title,
        url: path,
        description: info.jobDescription || '',
        location: locationsFromDetail(document),
        postedAt: postedAtFromDetail(document),
        requisitionId: info.jobReqId,
      },
    ];
  } else if (p === 'workday') {
    assert(Array.isArray(document?.jobPostings), 'Expected public jobPostings list.');
    rows = parseWorkdayResponse(document, entry);
  } else if (p === 'bamboohr') rows = parseBambooHRResponse(document, company, entry.host);
  else if (p === 'workable') {
    assert(Array.isArray(document?.jobs), 'Expected public widget jobs.');
    rows = parseWorkableWidget(document, company, board);
  } else if (p === 'icims') {
    assert(
      typeof document === 'string' && document.includes('iCIMS_JobCardItem'),
      'Expected an iCIMS search page with cards.'
    );
    rows = parseIcimsSearchPage(document, entry.host, company);
  } else if (p === 'successfactors') {
    assert(Array.isArray(document?.jobSearchResult), 'Expected a public CSB result set.');
    rows = parseCsbJobs(document, { origin: entry.host }, 'en_US');
  } else {
    assert(spec.site && spec.origin, 'UKG requires the board ID (site) and public origin.');
    rows = parseListPage(document, {
      companyName: company,
      origin: entry.host,
      tenant: board,
      boardId: spec.site,
    }).jobs;
  }
  const jobs = [];
  for (const [index, r] of rows.entries()) {
    try {
      // Some upstream adapters annualize hourly pay; only preserve a known original
      // period here. Never decide an hourly cutoff from a converted annual number.
      let pay;
      if (p === 'lever' && r.externalId != null) {
        const raw = document[index];
        assert(
          raw?.hostedUrl === r.url && String(raw.id) === String(r.externalId),
          'Mismatched compensation row.'
        );
        const original = raw.salaryRange;
        const period = { 'per-hour-wage': 'hour', 'per-month-salary': 'month', 'per-year-salary': 'year' }[
          original?.interval
        ];
        if (
          period &&
          original?.max > 0 &&
          original?.min >= 0 &&
          original?.currency &&
          original.min <= original.max
        ) {
          pay = { min: original.min, max: original.max, currency: original.currency, period };
        }
      }
      const when = Number.isFinite(r.postedAt) ? new Date(r.postedAt).toISOString().slice(0, 10) : undefined;
      // Keying content by URL loses evidence when two copies disagree.
      const original = p === 'greenhouse' ? document.jobs[index] : undefined;
      if (p === 'greenhouse') assert(original?.absolute_url === r.url, 'Mismatched description row.');
      jobs.push(
        normalize(
          {
            company,
            title: r.title,
            url: r.url,
            description: original?.content || r.description || '',
            location: r.location || '',
            country: r.country || '',
            employment: r.employmentType || '',
            workplace: r.workplaceType || '',
            posted: when,
            pay,
            status: listed ? 'open' : 'unknown',
            requisition: r.requisitionId == null ? undefined : String(r.requisitionId),
          },
          { provider: p, seenAt, synthetic }
        )
      );
    } catch {
      failures.push({ index, reason: 'Rejected incomplete or unsafe row' });
    }
  }
  return { jobs, failures, hidden };
}

// Public network operations share this transport. No application endpoint,
// profile data, auth header, dynamic redirect, browser cookie or tool-provided URL.
export function boardURL(spec, page = 0) {
  assert(Number.isInteger(page) && page>=0 && page<10,'Page out of range.');
  return pageURL(spec,page);
}
function pageURL(spec,page){
  config(spec);
  assert(Number.isInteger(page) && page >= 0 && page < 1000, 'Page out of range.');
  const slug = spec.board;
  switch (spec.provider) {
    case 'personio': return config(spec).host + '/xml' + (spec.language ? '?language='+spec.language : '');
    case 'workday':
      return workdayRoot(spec) + '/robots.txt';
    case 'workable':
      assert(!spec.origin && !spec.site, 'Online board URLs cannot be overridden.');
      return 'https://apply.workable.com/api/v1/widget/accounts/' + slug + '?details=true';
    case 'greenhouse':
      return 'https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs?content=true';
    case 'ashby':
      return 'https://api.ashbyhq.com/posting-api/job-board/' + slug + '?includeCompensation=true';
    case 'lever':
      return 'https://api.lever.co/v0/postings/' + slug + '?mode=json&skip=' + page * 100 + '&limit=100';
    case 'smartrecruiters':
      return (
        'https://api.smartrecruiters.com/v1/companies/' +
        slug +
        '/postings?limit=100&offset=' +
        page * 100 +
        '&status=PUBLIC'
      );
    default:
      throw new Error('This provider is snapshot-only; no network request was made.');
  }
}
export async function download(url, format = 'json') {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(18000),
    headers: {
      Accept: format === 'text' ? 'text/plain, application/xml, text/html' : 'application/json',
      'User-Agent': 'Sprintflare/0.1 (public job board reader)',
    },
  });
  assert(response.ok, 'Board returned HTTP ' + response.status + '. Not retried.');
  const bytes = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    assert(size < (format === 'text' ? 6 : 24) * 1024 * 1024, 'Board exceeded the response budget.');
    bytes.push(part);
  }
  if (format === 'text') return Buffer.concat(bytes).toString('utf8');
  try {
    return JSON.parse(Buffer.concat(bytes).toString('utf8'));
  } catch {
    throw new Error('The board did not return JSON.');
  }
}
// Same bounded GET and identity check as discovery, without re-reading a full board.
export async function readPublicForm(job, boards) {
  const source = questionBoard(job, boards);
  assert(source, 'No authorized public question source for this posting.');
  return greenhouseQuestions(job, await download(source.url), boards);
}

// Identifiers from already validated provider URLs, not title-based guesses.
// Restrict the feed before taking a limit, fetching a schema or ingesting a job.
function selectedPosting(job, spec) {
  if (!spec.only) return true;
  const u = new URL(job.url);
  if (spec.provider === 'greenhouse') return !!questionBoard(job, [spec]);
  if (spec.provider === 'smartrecruiters') {
    const match = u.pathname.match(/^\/([^/]+)\/([0-9]{3,25})(?:-[^/]*)?\/?$/);
    return (
      u.hostname === 'jobs.smartrecruiters.com' && match?.[1] === spec.board && spec.only.includes(match[2])
    );
  }
  if (spec.provider === 'workable') {
    const match = u.pathname.match(/^\/(?:([^/]+)\/)?j\/([A-Za-z0-9_-]+)\/?$/);
    return (
      u.hostname === 'apply.workable.com' &&
      !!match &&
      (!match[1] || match[1] === spec.board) &&
      spec.only.includes(match[2])
    );
  }
  const [board, id, ...extra] = u.pathname.replace(/\/$/, '').slice(1).split('/');
  const host = spec.provider === 'lever' ? 'jobs.lever.co' : 'jobs.ashbyhq.com';
  return u.origin === 'https://' + host && board === spec.board && !extra.length && spec.only.includes(id);
}

export async function scanBoards(
  specs,
  { query = '', keywords = '', limit = 100, pages = 2, offset = 0, details = 0, questionSets = 0 } = {},
  read = download,
  paused = new Set()
) {
  assert(Array.isArray(specs) && specs.length > 0 && specs.length <= 25, 'Provide 1–25 boards.');
  assert(
    Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 10000 &&
      Number.isInteger(pages) &&
      pages >= 1 &&
      pages <= 10,
    'Invalid board budget.'
  );
  assert(Number.isInteger(details) && details >= 0 && details <= 10, 'Allow at most 10 public detail reads.');
  assert(
    Number.isInteger(questionSets) && questionSets >= 0 && questionSets <= 10,
    'Allow at most 10 public question schema reads.'
  );
  assert(typeof keywords === 'string' && keywords.length <= 180, 'Invalid local keyword filter.');
  const terms = keywords.split('|').map(fold).filter(Boolean);
  let remaining = details;
  const boardResults = [],
    collected = [];
  for (const spec of specs) {
    const report = {
      provider: spec.provider,
      board: spec.board,
      requests: 0,
      found: 0,
      rejected: 0,
      hidden: 0,
      partial: false,
    };
    if (paused.has(spec.provider)) {
      boardResults.push({
        ...report,
        partial: true,
        throttled: true,
        error: 'Provider paused after HTTP 429. Not retried.',
      });
      continue;
    }
    const scopedRead = async (...args) => {
      try {
        return await read(...args);
      } catch (err) {
        if (err?.status === 429 || /HTTP 429\b/.test(err?.message)) {
          paused.add(spec.provider);
          report.throttled = true;
        }
        throw err;
      }
    };
    const observed = now();
    try {
      if (spec.provider === 'workday') {
        boardURL(spec);
        const found = await readWorkday(spec, query, remaining, scopedRead, report, observed, offset);
        collected.push(...found);
        remaining -= Math.max(0, report.requests - 2);
        boardResults.push(report);
        continue;
      }
      for (let page = offset; page < offset + pages; page++) {
        const url = pageURL(spec, page);
        if (boardResults.length || page) await new Promise((r) => setTimeout(r, 300));
        report.requests++;
        const body = await scopedRead(url, spec.provider === 'personio' ? 'text' : 'json');
        const parsed = await replayBoard(spec, body, { seenAt: observed, listed: true });
        const included = parsed.jobs.filter((job) => selectedPosting(job, spec));
        collected.push(...included);
        report.found += included.length;
        report.rejected += parsed.failures.length;
        report.hidden += parsed.hidden;
        const more =
          spec.provider === 'lever'
            ? body.length === 100
            : spec.provider === 'smartrecruiters' &&
              body.content.length === 100 &&
              (!Number.isFinite(body.totalFound) || (page + 1) * 100 < body.totalFound);
        if (!more) break;
        if (page + 1 === offset + pages) {report.partial = true; if(page<999)report.next=page+1;}
      }
    } catch (err) {
      report.error = safeMessage(err);
      report.partial = true;
    }
    if (report.rejected) report.partial = true;
    boardResults.push(report);
  }
  const { jobs, repeated } = uniqueListings(collected);
  const candidates = findListings(jobs, { query: fold(query), limit: jobs.length });
  const pool = terms.length ? candidates : candidates.slice(0, limit);
  const enrichment = { requests: 0, verified: 0, failed: 0 };
  for (const [i, job] of pool.entries()) {
    if (enrichment.requests >= remaining || paused.has('smartrecruiters')) break;
    if (job.provider !== 'smartrecruiters' || job.description || job.warnings.length) continue;
    const url = new URL(job.url);
    const path = url.pathname.match(/^\/([A-Za-z0-9_-]{1,90})\/([0-9]{3,25})(?:-|$)/);
    if (
      url.hostname !== 'jobs.smartrecruiters.com' ||
      !path ||
      !specs.some((s) => s.provider === 'smartrecruiters' && s.board === path[1])
    )
      continue;
    const [, board, id] = path;
    await new Promise((r) => setTimeout(r, 400));
    enrichment.requests++;
    try {
      const data = await read('https://api.smartrecruiters.com/v1/companies/' + board + '/postings/' + id);
      assert(
        String(data?.id) === id &&
          disclosed(data) &&
          (!data.name || fold(data.name) === job.title) &&
          (!data.refNumber || !job.requisition || String(data.refNumber) === job.requisition),
        'Detail no longer public.'
      );
      const body = extractDescription(data);
      assert(body && !guardText(body).length, 'Missing or unsafe detail.');
      const { id: old, version, warnings, provider, seenAt, synthetic, ...raw } = job;
      pool[i] = normalize({ ...raw, description: body }, { provider, seenAt, synthetic });
      enrichment.verified++;
    } catch (err) {
      if (err?.status === 429 || /HTTP 429\b/.test(err?.message)) paused.add('smartrecruiters');
      else if (err?.message === 'Detail no longer public.' || /HTTP (?:404|410)\b/.test(err?.message)) {
        pool[i] = { ...job, warnings: [...job.warnings, 'Public detail unavailable or identity changed'] };
      }
      enrichment.failed++;
      break;
    }
  }
  const matches = terms.length ? pool.filter(keywordFilter(terms)) : candidates;
  const selected = terms.length ? matches.slice(0, limit) : pool;
  const schemas = { requests: 0, verified: 0, failed: 0 };
  for (const [i, job] of selected.entries()) {
    if (schemas.requests >= questionSets || paused.has('greenhouse')) break;
    const target = questionBoard(job, specs);
    if (!target) continue;
    await new Promise((r) => setTimeout(r, 400));
    schemas.requests++;
    try {
      const detail = greenhouseQuestions(job, await read(target.url), specs);
      assert(!job.description || detail.description === job.description, 'Posting changed during discovery.');
      selected[i] = detail;
      schemas.verified++;
    } catch (err) {
      if (err?.status === 429 || /HTTP 429\b/.test(err?.message)) paused.add('greenhouse');
      else if (!/HTTP (?:5\d\d|403)\b/.test(err?.message))
        selected[i] = {
          ...job,
          warnings: [...job.warnings, 'Public question schema or identity not verified'],
        };
      schemas.failed++;
      break;
    }
  }
  return {
    jobs: selected,
    boards: boardResults,
    enrichment,
    schemas,
    unique: jobs.length,
    matched: matches.length,
    truncated: matches.length > limit,
    incompleteDescriptions: pool.filter((j) => !j.description).length,
    duplicates: repeated.length,
    selected: selected.length,
    paused: [...paused],
  };
}

// A public list is a source of leads, not proof of availability, eligibility,
// sponsorship, or an employer's requirements. Do not distribute its contents.
const lists = {
  internships:
    'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json',
  graduates:
    'https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json',
};
export function readLeadList(rows, { query = '', limit = 100, seenAt = now() } = {}) {
  assert(Array.isArray(rows) && rows.length <= 50000, 'Expected a bounded SimplifyJobs list.');
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 10000, 'Choose 1 to 10,000 leads.');
  const leads = [];
  let hiddenOrInactive = 0,
    rejected = 0;
  for (const row of rows) {
    if (!row || row.active !== true || row.is_visible !== true) {
      hiddenOrInactive++;
      continue;
    }
    try {
      assert(
        Array.isArray(row.locations) && row.locations.every((l) => typeof l === 'string'),
        'Invalid locations.'
      );
      const dates =
        Number.isSafeInteger(row.date_posted) && row.date_posted > 0
          ? new Date(row.date_posted * 1000).toISOString().slice(0, 10)
          : undefined;
      leads.push(
        normalize(
          {
            url: row.url,
            company: row.company_name,
            title: row.title,
            location: row.locations.join(' · '),
            status: 'unknown',
            posted: dates,
          },
          { provider: 'simplify-list', seenAt }
        )
      );
    } catch {
      rejected++;
    }
  }
  const { jobs, repeated } = uniqueListings(leads);
  const matches = findListings(jobs, { query, limit: 50000 });
  return {
    jobs: matches.slice(0, limit),
    boardPlan: boardPlan(matches.slice(0, limit)),
    total: rows.length,
    hiddenOrInactive,
    rejected,
    duplicates: repeated.length,
    matched: matches.length,
    truncated: matches.length > limit,
    note: 'Public SimplifyJobs list. Verify each lead with the employer. No private Simplify service was accessed.',
  };
}
export async function discoverLeads(list, options = {}, read = download) {
  assert(Object.hasOwn(lists, list), 'Choose internships or graduates.');
  return readLeadList(await read(lists[list]), options);
}
