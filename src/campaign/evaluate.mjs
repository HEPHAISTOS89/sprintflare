import { requiresPerson, restrictedApplication, fieldGate } from './participation.mjs';
import { referenceRequirement } from './references.mjs';
import { z } from 'zod';
import { languageChecks } from './languages.mjs';
import { titleMatches, listingLink } from '../discovery/jobs.mjs';
import {
  constraintChecks,
  graduationAlternative,
  optionalCondition,
  seasonMatches,
  seasonTerms,
  sponsorshipBan,
  timeScope,
  employmentOf,
} from './constraints.mjs';
import { assert, fold, key, parse, guardText, distinct, isoDate } from '../common/safety.mjs';
import { eligibleFacts, forProfession } from '../profile/schema.mjs';
import { canonical, domainSummary, skillTerms, withheld } from './domains.mjs';

const text = z.string().trim().min(1).max(150);
const customDomain = z
  .object({
    name: text,
    skills: z.array(text).min(1).max(40),
    intent: text,
    avoid: text,
    order: z.enum(['experience', 'education', 'projects']),
    style: z.enum(['classic', 'editorial', 'technical']),
  })
  .strict();
export const criteriaSchema = z
  .object({
    searchLevel: text.optional(),
    searchLanguage: text.optional(),
    includeStretch:z.boolean().optional(),
    confirmedGaps:z.array(text).max(100).optional(),
    label: text.default('My search'),
    level: z.number().int().min(0).max(4).default(1),
    countries: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(20)
      .default([]),
    titles: z.array(text).max(35).default([]),
    excludeTitles: z.array(text).max(35).default([]),
    avoidCompanies: z.array(text).max(150).default([]),
    locations: z.array(text).max(80).default([]),
    avoidLocations: z.array(text).max(80).default([]),
    prefer: z
      .strictObject({
        titles: z.array(text).max(35).default([]),
        locations: z.array(text).max(80).default([]),
        companies: z.array(text).max(80).default([]),
        workModes: z
          .array(z.enum(['onsite', 'hybrid', 'remote']))
          .max(3)
          .default([]),
      })
      .prefault({}),
    availability: z
      .strictObject({ from: z.string().refine(isoDate), through: z.string().refine(isoDate) })
      .optional(),
    duration: z
      .strictObject({
        minWeeks: z.number().int().positive().max(104),
        maxWeeks: z.number().int().positive().max(104),
        hard: z.boolean().default(true),
      })
      .optional(),
    employment: z
      .enum(['internship', 'full_time', 'part_time', 'contract', 'temporary', 'any'])
      .default('any'),
    period: text.optional(),
    workMode: z.enum(['remote', 'onsite', 'hybrid', 'any']).default('any'),
    floor: z
      .object({
        value: z.number().positive(),
        period: z.enum(['hour', 'month', 'year']),
        currency: z.string().regex(/^[A-Z]{3}$/),
        hard: z.boolean(),
      })
      .strict()
      .optional(),
    maxAgeDays: z.number().int().min(1).max(730).optional(),
    maxSnapshotDays: z.number().int().min(1).max(90).default(7),
    humanMinutes: z.number().int().min(1).max(10080).default(120),
    references: z.enum(['exclude-required', 'review']).default('review'),
    restrictedForms: z.enum(['exclude-required', 'review']).default('review'),
    // User preferences may narrow the path, never confer access or answer a field.
    requiredFieldRules: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(350),
          employer: z.string().trim().min(1).max(180).optional(),
          action: z.enum(['exclude', 'review']),
        })
      )
      .max(100)
      .default([]),
    executionOrder: z.enum(['direct-first', 'ranked']).default('direct-first'),
    maxDrafts: z.number().int().min(1).max(10000).default(50),
    allowSyntheticAccounts: z.boolean().default(false),
    rehearsalGrants: z
      .array(z.enum(['session', 'broker', 'mail', 'federated']))
      .max(4)
      .default([]),
    customDomain: customDomain.optional(),
  })
  .strict();
