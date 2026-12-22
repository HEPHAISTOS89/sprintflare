import { assert, fold, guardText, isoDate, distinct } from '../common/safety.mjs';

// Import the JSON document itself, never execute HTML, follow @context,
// dereference @id, infer application fields or visit an advertised URL.
const array = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
function date(value) {
  if (!value) return undefined;
  const day = String(value).slice(0, 10);
  assert(isoDate(day) && /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value), 'Invalid posting date.');
  return day;
}
function pay(input) {
  const unit = input?.value;
  if (!unit || !['HOUR', 'MONTH', 'YEAR'].includes(unit.unitText)) return undefined;
  const min = unit.minValue ?? unit.value,
    max = unit.maxValue ?? unit.value;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !/^[A-Z]{3}$/.test(input.currency || ''))
    return undefined;
  return { currency: input.currency, period: unit.unitText.toLowerCase(), min, max };
}
function shape(item) {
  assert(!guardText(JSON.stringify(item)).length, 'Untrusted structured job metadata.');
  const company = item.hiringOrganization?.name;
  assert(
    typeof company === 'string' && typeof item.title === 'string' && typeof item.description === 'string',
    'Check employer, title and description.'
  );
  const addresses = array(item.jobLocation)
    .map((p) => p.address)
    .filter(Boolean);
  const countryName = (c) => (typeof c === 'string' ? c : c?.name);
  const countries = distinct(addresses.map((a) => countryName(a.addressCountry)).filter(Boolean));
  const location = addresses
    .map((a) =>
      [a.addressLocality, a.addressRegion, countryName(a.addressCountry)].filter(Boolean).join(', ')
    )
    .filter(Boolean)
    .join(' | ');
  const jobs = array(item.employmentType);
  const employment =
    jobs.length === 1
      ? { INTERN: 'internship', FULL_TIME: 'full_time', CONTRACTOR: 'contract', PART_TIME: 'part_time' }[
          jobs[0]
        ]
      : undefined;
  const reference = typeof item.identifier === 'string' ? item.identifier : item.identifier?.value;
  const description = [
    item.description,
    ...array(item.qualifications).map((s) => (typeof s === 'string' ? 'Qualifications: ' + s : '')),
  ].join(' ');
  return {
    url: item.url,
    title: fold(item.title),
    company: fold(company),
    description,
    employment,
    country: countries.length === 1 && /^[A-Za-z]{2}$/.test(countries[0]) ? countries[0].toUpperCase() : '',
    location,
    workplace: item.jobLocationType === 'TELECOMMUTE' ? 'remote' : undefined,
    posted: date(item.datePosted),
    closes: date(item.validThrough),
    pay: pay(item.baseSalary),
    requisition:
      typeof reference === 'string' || Number.isSafeInteger(reference) ? String(reference) : undefined,
    status: 'unknown',
    login: 'unknown',
  };
}
export function structuredRows(document) {
  const items = array(document).flatMap((obj) => array(obj?.['@graph'] || obj));
  assert(items.length <= 10000, 'Too many structured objects.');
  return items.filter((i) => array(i?.['@type']).includes('JobPosting')).map(shape);
}
