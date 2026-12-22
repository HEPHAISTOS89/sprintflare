import { requiresPerson, restrictedApplication, fieldGate } from './participation.mjs';
import { referenceRequirement } from './references.mjs';
import { z } from 'zod';
import { languageChecks } from './languages.mjs';
import { titleMatches, listingLink } from '../discovery/jobs.mjs';
import {
  constraintChecks,
  seasonMatches,
  seasonTerms,
  sponsorshipBan,
  timeScope,
  employmentOf,
} from './constraints.mjs';
import { assert, fold, key, parse, guardText, distinct, isoDate } from '../common/safety.mjs';
import { eligibleFacts, forProfession } from '../profile/schema.mjs';
import { canonical, domainSummary, skillTerms } from './domains.mjs';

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
    requiredFieldRules: z.array(z.strictObject({
      label: z.string().trim().min(1).max(350),
      employer: z.string().trim().min(1).max(180).optional(),
      action: z.enum(['exclude','review']),
    })).max(100).default([]),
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
  const scope = parsed.requiredFieldRules.map(r => JSON.stringify([key(r.label), key(r.employer || '')]));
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
export function postedPay(job) {
  if (job.pay) return job.pay;
  // Multiple bands, bare dollar signs outside a resolved market and unspecified
  // periods remain ambiguous. Never silently annualize or convert currencies.
  const country = countriesOf(job);
  const bands = [
    ...job.description.matchAll(
      /(US\$|CA\$|USD|CAD|EUR|GBP|£|€|\$)\s?(\d[\d,]*(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(?:US\$|CA\$|USD|CAD|EUR|GBP|£|€|\$)?\s*(\d[\d,]*(?:\.\d+)?))?\s*(?:\/\s*|per\s+|an?\s+)?(hour(?:ly)?|hr|year(?:ly)?|annum|annually|month(?:ly)?)\b/gi
    ),
  ];
  if (bands.length !== 1 || conflictingPay(job.description)) return null;
  const [, unit, low, high, period] = bands[0];
  const markers = bands[0][0].match(/US\$|CA\$|USD|CAD|EUR|GBP|£|€|\$/gi) || [];
  if (markers.some((m) => m.toUpperCase() !== unit.toUpperCase())) return null;
  const currency =
    {
      US$: 'USD',
      CA$: 'CAD',
      '£': 'GBP',
      '€': 'EUR',
      $: country.length === 1 ? { US: 'USD', CA: 'CAD' }[country[0]] : null,
    }[unit.toUpperCase()] ?? (/^[a-z]{3}$/i.test(unit) ? unit.toUpperCase() : null);
  const [min, max] = [low, high || low].map((n) => Number(n.replaceAll(',', '')));
  if (!currency || max < min || max <= 0 || !Number.isFinite(max)) return null;
  return {
    min,
    max,
    currency,
    period: /^h/i.test(period) ? 'hour' : /^m/i.test(period) ? 'month' : 'year',
  };
}
const must =
  /\b(?:must|mandatory|required|requires?|essential|minimum qualifications?|requirements?|obligatoire|exig[ée])\b/i;
const plus = /\b(?:preferred|bonus|plus|optional|ideally|nice.to.have|not required|souhait[ée])\b/i;
export function requirementsFor(job, extra = []) {
  const result = new Map();
  const phases =
    /\b(minimum qualifications|preferred qualifications|basic qualifications|qualifications:|requirements:|nice.to.haves?:|benefits:|our benefits|equal (?:employment )?opportunity|what we offer:|about (?:us|the company):|skills you.ll need to bring:|what you need(?=[: •]|$)|what you.ll need(?=[: •]|$)|what sets you apart|hiring process(?: and how to apply)?|compensation and benefits|what you.ll do|key responsibilities|the opportunity|how you will work|what we.re looking for)\s*/gi;
  let heading = 'mentioned',
    choiceId = 0;
  let text = job.description;
  if (
    key(text).startsWith('about ' + key(job.company)) &&
    /\b(?:the opportunity|what you need|what you.ll do|key responsibilities)\b/i.test(text)
  ) {
    text = text.slice(
      text.search(/\b(?:the opportunity|what you need|what you.ll do|key responsibilities)\b/i)
    );
  }
  const chunks = [job.title, ...text.split(phases)];
  for (const [i, chunk] of chunks.entries()) {
    if (i && i % 2 === 0) {
      heading = /preferred|nice.to.have|sets you apart/i.test(chunk)
        ? 'preferred'
        : /qualification|requirements|skills|what you(?:.ll)? need|looking for/i.test(chunk)
          ? 'required'
          : /opportunity|responsibilities|how you will work|what you.ll do/i.test(chunk) &&
              !/^equal/i.test(chunk)
            ? 'mentioned'
            : 'ignore';
      continue;
    }
    if (heading === 'ignore') continue;
    const scopes = chunk.split(
      /(?<=[.!?])\s+|[•▪]\s*|;|,\s*(?=(?:preferred|bonus|optional|required|must|nice.to.have)\b)/iu
    );
    for (const scope of scopes) {
      if (
        !scope.trim() ||
        /\b(?:without (?:any )?prior|no (?:prior )?.{0,35} (?:is )?(?:required|needed)|not (?:required|necessary))\b/i.test(
          scope
        )
      )
        continue;
      const status = plus.test(scope) ? 'preferred' : must.test(scope) ? 'required' : heading;
      const terms = skillTerms(scope, extra).filter(
        (t) =>
          !(
            t === 'Training' &&
            /\b(?:receive|classroom|on.the.job|provided?|paid)\s+training\b/i.test(scope) &&
            !must.test(scope)
          ) &&
          !(t === 'Research' && /\b(?:coursework|internships?)\b/i.test(scope) && /\bor\b/i.test(scope))
      );
      // "A or B" is a choice, not two compulsory skills. Mixed and/or
      // predicates require a human reading instead of a silent assumption.
      const alternatives = terms.length > 1 && /\b(?:or|one of|one or more|any of|either)\b/i.test(scope);
      const choice = alternatives ? 'choice-' + ++choiceId : undefined;
      const complex =
        alternatives &&
        /\band\b/i.test(scope) &&
        !/\b(?:one or more|at least one|one of|any of)\b/i.test(scope);
      for (const term of terms) {
        const existing = result.get(term);
        if (
          existing &&
          ((existing.status === 'required' && (!existing.choice || choice)) ||
            status === 'mentioned' ||
            (existing.status === 'required' && status === 'preferred'))
        )
          continue;
        const at = Math.max(0, key(scope).indexOf(key(term)) - 70);
        result.set(term, {
          skill: term,
          status,
          excerpt: fold(scope).slice(at, at + 210),
          ...(choice ? { choice, complex } : {}),
        });
      }
    }
  }
  return [...result.values()];
}

const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function gradRange(text) {
  const m = text.match(
    /\b(?:graduat(?:e|ing|ion)(?: date)?|degree completion)\b[^.]{0,38}\b(?:between|from)\s+([a-z]{3,10})\s+(20\d\d)\s+(?:and|to|through|[-–])\s+([a-z]{3,10})\s+(20\d\d)/i
  );
  if (!m) return null;
  const n = [m[1], m[3]].map((a) => month.indexOf(a.slice(0, 3).toLowerCase()) + 1);
  return n.every(Boolean)
    ? [m[2] + '-' + String(n[0]).padStart(2, '0'), m[4] + '-' + String(n[1]).padStart(2, '0')]
    : null;
}
export function staleSnapshot(job, policy, today) {
  return (
    !job.synthetic &&
    (!Number.isFinite(Date.parse(job.seenAt)) ||
      (Date.parse(today) - Date.parse(job.seenAt)) / 86400000 > policy.maxSnapshotDays)
  );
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
  if (job.warnings.length) return { ...blank, band: 'quarantine', review: job.warnings };
  if (requiresPerson(job))
    flag(
      'personalSubmission',
      'Personal application or assistance restriction. The candidate must review and handle this step.'
    );
  const restricted = restrictedApplication(job);
  if (restricted === 'required' && policy.restrictedForms === 'exclude-required')
    blocks.push('Mandatory tax screening or social security disclosure; excluded by policy');
  else if (restricted) flag('restrictedForm', 'Clarify restricted field requirements without sharing information');
  const restriction = fieldGate(job, policy);
  if (restriction === 'exclude') blocks.push('Required field excluded by campaign policy');
  else if (restriction) flag('requiredField', 'Campaign policy requires review of this field');
  const references = referenceRequirement(job);
  if (references === 'required' && policy.references === 'exclude-required')
    blocks.push('References required to apply; excluded by policy');
  else if (references) flag('references', 'Review reference requirements without sharing contact details');
  if (job.status === 'closed' || (job.closes && job.closes < today)) blocks.push('Posting closed');
  else if (job.status !== 'open') flag('opening', 'Opening not confirmed');
  if (!listingLink(job)) flag('opening', 'The public link no longer identifies the exact posting. Verify the source.');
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
    else if (!countries.some((c) => policy.countries.includes(c)))
      blocks.push('Outside selected countries');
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
    if (!['remote', 'hybrid', 'onsite'].includes(job.workplace))
      flag('location', 'Work arrangement unknown');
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
  const window = gradRange(job.description);
  if (window) {
    const grad = profile.educationDate?.slice(0, 7) || profile.educationMonth;
    if (!grad) flag('graduation', 'Graduation date needed');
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
    if (known.some((d) => d.value === true && d.horizon === 'now'))
      blocks.push('Posting excludes confirmed current sponsorship need');
    else if (!known.some((d) => d.value === false && d.horizon === 'both'))
      flag('sponsorship', 'Verify sponsorship restriction');
  }
  const pay = postedPay(job),
    floor = policy.floor;
  if (conflictingPay(job.description))
    flag('pay', 'Conflicting compensation figures; verify the unit and amount');
  if (floor) {
    const uncertain = (message) => (floor.hard ? flag('pay', message) : notes.push(message));
    if (!pay || pay.period !== floor.period || pay.currency !== floor.currency)
      uncertain('Pay unknown or not comparable');
    else if (pay.max < floor.value) (floor.hard ? blocks : notes).push('Below requested pay');
    else if (pay.min < floor.value) uncertain('Range straddles requested pay');
  }
  if (blocks.length)
    return { ...blank, band: 'excluded', checks, pay, graduationWindow: window, depth: 'constraints' };
  // Second pass: a listed skill is not the same as a concrete example.
  const reqs = requirementsFor(job, policy.customDomain?.skills);
  const scoped = forProfession(profile, domain.code);
  const languages = languageChecks(job, scoped, snapshots, today);
  checks.push(...languages);
  const facts = eligibleFacts(scoped, snapshots),
    declared = new Set(
      profile.skills
        .filter((s) => !scoped.preferences.avoid.some((w) => key(s).includes(key(w))))
        .map(canonical)
    );
  const byTerm = new Map();
  for (const f of facts)
    for (const skill of f.skills.map(canonical)) {
      if (!byTerm.has(skill)) byTerm.set(skill, []);
      byTerm.get(skill).push(f.id);
    }
  const requirements = reqs.map((r) => {
    const ids = byTerm.get(canonical(r.skill)) || [];
    return {
      ...r,
      evidence: ids,
      support: ids.length ? 'example' : declared.has(canonical(r.skill)) ? 'listed' : 'unverified',
    };
  });
  let capacity = 0,
    total = 0;
  const missing = [],
    groups = new Map();
  for (const r of requirements) {
    const id = r.choice || 'single:' + r.skill;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  for (const list of groups.values()) {
    const first = list[0];
    const w = { required: 4, preferred: 2, mentioned: 1 }[first.status];
    const support = Math.max(
      ...list.map((r) => (r.support === 'example' ? 1 : r.support === 'listed' ? 0.55 : 0))
    );
    capacity += w;
    total += w * support;
    if (first.status === 'required' && !support) missing.push(list.map((r) => r.skill).join(' or '));
    if (first.status === 'required' && first.complex)
      flag('alternatives', 'Read mixed alternative requirements carefully');
  }
  for (const language of languages) {
    const weight = language.status === 'required' ? 4 : 2;
    capacity += weight;
    if (language.state === 'satisfied') total += weight;
    else if (language.status === 'required') missing.push(language.language + ' proficiency');
    if (language.state === 'verify') flag('language', language.message);
    else notes.push(language.message);
  }
  const matched = requirements.filter((r) => r.support !== 'unverified').map((r) => r.skill);
  const unsupported = missing.filter(
    (term) => !languages.some((l) => l.language + ' proficiency' === term)
  );
  if (unsupported.length) flag('evidence', 'Required evidence missing: ' + unsupported.join(', '));
  if (!reqs.length && !languages.length) flag('manual', 'No recognized requirements; review manually');
  if (!matched.length && !languages.some((l) => l.state === 'satisfied'))
    flag('evidence', 'No matching evidence');
  // Multiple tracks can have mutually exclusive skills. Report recognized
  // evidence but do not rank the person against all tracks as a single job.
  const coverage = capacity && !issueCodes.includes('track') ? Math.round((100 * total) / capacity) : null;
  const prefer = policy.prefer || {};
  const signals = [
    [prefer.titles, prefer.titles?.some((t) => titleMatches(job.title, t)), 'title'],
    [prefer.locations, prefer.locations?.some(local), 'location'],
    [prefer.companies, prefer.companies?.some((c) => key(c) === key(job.company)), 'employer'],
    [prefer.workModes, prefer.workModes?.includes(job.workplace), 'work arrangement'],
  ].filter(([choices]) => choices?.length);
  let penalty = 5 * notes.filter((n) => n.includes('pay') || n.toLowerCase().startsWith('duration')).length;
  for (const [, yes, label] of signals) {
    notes.push((yes ? 'Preferred ' : 'Unmatched preference: ') + label);
    if (!yes) penalty += 3;
  }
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
    band,
    graduationWindow: window,
    checks,
    depth: 'evidence',
  };
}
