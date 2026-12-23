// Public sitemaps and structured posting text only. No CXS, login, POST,
// cookies, redirects, arbitrary URL overrides or executable page content.
import { assert, cleanPublicUrl, guardText, hash, key } from '../common/safety.mjs';
import { normalize, titleMatches } from './jobs.mjs';
import { structuredRows } from './structured.mjs';

export function workdayRoot({ board, shard, site, origin }) {
  assert(!origin && /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(board) &&
    /^wd[1-9][0-9]{0,2}$/.test(shard || '') && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(site || ''),
    'Workday is snapshot-only without a specific public shard, board and site.');
  return 'https://' + board + '.' + shard + '.myworkdayjobs.com';
}

function published(robots, sitemap) {
  const lines = robots.split(/\r?\n/).map(s => s.split('#')[0].trim()).filter(Boolean);
  assert(lines.some(line => /^sitemap:/i.test(line) && line.slice(8).trim() === sitemap),
    'No matching published Workday sitemap.');
  // Deliberately decline ambiguous wildcard and agent-specific policies.
  const denied = lines.filter(s => /^disallow:/i.test(s)).map(s => s.slice(9).trim()).filter(Boolean);
  assert(!lines.some(s => /^user-agent:\s*.*sprintflare/i.test(s)) &&
    denied.every(path => /^\/[A-Za-z0-9_./-]+$/.test(path)), 'Review the site access policy.');
  return url => !denied.some(path => new URL(url).pathname.startsWith(path));
}

function links(xml, base, allowed) {
  assert(typeof xml === 'string' && /<urlset[\s>]/.test(xml) && xml.includes('</urlset>') &&
    !/<!DOCTYPE|<!ENTITY|<!\[CDATA|<!--/i.test(xml), 'Expected a simple public sitemap.');
  const unique = new Set();
  let rejected = 0;
  for (const [, link] of xml.matchAll(/<loc>\s*([^<\s]{1,2200})\s*<\/loc>/g)) {
    const suffix = link.slice(base.length);
    if (!link.startsWith(base) || !/^[a-z0-9][a-z0-9._-]{0,260}\/[a-z0-9][a-z0-9._-]{0,480}_[a-z0-9_-]+$/i.test(suffix) ||
        !allowed(link) || guardText(link).length) { rejected++; continue; }
    unique.add(link);
    assert(unique.size <= 30000, 'Sitemap exceeds the discovery budget.');
  }
  assert(unique.size || !/<url[ >]/.test(xml), 'No supported posting URLs in this sitemap.');
  return { urls: [...unique], rejected };
}

function posting(html, url, spec, seenAt) {
  const rows = [];
  for (const [, attrs, raw] of html.matchAll(/<script\b([^>]{0,1000})>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\stype\s*=\s*["']application\/ld\+json["']/i.test(attrs) || /\ssrc\s*=/i.test(attrs)) continue;
    assert(raw.length < 400000, 'Oversized posting.');
    rows.push(...structuredRows(JSON.parse(raw)));
  }
  const [item] = rows;
  assert(
    rows.length === 1 &&
      key(item.company) === key(spec.company) &&
      (!item.url || item.url === url) &&
      cleanPublicUrl(url) === url &&
      item.description &&
      /^[A-Za-z0-9_-]{2,96}$/.test(item.requisition || '') &&
      new RegExp('_' + item.requisition + '(?:-[0-9]+)?$', 'i').test(url),
    'Unmatched Workday posting.'
  );
  const closed = item.closes && item.closes < seenAt.slice(0, 10);
  return normalize({ ...item, url, company: spec.company, tenant: 'site-' + hash([spec.board, spec.site]).slice(0, 16),
    login: 'unknown', status: closed ? 'closed' : 'unknown' }, { provider: 'workday', seenAt });
}

export async function readWorkday(spec, query, budget, read, report, seenAt, offset=0) {
  const root = workdayRoot(spec);
  assert(budget > 0, 'Allow a positive detail budget to read Workday posting pages.');
  const site = root + '/' + spec.site, map = site + '/siteMap.xml';
  const get = async url => {
    if (report.requests) await new Promise(r => setTimeout(r, 500));
    report.requests++;
    return read(url, 'text');
  };
  const allowed = published(await get(root + '/robots.txt'), map);
  assert(allowed(map), 'Review the sitemap access policy.');
  const { urls: publishedURLs, rejected } = links(await get(map), site + '/job/', allowed);
  // A client may narrow its approved read to exact public posting suffixes.
  // Never spend a remaining detail credit on some other listing.
  const urls = spec.only
    ? publishedURLs.filter((url) =>
        spec.only.some((ref) => url.toLowerCase().endsWith('_' + ref.toLowerCase()))
      )
    : publishedURLs;
  report.listed = urls.length;
  report.rejected += rejected;
  const terms = query.split('|').map(s => s.trim()).filter(Boolean);
  const hint = url => terms.some(t => titleMatches(url.split('/').at(-1).replace(/[-_]/g, ' '), t));
  // Slugs influence order only; the actual title decides the match.
  const ranked = terms.length ? urls.filter(hint).concat(urls.filter(url => !hint(url))) : urls;
  report.partial = ranked.length > budget || !!rejected;
  if(offset>=ranked.length) offset=0;
  if(offset+budget<ranked.length) report.next=offset+budget;
  const jobs = [];
  for (const url of ranked.slice(offset, offset+budget)) {
    let html;
    try { html = await get(url); }
    catch {
      report.partial = true;
      report.error = 'Workday detail read stopped; no retry.';
      break;
    }
    try {
      jobs.push(posting(html, url, spec, seenAt));
      report.found++;
    } catch { report.rejected++; report.partial = true; }
  }
  return jobs;
}
