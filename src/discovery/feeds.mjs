import { SaxesParser } from 'saxes';
import { assert, fold } from '../common/safety.mjs';
import { structuredRows } from './structured.mjs';

// Offline parser. Never resolve XML resources, links, scripts or JSON-LD contexts.
function records(text, roots, elements) {
  assert(
    typeof text === 'string' && text.length <= 6_000_000 && !/<!DOCTYPE|<!ENTITY/i.test(text),
    'Invalid feed.'
  );
  const parser = new SaxesParser({ xmlns: true }),
    rows = [],
    stack = [];
  let item,
    field,
    nodes = 0;
  parser.on('opentag', ({ local, attributes }) => {
    assert(++nodes < 160000 && stack.length < 40, 'Feed complexity limit.');
    if (!stack.length) assert(roots.includes(local), 'Unexpected feed root.');
    stack.push(local);
    if (elements.includes(local)) {
      assert(!item && rows.length < 10000, 'Unexpected nested or excessive entries.');
      item = Object.create(null);
    } else if (item && elements.includes(stack.at(-2))) {
      field = local;
      if (field === 'link' && attributes.href) item.link = attributes.href.value;
      else item[field] ??= '';
    }
  });
  const append = (value) => {
    if (item && field) item[field] += value;
  };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    if (elements.includes(stack.pop())) {
      rows.push(item);
      item = undefined;
    }
    if (elements.includes(stack.at(-1))) field = undefined;
  });
  parser.write(text).close();
  return rows;
}

export function personioRows(xml, base, failures) {
  const out = [];
  for (const [index, row] of records(xml, ['workzag-jobs', 'jobs'], ['position']).entries()) {
    const id = row.id?.trim(),
      state = fold(row.status || '').toLowerCase();
    if (['closed', 'archived', 'inactive'].includes(state)) continue;
    if (
      !/^\d{1,16}$/.test(id || '') ||
      !row.name?.trim() ||
      (state && !['open', 'published', 'active'].includes(state))
    ) {
      failures.push({ index, reason: 'Invalid position or unknown visibility.' });
      continue;
    }
    out.push({
      title: row.name,
      requisitionId: id,
      url: base + '/job/' + id,
      description: row.jobDescriptions,
      location: row.office,
      employmentType: row.employmentType,
    });
  }
  return out;
}

export function employerRows(text, origin) {
  assert(
    /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin) && text.length < 6_000_000,
    'Supply the approved employer origin.'
  );
  const rows = /<script[\s>]/i.test(text)
    ? [
        ...text.matchAll(
          /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi
        ),
      ].flatMap(([, json]) => structuredRows(JSON.parse(json)))
    : records(text, ['rss', 'feed', 'urlset'], ['entry', 'item', 'url']).map((r) => ({
        url: (r.loc || r.link || '').trim(),
        title: r.title?.trim() || 'Unverified link',
        company: new URL(origin).hostname,
      }));
  assert(rows.length > 0 && rows.length <= 10000, 'No supported postings.');
  return rows.map((row) => {
    const u = new URL(row.url);
    assert(u.origin === origin && !u.username && !u.password, 'Unapproved posting domain.');
    return { ...row, status: 'unknown' };
  });
}