export function criteria(input = {}) {
  const parsed = parse(criteriaSchema, input, 'campaign criteria');
  assert(!guardText(JSON.stringify(parsed)).length, 'Unsafe criteria.');
  const scope = parsed.requiredFieldRules.map((r) => JSON.stringify([key(r.label), key(r.employer || '')]));
  assert(new Set(scope).size === scope.length, 'Duplicate required field rule. Resolve it first.');
  if (parsed.availability)
    assert(parsed.availability.from <= parsed.availability.through, 'Invalid availability window.');
  if (parsed.duration)
    assert(parsed.duration.minWeeks <= parsed.duration.maxWeeks, 'Invalid duration interval.');
  return parsed;
}
const states =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );
const stateRegex = new RegExp(',\\s*(?:' + states.join('|') + ')(?:\\b|$)');
export function countriesOf(job) {
  const code = /^[a-z]{2}$/i.test(job.country) ? job.country.toUpperCase() : '';
  const c = code ? [code === 'UK' ? 'GB' : code] : [];
  const loc = (code ? '' : job.country || '') + ' ' + (job.location || '');
  // A different explicit market in the location is a conflict, not a
  // reason to reuse sensitive answers for the first country field.
  if (
    /\b(?:united states|usa|u\.s\.a?|texas|california|illinois|massachusetts|washington dc|pennsylvania|florida)\b/i.test(
      loc
    ) ||
    /\bUS\b/.test(loc) ||
    stateRegex.test(loc)
  )
    c.push('US');
  if (
    /\b(?:canada|ontario|quebec|québec|british columbia|alberta)\b/i.test(loc) ||
    /,\s*(?:ON|BC|QC|AB|NS)\b/.test(loc)
  )
    c.push('CA');
  if (
    /\b(?:united kingdom|uk|great britain|england|scotland|northern ireland|(?<!new south )wales)\b/i.test(
      loc
    )
  )
    c.push('GB');
  if (/\bfrance\b/i.test(loc)) c.push('FR');
  for (const [rx, id] of [
    [/\bportugal\b/i, 'PT'],
    [/\bgermany\b/i, 'DE'],
    [/\bindia\b/i, 'IN'],
    [/\baustralia\b/i, 'AU'],
    [/\bsingapore\b/i, 'SG'],
    [/(?<!northern )\bireland\b/i, 'IE'],
    [/(?<!new )\bmexico\b/i, 'MX'],
    [/\bbrazil\b/i, 'BR'],
    [/\bnetherlands\b/i, 'NL'],
    [/\bspain\b/i, 'ES'],
  ])
    if (rx.test(loc)) c.push(id);
  if (!c.length) {
    for (const [rx, id] of [
      [/\b(?:san francisco|new york|seattle|boston|chicago)\b/i, 'US'],
      [/\b(?:toronto|vancouver|montr[eé]al)\b/i, 'CA'],
      [/\blondon\b/i, 'GB'],
      [/\b(?:paris|lyon|marseille|toulouse|bordeaux|lille)\b/i, 'FR'],
      [/\blisbon\b/i, 'PT'],
      [/\b(?:berlin|munich)\b/i, 'DE'],
      [/\b(?:bengaluru|bangalore)\b/i, 'IN'],
      [/\bsydney\b/i, 'AU'],
      [/\bdublin\b/i, 'IE'],
      [/\bamsterdam\b/i, 'NL'],
      [/\bmadrid\b/i, 'ES'],
    ])
      if (rx.test(loc)) c.push(id);
  }
  return distinct(c);
}
function conflictingPay(text) {
  // A nominal secondary base band can contradict an explicit hourly offer.
  // Do not guess which figure the employer intended.
  const price =
    /\b(?:base salary|pay range|salary range)\s*:?\s*(?:USD|GBP|EUR|CAD|\$|£|€)\s*(\d[\d,.]*)\s*(?:-|–|—|to)\s*(?:USD|GBP|EUR|CAD|\$|£|€)?\s*(\d[\d,.]*)/i.exec(
      text
    );
  const hourly = /(?:USD|GBP|EUR|CAD|\$|£|€)\s*(\d[\d,.]*)\s*(?:\/\s*|per\s+|an?\s+)?(?:hour|hr)\b/i.exec(
    text
  );
  return !!(
    price &&
    hourly &&
    (+hourly[1].replaceAll(',', '') < +price[1].replaceAll(',', '') ||
      +hourly[1].replaceAll(',', '') > +price[2].replaceAll(',', ''))
  );
}
function parseCompensation(job) {
  // Parse only explicitly stated units. No conversion, assumption about
  // the length of a work year or silent selection among regional bands.
  const text = job.description || '';
  const countries = countriesOf(job);
  const unit = (u) =>
    ({
      US$: 'USD',
      CA$: 'CAD',
      '£': 'GBP',
      '€': 'EUR',
      $: countries.length === 1 ? { US: 'USD', CA: 'CAD' }[countries[0]] : null,
    })[u.toUpperCase()] ?? (/^[a-z]{3}$/i.test(u) ? u.toUpperCase() : null);
  const amount = (value) => {
    const scale = /k$/i.test(value) ? 1000 : 1;
    const raw = value.replace(/k$/i, '').trim();
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)) return Number(raw.replaceAll(',', '')) * scale;
    if (/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return Number(raw.replace(',', '.')) * scale;
    return NaN;
  };
  const prefix = [
    ...text.matchAll(
      /(?<![a-z])((?:US|CA)?\$|USD|CAD|EUR|GBP|£|€)\s?(\d[\d,]*(?:\.\d+)?k?)\s*(?:(?:-|–|—|to)\s*((?:US|CA)?\$|USD|CAD|EUR|GBP|£|€)?\s*(\d[\d,]*(?:\.\d+)?k?))?\s*(?:\/\s*|per\s+|an?\s+)?(hour(?:ly)?|hr|year(?:ly)?|annum|annually|month(?:ly)?)\b/gi
    ),
  ];
  const suffix = [
    ...text.matchAll(
      /(?<![\d.,$£€])(\d[\d,]*(?:\.\d+)?k?)\s*(?:(?:-|–|—|to|à)\s*(\d[\d,]*(?:\.\d+)?k?))?\s*(€|EUR|USD|CAD|GBP)\s*(?:\/\s*|par\s+|per\s+)(heure|hour|hr|h|an|année|year|mois|month)(?!\p{L})/giu
    ),
  ].map((match) => {
    const [full, lo, hi, curr, freq] = match;
    return Object.assign([full, curr, lo, undefined, hi, freq], { index: match.index });
  });
  const bands = [...prefix, ...suffix];
  if (conflictingPay(text)) return { pay: null, conflict: true };
  if (bands.length > 1) {
    // Employers sometimes repeat an identical rate in the closing section.
    const first = key(bands[0][0]);
    if (bands.some((b) => key(b[0]) !== first)) return { pay: null, conflict: true };
  }
  if (!bands.length) return { pay: job.pay || null };
  const [band] = bands;
  const [, currencyLabel, low, highUnit, high, period] = band;
  const currency = unit(currencyLabel);
  const left = text.slice(Math.max(0, band.index - 55), band.index);
  if (
    /\b(?:up to|at most|maximum(?: of)?|at least|starting (?:at|from)|from|jusqu['’]à|minimum(?: of)?|more than|less than)\s*:?\s*$/i.test(
      left
    ) &&
    !high
  )
    return { pay: null, uncertain: true };
  if (
    /\b(?:not|instead of|bonus|stipend|reimbursement|allowance|overtime|differential|premium)(?: of| is| pay)?\s*:?\s*$/i.test(
      left
    ) ||
    /^\s*(?:or (?:more|less|above|below)|minimum|maximum|in (?:bonuses|stipends)|overtime|bonus|stipend|differential|reimbursement)\b/i.test(
      text.slice(band.index + band[0].length)
    )
  )
    return { pay: null, uncertain: true };
  if (
    !currency ||
    (highUnit && unit(highUnit) !== currency) ||
    (high && /k$/i.test(low) !== /k$/i.test(high))
  )
    return { pay: null, uncertain: true };
  const [min, max] = [low, high || low].map(amount);
  if (![min, max].every(Number.isFinite) || min < 0 || max < min || max <= 0)
    return { pay: null, uncertain: true };
  const parsed = {
    min,
    max,
    currency,
    period: /^h/i.test(period) ? 'hour' : /^m/i.test(period) ? 'month' : 'year',
  };
  if (job.pay && Object.keys(parsed).some((k) => parsed[k] !== job.pay[k]))
    return { pay: null, conflict: true };
  return { pay: parsed };
}
export function postedPay(job) {
  return parseCompensation(job).pay;
}
const must =
  /\b(?:must|mandatory|required|requires?|we need|essential|minimum qualifications?|requirements?|obligatoires?|requis(?:e|es|s)?|exig[ée]e?s?)(?!\p{L})/iu;
