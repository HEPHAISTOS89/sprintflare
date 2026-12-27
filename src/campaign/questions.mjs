import { personalApplication, restrictedControl } from './participation.mjs';
import { referenceControl } from './references.mjs';
import { orderedLinks } from '../resume/links.mjs';
import { agentFamilies } from '../common/agents.mjs';
import { assert, fold, key, hash, isoDate, guardText, distinct, now } from '../common/safety.mjs';
import { eligibleFacts, forProfession, visibleEntry } from '../profile/schema.mjs';
import { canonical, domainSummary, withheld } from './domains.mjs';
import { timeScope, employmentOf } from './constraints.mjs';
import { backgroundField, backgroundValue } from './background-fields.mjs';
import { countriesOf, requirementsFor } from './evaluate.mjs';
import {
  WORK_AUTH_REGIONS,
  WORK_AUTH_REGION_RX,
  regionMatchesCountry,
  matchBinaryPair,
} from '../common/markets.mjs';

// Matches are deliberately conservative. Re-use is by explicit proposition AND
// scope, not string similarity. An unknown qualifier creates a separate decision.
const simple = [
  [
    'name',
    /^(?:(?:(?:your|candidate) )?(?:full |first and last )?name|nom complet|vollständiger name|vor-? und nachname|nombre completo|volledige naam|nome completo)$/,
  ],
  ['givenName', /^(?:(?:first|given) name|prénom|vorname|nombre|voornaam|nome)$/],
  [
    'familyName',
    /^(?:last name|family name|surname|nom de famille|nachname|familienname|apellidos?|achternaam|cognome)$/,
  ],
  [
    'email',
    /^(?:(?:your |primary |personal |contact )?e[ -]?mail(?: address)?|adresse (?:e[ -]?mail|électronique)|courriel|e-?mail-?adresse|correo(?: electrónico)?|e-?mailadres|indirizzo e-?mail)$/,
  ],
  [
    'phone',
    /^(?:(?:your |primary |contact )?(?:mobile |cell )?(?:phone|telephone|mobile)(?: number)?|(?:numéro de )?téléphone(?: portable)?|telefon(?:nummer)?|handynummer|mobilnummer|(?:número de )?teléfono(?: móvil)?|telefoon(?:nummer)?|mobiel(?: nummer)?|(?:numero di )?telefono(?: cellulare)?)$/,
  ],
  ['city', /^(?:(?:current |home )?city(?: of residence)?|ville(?: de résidence)?|wohnort|stadt|ciudad|woonplaats|città)$/],
  [
    'links.github',
    /^(?:(?:your )?github(?: profile)?(?: link| url| \(url\))?|(?:url|lien)(?: du profil| du compte)? github|profil github|github-?profil|perfil(?: de)? github|github-?profiel)$/,
  ],
  [
    'links.linkedin',
    /^(?:(?:your )?linkedin(?: profile)?(?: link| url| \(url\))?|(?:url|lien)(?: du profil)? linkedin|profil linkedin|linkedin-?profil|perfil(?: de)? linkedin|linkedin-?profiel)$/,
  ],
  [
    'links.portfolio',
    /^(?:(?:your |personal )?portfolio(?: link| url| \(url\))?|(?:url|lien) du portfolio|portfolio-?link|portafolio)$/,
  ],
  [
    'links.choice',
    /^(?:github\s*(?:or|\/)\s*(?:portfolio|website|other professional sites?)|(?:portfolio|website)\s*(?:or|\/)\s*github)(?: link| url)?$/,
  ],
  [
    'links.generic',
    /^(?:(?:your |personal |relevant )?websites?(?: link| url)?|relevant url|additional website|site (?:web|internet)(?: personnel)?|webseite|persönliche webseite|sitio web|página web|sito web|(?:personal )?website (?:or|\/) portfolio|portfolio (?:or|\/) (?:personal )?website)(?: #?[1-9])?$/,
  ],
  [
    'educationDate',
    /^(?:(?:what is |when is )?your )?(?:expected |anticipated )?(?:graduation date|date of graduation|date d.obtention du diplôme|abschlussdatum)$/,
  ],
  [
    'experienceYears',
    /^(?:total years of (?:professional |work )?experience|années d.expérience(?: professionnelle)?|jahre berufserfahrung)$/,
  ],
  [
    'file',
    /^(?:upload |attach )?(?:your )?(?:résumé|resume\/cv|resume|cv|curriculum vitae|lebenslauf|currículum(?: vitae)?)(?: (?:file|attachment|pdf))?$/,
  ],
];
const protectedLabel =
  /\b(?:agree|accept|acknowledge|certify|declare|consent|attest|signature|sign here|terms|privacy|truthful|arbitration|policy|opt in|subscribe|marketing emails|background check|disclos(?:e|ure)|understand|i confirm|accepte|atteste|certifie|consentement|arbitrage|renonciation|confidentialité|conditions d.utilisation|conditions générales|datenschutz\w*|einwillig\w*|zustimm\w*|agb|unterschrift|privacidad|consentimiento|términos|condiciones|gegevensbescherming|toestemming|voorwaarden|informativa|consenso)(?!\p{L})/iu;
const sensitive =
  /\b(?:gender|sex|orientation|race|ethnicity|disability|veteran|religion|pronouns|passport|nationality|citizen(?:ship)?|security clearance|date of birth|date de naissance|geburtsdatum|fecha de nacimiento|geboortedatum|data di nascita|social security|ssn|numéro de sécurité sociale|sozialversicherungsnummer|steuer-?id|bsn|burgerservicenummer|codice fiscale|national insurance|ni number|medical|conviction|criminal|salary history|bank|iban|routing number|password|one.time code|verification code|pin number|visa type|immigration status|government id)\b/i;
const regions = WORK_AUTH_REGIONS;
const regionRx = WORK_AUTH_REGION_RX;
const punctuation = (s) =>
  key(s)
    .replace(/\*+$/, '')
    .trim()
    .replace(/[?!.:]+$/, '')
    .trim();
const boolMatchers = [
  [
    'authorization',
    /^(?:are you|will you be) (?:currently |now )?(?:legally |lawfully )?(?:authorized|authorised|eligible|permitted|entitled) to work(?: (?:in|within) @)?(?: (?:now|currently))?$/,
  ],
  [
    'authorization',
    /^do you (?:currently )?have (?:the )?(?:legal )?(?:right|authorization|authorisation|permission) to work(?: in @)?$/,
  ],
  [
    'authorization',
    /^(?:êtes-vous|etes-vous) (?:actuellement )?(?:légalement |legalement )?autorisé(?:\(e\)|e)? à travailler(?: (?:en|au|aux|dans) @)?$/,
  ],
  [
    'authorization',
    /^sind sie (?:derzeit |aktuell )?(?:rechtlich )?berechtigt,? (?:in @ )?zu arbeiten$/,
  ],
  [
    'authorization',
    /^¿?tienes? (?:actualmente )?(?:autorización|permiso) legal para trabajar(?: en @)?$/,
  ],
  [
    'authorization',
    /^heb je (?:momenteel )?(?:het recht|toestemming) om (?:in @ )?te werken$/,
  ],
  [
    'sponsorship',
    /^(?:do|will|would) you (?:(?:now(?: or in the future)?|currently|ever|in the future) )?(?:need|require) (?:an? |any )?(?:(?:employer|visa|immigration|employment|work visa|employment visa|work authorization|work permit) )?sponsorship(?: (?:from (?:us|your employer)|to work(?: in @)?|for (?:a |an )?(?:work visa|employment visa|employment visa status|visa|work authorization|work permit)|in @))?(?: (?:now|currently|in the future|now or in the future))?$/,
  ],
  [
    'sponsorship',
    /^(?:do|will|would) you (?:now or in the future )?(?:need|require) (?:an? )?(?:employer|company|us) to sponsor (?:you|your (?:work )?visa)(?: (?:now|in the future|now or in the future))?$/,
  ],
  [
    'sponsorship',
    /^(?:avez-vous|aurez-vous) (?:actuellement |maintenant ou à l.avenir )?besoin d.un (?:parrainage|sponsoring|visa de travail)(?: pour travailler(?: (?:en|au|aux|dans) @)?)?$/,
  ],
  [
    'sponsorship',
    /^benötigen sie (?:derzeit |jetzt oder in zukunft )?(?:ein )?(?:arbeitsvisum|visum-?sponsoring|sponsoring)(?: für @)?$/,
  ],
  [
    'sponsorship',
    /^¿?(?:necesitas?|requieres?) (?:actualmente |ahora o en el futuro )?(?:patrocinio|sponsor(?:ship)?|visado de trabajo)(?: para trabajar(?: en @)?)?$/,
  ],
  ['relocation', /^(?:are|would) you (?:be )?(?:willing|able|open) to relocate(?: to (.+))?$/],
  [
    'relocation',
    /^(?:would you consider relocation|are you open to moving for this (?:job|position)|would you be willing to move to another city|are you willing to move for this (?:role|position))$/,
  ],
  [
    'prior',
    /^have you (?:ever |previously )?(?:worked (?:for|at|here)|been employed by) (?:us|our company|this company|our organization|this organization)$/,
  ],
  [
    'enrollment',
    /^are you (?:currently )?enrolled (?:at|in) (?:a |an )?(?:college or university|university or college|university|college)$/,
  ],
];
const ask = {
  authorization: 'Are you authorized to work in this country for this period?',
  sponsorship: 'Do you need employer sponsorship for this time horizon?',
  relocation: 'Are you willing to relocate to this location?',
  prior: 'Have you previously worked for this employer?',
  enrollment: 'Are you enrolled at a college or university?',
  compensation: 'What is your expected base pay for this role and unit?',
  graduation: 'What is your graduation date for the selected program?',
  start: 'What is your earliest start date for this campaign?',
};
function dimension(text, field, job, policy) {
  const countryList = countriesOf(job);
  const places = [...text.matchAll(regionRx)].filter(
    (m) => key(m[0]) !== 'us' || /\b(?:in|within|to)\s+(?:the\s*)?$/i.test(text.slice(0, m.index))
  );
  const countries = distinct(places.map((m) => regions[key(m[0])]).filter(Boolean));
  const country =
    field.country?.toUpperCase() || countries[0] || (countryList.length === 1 ? countryList[0] : null);
  if (
    countryList.length > 1 ||
    !country ||
    !/^[A-Z]{2,3}$/.test(country) ||
    countries.some((r) => r !== country) ||
    (countryList.length && !countryList.some((c) => regionMatchesCountry(country, c)))
  )
    return null;
  const employment = employmentOf(job);
  return { country, ...timeScope(job, policy, employment), employment };
}
function descriptor(label, kind, scope, format, options = [], reason = 'Needs a confirmed answer') {
  // Include the complete set of choices for non-boolean questions.
  const id = hash({ kind, scope, format, options }).slice(0, 24);
  const custom =
    scope.qualification === 'ability'
      ? 'Are you able to relocate to this location?'
      : scope.qualification === 'open'
        ? 'Are you open to relocating to this location?'
        : scope.basis === 'total'
          ? 'What is your expected total compensation for this role and unit?'
          : undefined;
  return {
    key: id,
    kind,
    prompt: custom || ask[kind] || fold(label),
    example: fold(label),
    ...scope,
    format,
    options,
    reason,
  };
}
export function interpret(field, job, policy) {
  const s = punctuation(field.label);
  if (guardText([field.label, ...field.options].join(' ')).length)
    return { manual: 'Untrusted field', security: true };
  if (personalApplication(field.label))
    return field.required === false
      ? { skip: 'Optional personal declaration' }
      : { manual: 'Personal authorship or application declaration; never delegate' };
  if (restrictedControl(field))
    return field.required === false
      ? { skip: 'Optional restricted field' }
      : { manual: 'Never supply tax screening or social security information' };
  const reference = referenceControl(field);
  if (reference)
    return field.required === false
      ? { skip: 'Optional reference control' }
      : { manual: reference === 'consent' ? 'Review verification consent separately' : 'Do not supply third-party references' };
  if (field.protection)
    return field.required === false
      ? { skip: 'Protected optional field' }
      : { manual: 'Provider ' + field.protection + ' control requires personal review' };
  const background = backgroundField(field, s);
  // Remove a request prefix only for a closed list of contact labels. It
  // must never erase a qualifier in a declaration or an eligibility question.
  const contact = s.replace(/^(?:what is your |what's your |(?:please )?(?:enter|provide|share) (?:a )?(?:link to )?your |(?:please )?link to (?:your )?|lien vers (?:votre |le )?)/, '');
  const recognized = simple.find(([k,rx]) => rx.test(
    ['educationDate','experienceYears','file'].includes(k) ? s : contact));
  const website = !field.group && recognized?.[0].startsWith('links.');
  const usefulLink = ['useful-links', 'useful-evidence'].includes(policy.optionalFields) && website;
  const usefulEvidence =
    policy.optionalFields === 'useful-evidence' &&
    ['recognitions', 'spoken', 'levels'].includes(background?.kind) &&
    ['long', 'text'].includes(field.type);
  if (field.required === false && !usefulLink && !usefulEvidence) return { skip: 'Optional field' };
  if (field.required == null) return { manual: 'Required status not established' };
  const projectLink = field.group?.kind === 'project' && ['project url', 'link'].includes(s);
  if (field.type === 'url' && !website && !projectLink)
    return { manual: 'Check the purpose of this URL field' };
  if (field.type === 'email' && (field.group || recognized?.[0] !== 'email'))
    return { manual: 'Check whose email is requested' };
  // A terminal 'Bank' in an exact employer name is not a request for
  // financial information. Keep the sensitive gate for every other phrase.
  const namedBank = s.endsWith(' bank') && !sensitive.test(s.slice(0, -5)) &&
    job.company && /^[a-z0-9 .'-]+ bank$/.test(key(job.company)) && connectionQuestion(field, job);
  if (protectedLabel.test(s) || (sensitive.test(s) && !namedBank))
    return { manual: 'Individual decision; cannot be delegated' };
  if (background) return { background };
  if (field.group) {
    if (['file', 'checkbox'].includes(field.type)) return { manual: 'Review this section control' };
    const { kind, index } = field.group;
    const labels = {
      employment: {
        organization: ['employer', 'company', 'company name', 'employer name'],
        title: ['job title', 'position', 'position title', 'role'],
      },
      education: {
        organization: ['institution', 'institution name', 'school', 'school name', 'university'],
        title: ['degree', 'degree title', 'program'],
      },
      project: {
        description: ['project description', 'description'],
        title: ['project name', 'project title'],
        url: ['project url', 'link'],
      },
    };
    const allowed = { ...labels[kind], dates: ['dates', 'date range'], location: ['location'] };
    const match = Object.entries(allowed).find(([, names]) => names.includes(s));
    if (!match) return { manual: 'No exact mapping in this section' };
    return { entry: { kind, index, property: match[0] } };
  }
  if (recognized) {
    const path = recognized[0];
    if (field.type === 'checkbox') return { manual: 'A checkbox cannot capture this field' };
    if ((field.type === 'file') !== (path === 'file')) return { manual: 'Unexpected field type' };
    if (
      (field.type === 'number' && path !== 'experienceYears') ||
      (field.type === 'date' && path !== 'educationDate')
    )
      return { manual: 'Unexpected field type' };
    return { path };
  }
  if (field.type === 'file') return { manual: 'File must be reviewed' };
  const scope = dimension(field.label, field, job, policy);
  // Facts about secondary education are independent of the target employer.
  // Never treat a high-school year as the current degree graduation date.
  if (!field.when && !field.limit) {
    if (
      [
        'high school name',
        'name of high school',
        'name of your high school',
        'what is the name of your high school',
      ].includes(s) &&
      ['text', 'long'].includes(field.type) &&
      !field.options.length
    )
      return { decision: descriptor(field.label, 'school-name', { stage: 'secondary' }, 'text') };
    if (['year of high school graduation','high school graduation year','what year did you graduate from high school'].includes(s) && field.type === 'select' &&
        field.options.length && field.options.every((o) => /^(?:19\d{2}|20\d{2}|Other)$/.test(o)))
      return { decision: descriptor(field.label, 'school-year', { stage: 'secondary' }, 'choice', field.options) };
  }
  // Employer-bound propositions, not blanket consent to recruiting, retention,
  // marketing or screening. A changed clause gets no benefit from similarity.
  if (scope?.period && !scope.posting && job.company && !field.when && !field.limit &&
      ['select', 'radio'].includes(field.type) && field.options.length === 2 &&
      ['no', 'yes'].every((choice) => field.options.some((o) => key(o) === choice))) {
    const employer = key(job.company);
    const known = s === 'are you open to being considered for other roles' ||
      s === 'can we keep your application for 12 months and reach out if we find roles that fit your skills and experience' ||
      s === 'are you currently or have been a driver, delivered with ' + employer +
        ' eats, and/or delivered with ' + employer + ' freight';
    if (known)
      return { decision: descriptor(field.label, 'employer-choice', {
        ...scope, employer, origin: new URL(job.url).origin, tenant: job.tenant || null, wording: s,
      }, 'boolean') };
  }
  // Explicit examples change the meaning of sponsorship. Keep the full
  // definition and employer boundary. Do not feed these decisions to the
  // general work-authorization / sponsorship eligibility evaluator.
  if (scope?.period && !scope.posting && job.company && !field.limit && !field.when &&
      ['radio','select'].includes(field.type) && field.options.length === 2 &&
      ['no','yes'].every(choice => field.options.some(o => key(o) === choice))) {
    const support = /^(?:do|will|would) you (?:need|require) employer (?:support|assistance) to (?:obtain|maintain|obtain or maintain) (?:work authorization|authorization to work)(?: in (?:that|this) country)?(?:\? e\.g\. \(work permit\))?$/.test(s);
    const defined = s.match(/^(?:do|will|would) you (?:now or in the future |currently )?(?:need|require) (?:employer |visa |employment visa )?sponsorship(?: for (?:work authorization|employment visa status))?(?: now or in the future)? \((?:including|e\.g\.,?|for example,?) (.+)\)$/);
    if (support || (defined && defined[1].split(/\s*(?:,|\/|\band\b|\bor\b)\s*/).every(
        example => /^(?:f[ -]?1(?: cpt| opt)?|cpt|opt|stem[ -]opt|h[ -]?1b(?: visa)?)$/.test(example)))) {
      return { decision: descriptor(field.label, support ? 'employer-support' : 'defined-sponsorship', {
        ...scope, employer: key(job.company), origin: new URL(job.url).origin, tenant: job.tenant || null,
        wording: s,
      }, 'boolean') };
    }
  }
  // "us" may be either a pronoun or a country. Only replace a place after a preposition.
  if (
    s.includes('@') ||
    (/\bin the country (?:where|of employment|in which|for which)\b/.test(s) && countriesOf(job).length !== 1)
  )
    return { manual: 'Confirm the place and the purpose of this field' };
  const proposition = s
    .replace(/,/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\bnow or (?:at (?:any|some) (?:time|point) )?in (?:the )?future\b/g, 'now or in the future')
    .replace(
      /^do you (?:now|currently) or will you (?:at (?:any|some) (?:time|point) )?in the future (need|require) /,
      'will you now or in the future $1 '
    )
    .replace(
      /\b(?:in|within) the country (?:where (?:this|the) (?:role|job|position) is (?:located|based)|of employment|in which (?:this|the) (?:role|job|position) is (?:located|based)|for which you are applying)$/,
      'in @'
    )
    .replace(
      new RegExp(
        '(?<![\\p{L}])(in|within|en|au|aux|dans|für|im)(?:\\s+(?:the|la|le|les|der|dem|de|het|el)|\\s+l[\'’])?\\s+(' +
          regionRx.source +
          ')',
        'giu'
      ),
      (_, prep) => (prep.toLowerCase() === 'im' ? 'in' : prep.toLowerCase()) + ' @'
    );
  for (const [kind, re] of boolMatchers) {
    const m = proposition.match(re);
    if (!m) continue;
    if (!scope && kind !== 'prior') return { manual: 'Resolve country before matching this answer' };
    const dims = { ...scope };
    if (['authorization', 'sponsorship'].includes(kind)) {
      dims.horizon = /now or in the future|maintenant ou à l.avenir|jetzt oder in zukunft|ahora o en el futuro|\bever\b/.test(
        proposition
      )
        ? 'both'
        : /\bin the future\b|^will you be |^aurez-vous /.test(proposition)
          ? 'future'
          : /\b(?:currently|now|actuellement|derzeit|aktuell|actualmente|momenteel)\b/.test(proposition) ||
              kind === 'authorization'
            ? 'now'
            : /^will you /.test(proposition)
              ? 'future'
              : 'unspecified';
    } else if (kind === 'relocation') {
      if (
        /\b(?:permanent(?:ly)?|temporar(?:ily|y)|expense|pay|cost|funding|assistance|sponsor\w*|within|without|unpaid|reimburs\w*|for \d+|before|after|and|or|if|provided|require\w*)\b/.test(
          s
        )
      )
        return { manual: 'Review the additional relocation condition' };
      dims.city = key(m[1] || field.city || job.location);
      if (!dims.city || dims.city === 'remote' || (field.city && m[1] && key(field.city) !== key(m[1])))
        return { manual: 'Resolve relocation destination' };
      if (/\bable\b/.test(s)) dims.qualification = 'ability';
    } else if (kind === 'prior') dims.employer = key(job.company);
    else if (kind === 'enrollment')
      dims.institution = proposition.includes(' or ') ? 'either' : proposition.split(' ').at(-1);
    if (field.type === 'checkbox' && (!['enrollment', 'relocation'].includes(kind) || field.options.length))
      return { manual: 'Review a required attestation personally' };
    if (field.options.length && !matchBinaryPair(field.options))
      return { manual: 'Different answer choices' };
    return { decision: descriptor(safePrompt(field), kind, dims, 'boolean') };
  }
  if (field.type === 'checkbox') return { manual: 'A required checkbox is not consent' };
  const schedule = s.match(
    /^(?:are you available to work|can you work|will you be available to work) (full|part)[ -]time (?:during|in|for) (?:the )?(spring|summer|winter|autumn|fall) (20\d{2})$/
  );
  if (schedule) {
    const term = (schedule[2] === 'autumn' ? 'fall' : schedule[2]) + ' ' + schedule[3];
    if (
      !scope ||
      (scope.period && key(scope.period).replace(/\bautumn\b/g, 'fall') !== term) ||
      (field.options.length &&
        (field.options.length !== 2 ||
          !['yes', 'no'].every((x) => field.options.some((o) => key(o) === x))))
    )
      return { manual: 'Check the availability period and answer choices' };
    // Keep the posting fence on ambiguous seasons; an explicit question
    // cannot resolve a conflict between the advertisement and the policy.
    const times = scope;
    // An explicit workload and season do not settle a question about a
    // specific office, clock time, start day or required number of weeks.
    return {
      decision: descriptor(
        'Are you available to work ' + schedule[1] + ' time during ' + term + '?',
        'availability',
        { ...times, period: term, workload: schedule[1] + ' time' },
        'boolean'
      ),
    };
  }
  if (
    /^(?:what (?:is|are) your )?(?:expected|desired) (?:base hourly rate|hourly rate|(?:(?:annual|annualized|annualised|monthly) )?(?:base )?(?:salary|pay|compensation))(?: \([a-z]{3}\))?$/.test(
      s
    )
  ) {
    const currency = field.currency?.toUpperCase();
    if (
      !scope ||
      !['text', 'number', 'long'].includes(field.type) ||
      field.options.length ||
      !['hour', 'year', 'month'].includes(field.unit) ||
      !/^[A-Z]{3}$/.test(currency || '') ||
      (s.includes('hourly') && field.unit !== 'hour') ||
      (s.includes('annual') && field.unit !== 'year') ||
      (s.includes('monthly') && field.unit !== 'month') ||
      (s.includes('(') && !s.includes('(' + currency.toLowerCase() + ')'))
    )
      return { manual: 'Pay needs a market, currency and period' };
    return {
      decision: descriptor(
        field.label,
        'compensation',
        {
          ...scope,
          unit: field.unit,
          currency,
          role: key(job.title),
          basis: s.includes('compensation') && !s.includes('base ') ? 'total' : 'base',
          employer: key(job.company),
        },
        'number'
      ),
    };
  }
  if (
    scope &&
    /^(?:earliest (?:possible )?start date|when (?:can|could) you start|when are you available to start|what is your earliest start date|first available start date|earliest date available to start)$/.test(
      s
    )
  )
    return { decision: descriptor(field.label, 'start', scope, 'date') };
  // Do not let a near-match, compound predicate or negation inherit a yes/no.
  if (
    /\b(?:sponsor\w*|authori[zs]\w*|right to work|eligible|visa|work permit|require permission|not|without|never|unable)\b/i.test(
      s
    )
  )
    return { manual: 'Review compound, negated or restricted eligibility wording' };
  return {
    decision: descriptor(
      field.label,
      'exact',
      { jobId: job.id, version: job.version, wording: s, fieldType: field.type, limit: field.limit },
      field.options.length
        ? 'choice'
        : field.type === 'number'
          ? 'number'
          : field.type === 'date'
            ? 'date'
            : 'text',
      field.options
    ),
  };
}
const safePrompt = (field) => fold(field.label);
export function validateValue(spec, value) {
  const valid = {
    boolean: () => typeof value === 'boolean',
    number: () => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e10,
    date: () => isoDate(value),
    choice: () => spec.options.includes(value),
    text: () => typeof value === 'string' && !!fold(value) && value.length <= 2000,
  };
  assert(
    valid[spec.format]?.() && !guardText(String(value)).length,
    'Value does not meet the confirmed field type or safety policy.'
  );
  if (spec.kind === 'graduation' && spec.month)
    assert(
      value.startsWith(spec.month + '-'),
      'The precise date must match the approved graduation month. Correct the profile first.'
    );
  if (spec.kind === 'school-name')
    assert(fold(value).length <= 160 && !/[@:/]/.test(value), 'Review the school name.');
  if (spec.kind === 'exact' && spec.limit)
    assert(String(value).length <= spec.limit, 'Answer exceeds the stated length.');
  if (spec.kind === 'identity') {
    const clean = fold(value);
    const validPhone = /^(?:\+?\d[\d ().-]{5,34})$/.test(clean) && clean.replace(/\D/g, '').length >= 7;
    assert(
      spec.property === 'phone' ? validPhone : /^[\p{L}\p{M}][\p{L}\p{M} .'\u2019,-]{0,69}$/u.test(clean),
      'Review the missing contact detail. Update the profile directly for a different format.'
    );
    return clean;
  }
  return value;
}
export function decisionFor(
  spec,
  value,
  { expires, source = 'candidate', today = now().slice(0, 10) } = {}
) {
  assert(spec.key && spec.kind && spec.format, 'Select a pending question.');
  const ttl = [
    'authorization',
    'sponsorship',
    'defined-sponsorship',
    'employer-support',
    'start',
    'enrollment',
    'graduation',
    'identity',
    'availability',
  ].includes(spec.kind)
    ? 90
    : 365;
  const limit = new Date(Date.parse(today) + ttl * 86400000).toISOString().slice(0, 10);
  const end = expires || limit;
  assert(
    isoDate(today) && isoDate(end) && end >= today && end <= limit,
    'Invalid answer lifetime. This answer expires after at most ' + ttl + ' days.'
  );
  assert(['candidate', ...agentFamilies].includes(source), 'Unknown memory source.');
  return { ...spec, value: validateValue(spec, value), source, confirmed: today, expires: end };
}
function graduationQuestion(profile, label = 'Graduation date') {
  const program = profile.entries.filter(
    (e) =>
      e.kind === 'education' &&
      (!profile.primaryEducation || profile.primaryEducation === e.id) &&
      !profile.preferences.hide.includes(e.id)
  );
  if (program.length !== 1) return null;
  const { id, title, organization, dates } = program[0];
  return descriptor(
    label,
    'graduation',
    {
      program: id,
      study: hash([title, organization, dates]).slice(0, 16),
      month: profile.educationMonth || null,
    },
    'date'
  );
}
export function withConfirmedEducation(profile, decisions, today) {
  if (profile.educationDate) return profile;
  const q = graduationQuestion(profile);
  const d = q && decisions.find((x) => x.key === q.key && x.confirmed <= today && x.expires >= today);
  return d ? { ...profile, educationDate: validateValue(q, d.value) } : profile;
}
function mapValue(value, field) {
  if (value === undefined || value === null || value === '') return { manual: 'Missing profile value' };
  const answer = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);
  if (field.limit && answer.length > field.limit) return { manual: 'Answer exceeds field length' };
  if (field.options.length) {
    if (typeof value === 'boolean') {
      const pair = matchBinaryPair(field.options);
      if (pair) return { value: value ? pair.yes : pair.no };
    }
    const matches = field.options.filter((o) => key(o) === key(answer));
    if (matches.length !== 1) return { manual: 'No exact option match' };
    return { value: matches[0] };
  }
  if (['radio', 'select'].includes(field.type)) return { manual: 'Choice list is missing' };
  if (
    (field.type === 'date' && !isoDate(answer)) ||
    (field.type === 'number' && !/^\d+(\.\d+)?$/.test(answer)) ||
    (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer))
  )
    return { manual: 'Format mismatch' };
  return { value: answer };
}
// Allocate *active* controls together. An earlier optional website cannot
// consume the only answer to a later required one. Three profile destinations
// give at most eight sets of already-used URLs, even for long repeaters.
function websiteAssignments(active, profile, used) {
  const bits = new Map();
  const sites = [];
  for (const name of orderedLinks(profile.preferences.linkOrder)) {
    const value = profile.links?.[name];
    if (!value || withheld(value, profile.preferences.avoid)) continue;
    const href = new URL(value).href;
    if (used.has(href)) continue;
    if (!bits.has(href)) bits.set(href, 1 << bits.size);
    sites.push({ name, value, href, bit: bits.get(href) });
  }
  let suffix = Array.from({ length: 1 << bits.size }, () => ({ score: 0, picks: [] }));
  for (const { index, field, path } of [...active].reverse()) {
    const dedicated = !['links.generic', 'links.choice'].includes(path);
    const compatible = sites.filter(({ name, value }) =>
      ['text', 'long', 'url'].includes(field.type) && !field.options.length &&
      (!field.limit || value.length <= field.limit) &&
      (!dedicated || path === 'links.' + name) && (path !== 'links.choice' || name !== 'linkedin'));
    // Base four: maximize required fills, dedicated required fills, optional
    // fills, then dedicated optional fills. Ties keep earlier fields and the
    // candidate's preferred order. Each count is at most three.
    const points = field.required ? 64 + (dedicated ? 16 : 0) : 4 + (dedicated ? 1 : 0);
    suffix = suffix.map((skip, mask) => {
      let best = skip;
      for (const site of compatible) {
        if (mask & site.bit) continue;
        const next = suffix[mask | site.bit];
        const score = next.score + points;
        if (score > best.score || (score === best.score && best === skip))
          best = { score, picks: [[index, site], ...next.picks] };
      }
      return best;
    });
  }
  return new Map(suffix[0].picks);
}

// Only positive, single-clause questions about current staff. A past employee,
// affiliate, external auditor, government official or financial interest is
// a different proposition. Do not guess from keywords or fuzzy similarity.
function noConnection(field, job, profile, today) {
  const rule = profile.noCurrentConnections;
  return !!rule && rule.confirmed <= today && !!job.company &&
    rule.postings[job.id] === job.company && connectionQuestion(field, job);
}

function connectionQuestion(field, job) {
  if (field.required !== true || field.group || field.when || field.protection || field.limit ||
      !['radio', 'select'].includes(field.type) || field.options.length !== 2 ||
      !['yes', 'no'].every((v) => field.options.some((o) => key(o) === v))) return false;
  const text = punctuation(field.label);
  const employer = key(job.company);
  const stems = [
    'do you know anyone at ', 'do you know anyone who works at ',
    'do you know anyone currently working at ', 'do you know anyone working for ',
    'do you know anyone who currently works at ', 'do you know anyone who works for ',
    'do you have any relatives working at ', 'do you have any family members working at ',
    'are you related to anyone who works at ', 'are you related to anyone currently working at ',
    'do you have any relatives employed by ', 'are you related to any current employee of ',
  ];
  return stems.some((prefix) => text === prefix + employer);
}

export function resolveFields(
  job,
  profile,
  policy,
  { decisions = [], today = now().slice(0, 10), snapshots = {} } = {}
) {
  profile = forProfession(profile, domainSummary(job.title, policy.customDomain).code);
  const resolved = [];
  const rules = { ...policy, optionalFields: profile.preferences.optionalFields };
  const concepts = job.fields.map((field) => interpret(field, job, rules));
  const active = (field) => {
    if (!field.when) return true;
    const parent = resolved[field.when.field];
    if (parent?.state !== 'filled') return false;
    const expected = field.when.equals;
    if (
      typeof expected === 'boolean' &&
      typeof parent.value === 'string' &&
      ['yes', 'no'].includes(key(parent.value))
    )
      return (key(parent.value) === 'yes') === expected;
    return key(parent.value) === key(expected);
  };
  const resolveOne = (field, index) => {
    const base = { index, label: fold(field.label), required: field.required, type: field.type };
    if (!active(field)) return { ...base, state: 'inactive', reason: 'A prerequisite was not satisfied' };
    const concept = concepts[index];
    if (concept.skip) return { ...base, state: 'skipped', reason: concept.skip };
    const manual = (reason) => ({ ...base, state: 'manual', reason });
    if (concept.manual) return manual(concept.manual);
    if (concept.background) {
      const result = backgroundValue(concept.background, profile, snapshots, today);
      const stop = (reason) =>
        field.required === false ? { ...base, state: 'skipped', reason } : manual(reason);
      if (!result) return stop('Review the exact language level or award status. No supported value.');
      if (
        concept.background.kind === 'ability' &&
        field.options.length &&
        (field.options.length !== 2 || !['yes', 'no'].every((x) => field.options.some((o) => key(o) === x)))
      )
        return stop('Review the available language choices');
      if (
        concept.background.property === 'dates' &&
        /^year/.test(punctuation(field.label)) &&
        !/^\d{4}$/.test(result.value)
      )
        return stop('Check award year');
      const mapped = mapValue(result.value, field);
      return mapped.manual
        ? stop(mapped.manual)
        : { ...base, state: 'filled', source: result.source, ...mapped };
    }
    if (concept.entry) {
      const { kind, index, property } = concept.entry;
      const entry = profile.entries.filter(
        (e) => e.kind === kind && !profile.preferences.hide.includes(e.id)
      )[index];
      if (
        !entry ||
        !visibleEntry(entry, profile) ||
        (entry.facts.length && !eligibleFacts(profile, snapshots).some((f) => f.entryId === entry.id))
      )
        return manual('No approved entry for this section');
      if (kind === 'project' && property === 'description') {
        if (!['text', 'long'].includes(field.type) || field.options.length)
          return manual('Review the project description control');
        const required = new Set(
          requirementsFor(job, policy.customDomain?.skills).map((r) => canonical(r.skill))
        );
        const fact = eligibleFacts(profile, snapshots)
          .filter((f) => f.entryId === entry.id && (!field.limit || f.text.length <= field.limit))
          .map((f) => ({ f, fit: f.skills.filter((s) => required.has(canonical(s))).length }))
          .sort((a, b) => b.fit - a.fit)[0]?.f;
        return fact
          ? { ...base, state: 'filled', source: 'entry.' + entry.id + '.fact.' + fact.id, value: fact.text }
          : manual('No approved description fits this project control');
      }
      const value = entry[property];
      if (value && withheld(value, profile.preferences.avoid))
        return manual('Excluded by candidate preference');
      const mapped = mapValue(value, field);
      return mapped.manual
        ? manual(mapped.manual)
        : { ...base, state: 'filled', source: 'entry.' + entry.id + '.' + property, ...mapped };
    }
    if (concept.path === 'educationDate' && !profile.educationDate) {
      if (!['date', 'text'].includes(field.type) || field.options.length)
        return manual('Graduation date needs review for this input format');
      concept.decision = graduationQuestion(profile, field.label);
      if (!concept.decision) return manual('Select the relevant degree before giving a date');
      delete concept.path;
    }
    if (
      ['givenName', 'familyName', 'phone', 'city'].includes(concept.path) &&
      !profile[concept.path] &&
      field.required === true &&
      field.type === 'text' &&
      !field.options.length
    ) {
      const prompts = {
        givenName: 'What first name should appear on the application?',
        familyName: 'What last name should appear on the application?',
        phone: 'What contact phone number should be used?',
        city: 'What is your current city?',
      };
      const property = concept.path;
      concept.decision = descriptor(prompts[property], 'identity', { property }, 'text');
      delete concept.path;
    }
    if (concept.path === 'file') return { ...base, state: 'attachment', source: 'reviewed-resume' };
    if (concept.path) {
      const value = concept.path.split('.').reduce((obj, k) => obj?.[k], profile);
      const mapped = mapValue(value, field);
      if (mapped.manual && field.required === false)
        return { ...base, state: 'skipped', reason: 'Optional link not set' };
      return mapped.manual
        ? manual(mapped.manual)
        : { ...base, state: 'filled', source: 'profile.' + concept.path, ...mapped };
    }
    const q = concept.decision;
    if (field.when) {
      // The otherwise identical question may mean something different on a
      // conditional branch. Keep its approval local to this version.
      q.jobId = job.id;
      q.version = job.version;
      q.branch = field.when.field;
      q.key = hash([q.key, q.jobId, q.version, field.when]).slice(0, 24);
    }
    const previous = decisions.filter((d) => d.key === q.key && d.confirmed <= today && d.expires >= today);
    if (previous.length > 1 && distinct(previous.map((d) => d.value)).length > 1)
      return manual('Conflicting confirmed answers');
    if (!previous.length && q.kind === 'exact' && !decisions.some((d) => d.key === q.key) &&
        noConnection(field, job, profile, today))
      return { ...base, state: 'filled', source: 'candidate.noCurrentConnections', ...mapValue(false, field) };
    if (!previous.length) return { ...base, state: 'ask', question: q };
    const d = previous.at(-1);
    if (q.kind === 'start' && d.value < today)
      return { ...base, state: 'ask', question: { ...q, reason: 'Start date passed' } };
    if (field.type === 'checkbox') {
      if (d.value !== true || field.required !== true)
        return manual('The required box would contradict the approved decision');
      return { ...base, state: 'filled', source: 'decision.' + q.key, value: true };
    }
    const mapped = mapValue(validateValue(q, d.value), field);
    return mapped.manual
      ? manual(mapped.manual)
      : { ...base, state: 'filled', source: 'decision.' + q.key, ...mapped };
  };
  const used = new Set();
  // Conditional fields always refer to an earlier control. Revisit children
  // only after their actual parent value is known; never reassign a parent.
  for (;;) {
    const websites = [];
    for (const [index, field] of job.fields.entries()) {
      if (resolved[index] || (field.when && !resolved[field.when.field])) continue;
      const { path } = concepts[index];
      if (path?.startsWith('links.') && active(field)) websites.push({ index, field, path });
      else resolved[index] = resolveOne(field, index);
    }
    if (!websites.length) break;
    const choices = websiteAssignments(websites, profile, used);
    for (const { index, field } of websites) {
      const base = { index, label: fold(field.label), required: field.required, type: field.type };
      const site = choices.get(index);
      if (site) {
        used.add(site.href);
        resolved[index] = { ...base, state: 'filled', source: 'profile.links.' + site.name, value: site.value };
      } else {
        resolved[index] = { ...base, state: field.required ? 'manual' : 'skipped',
          reason: 'No distinct approved website fits this control' };
      }
    }
  }
  assert(resolved.length === job.fields.length && !resolved.includes(undefined), 'Invalid field dependency.');
  return resolved;
}

export function groupQuestions(results) {
  const groups = new Map();
  for (const result of results)
    for (const field of result.fields || [])
      if (field.state === 'ask') {
        const q = field.question;
        if (!groups.has(q.key)) groups.set(q.key, { ...q, jobIds: [], occurrences: 0, examples: [] });
        const group = groups.get(q.key);
        group.occurrences++;
        if (!group.jobIds.includes(result.id)) group.jobIds.push(result.id);
        if (group.examples.length < 5 && !group.examples.includes(field.label))
          group.examples.push(field.label);
      }
  return [...groups.values()].sort(
    (a, b) =>
      b.jobIds.length - a.jobIds.length || b.occurrences - a.occurrences || a.key.localeCompare(b.key)
  );
}
