import { boardPlan, ashbySlug } from './plan.mjs';
import { greenhouseQuestions, questionBoard } from './questions.mjs';
import { z } from 'zod';
import { assert, parse, now, guardText, fold, safeMessage } from '../common/safety.mjs';
import { normalize, uniqueListings, findListings } from './jobs.mjs';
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

export const LIVE = ['greenhouse', 'lever', 'ashby', 'smartrecruiters'];
export const PROVIDERS = [...LIVE, 'workday', 'icims', 'bamboohr', 'workable', 'successfactors', 'ukg'];
export const boardSchema = z
  .object({
    provider: z.enum(PROVIDERS),
    board: z.string().max(91).regex(ashbySlug),
    company: z.string().trim().min(1).max(120),
    site: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/)
      .optional(),
    origin: z.string().max(200).optional(),
  })
  .strict()
  .refine(
    (s) => s.provider === 'ashby' || !s.board.includes('.'),
    'Dotted names are limited to Ashby boards.'
  );

function config(spec) {
  const { board, company, provider, origin, site } = parse(boardSchema, spec, 'board');
  assert(!guardText(company).length, 'Unsafe company name.');
  const base = {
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
    assert(!LIVE.includes(provider), 'Online board URLs cannot be overridden.');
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
  let rows;
  if (LIVE.includes(p)) {
    const implementation = { greenhouse, lever, ashby, smartrecruiters }[p];
    const data =
      p === 'ashby' && Array.isArray(document?.jobs)
        ? { ...document, jobs: document.jobs.filter((j) => j?.isListed !== false) }
        : document;
    // A provider may parse the supplied page but cannot request another URL.
    let used = false;
    rows = await implementation.fetch(entry, {
      offline: true,
      maxPages: 1,
      info: () => {},
      fetchJson: async () => {
        assert(!used, 'This snapshot requires more than one page.');
        used = true;
        return data;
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
  const jobs = [],
    failures = [];
  const contents =
    p === 'greenhouse' && Array.isArray(document?.jobs)
      ? new Map(document.jobs.map((r) => [r?.absolute_url, r?.content]))
      : new Map();
  for (const [index, r] of rows.entries()) {
    try {
      // Some upstream adapters annualize hourly pay; only preserve a known original
      // period here. Never decide an hourly cutoff from a converted annual number.
      let pay;
      if (p === 'lever' && r.salary && r.externalId != null) {
        const original = document.find((j) => String(j?.id) === r.externalId)?.salaryRange;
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
      const when = Number.isFinite(r.postedAt)
        ? new Date(r.postedAt).toISOString().slice(0, 10)
        : undefined;
      jobs.push(
        normalize(
          {
            company,
            title: r.title,
            url: r.url,
            description: contents.get(r.url) || r.description || '',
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
  return { jobs, failures };
}

// Public network operations share this transport. No application endpoint,
// profile data, auth header, dynamic redirect, browser cookie or tool-provided URL.
export function boardURL(spec, page = 0) {
  config(spec);
  assert(Number.isInteger(page) && page >= 0 && page < 10, 'Page out of range.');
  const slug = spec.board;
  switch (spec.provider) {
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
async function download(url) {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(18000),
    headers: { Accept: 'application/json', 'User-Agent': 'Sprintflare/0.1 (public job board reader)' },
  });
  assert(response.ok, 'Board returned HTTP ' + response.status + '. Not retried.');
  const bytes = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    assert(size < 24 * 1024 * 1024, 'Board exceeded the response budget.');
    bytes.push(part);
  }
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

export async function scanBoards(
  specs,
  { query = '', limit = 100, pages = 2, details = 0, questionSets = 0 } = {},
  read = download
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
  assert(
    Number.isInteger(details) && details >= 0 && details <= 10,
    'Allow at most 10 SmartRecruiters detail reads.'
  );
  assert(
    Number.isInteger(questionSets) && questionSets >= 0 && questionSets <= 10,
    'Allow at most 10 public question schema reads.'
  );
  const boardResults = [],
    collected = [];
  for (const spec of specs) {
    const report = {
      provider: spec.provider,
      board: spec.board,
      requests: 0,
      found: 0,
      rejected: 0,
      partial: false,
    };
    const observed = now();
    try {
      for (let page = 0; page < pages; page++) {
        const url = boardURL(spec, page);
        if (boardResults.length || page) await new Promise((r) => setTimeout(r, 300));
        report.requests++;
        const body = await read(url);
        const parsed = await replayBoard(spec, body, { seenAt: observed, listed: true });
        collected.push(...parsed.jobs);
        report.found += parsed.jobs.length;
        report.rejected += parsed.failures.length;
        const more =
          spec.provider === 'lever'
            ? body.length === 100
            : spec.provider === 'smartrecruiters' &&
              body.content.length === 100 &&
              (!Number.isFinite(body.totalFound) || (page + 1) * 100 < body.totalFound);
        if (!more) break;
        if (page + 1 === pages) report.partial = true;
      }
    } catch (err) {
      report.error = safeMessage(err);
      report.partial = true;
    }
    boardResults.push(report);
  }
  const { jobs, repeated } = uniqueListings(collected);
  const selected = findListings(jobs, { query: fold(query), limit });
  const enrichment = { requests: 0, verified: 0, failed: 0 };
  for (const [i, job] of selected.entries()) {
    if (enrichment.requests >= details) break;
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
        String(data?.id) === id && data.active !== false && data.visibility !== 'PRIVATE',
        'Detail no longer public.'
      );
      const body = extractDescription(data);
      assert(body && !guardText(body).length, 'Missing or unsafe detail.');
      const { id: old, version, warnings, provider, seenAt, synthetic, ...raw } = job;
      selected[i] = normalize({ ...raw, description: body }, { provider, seenAt, synthetic });
      enrichment.verified++;
    } catch {
      enrichment.failed++;
      break;
    }
  }
  const schemas = { requests: 0, verified: 0, failed: 0 };
  for (const [i, job] of selected.entries()) {
    if (schemas.requests >= questionSets) break;
    const target = questionBoard(job, specs);
    if (!target) continue;
    await new Promise((r) => setTimeout(r, 400));
    schemas.requests++;
    try {
      selected[i] = greenhouseQuestions(job, await read(target.url), specs);
      schemas.verified++;
    } catch {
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
    matched: findListings(jobs, { query, limit: 10000 }).length,
    duplicates: repeated.length,
    selected: selected.length,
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
    note: 'Public SimplifyJobs list. Verify each lead with the employer. No private Simplify service was accessed.',
  };
}
export async function discoverLeads(list, options = {}, read = download) {
  assert(Object.hasOwn(lists, list), 'Choose internships or graduates.');
  return readLeadList(await read(lists[list]), options);
}
