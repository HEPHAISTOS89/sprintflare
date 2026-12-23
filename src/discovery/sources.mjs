import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { assert, key, parse, guardText } from '../common/safety.mjs';
import { normalize, uniqueListings } from './jobs.mjs';
import { boardPlan } from './plan.mjs';

let snapshot;
export function catalog({ query = '', provider = '', offset = 0, limit = 10 } = {}) {
  assert(
    Number.isSafeInteger(offset) && offset >= 0 && Number.isInteger(limit) && limit > 0 && limit <= 100,
    'Invalid catalog page.'
  );
  snapshot ??= JSON.parse(
    gunzipSync(readFileSync(new URL('../../vendor/registry/boards.json.gz', import.meta.url)), {
      maxOutputLength: 20000000,
    })
  );
  const term = key(query);
  const filtered = snapshot.entries.filter(
    ({ spec: s, withdrawn }) =>
      !withdrawn &&
      (!provider || s.provider === provider) &&
      (!term || key(s.company + ' ' + s.board).includes(term))
  );
  return {
    ...snapshot.meta,
    total: filtered.length,
    rows: structuredClone(filtered.slice(offset, offset + limit)),
    next: offset + limit < filtered.length ? offset + limit : null,
    authority: 'Pointers only. Check access and select boards explicitly.',
  };
}

const tracks = [
  [
    /software|backend|front.?end|full.?stack/i,
    ['Software Engineer', 'Software Developer', 'Backend Engineer'],
    ['Platform Engineer', 'Infrastructure Engineer'],
  ],
  [
    /product (?:manager|management|owner)/i,
    ['Product Manager', 'Associate Product Manager', 'Technical Product Manager'],
    ['Product Strategy', 'Product Operations'],
  ],
  [/accountant|accounting/i, ['Accountant', 'Accounting Associate'], ['Financial Analyst', 'Auditor']],
  [/marketing/i, ['Marketing Specialist', 'Marketing Coordinator'], ['Growth Manager']],
];
export function searchPlan(policy = {}, { adjacent = false, language, level } = {}) {
  const strict = policy.titles || [],
    seeds = strict.length ? strict : policy.prefer?.titles || [];
  const groups = seeds.map((target) => {
    const [, similar = [], related = []] = tracks.find(([pattern]) => pattern.test(target)) || [];
    return { target, terms: [...new Set([target, ...similar])], explore: adjacent ? related : [] };
  });
  return {
    groups,
    strict,
    preferred: policy.prefer?.companies || [],
    excluded: policy.excludeTitles || [],
    countries: policy.countries || [],
    locations: policy.locations || [],
    employment: policy.employment || 'any',
    level: level || policy.searchLevel || null,
    language: language || policy.searchLanguage || null,
    period: policy.period || null,
    rule: 'Local search hints only. Reapply strict policy and verify the role before preparation.',
  };
}

// Only a reviewed operator file defines the public request, never a model prompt.
// Recheck IDs must come from the previously saved local mapping.
const mapId = z.string().regex(/^jc_[a-f0-9]{24}$/);
const plan = z.union([
  z.strictObject({
    query: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^[\p{L}+# -]+$/u)
      .refine((s) => !guardText(s).length),
    candidate_country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    limit: z.number().int().min(1).max(50).default(10),
  }),
  z.strictObject({ ids: z.array(mapId).min(1).max(50) }),
]);
export function mapPlan(data) {
  return parse(plan, data, 'approved public Map filters');
}
export async function readMap(input, saved = {}, transport = fetch) {
  const filters = mapPlan(input);
  assert(
    !filters.ids || filters.ids.every((id) => Object.hasOwn(saved, id)),
    'Only saved Map IDs can be checked.'
  );
  const name = filters.ids ? 'get_postings' : 'search_postings';
  const stop = (state) => ({ state, partial: true, jobs: [], saved: {}, requests: 1 });
  try {
    const res = await transport('https://mcp.career-ops.org/mcp', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: filters },
      }),
    });
    if (!res.ok) return stop(res.status === 429 ? 'throttled' : 'unavailable');
    const bytes = [];
    let length = 0;
    for await (const chunk of res.body) {
      length += chunk.length;
      assert(length < 2000000, 'Response limit.');
      bytes.push(chunk);
    }
    const { result, id } = JSON.parse(Buffer.concat(bytes));
    if (id !== 1 || result?.isError) return stop('unavailable');
    const data = result.structuredContent || JSON.parse(result.content[0].text);
    if (
      data.paused ||
      !Array.isArray(data.results) ||
      data.results.length > (filters.limit || filters.ids.length)
    )
      return stop('unavailable');
    const rows = [],
      links = {};
    let rejected = 0;
    for (const card of data.results) {
      try {
        mapId.parse(card.id);
        const j = normalize(
          {
            title: card.title,
            company: card.employer.name,
            url: card.url,
            status: 'unknown',
            location: (card.locations || []).join(' · '),
          },
          { provider: 'career-ops-map' }
        );
        assert(
          !j.warnings.length &&
            (!filters.ids || (filters.ids.includes(card.id) && saved[card.id] === j.id)) &&
            card.listed !== false,
          'Reconcile listing.'
        );
        links[card.id] = j.id;
        rows.push(j);
      } catch {
        rejected++;
      }
    }
    const { jobs } = uniqueListings(rows);
    const missing = filters.ids?.filter((i) => !links[i]) || [];
    return {
      state: 'leads-only',
      jobs,
      saved: links,
      rejected,
      missing,
      requests: 1,
      partial: !!(data.next_cursor || rejected || missing.length),
      boardPlan: boardPlan(jobs),
      next: 'Verify at the employer; absence is not closure.',
    };
  } catch {
    return stop('unavailable');
  }
}
export async function collectMap(w, input, transport) {
  assert(w.db.get('profile') && !w.db.get('demo'), 'Initialize a private workspace.');
  const revision = w.db.revision(),
    prior = w.db.get('mapIds') || {};
  const { jobs, saved, ...report } = await readMap(input, prior, transport);
  if (!jobs.length) return { ...report, imported: 0 };
  const imported = w.ingest(jobs, {
    revision,
    onlyNew: true,
    checkpoint: () => w.db.set('mapIds', 'main', { ...prior, ...saved }),
  });
  return { ...report, imported, savedIds: Object.keys(saved) };
}