const plus =
  /\b(?:preferred|bonus|a plus|optional|ideally|nice.to.have|not required|un plus|un atout|souhait[ée]e?s?|facultati(?:f|ve)s?)(?!\p{L})/iu;
// A normalized public posting can have HTML list boundaries but no colons.
// Keep headings ordered: for example, physical requirements are not skills.
// Each alternative below supplies one capture for the corresponding section.
const headings = [
  [
    'ignore',
    /physical (?:demands|requirements)(?=\s*[:•])|what you.ll learn|hiring process(?: and how to apply)?/i,
  ],
  [
    'ignore',
    /benefits include|perks and benefits|avantages:|nos avantages|our benefits|compensation and benefits|equal (?:employment )?opportunity|about (?:us|the company):/i,
  ],
  ['ignore', /(?:what we offer|what we provide|compensation|benefits|perks)(?=\s*[:•▪]|$)/i],
  [
    'preferred',
    /(?:preferred|optional|desired|bonus)(?=\s*(?::\s*)?[•▪])|compétences souhaitées|atouts facultatifs|technologies souhaitées|bonus points|what sets you apart|nice.to.haves?(?=[: •▪]|$)|preferred (?:qualifications|skills|requirements)|desired skills/i,
  ],
  [
    'required',
    /(?:required|mandatory|minimum|essential|compétences obligatoires)(?=\s*(?::\s*)?[•▪])|(?:qualifications|requirements|who you are)(?=\s*[:•▪])|compétences requises|profil recherché|(?:required|mandatory) skills/i,
  ],
  [
    'required',
    /(?:minimum|basic|your) qualifications|qualifications minimales|skills you.ll need to bring:|what you bring|what you(?:.ll)? need(?=[: •▪]|$)|what we.re looking for/i,
  ],
  [
    'mentioned',
    /(?:job |key )?responsibilities(?=\s*[:•▪]|$)|job responsibilities|key responsibilities|responsabilités|vos missions|the opportunity|how you will work|what you.ll do/i,
  ],
];
const phases = new RegExp(
  '\\b(?:' + headings.map(([, pattern]) => '(' + pattern.source + ')').join('|') + ')\\s*',
  'gi'
);
function* sections(text) {
  let status = 'mentioned',
    offset = 0;
  for (const match of text.matchAll(phases)) {
    yield [status, text.slice(offset, match.index)];
    status = headings[match.slice(1).findIndex(Boolean)][0];
    offset = match.index + match[0].length;
  }
  yield [status, text.slice(offset)];
}

