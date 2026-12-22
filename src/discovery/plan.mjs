import { assert, key, guardText } from '../common/safety.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const slug = /^[A-Za-z0-9][A-Za-z0-9_-]{0,90}$/;
export const ashbySlug = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/;

// An untrusted listing is never a network grant. Recognize only specific
// public link shapes. No fetch, redirect, job data or path in a suggestion.
function locate(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash)
    return null;
  const { hostname: host } = url;
  const parts = url.pathname.replace(/\/$/, '').slice(1).split('/');
  const [board, id, last] = parts;
  if (
    host === 'jobs.ashbyhq.com' &&
    board.length <= 91 &&
    ashbySlug.test(board) &&
    uuid.test(id) &&
    (parts.length === 2 || (parts.length === 3 && last === 'application'))
  )
    return { provider: 'ashby', board };
  const wd = host.match(/^([a-z0-9][a-z0-9-]{0,61}[a-z0-9])\.(wd[1-9][0-9]{0,2})\.myworkdayjobs\.com$/);
  if (wd) {
    const [site, job, city, role, ...extra] = /^[a-z]{2}-[a-z]{2}$/i.test(board) ? parts.slice(1) : parts;
    if (site && slug.test(site) && job === 'job' && city && role && !extra.length && /_[a-z0-9-]+$/i.test(role))
      return { provider: 'workday', board: wd[1], shard: wd[2], site };
  }
  if (!slug.test(board)) return null;
  if (host === 'apply.workable.com' && id === 'j' && /^[a-z0-9]{6,24}$/i.test(last || '') &&
      (parts.length === 3 || (parts.length === 4 && parts[3] === 'apply')))
    return { provider: 'workable', board };
  if (
    ['job-boards.greenhouse.io', 'boards.greenhouse.io'].includes(host) &&
    parts.length === 3 &&
    id === 'jobs' &&
    /^\d{1,20}$/.test(last)
  )
    return { provider: 'greenhouse', board };
  if (
    host === 'jobs.lever.co' &&
    uuid.test(id) &&
    (parts.length === 2 || (parts.length === 3 && last === 'apply'))
  )
    return { provider: 'lever', board };
  if (host === 'jobs.smartrecruiters.com' && parts.length === 2 && /^\d{3,25}(?:-[^/]+)?$/.test(id))
    return { provider: 'smartrecruiters', board };
  return null;
}

export function boardPlan(jobs, { limit = 10 } = {}) {
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 25, 'Choose 1 to 25 board suggestions.');
  const targets = new Map();
  let ignored = 0;
  for (const job of jobs) {
    if (
      job.synthetic ||
      job.status !== 'unknown' ||
      job.warnings.length ||
      job.provider !== 'simplify-list' ||
      !job.company ||
      job.company.length > 120 ||
      guardText(job.company).length
    ) {
      ignored++;
      continue;
    }
    const route = locate(job.url);
    if (!route || guardText(route.board.replaceAll('_', ' ').replaceAll('-', ' ')).length) {
      ignored++;
      continue;
    }
    const tag = JSON.stringify([route.provider, route.board.toLowerCase(), route.shard, route.site]);
    if (!targets.has(tag))
      targets.set(tag, { spec: { ...route, company: job.company }, leads: new Set(), ambiguous: false });
    const group = targets.get(tag);
    if (key(job.company) !== key(group.spec.company) || route.board !== group.spec.board)
      group.ambiguous = true;
    group.leads.add(job.id);
  }
  const unique = [...targets.values()]
    .filter((g) => !g.ambiguous)
    .map((g) => ({ spec: g.spec, leads: g.leads.size }))
    .sort(
      (a, b) =>
        b.leads - a.leads ||
        a.spec.company.localeCompare(b.spec.company, 'en') ||
        a.spec.board.localeCompare(b.spec.board, 'en')
    );
  return {
    untrusted: true,
    requests: 0,
    ignored,
    ambiguous: targets.size - unique.length,
    total: unique.length,
    suggestions: unique.slice(0, limit),
    note: 'Suggestions only. Verify the employer and board separately. Only a person may add approved specs to a new allowlist. No source has been enabled.',
  };
}
