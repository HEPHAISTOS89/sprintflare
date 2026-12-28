import { distinct } from './safety.mjs';

export const RESUME_LANGUAGES = Object.freeze(['en', 'fr', 'de', 'es', 'nl', 'it']);

export const EU_MEMBERS = Object.freeze(
  new Set([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
    'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  ])
);

export const EEA_MEMBERS = Object.freeze(new Set([...EU_MEMBERS, 'IS', 'LI', 'NO']));

const A4_COUNTRIES = Object.freeze(
  new Set([...EEA_MEMBERS, 'GB', 'CH', 'AU', 'NZ', 'IN', 'SG'])
);

export function isEuMember(code) {
  return !!code && EU_MEMBERS.has(String(code).toUpperCase());
}

export function isEeaMember(code) {
  return !!code && EEA_MEMBERS.has(String(code).toUpperCase());
}

export function paperForCountry(code) {
  if (!code) return 'letter';
  return A4_COUNTRIES.has(String(code).toUpperCase()) ? 'a4' : 'letter';
}

export function regionMatchesCountry(regionCode, jobCountry) {
  const r = String(regionCode || '').toUpperCase();
  const c = String(jobCountry || '').toUpperCase();
  if (!r || !c) return false;
  if (r === c) return true;
  if (r === 'EU') return isEuMember(c);
  if (r === 'EEA') return isEeaMember(c);
  return false;
}

const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );
const US_STATE_RX = new RegExp(',\\s*(?:' + US_STATES.join('|') + ')(?:\\b|$)');

const COUNTRY_PATTERNS = [
  [/\b(?:united states|usa|u\.s\.a?|texas|california|delaware|illinois|massachusetts|washington dc|pennsylvania|florida)\b/i, 'US'],
  [/\b(?:canada|ontario|quebec|québec|british columbia|alberta)\b/i, 'CA'],
  [/\b(?:united kingdom|uk|great britain|(?<!new )england|scotland|northern ireland|(?<!new south )wales)\b/i, 'GB'],
  [/\bfrance\b/i, 'FR'],
  [/\b(?:germany|deutschland|allemagne)\b/i, 'DE'],
  [/\b(?:switzerland|schweiz|suisse|svizzera)\b/i, 'CH'],
  [/\b(?:belgium|belgique|belgi[ëe])\b/i, 'BE'],
  [/\b(?:netherlands|holland|nederland|pays-bas)\b/i, 'NL'],
  [/\b(?:luxembourg|luxemburg)\b/i, 'LU'],
  [/\b(?:austria|[öo]sterreich|autriche)\b/i, 'AT'],
  [/(?<!northern )\b(?:ireland|irlande|irland)\b/i, 'IE'],
  [/\b(?:spain|espa[ñn]a|espagne|spanien)\b/i, 'ES'],
  [/\b(?:italy|italia|italie|italien)\b/i, 'IT'],
  [/\bportugal\b/i, 'PT'],
  [/\b(?:sweden|sverige|su[èe]de|schweden)\b/i, 'SE'],
  [/\b(?:denmark|danmark|danemark|d[äa]nemark)\b/i, 'DK'],
  [/\b(?:norway|norge|norv[èe]ge|norwegen)\b/i, 'NO'],
  [/\b(?:finland|suomi|finlande|finnland)\b/i, 'FI'],
  [/\b(?:poland|polska|pologne|polen)\b/i, 'PL'],
  [/\b(?:australia|australie|australien)\b/i, 'AU'],
  [/\b(?:new zealand|nouvelle-z[ée]lande|neuseeland)\b/i, 'NZ'],
  [/\bindia\b/i, 'IN'],
  [/\bsingapore\b/i, 'SG'],
  [/(?<!new )\bmexico\b/i, 'MX'],
  [/\bbrazil\b/i, 'BR'],
];

const CITY_PATTERNS = [
  [/\b(?:san francisco|new york|seattle|boston|chicago|austin|los angeles|denver|atlanta)\b/i, 'US'],
  [/\b(?:toronto|vancouver|montr[eé]al|ottawa|calgary)\b/i, 'CA'],
  [/\b(?:london|manchester|edinburgh|bristol|cambridge uk)\b/i, 'GB'],
  [/\b(?:paris|lyon|marseille|toulouse|bordeaux|lille|nantes|strasbourg)\b/i, 'FR'],
  [/\b(?:berlin|munich|m[üu]nchen|hamburg|frankfurt|k[öo]ln|cologne|stuttgart|d[üu]sseldorf)\b/i, 'DE'],
  [/\b(?:z[üu]rich|zurich|gen[èe]ve|geneva|basel|b[âa]le|lausanne|bern|berne)\b/i, 'CH'],
  [/\b(?:brussels|bruxelles|brussel|antwerp|antwerpen|ghent|gent)\b/i, 'BE'],
  [/\b(?:amsterdam|rotterdam|utrecht|eindhoven|the hague|den haag)\b/i, 'NL'],
  [/\b(?:vienna|wien|graz)\b/i, 'AT'],
  [/\b(?:dublin|cork|galway)\b/i, 'IE'],
  [/\b(?:madrid|barcelona|valencia|bilbao|seville|sevilla|m[áa]laga)\b/i, 'ES'],
  [/\b(?:milan|milano|rome|roma|turin|torino|bologna|florence|firenze)\b/i, 'IT'],
  [/\b(?:lisbon|lisboa|porto)\b/i, 'PT'],
  [/\b(?:stockholm|gothenburg|g[öo]teborg|malm[öo])\b/i, 'SE'],
  [/\b(?:copenhagen|k[øo]benhavn|aarhus)\b/i, 'DK'],
  [/\b(?:oslo|bergen|trondheim)\b/i, 'NO'],
  [/\b(?:helsinki|espoo|tampere)\b/i, 'FI'],
  [/\b(?:warsaw|warszawa|krak[óo]w|krakow|wroc[łl]aw|gda[ńn]sk)\b/i, 'PL'],
  [/\b(?:sydney|melbourne|brisbane|perth|adelaide|canberra)\b/i, 'AU'],
  [/\b(?:auckland|wellington|christchurch)\b/i, 'NZ'],
  [/\b(?:bengaluru|bangalore)\b/i, 'IN'],
];

export function detectCountries(job) {
  const code = /^[a-z]{2}$/i.test(job.country) ? job.country.toUpperCase() : '';
  const c = code ? [code === 'UK' ? 'GB' : code] : [];
  const loc = (code ? '' : job.country || '') + ' ' + (job.location || '');
  // A different explicit market in the location is a conflict, not a
  // reason to reuse sensitive answers for the first country field.
  // ISO codes can also be US states. Resolve each location separately,
  // retaining both candidates when there is no disambiguating evidence.
  const states = loc.replace(/([^,;|/]*),\s*(CA|DE|WA)\b/g, (match, city, abbr) => {
    const market = abbr === 'WA' ? 'AU' : abbr;
    const hint = CITY_PATTERNS.some(([rx, id]) => id === market && rx.test(city));
    const american = /\b(?:los angeles|san (?:francisco|diego|jose)|sacramento|oakland|irvine|palo alto|mountain view|wilmington|dover|newark|seattle|vancouver|redmond|bellevue)\b/i.test(city);
    if (hint || code === market) c.push(market);
    else if (american || code === 'US' || /\b(?:USA|United States)\b/i.test(loc)) c.push('US');
    else c.push('US', market);
    return city;
  });
  if (/\bUS\b/.test(loc) || US_STATE_RX.test(states)) c.push('US');
  if (/,\s*(?:ON|BC|QC|AB|NS|MB|SK)\b/.test(loc)) c.push('CA');
  if (/,\s*(?:NSW|VIC|QLD|ACT|TAS)\b/.test(loc)) c.push('AU');
  for (const [rx, id] of COUNTRY_PATTERNS) if (rx.test(loc)) c.push(id);
  if (!c.length) {
    for (const [rx, id] of CITY_PATTERNS) if (rx.test(loc)) c.push(id);
  }
  return distinct(c);
}

export const SUPPORTED_CURRENCY_CODES = Object.freeze([
  'USD', 'CAD', 'GBP', 'EUR', 'CHF', 'AUD', 'NZD', 'SEK', 'DKK', 'NOK', 'PLN',
]);

export function currencyUnit(rawUnit, countries = []) {
  const upper = String(rawUnit || '').trim().toUpperCase();
  if (!upper) return null;
  const direct = {
    US$: 'USD',
    CA$: 'CAD',
    AU$: 'AUD',
    A$: 'AUD',
    NZ$: 'NZD',
    '£': 'GBP',
    '€': 'EUR',
    'ZŁ': 'PLN',
    CHF: 'CHF',
  }[upper];
  if (direct) return direct;
  if (upper === '$') {
    return countries.length === 1 ? { US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD' }[countries[0]] || null : null;
  }
  if (upper === 'KR') {
    return countries.length === 1 ? { SE: 'SEK', DK: 'DKK', NO: 'NOK' }[countries[0]] || null : null;
  }
  return /^[A-Z]{3}$/.test(upper) ? upper : null;
}

export const WORK_AUTH_REGIONS = Object.freeze({
  'united states of america': 'US',
  'united states': 'US',
  'u.s.a.': 'US',
  'u.s.a': 'US',
  us: 'US',
  'u.s.': 'US',
  'u.s': 'US',
  usa: 'US',
  'états-unis': 'US',
  'etats-unis': 'US',
  canada: 'CA',
  france: 'FR',
  'united kingdom': 'GB',
  uk: 'GB',
  'u.k.': 'GB',
  'u.k': 'GB',
  'great britain': 'GB',
  'royaume-uni': 'GB',
  germany: 'DE',
  deutschland: 'DE',
  allemagne: 'DE',
  switzerland: 'CH',
  schweiz: 'CH',
  suisse: 'CH',
  svizzera: 'CH',
  belgium: 'BE',
  belgique: 'BE',
  'belgië': 'BE',
  belgie: 'BE',
  netherlands: 'NL',
  'the netherlands': 'NL',
  nederland: 'NL',
  'pays-bas': 'NL',
  luxembourg: 'LU',
  luxemburg: 'LU',
  austria: 'AT',
  'österreich': 'AT',
  osterreich: 'AT',
  autriche: 'AT',
  ireland: 'IE',
  irlande: 'IE',
  spain: 'ES',
  'españa': 'ES',
  espana: 'ES',
  espagne: 'ES',
  italy: 'IT',
  italia: 'IT',
  italie: 'IT',
  portugal: 'PT',
  sweden: 'SE',
  sverige: 'SE',
  'suède': 'SE',
  suede: 'SE',
  denmark: 'DK',
  danmark: 'DK',
  danemark: 'DK',
  norway: 'NO',
  norge: 'NO',
  'norvège': 'NO',
  norvege: 'NO',
  finland: 'FI',
  suomi: 'FI',
  finlande: 'FI',
  poland: 'PL',
  polska: 'PL',
  pologne: 'PL',
  australia: 'AU',
  australie: 'AU',
  'new zealand': 'NZ',
  'nouvelle-zélande': 'NZ',
  'nouvelle-zelande': 'NZ',
  'european union': 'EU',
  eu: 'EU',
  'union européenne': 'EU',
  'union europeenne': 'EU',
  ue: 'EU',
  'europäische union': 'EU',
  'europaische union': 'EU',
  'unión europea': 'EU',
  'union europea': 'EU',
  'europese unie': 'EU',
  'european economic area': 'EEA',
  eea: 'EEA',
  'espace économique européen': 'EEA',
  'espace economique europeen': 'EEA',
  eee: 'EEA',
  ewr: 'EEA',
});

const escapedRegions = Object.keys(WORK_AUTH_REGIONS)
  .sort((a, b) => b.length - a.length)
  .map((r) => r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

export const WORK_AUTH_REGION_RX = new RegExp(
  '(?<![\\p{L}])(?:' + escapedRegions.join('|') + ')(?![\\p{L}])',
  'giu'
);

export const RESUME_HEADINGS = Object.freeze({
  en: Object.freeze({
    employment: 'Experience',
    education: 'Education',
    research: 'Research',
    project: 'Projects',
    volunteering: 'Community',
    award: 'Honors & awards',
    certification: 'Certifications',
    leadership: 'Leadership',
    publication: 'Publications',
    presentation: 'Presentations',
    skills: 'Skills',
    languages: 'Languages',
  }),
  fr: Object.freeze({
    employment: 'Expérience',
    education: 'Formation',
    research: 'Recherche',
    project: 'Projets',
    volunteering: 'Engagement',
    award: 'Distinctions',
    certification: 'Certifications',
    leadership: 'Leadership',
    publication: 'Publications',
    presentation: 'Présentations',
    skills: 'Compétences',
    languages: 'Langues',
  }),
  de: Object.freeze({
    employment: 'Berufserfahrung',
    education: 'Ausbildung',
    research: 'Forschung',
    project: 'Projekte',
    volunteering: 'Engagement',
    award: 'Auszeichnungen',
    certification: 'Zertifikate',
    leadership: 'Führungserfahrung',
    publication: 'Publikationen',
    presentation: 'Vorträge',
    skills: 'Fähigkeiten',
    languages: 'Sprachen',
  }),
  es: Object.freeze({
    employment: 'Experiencia',
    education: 'Formación',
    research: 'Investigación',
    project: 'Proyectos',
    volunteering: 'Comunidad',
    award: 'Reconocimientos',
    certification: 'Certificaciones',
    leadership: 'Liderazgo',
    publication: 'Publicaciones',
    presentation: 'Presentaciones',
    skills: 'Habilidades',
    languages: 'Idiomas',
  }),
  nl: Object.freeze({
    employment: 'Ervaring',
    education: 'Opleiding',
    research: 'Onderzoek',
    project: 'Projecten',
    volunteering: 'Vrijwilligerswerk',
    award: 'Onderscheidingen',
    certification: 'Certificaten',
    leadership: 'Leiderschap',
    publication: 'Publicaties',
    presentation: 'Presentaties',
    skills: 'Vaardigheden',
    languages: 'Talen',
  }),
  it: Object.freeze({
    employment: 'Esperienza',
    education: 'Formazione',
    research: 'Ricerca',
    project: 'Progetti',
    volunteering: 'Volontariato',
    award: 'Riconoscimenti',
    certification: 'Certificazioni',
    leadership: 'Leadership',
    publication: 'Pubblicazioni',
    presentation: 'Presentazioni',
    skills: 'Competenze',
    languages: 'Lingue',
  }),
});

export function sectionNames(language = 'en') {
  return RESUME_HEADINGS[language] || RESUME_HEADINGS.en;
}

export const ATS_PATTERNS = Object.freeze([
  ['greenhouse', /(?:^|\.)greenhouse\.io$/i],
  ['lever', /(?:^|\.)lever\.co$/i],
  ['ashby', /(?:^|\.)ashbyhq\.com$/i],
  ['workday', /(?:^|\.)myworkdayjobs\.com$|(?:^|\.)myworkdaysite\.com$/i],
  ['smartrecruiters', /(?:^|\.)smartrecruiters\.com$/i],
  ['workable', /(?:^|\.)workable\.com$/i],
  ['icims', /(?:^|\.)icims\.com$/i],
  ['bamboohr', /(?:^|\.)bamboohr\.com$/i],
  ['personio', /(?:^|\.)personio\.(?:de|com)$/i],
  ['successfactors', /(?:^|\.)jobs\.hr\.cloud\.sap$|(?:^|\.)successfactors\.(?:com|eu)$/i],
  ['ukg', /(?:^|\.)ultipro\.com$|(?:^|\.)ukg\.net$/i],
  ['wttj', /(?:^|\.)welcometothejungle\.com$/i],
  ['teamtailor', /(?:^|\.)teamtailor\.com$/i],
  ['recruitee', /(?:^|\.)recruitee\.com$/i],
  ['oracle', /(?:^|\.)oraclecloud\.com$|(?:^|\.)taleo\.net$/i],
  ['pinpoint', /(?:^|\.)pinpointhq\.com$/i],
  ['join', /(?:^|\.)join\.com$/i],
  ['breezy', /(?:^|\.)breezy\.hr$/i],
  ['jazzhr', /(?:^|\.)applytojob\.com$/i],
]);

export const TENANT_ISOLATED_ATS = Object.freeze(
  new Set([
    'workday',
    'bamboohr',
    'personio',
    'icims',
    'successfactors',
    'teamtailor',
    'recruitee',
    'oracle',
    'pinpoint',
    'breezy',
    'jazzhr',
  ])
);

export const MULTI_PART_TLDS = Object.freeze(
  new Set([
    'co.uk', 'org.uk', 'ac.uk', 'com.au', 'org.au', 'co.nz', 'co.jp',
    'com.br', 'com.mx', 'co.in', 'com.es', 'com.fr', 'co.za',
  ])
);

const BINARY_OPTION_PAIRS = Object.freeze([
  ['yes', 'no'],
  ['oui', 'non'],
  ['ja', 'nein'],
  ['ja', 'nee'],
  ['sí', 'no'],
  ['si', 'no'],
  ['sì', 'no'],
  ['sim', 'não'],
  ['sim', 'nao'],
  ['ja', 'nej'],
  ['ja', 'nei'],
  ['kyllä', 'ei'],
  ['tak', 'nie'],
]);

export function matchBinaryPair(options = []) {
  if (!Array.isArray(options) || options.length !== 2) return null;
  const lowered = options.map((o) => String(o).trim().toLowerCase());
  for (const [yesWord, noWord] of BINARY_OPTION_PAIRS) {
    const yesIdx = lowered.indexOf(yesWord);
    const noIdx = lowered.indexOf(noWord);
    if (yesIdx !== -1 && noIdx !== -1 && yesIdx !== noIdx) {
      return { yes: options[yesIdx], no: options[noIdx] };
    }
  }
  return null;
}