// Parse explicit lists before consulting the taxonomy. A new technology
// must not disappear from the denominator just because it is not an alias.
function unfamiliar(scope, extra, heading) {
  const clean = scope.trim().replace(/[.!?]+$/, '');
  const prefix=/^(?:required|mandatory|essential)(?: skills)?\s*:\s*/i;
  const suffix=/\s+(?:(?:is|are) )?(?:required|mandatory)$/i;
  if (!prefix.test(clean) && !suffix.test(clean) && heading!=='required') return [];
  const body=clean.replace(prefix,'').replace(suffix,'').replace(/^(?:either|one of|experience (?:in|with)|proficiency in|knowledge of)\s+/i,'');
  return body.split(/\s*(?:,|\b(?:and|or|et|ou)\b)\s*/i).filter(t=>
    /^[\p{L}][\p{L}\d+.#_-]{1,40}$/u.test(t) &&
    !/^(?:optional|preferred|experience|knowledge|qualifications?|references?|internships?|skills?|required|training|english|french|spanish|german|work|projects?|education|equivalent|tools|benefits|communication|coursework)$/i.test(t) &&
    (prefix.test(clean) || suffix.test(clean) || /[A-Z][a-z]+[A-Z]|^[A-Z]{2}/.test(t)) &&
    !skillTerms(t,extra).length);
}

const occupations=[
  ['management',/\b(?:engineering manager|director of engineering|head of engineering|vp engineering)\b/i],
  ['product',/\bproduct (?:management|manager|owner)\b/i],
  ['sales',/\b(?:account executive|sales manager|sales representative)\b/i],
  ['engineering',/\b(?:backend|front.?end|software|full.?stack|platform|infrastructure|developer)\b/i],
  ['accounting',/\b(?:accountant|accounting)\b/i],
];
function occupation(title) {return occupations.find(([,pattern])=>pattern.test(title))?.[0];}
function roleCheck(job, policy) {
  const desired=distinct([...(policy.titles.length?policy.titles:policy.prefer?.titles||[])].map(occupation).filter(Boolean));
  const observed=occupation(job.title);
  const senior=/\b(?:staff|senior|principal|director|head of|lead)\b/i;
  const levelConflict=senior.test(job.title) && /intern|entry|graduate|junior/i.test(policy.searchLevel || policy.employment);
  const duties=[
    ['engineering',/\b(?:build|design|implement|develop|maintain)\b.{0,70}\b(?:services?|APIs?|software|infrastructure|systems?)\b/i],
    ['sales',/\b(?:close deals|sales pipeline|quota|sales targets)\b/i],
    ['product',/\b(?:product roadmaps?|product strategy|user interviews)\b/i],
  ].filter(([,pattern])=>pattern.test(job.description)).map(([name])=>name);
  return {desired,observed:observed||null,duties,levelConflict,
    conflict:levelConflict || !!(observed && desired.length && !desired.includes(observed)) ||
      !!(observed && duties.length && !duties.includes(observed) && ['sales','accounting'].includes(observed))};
}
export function requirementsFor(job, extra = [], clauses) {
  const result = new Map();
  const requiredChoices = new Map();
  let choiceId = 0;
  let text = job.description;
  if (
    key(text).startsWith('about ' + key(job.company)) &&
    /\b(?:the opportunity|what you need|what you.ll do|key responsibilities)\b/i.test(text)
  ) {
    text = text.slice(
      text.search(/\b(?:the opportunity|what you need|what you.ll do|key responsibilities)\b/i)
    );
  }
  for (const [heading, chunk] of [['mentioned', job.title], ...sections(text)]) {
    if (heading === 'ignore') continue;
    // Split on a *completed* predicate, not every comma/conjunction in
    // a list. "Python and SQL required, Java preferred" has two clauses.
    const scopes = chunk.split(
      /(?<=[.!?])\s+|[•▪]\s*|;|\s+(?:but|whereas|while|mais|tandis que)\s+|,\s*(?=(?:preferred|bonus|optional|required|must|nice.to.have|not(?! only)|non)\b)|(?<=\b(?:required|preferred|mandatory|optional|essential|a plus|un plus|obligatoires?|requis(?:e|es)?|souhaitée?s?)\)?)(?:,\s*(?:(?:and|et)\s+)?|\s+(?:and|et)\s+)/iu
    );
    let inline;
    for (const scope of scopes) {
      if (/^\s*(?:required|obligatoire|mandatory)\s*:/i.test(scope)) inline = 'required';
      if (/^\s*(?:preferred|optional|desired|bonus)\s*:/i.test(scope)) inline = 'preferred';
      const inherited = inline || heading;
      if (/[.!?]\s*$/.test(scope)) inline = null;
      if (
        !scope.trim() ||
        /^\s*(?:not(?! only)|non)\s+|\b(?:non (?:requise?s?|exigée?s?)|pas (?:obligatoire|nécessaire|exigée?s?|requise?s?)|without (?:any )?prior|no (?:prior )?.{0,55} (?:is )?(?:required|needed)|not (?:required|necessary|mandatory|need(?:ed)?|require)|not a requirement)(?!\p{L})/iu.test(
          scope
        )
      )
        { if(scope.trim()) clauses?.push({status:'negated',text:fold(scope)}); continue; }
      // A degree field belongs to the academic check, not the skill score.
      // Preserve a separate technical clause after it, if there is one.
      const skillsClause = scope.replace(
        /\b(?:degree|degree program|major|master['’]?s|bachelor['’]?s|ph\.?d\.?)\s+in\s+[^.;•]{1,200}?(?=(?:,?\s+(?:and|plus|with)\s+(?:(?:prior|demonstrated|strong|technical|practical)\s+)?(?:experience|familiarity|knowledge|proficiency|skills?|expertise|ability)\b)|[.?!]?$)/iu,
        ''
      );
      const interest =
        /^\s*(?:(?:strong|demonstrated|a|an)\s+)*(?:passion(?:ate)? (?:for|about)|interest(?:ed)? in|eager to learn)\b/i.test(
          skillsClause
        ) && !/\b(?:experience|proficiency|expertise|hands.on|demonstrated skills?)\b/i.test(skillsClause);
      const status = interest
        ? 'mentioned'
        : plus.test(scope)
          ? 'preferred'
          : must.test(scope)
            ? 'required'
            : inherited;
      const terms = skillTerms(skillsClause, extra).filter(
        (t) =>
          !(
            t === 'Training' &&
            /\b(?:receive|classroom|on.the.job|provided?|paid)\s+training\b/i.test(scope) &&
            !must.test(scope)
          ) && !(t === 'Research' && /\b(?:coursework|internships?)\b/i.test(scope) && /\bor\b/i.test(scope))
      );
      const unknown=status==='required'?unfamiliar(skillsClause,extra,inherited):[];
      for(const term of unknown) if(!terms.includes(term))terms.push(term);
      const explicit=/^(?:required|mandatory|essential)(?: skills)?\s*:\s*/i;
      const residual=skillsClause.trim().replace(explicit,'').replace(/[.!?]+$/,'').split(/\s*(?:,|\b(?:and|or|et|ou)\b)\s*/i);
      const unresolved=status==='required' && explicit.test(scope.trim()) &&
        (!terms.length || residual.some(t=>t && !unknown.includes(t) && !skillTerms(t,extra).length &&
          !/^(?:either|one of|or equivalent|equivalent|coursework|projects?|experience)$/i.test(t)));
      if(scope.trim()) clauses?.push({status,text:fold(scope),unresolved,unknown});
      // "A or B" is a choice, not two compulsory skills. Mixed and/or
      // predicates require a human reading instead of a silent assumption.
      const choiceText = skillsClause.replace(
        /\b(?:or equivalent(?: experience| degree)?|and\/or equivalent|or related (?:field|discipline)|or higher|or later|or more years?)\b/gi,
        ''
      );
      // "Python and SQL, demonstrated through coursework or projects" is
      // a choice of evidence, not a choice of technologies. Locate an "or"
      // between actual skills instead of treating the whole sentence as OR.
      const separatesTerms = (delimiter) => {
        const parts = choiceText.split(delimiter, 16);
        return (
          parts.length > 1 &&
          parts.filter((part) => skillTerms(part, extra).some((skill) => terms.includes(skill)) || unknown.some(t=>part.includes(t))).length > 1
        );
      };
      // "C/C++" may mean either or both. Unlike "or", the slash
      // cannot settle eligibility. Never split an atomic term like CI/CD.
      const slash =
        terms.length > 1 &&
        [...choiceText.matchAll(/([\p{L}\p{N}+#.-]{1,45})\s*\/\s*([\p{L}\p{N}+#.-]{1,45})/gu)].some(
          ([, left, right]) =>
            terms.includes(canonical(left)) && terms.includes(canonical(right.replace(/\.$/, '')))
        );
      const alternatives =
        terms.length > 1 &&
        (slash ||
          /\b(?:one of|one or more|any of|either|au moins une? (?:des|parmi))\b/i.test(choiceText) ||
          separatesTerms(/\b(?:or|ou)\b/i));
      const choice = alternatives ? 'choice-' + ++choiceId : undefined;
      const complex =
        slash ||
        (alternatives &&
          /\b(?:and|et)\b/i.test(scope) &&
          !/\b(?:one or more|at least one|one of|any of)\b/i.test(scope));
      const group = [];
      for (const term of terms) {
        const at = Math.max(0, key(scope).indexOf(key(term)) - 70);
        const row = {
          skill: term,
          ...(unknown.includes(term) && {unmapped:true}),
          status,
          excerpt: fold(scope).slice(at, at + 210),
          ...(choice ? { choice, complex } : {}),
        };
        if (choice && status === 'required') {
          group.push(row);
          continue;
        }
        const existing = result.get(term);
        if (
          existing &&
          ((existing.status === 'required' && (!existing.choice || choice)) ||
            status === 'mentioned' ||
            (existing.status === 'required' && status === 'preferred'))
        )
          continue;
        result.set(term, row);
      }
      if (group.length) {
        const signature = JSON.stringify([...terms].sort());
        if (complex || !requiredChoices.has(signature)) requiredChoices.set(signature, group);
      }
    }
  }
  // Keep the two independent predicates in "(Python or Go) AND
  // (Python or Rust)". Collapsing by technology would make Rust mandatory.
  const choices = [];
  for (const group of requiredChoices.values()) {
    if (!group[0].complex && group.some((r) => result.get(r.skill)?.status === 'required')) continue;
    for (const row of group) {
      if (result.get(row.skill)?.status !== 'required') result.delete(row.skill);
      choices.push(row);
    }
  }
  return [...result.values(), ...choices];
}

const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function gradRange(text) {
  const windows = [
    ...text.matchAll(
      /\b(?:graduat(?:e|ing|ion)(?: date)?|degree completion)\b[^.•;]{0,38}\b(?:between|from)\s+([a-z]{3,10})\s+(20\d\d)\s+(?:and|to|through|[-–])\s+([a-z]{3,10})\s+(20\d\d)/gi
    ),
  ].filter((m) => !optionalCondition(text, m.index));
  if (!windows.length) return null;
  const [m] = windows;
  if (windows.length > 1 || graduationAlternative(text, m)) return 'review';
  const n = [m[1], m[3]].map((a) => month.indexOf(a.slice(0, 3).toLowerCase()) + 1);
  return n.every(Boolean)
    ? [m[2] + '-' + String(n[0]).padStart(2, '0'), m[4] + '-' + String(n[1]).padStart(2, '0')]
    : null;
}
export function staleSnapshot(job, policy, today) {
  const age = (Date.parse(today) - Date.parse(job.seenAt)) / 86400000;
  return !job.synthetic && (!Number.isFinite(age) || age <= -1 || age > policy.maxSnapshotDays);
}
export function evaluate(
  job,
  profile,
  policy,
  { snapshots = {}, today = new Date().toISOString().slice(0, 10), decisions = [] } = {}
) {
  const blocks = [],
    review = [],
    issueCodes = [],
    notes = [];
  const flag = (code, message) => {
    issueCodes.push(code);
    review.push(message);
  };
  const domain = domainSummary(job.title, policy.customDomain);
  const countries = countriesOf(job);
  const country = countries.length === 1 ? countries[0] : null;
  const blank = {
    score: null,
    coverage: null,
    requirements: [],
    matched: [],
    missing: [],
    country,
    countries,
    domain,
    pay: null,
    notes,
    blocks,
    review,
    issueCodes,
  };
  if (job.warnings.length) return { ...blank, decision:'quarantined', band: 'quarantine', review: job.warnings };
  if (requiresPerson(job))
    flag(
      'personalSubmission',
      'Personal application or assistance restriction. The candidate must review and handle this step.'
    );
  const restricted = restrictedApplication(job);
  if (restricted === 'required' && policy.restrictedForms === 'exclude-required')
    blocks.push('Mandatory tax screening or social security disclosure; excluded by policy');
  else if (restricted)
    flag('restrictedForm', 'Clarify restricted field requirements without sharing information');
  const restriction = fieldGate(job, policy);
  if (restriction === 'exclude') blocks.push('Required field excluded by campaign policy');
  else if (restriction) flag('requiredField', 'Campaign policy requires review of this field');
  const references = referenceRequirement(job);
  if (references === 'required' && policy.references === 'exclude-required')
    blocks.push('References required to apply; excluded by policy');
  else if (references) flag('references', 'Review reference requirements without sharing contact details');
  if (job.status === 'closed' || (job.closes && job.closes < today)) blocks.push('Posting closed');
  else if (job.status !== 'open') flag('opening', 'Opening not confirmed');
  if (!listingLink(job))
    flag('opening', 'The public link no longer identifies the exact posting. Verify the source.');
  if (staleSnapshot(job, policy, today)) flag('stale', 'Recheck the listing; the snapshot is stale');
  if (job.posted && job.posted > today) flag('opening', 'Confirm a future publication date');
  if (job.description.length < 32) flag('description', 'Full job description needed');
  if (policy.avoidCompanies.some((c) => key(c) === key(job.company))) blocks.push('Excluded employer');
  if (policy.excludeTitles.some((s) => titleMatches(job.title, s))) blocks.push('Excluded role');
  if (policy.titles.length && !policy.titles.some((s) => titleMatches(job.title, s)))
    blocks.push('Outside selected titles');
  if (!policy.countries.length && countries.length > 1)
    flag('chooseLocation', 'Choose among multiple countries');
  if (policy.countries.length) {
    if (!countries.length) flag('location', 'Confirm location');
    else if (!countries.some((c) => policy.countries.includes(c))) blocks.push('Outside selected countries');
    else if (countries.length > 1) flag('chooseLocation', 'Choose among multiple countries');
  }
  const place = key(job.location);
  const local = (choice) =>
    place.split(/\s*(?:[|;/]|\bor\b)\s*/).some((s) => s === key(choice) || s.startsWith(key(choice) + ','));
  if (policy.locations?.length) {
    if (!place || /^(?:remote|multiple|various|hybrid)/.test(place))
      flag('location', 'Verify the actual job location');
    else if (!policy.locations.some(local))
      flag('location', 'No exact preferred location; check city aliases before exclusion');
  }
  if (policy.avoidLocations?.some(local)) {
    if (/[|;/]|\bor\b/.test(place)) flag('chooseLocation', 'One listed location is excluded');
    else blocks.push('Excluded location');
  }
  if (policy.duration) {
    const { minWeeks, maxWeeks, hard } = policy.duration;
    const weeks = job.weeks;
    if (!weeks) hard ? flag('missingDuration', 'Duration unknown') : notes.push('Duration unknown');
    else if (weeks < minWeeks || weeks > maxWeeks) (hard ? blocks : notes).push('Duration outside target');
  }
  if (policy.availability) {
    if (
      (job.starts && job.starts < policy.availability.from) ||
      (job.ends && job.ends > policy.availability.through)
    )
      blocks.push('Outside availability window');
    else if (!job.starts || !job.ends) flag('missingSchedule', 'Verify the exact start and end dates');
    else notes.push('Scheduled dates fit availability');
  }
  if (policy.workMode !== 'any') {
    if (!['remote', 'hybrid', 'onsite'].includes(job.workplace)) flag('location', 'Work arrangement unknown');
    else if (job.workplace !== policy.workMode) blocks.push('Different work arrangement');
  }
  if (policy.maxAgeDays) {
    if (!job.posted) flag('opening', 'Posting date unknown');
    else if ((Date.parse(today) - Date.parse(job.posted)) / 86400000 > policy.maxAgeDays)
      blocks.push('Outside date window');
  }
  const type = employmentOf(job);
  if (policy.employment !== 'any') {
    if (!type) flag('employment', 'Employment type unknown');
    else if (type !== policy.employment) blocks.push('Different employment type');
  }
  if (policy.period) {
    const titleTerms = seasonTerms(job.title);
    if (titleTerms.length > 1) flag('period', 'Choose between hiring terms listed in the title');
    else if (!seasonMatches(job, policy.period)) {
      if (titleTerms.length === 1 && /^(?:spring|summer|winter|fall|autumn)\s+20\d\d$/i.test(policy.period))
        blocks.push('Different hiring season');
      else flag('period', 'Confirm hiring period');
    }
  }
  const range = gradRange(job.description);
  if (range === 'review') flag('graduation', 'Check multiple or alternative graduation windows');
  const window = Array.isArray(range) ? range : null;
  if (window) {
    const grad = profile.educationDate?.slice(0, 7) || profile.educationMonth;
    if (window[1] < window[0]) flag('graduation', 'Review contradictory graduation dates');
    else if (!grad) flag('graduation', 'Graduation date needed');
    else if (grad < window[0] || grad > window[1])
      blocks.push('Outside graduation window ' + window.join(' to '));
    else notes.push('Graduation window matches');
  }
  if (
    /\b(?:citizenship required|must be (?:an? )?(?:u\.?s\.? )?citizen|active (?:security )?clearance|export controls?|export licen[sc]e|ITAR)\b/i.test(
      job.description
    )
  )
    flag('restriction', 'Verify restricted eligibility wording');
  const checks = constraintChecks(job, profile, { ...policy, asOf: today });
  for (const check of checks) {
    if (check.state === 'verify') flag(check.kind, check.message);
    else (check.state === 'incompatible' ? blocks : notes).push(check.message);
  }
  const timing = timeScope(job, policy, type);
  const applies = (d) =>
    country &&
    d.country === country &&
    (!d.employment || d.employment === type) &&
    !d.jobId &&
    ['posting', 'version', 'window', 'period', 'hours'].every((k) => d[k] === timing[k]) &&
    d.confirmed <= today &&
    d.expires >= today;
  if (decisions.some((d) => d.kind === 'authorization' && applies(d) && d.value === false))
    flag('authorization', 'Confirm work eligibility for this role before proceeding');
  if (sponsorshipBan(job.description)) {
    const known = decisions.filter((d) => d.kind === 'sponsorship' && applies(d));
    // A generic decision cannot settle a narrower visa, an exception,
    // a future-only restriction or conflicting offers of sponsorship.
    const special =
      /\b(?:CPT|OPT|F[ -]?1|H[ -]?1B|J[ -]?1|STEM[ -]OPT|work permit|obtain or maintain)\b/i.test(
        job.description
      ) ||
      /\b(?:sponsor(?:ship)?\b[^.•;]{0,80}\b(?:except|unless|only|case.by.case|(?:may be|is) available|is offered|is provided|in the future)|(?:exceptions?|future|some|certain)\b[^.•;]{0,52}\bsponsor(?:ship)?|(?:may|can|will|we)\s+(?:provide|offer)\s+(?:visa )?sponsorship)\b/i.test(
        job.description.replace(/\b(?:now (?:or|and) in the|current (?:or|and)) future\b/gi, '')
      );
    if (special)
      flag(
        'sponsorship',
        'Check the specific support or training terms; a general answer does not cover them'
      );
    else if (known.some((d) => d.value === true && d.horizon === 'now'))
      blocks.push('Posting excludes confirmed current sponsorship need');
    else if (!known.some((d) => d.value === false && d.horizon === 'both'))
      flag('sponsorship', 'Verify sponsorship restriction');
  }
  const { pay, conflict: payConflict } = parseCompensation(job),
    floor = policy.floor;
  if (payConflict) flag('pay', 'Conflicting compensation figures; verify the unit and amount');
  if (floor && !payConflict) {
    const uncertain = (message) => (floor.hard ? flag('pay', message) : notes.push(message));
    if (!pay || pay.period !== floor.period || pay.currency !== floor.currency)
      uncertain('Pay unknown or not comparable');
    else if (pay.max < floor.value) (floor.hard ? blocks : notes).push('Below requested pay');
    else if (pay.min < floor.value) uncertain('Range straddles requested pay');
  }
  if (blocks.length)
    return { ...blank, decision:'ineligible', band: 'excluded', checks, pay, graduationWindow: window, depth: 'constraints' };
  // Second pass: a listed skill is not the same as a concrete example.
  const role = roleCheck(job, policy);
  if (role.conflict) flag('role', 'Check occupation, duties and level before relying on shared skills');
  const clauses = [];
  const reqs = requirementsFor(job, policy.customDomain?.skills, clauses);
  if (clauses.some((c) => c.unresolved))
    flag('unparsed', 'Read the unmatched mandatory clause before ranking');

  const scoped = forProfession(profile, domain.code);
  const languages = languageChecks(job, scoped, snapshots, today);
  checks.push(...languages);
  const facts = eligibleFacts(scoped, snapshots),
    declared = new Set(profile.skills.filter((s) => !withheld(s, scoped.preferences.avoid)).map(canonical));
  const byTerm = new Map();
  for (const f of facts)
    for (const skill of f.skills.map(canonical)) {
      if (!byTerm.has(skill)) byTerm.set(skill, []);
      byTerm.get(skill).push(f.id);
    }
  const requirements = reqs.map((r) => {
    const negative = policy.confirmedGaps?.some((t) => canonical(t) === canonical(r.skill));
    const ids = negative ? [] : byTerm.get(canonical(r.skill)) || [];
    if (negative && byTerm.has(canonical(r.skill)))
      flag('evidence', 'Review a conflict between a confirmed gap and existing evidence');
    return {
      ...r,
      evidence: ids,
      proof: negative
        ? 'contradicted'
        : ids.length
          ? 'confirmed'
          : withheld(r.skill, scoped.preferences.avoid)
            ? 'restricted'
            : declared.has(canonical(r.skill))
              ? 'declared-only'
              : 'unknown',
      support: negative
        ? 'unverified'
        : ids.length
          ? 'example'
          : declared.has(canonical(r.skill))
            ? 'listed'
            : 'unverified',
    };
  });
  const breakdown = Object.fromEntries(
    ['required', 'preferred', 'mentioned'].map((status) => [
      status,
      { groups: 0, examples: 0, listed: 0, missing: 0, weight: 0, earned: 0 },
    ])
  );
  const count = (status, weight, support) => {
    const row = breakdown[status];
    row.groups++;
    row[support === 1 ? 'examples' : support ? 'listed' : 'missing']++;
    row.weight += weight;
    row.earned += weight * support;
  };
  const missing = [],
    groups = new Map();
  for (const r of requirements) {
    const id = r.choice || 'single:' + r.skill;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  let contradicted=0;
  for (const list of groups.values()) {
    const first = list[0];
    if(first.status==='required' && list.every(r=>r.proof==='contradicted'))contradicted++;
    const w = { required: 4, preferred: 2, mentioned: 1 }[first.status];
    const support = Math.max(
      ...list.map((r) => (r.support === 'example' ? 1 : r.support === 'listed' ? 0.55 : 0))
    );
    count(first.status, w, support);
    if (first.status === 'required' && !support) missing.push(list.map((r) => r.skill).join(' or '));
    if (first.status === 'required' && first.complex)
      flag('alternatives', 'Read mixed alternative requirements carefully');
  }
  for (const language of languages) {
    const weight = language.status === 'required' ? 4 : 2;
    count(language.status, weight, Number(language.state === 'satisfied'));
    if (language.state !== 'satisfied' && language.status === 'required')
      missing.push(language.language + ' proficiency');
    if (language.state === 'verify') flag('language', language.message);
    else notes.push(language.message);
  }
  const matched = distinct(requirements.filter((r) => r.support !== 'unverified').map((r) => r.skill));
  const unsupported = missing.filter((term) => !languages.some((l) => l.language + ' proficiency' === term));
  if (unsupported.length) flag('evidence', 'Required evidence missing: ' + unsupported.join(', '));
  if (!reqs.length && !languages.length) flag('manual', 'No recognized requirements; review manually');
  if (!matched.length && !languages.some((l) => l.state === 'satisfied'))
    flag('evidence', 'No matching evidence');
  // Multiple tracks can have mutually exclusive skills. Report recognized
  // evidence but do not rank the person against all tracks as a single job.
  const { required, preferred, mentioned } = breakdown;
  // A long technology menu must not drown out mandatory requirements.
  // Keep 4:2:1 within each tier and cap ancillary evidence at 1/3 of the total
  // when explicit requirements are available. This is not an odds estimate.
  const optionalWeight = preferred.weight + mentioned.weight;
  const scale = required.weight && optionalWeight ? Math.min(1, required.weight / (2 * optionalWeight)) : 1;
  const capacity = required.weight + scale * optionalWeight;
  const total = required.earned + scale * (preferred.earned + mentioned.earned);
  const coverage =
    capacity && !issueCodes.some((k) => ['track', 'alternatives','unparsed'].includes(k))
      ? Math.min(100, Math.round((100 * total) / capacity))
      : null;
  const prefer = policy.prefer || {};
  const signals = [
    [prefer.titles, prefer.titles?.some((t) => titleMatches(job.title, t)), 'title'],
    [prefer.locations, prefer.locations?.some(local), 'location'],
    [prefer.companies, prefer.companies?.some((c) => key(c) === key(job.company)), 'employer'],
    [prefer.workModes, prefer.workModes?.includes(job.workplace), 'work arrangement'],
  ].filter(([choices]) => choices?.length);
  const penalties = notes
    .filter((n) => /^(?:below requested pay|pay unknown|range straddles|duration)/i.test(n))
    .map((reason) => ({ reason, points: 5 }));
  for (const [, yes, label] of signals) {
    notes.push((yes ? 'Preferred ' : 'Unmatched preference: ') + label);
    if (!yes) penalties.push({ reason: 'Unmatched preference: ' + label, points: 3 });
  }
  const penalty = penalties.reduce((sum, p) => sum + p.points, 0);
  const score = coverage == null ? null : Math.max(0, coverage - penalty);
  const band = blocks.length
    ? 'excluded'
    : review.length
      ? 'review'
      : score >= 75
        ? 'priority'
        : score >= 42
          ? 'consider'
          : 'stretch';
  return {
    target: key(job.company),
    country,
    countries,
    domain,
    blocks,
    review,
    issueCodes,
    notes,
    pay,
    requirements,
    matched,
    missing,
    coverage,
    score,
    decision:blocks.length?'ineligible':review.length?'needs-review':'no-known-blocker',
    role, clauses,
    scoring: {
      version:'fit-v18',
      mandatory:mandatoryBounds(required.groups,required.examples,contradicted,coverage!==null),
      breakdown,
      optionalScale: scale,
      capacity,
      earned: total,
      penalties,
      basis: required.groups ? 'requirements' : preferred.groups ? 'preferences' : 'mentions-only',
      eligibility: review.length ? 'needs-review' : 'no-known-blocker',
    },
    band,
    graduationWindow: window,
    checks,
    depth: 'evidence',
  };
}

// Contradiction is an explicit reviewed finding, never absence of a fact.
export function mandatoryBounds(n,s,contradicted=0,complete=true) {
  if (!complete || !n || ![n,s,contradicted].every(v=>Number.isSafeInteger(v)&&v>=0) || s+contradicted>n) return null;
  return {groups:n,confirmed:s,contradicted,unresolved:n-s-contradicted,lower:s/n,upper:(n-contradicted)/n};
}
