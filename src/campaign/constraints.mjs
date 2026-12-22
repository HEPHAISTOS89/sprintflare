import { fold, key, distinct } from '../common/safety.mjs';

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const seasons = { spring: 3, summer: 6, autumn: 9, fall: 9, winter: 12 };
function monthNumber(s) {
  const lower = key(s);
  return months.indexOf(lower.slice(0, 3)) + 1 || seasons[lower] || null;
}
// A declared start term in the title takes precedence over dates in prose
// about other internships, graduation or cohorts. Preserve all conflicting
// terms for the answer-memory boundary, where over-sharing is more costly.
function seasonWords(text) {
  return key(text)
    .replace(/(?<![a-z])(?:été|ete)(?![a-z])/gu, 'summer')
    .replace(/\bautomne\b/g, 'fall')
    .replace(/\bprintemps\b/g, 'spring')
    .replace(/\bhiver\b/g, 'winter')
    .replace(/\bautumn\b/g, 'fall');
}
export function seasonTerms(text) {
  const normalized = seasonWords(text)
    .replace(/\bautumn\b/g, 'fall')
    .replace(
      /\b(spring|summer|winter|fall)\s*(?:\/|or|and|&)\s*(spring|summer|winter|fall)\s+(20\d{2})\b/g,
      '$1 $3 or $2 $3'
    )
    .replace(
      /\b(20\d{2})\s+(spring|summer|winter|fall)\s*(?:\/|or|and|&)\s*(spring|summer|winter|fall)\b/g,
      '$1 $2 or $1 $3'
    );
  const forward = [
    ...normalized.matchAll(
      /\b(spring|summer|winter|fall|hiver|printemps|automne)\s+(?:(?:intern(?:ship)?s?|co[- ]?op|program)\s+)?\(?(20\d{2})\b/g
    ),
  ].map((m) => m[1] + ' ' + m[2]);
  const reversed = [
    ...normalized.matchAll(/\b(20\d{2})\s+(spring|summer|winter|fall|hiver|printemps|automne)\b/g),
  ].map((m) => m[2] + ' ' + m[1]);
  const ranges = [...normalized.matchAll(/\b(spring|summer|winter|fall)\s*\([^)]{0,52}\b(20\d{2})\b/g)].map(
    (m) => m[1] + ' ' + m[2]
  );
  return distinct([...forward, ...reversed, ...ranges]);
}
function descriptionTerms(text) {
  // Distinguish the job's start from a candidate's degree or class year.
  const body = text
    .replace(
      /\b(?:graduat(?:e|ing|ion)(?: date)?|class of|degree completion)\b[^.•;]{0,42}?\b(?:(?:summer|spring|winter|fall|autumn)\s+20\d{2}|20\d{2}\s+(?:summer|spring|winter|fall|autumn))\b/gi,
      ' '
    )
    .replace(/\b(?:summer|spring|winter|fall|autumn)\s+20\d{2}\s+(?:graduat(?:e|es|ion)|class)\b/gi, ' ');
  return seasonTerms(body);
}
export function seasonMatches(job, period) {
  const request = seasonWords(period);
  const parts = request.match(/^(spring|summer|winter|fall) (20\d{2})$/);
  if (!parts) return key(job.title + ' ' + job.description).includes(request);
  const title = seasonTerms(job.title);
  if (title.length) return title.includes(request);
  // A graduation season alone is not the internship term.
  const terms = descriptionTerms(job.description);
  return terms.length === 1 && terms[0] === request;
}
// A full-time internship is not a regular full-time appointment. The
// filter and answer memory must use the same interpretation of the term.
export function internshipTitle(title) {
  const text = title.replace(
    /\b(?:early|late|growth|seed|first|second|development|production)[ -]stage\b|\bstage (?:manager|technician|designer|director|production|hand)\b/gi,
    ''
  );
  return (
    /\b(?:interns?|internships?|co[ -]?op|stagiaires?|stages?|alternance)\b/i.test(text) &&
    !/\b(?:internship|interns?|co[ -]?op) (?:program )?(?:manager|coordinator|recruiter|supervisor|mentor)\b/i.test(
      text
    )
  );
}
export function employmentOf(job) {
  const value = job.employment;
  if (value === 'internship') return value;
  const internship = internshipTitle(job.title);
  if (internship)
    return !value || ['full_time', 'part_time', 'temporary'].includes(value) ? 'internship' : null;
  return ['full_time', 'part_time', 'contract', 'temporary'].includes(value) ? value : null;
}
// Explicit campaign dates are not a blanket license to reuse an answer
// across an unrelated hiring season or an incompatible contract window.
export function timeScope(job, policy, employment) {
  const title = seasonTerms(job.title);
  const periods = distinct([...title, ...descriptionTerms(job.description)]);
  const period = policy.period || (periods.length === 1 ? periods[0] : null);
  const window = [job.starts, job.ends].some(Boolean)
    ? [job.starts || '?', job.ends || '?'].join(' to ')
    : null;
  const uncertain = periods.length > 1 || (periods.length === 1 && periods[0] !== seasonWords(period));
  const bounded = ['internship', 'contract', 'temporary'].includes(employment);
  const single = !employment || uncertain || (bounded && !period && !window);
  const hours =
    employment === 'internship' && ['full_time', 'part_time'].includes(job.employment)
      ? job.employment
      : null;
  return {
    period,
    ...(hours ? { hours } : {}),
    ...(window ? { window } : {}),
    ...(single ? { posting: job.id, version: job.version } : {}),
  };
}
// Never turn an optional condition into an exclusion. Respect the nearest
// section heading, plus explicit local overrides on either side.
export function optionalCondition(text, index) {
  const prefix = text.slice(Math.max(0, index - 2000), index);
  const split =
    /[;•]|[.!?](?:\s|$)|\b(?:but|whereas|mais)\s+|,\s*(?:and\s+)?(?=(?:must|minimum|mandatory|required|prefer(?:red|ably)|optional|bonus|nice.to.have)\b)/i;
  const lead = prefix.split(split).at(-1).slice(-120);
  const clause = lead + text.slice(index, index + 240).split(split)[0];
  if (
    /\b(?:not required|not mandatory|not needed|optional|recommended|preferred|preferably|ideally|desired|nice.to.have|a plus|would be a plus|un plus|un atout|souhait[ée]e?s?|facultati(?:f|ve)s?)(?!\p{L})/iu.test(
      clause
    )
  )
    return true;
  if (/\b(?:must|required|mandatory|shall)\b/i.test(clause)) return false;
  const label =
    [
      ...prefix.matchAll(
        /\b(?:minimum|basic|required|preferred|additional|desired) (?:skills|requirements|qualifications)|\b(?:requirements|qualifications|nice.to.have|responsibilities|preferred|optional|bonus|desired|mandatory|what you bring)\s*(?=:|[•▪])|\b(?:must|required|mandatory)\b/gi
      ),
    ].at(-1)?.[0] || '';
  return /preferred|optional|desired|nice.to.have|bonus/i.test(label);
}
export function sponsorshipBan(text) {
  const clean = text
    .replace(/\bno (?:visa |employer )?sponsorship (?:is )?(?:required|needed|necessary)\b/gi, '')
    .replace(
      /(?:without |no )?(?:visa )?sponsorship (?:for |of )?(?:an? )?export (?:license|licence|authorization)/gi,
      ''
    );
  // "You do not need sponsorship" and "we do not provide
  // sponsorship" are not interchangeable. Bind the negation to its verb.
  return /\b(?:no (?:(?:visa|employer|employment|immigration) ){0,2}sponsorship|(?:cannot|can not|can['’]t|unable to|does not|will not|do not|not able to|don['’]t|doesn['’]t|won['’]t)\s+(?:(?:currently|at this time|offer|provide|support|arrange|any|a|visa|employment|employer|work|immigration|be able to) ){0,6}sponsor(?:ship|ing)?|without (?:the need for |requiring |any )?(?:current (?:or|and) future )?(?:visa |employer |employment )?sponsorship|sponsorship (?:is )?unavailable|sponsorship(?: for (?:this|the) (?:position|job|role|internship))? (?:(?:is|will be) not |will not be |not )(?:available|provided|offered))\b/i.test(
    clean
  );
}
// Do not decide eligibility on the first branch of a date alternative.
export function graduationAlternative(text, match) {
  const end = match.index + match[0].length;
  return (
    /\bor\s*$/i.test(text.slice(Math.max(0, match.index - 15), match.index)) ||
    /^\s*[,;]?\s*(?:or\b|and\/or\b|\/)/i.test(text.slice(end, end + 30))
  );
}
export function constraintChecks(job, profile, policy) {
  const text = job.description;
  const checks = [];
  const add = (kind, message, quote, state = 'verify') =>
    checks.push({ kind, state, message, excerpt: fold(quote).slice(0, 260) });
  const experience =
    /\b(?:(minimum(?: of)?|must have|at least|required:?)\s+)?(\d{1,2})(\+)?\s+years?[’']? (?:of )?(?:(?:related|relevant|prior|professional|work|industry|full.time)\s+){0,3}experience\b[^.•;]{0,80}/gi;
  for (const exp of text.matchAll(experience)) {
    if (optionalCondition(text, exp.index) || /\bno\s+(?:prior )?$/i.test(text.slice(0, exp.index))) continue;
    const n = Number(exp[2]);
    const before = text.slice(Math.max(0, exp.index - 100), exp.index);
    const range = /\d\s*(?:[-–—]|to)\s*$/i.test(before);
    const strict =
      !!(exp[1] || exp[3]) ||
      /\b(?:required|mandatory)\b/i.test(exp[0]) ||
      /\b(?:minimum|basic|required) (?:requirements|qualifications)\s*:?\s*•?\s*$/i.test(before);
    if (!range && !strict && !/\b(?:experience|requirements?|qualifications?)\s*:\s*$/i.test(before))
      continue;
    const qualified =
      /\b(?:related|relevant|equivalent|in |with |full.time|prior|industry|or|including|preferred)\b/i.test(
        exp[0]
      ) ||
      range ||
      /\bor\s*$/i.test(before);
    const status =
      !strict || typeof profile.experienceYears !== 'number' || qualified
        ? 'verify'
        : profile.experienceYears >= n
          ? 'satisfied'
          : 'incompatible';
    add(
      'experience',
      status === 'incompatible'
        ? 'Below the stated experience minimum'
        : status === 'satisfied'
          ? 'Experience minimum met'
          : range
            ? 'Review the stated experience range'
            : 'Check the ' + n + '-year experience requirement',
      exp[0],
      status
    );
  }
  // A number alone is not evidence of the scale, discipline or reporting period.
  const grades =
    /\b(?:(?:minimum|cumulative|overall|major|undergraduate|college)\s+){0,3}(?:gpa|grade point average)\s*(?:(?:of|at least|minimum|above|must be|greater than|or above)\s*|[:≥>=]\s*){0,3}\d(?:[.,]\d{1,2})?\b|\b\d(?:[.,]\d{1,2})?\s*(?:\+|minimum|cumulative|overall)?\s*(?:gpa|grade point average)\b/gi;
  for (const gpa of text.matchAll(grades)) {
    if (!optionalCondition(text, gpa.index))
      add('grade', 'Compare the required GPA, scale and program personally', gpa[0]);
  }
  const cutoffs = [
    ...text.matchAll(
      /\b(?:must (?:graduate|be graduating)|graduat(?:ion|e|ing)(?: date)?(?: must be)?) (before|after|by|no earlier than|no later than) ([a-z]{3,10}) (20\d\d)/gi
    ),
  ].filter((rule) => monthNumber(rule[2]) && !optionalCondition(text, rule.index));
  for (const rule of cutoffs) {
    const date = rule[3] + '-' + String(monthNumber(rule[2])).padStart(2, '0');
    const actual = profile.educationDate?.slice(0, 7) || profile.educationMonth;
    const op = key(rule[1]);
    const good =
      op === 'before'
        ? actual < date
        : op === 'after'
          ? actual > date
          : op === 'no earlier than'
            ? actual >= date
            : actual <= date;
    const ambiguous =
      cutoffs.length > 1 ||
      graduationAlternative(text, rule) ||
      Object.hasOwn(seasons, key(rule[2])) ||
      !actual;
    add(
      'graduation',
      ambiguous
        ? 'Confirm graduation cutoff: ' + rule[0]
        : good
          ? 'Graduation cutoff met'
          : 'Graduation falls outside the cutoff',
      rule[0],
      ambiguous ? 'verify' : good ? 'satisfied' : 'incompatible'
    );
  }
  const study = text.match(
    /\b(?:(?:must be|currently|are) )?(?:pursuing|enrolled in|working towards?) (?:an? )?(?:bachelor[’']?s?|master[’']?s?|graduate|undergraduate|doctorate|ph\.?d\.?|degree)\b[^.]{0,115}/i
  );
  if (study && !optionalCondition(text, study.index)) {
    // Never treat a future graduation date as proof of enrollment in a specific program.
    const d = profile.currentStudy;
    const programs = [
      [/bachelor|undergraduate/i, 'bachelor'],
      [/master/i, 'master'],
      [/ph\.?d|doctorate/i, 'doctorate'],
    ]
      .filter(([re]) => re.test(study[0]))
      .map(([, name]) => name);
    const known =
      d?.enrolled === true &&
      (!programs.length || programs.includes(d.level)) &&
      (!d.through || d.through >= policy.asOf);
    const specific = /\b(?:degree|master[’']?s?|bachelor[’']?s?) (?:program )?(?:in|of) [a-z]+/i.test(
      study[0]
    );
    if (specific) add('discipline', 'Confirm the field(s) of study against the degree requirement', study[0]);
    add(
      'education',
      known
        ? 'Declared current study matches the stated level'
        : 'Confirm enrollment, field and degree level',
      study[0],
      known ? 'satisfied' : 'verify'
    );
  }
  if (!checks.some((item) => item.kind === 'discipline')) {
    const field = [
      ...text.matchAll(
        /\b(?:degree|degree program|major|master['’]?s|bachelor['’]?s|ph\.?d\.?)\s+in\s+[a-z][^.;•]{0,100}/gi
      ),
    ].find((m) => !optionalCondition(text, m.index));
    if (field)
      add('discipline', 'Check the required degree field or permitted equivalent experience', field[0]);
  }
  if (!study) {
    const student = text.match(
      /\b(?:current(?:ly enrolled)? (?:college |university )?students?|student status (?:is )?required|students? only|(?:uniquement|réservé) aux étudiant(?:e|s|es)?|être (?:inscrit|étudiant)(?:e|s|es)?)\b/i
    );
    if (student && !optionalCondition(text, student.index))
      add('education', 'Confirm current student status and the eligible program', student[0]);
    // Enrollment and recent-degree alternatives need an actual comparison.
    // Do not equate an expected graduation date with a particular degree.
    const group = text.match(
      /\b(?:enrolled in|(?:current(?:ly)?|eligible)\s+(?:[a-z]+['’]?[a-z]*[\s,]+){0,6}students?|students? pursuing|recent(?:ly)? (?:graduat(?:ed?|es)|completed))\b[^.•;]{0,108}\b(?:students?|degrees?|programs?|bachelor|master|ph\.?d|university|college)\b/i
    );
    if (group && !student && !optionalCondition(text, group.index))
      add('education', 'Review student status, degree and any recent-graduate alternative', group[0]);
  }
  const cutoff = text.match(
    /\b(?:graduat(?:e|ing|ion)(?: date)?|degree completion)\s+(?:in |of |is |during )?(?:spring|summer|fall|autumn|winter|[a-z]{3,9})?\s*20\d\d\s+(?:or (?:later|earlier|after|before)|and beyond|onward)\b/i
  );
  const term = text.match(
    /\b(?:graduating|graduation(?: date)?(?: of| in| is| must be)?|must graduate(?: in)?)\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*|spring|summer|fall|winter|autumn) (20\d\d)\b/i
  );
  if (term && !cutoff && !optionalCondition(text, term.index)) {
    const date = term[2] + '-' + String(monthNumber(term[1])).padStart(2, '0');
    const actual = profile.educationDate?.slice(0, 7) || profile.educationMonth;
    if (actual !== date || Object.hasOwn(seasons, key(term[1])))
      add('graduation', 'Check the stated graduation cohort', term[0]);
  }
  if (cutoff && !optionalCondition(text, cutoff.index))
    add('graduation', 'Check the graduation term and boundary with the employer', cutoff[0]);
  const returning = text.match(
    /\b(?:return(?:ing)? to (?:university|college|school|studies|a degree program)|(?:eligible|available|able) (?:for|to (?:begin|start|accept)) (?:a )?full[- ]time (?:role|position|job|employment|work|opportunity)s?)\b[^.•;]{0,94}/i
  );
  if (returning)
    add('return', 'Check post-internship enrollment or full-time start eligibility separately', returning[0]);
  const tracks = text.match(
    /\b(?:(?:select|choose|indicate) (?:one |a |the |your (?:preferred )?)?(?:discipline|track|speciali[sz]ation|career path)|(?:one of the following|one of these) (?:areas|disciplines|tracks|speciali[sz]ations))\b[^.•;]{0,70}/i
  );
  if (tracks)
    add('track', 'Select a discipline before comparing requirements across alternative tracks', tracks[0]);
  const prior = text.match(
    /\b(?:prior|previous|at least one|one or more) (?:software engineering |professional )?internship(?:s| experience)?\b/i
  );
  if (prior && !optionalCondition(text, prior.index)) {
    const declared = profile.entries.some(
      (e) => e.kind === 'employment' && /\b(?:intern|internship)\b/i.test(e.title)
    );
    add(
      'internship',
      declared ? 'Internship listed' : 'Check prior internship requirement',
      prior[0],
      declared ? 'satisfied' : 'verify'
    );
  }
  const weeks = text.match(/\b(?:at least|minimum(?: of)?) (\d{1,2})[ -]weeks?\b.{0,60}/i);
  if (weeks && !optionalCondition(text, weeks.index))
    add('duration', 'Check availability for ' + weeks[1] + ' weeks', weeks[0]);
  const dates = [
    ...text.matchAll(
      /\b(?:internship (?:will|shall) take place|must be available|program (?:runs|dates))\b[^.]{0,195}/gi
    ),
  ].map((m) => m[0]);
  const starts = distinct(
    dates
      .map((s) => s.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}\b/i)?.[0])
      .filter(Boolean)
  );
  if (dates.length)
    add(
      'schedule',
      starts.length > 1
        ? 'Different start windows appear in the posting'
        : 'Check program dates and location',
      dates.join(' / ')
    );
  const certificate = text.match(
    /\b(?:must (?:have|hold)|required:?) (?:an? )?(?:active |valid |current )?(?:driver[’']?s licen[sc]e|professional engineer(?:ing)? licen[sc]e|PE licen[sc]e|CPA|RN licen[sc]e|bar admission)\b/i
  );
  if (certificate && !optionalCondition(text, certificate.index))
    add('license', 'Verify the required professional credential', certificate[0]);
  return checks;
}
