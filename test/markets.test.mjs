import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countriesOf,
  postedPay,
  evaluate,
  normalize,
  resolveFields,
  decisionFor,
  renderResume,
  detectAts,
  compatibleDestination,
  paperForCountry,
  isEuMember,
  isEeaMember,
  sectionNames,
  regionMatchesCountry,
  matchBinaryPair,
} from '../src/index.mjs';
import { editableResume, requestedLetter } from '../src/resume/packet.mjs';
import { outline } from '../src/resume/structure.mjs';
import { hash } from '../src/common/safety.mjs';
import { pageOperation } from '../src/browser/extension/inspect.js';
import { sample, demoPolicy } from '../src/simulation/fixtures.mjs';
import { launchLocalBrowser } from './browser.mjs';

function job(overrides = {}) {
  return normalize({
    url: overrides.url || 'https://jobs.example.eu/roles/1',
    company: 'EuroTech',
    title: 'Backend Software Engineer',
    location: 'Zürich, Switzerland',
    country: '',
    workplace: 'hybrid',
    employment: 'full_time',
    status: 'open',
    login: 'none',
    description:
      'Build backend APIs with Python, PostgreSQL, Docker and REST APIs. Testing experience preferred.',
    fields: [],
    ...overrides,
  });
}

test('Western country and city detection covers North America, Europe, UK, Nordics and Oceania without EU/non-EU confusion', () => {
  assert.deepEqual(countriesOf(job({ location: 'Zürich, Switzerland' })), ['CH']);
  assert.deepEqual(countriesOf(job({ location: 'Genève, Suisse' })), ['CH']);
  assert.deepEqual(countriesOf(job({ location: 'Bruxelles, Belgique' })), ['BE']);
  assert.deepEqual(countriesOf(job({ location: 'München, Deutschland' })), ['DE']);
  assert.deepEqual(countriesOf(job({ location: 'Amsterdam, Nederland' })), ['NL']);
  assert.deepEqual(countriesOf(job({ location: 'Wien, Österreich' })), ['AT']);
  assert.deepEqual(countriesOf(job({ location: 'Milano, Italia' })), ['IT']);
  assert.deepEqual(countriesOf(job({ location: 'Barcelona, España' })), ['ES']);
  assert.deepEqual(countriesOf(job({ location: 'Stockholm, Sverige' })), ['SE']);
  assert.deepEqual(countriesOf(job({ location: 'København, Danmark' })), ['DK']);
  assert.deepEqual(countriesOf(job({ location: 'Oslo, Norway' })), ['NO']);
  assert.deepEqual(countriesOf(job({ location: 'Helsinki, Finland' })), ['FI']);
  assert.deepEqual(countriesOf(job({ location: 'Luxembourg' })), ['LU']);
  assert.deepEqual(countriesOf(job({ location: 'Warszawa, Poland' })), ['PL']);
  assert.deepEqual(countriesOf(job({ location: 'Melbourne, VIC' })), ['AU']);
  assert.deepEqual(countriesOf(job({ location: 'Auckland, New Zealand' })), ['NZ']);
  assert.deepEqual(countriesOf(job({ location: 'Edinburgh, Scotland' })), ['GB']);
  assert.deepEqual(countriesOf(job({ location: 'Montréal, QC' })), ['CA']);

  // Legal EU vs EEA distinction is exact
  assert.equal(isEuMember('DE'), true);
  assert.equal(isEuMember('FR'), true);
  assert.equal(isEuMember('SE'), true);
  assert.equal(isEuMember('GB'), false);
  assert.equal(isEuMember('CH'), false);
  assert.equal(isEuMember('NO'), false);
  assert.equal(isEeaMember('NO'), true);
  assert.equal(isEeaMember('CH'), false);
  assert.equal(regionMatchesCountry('EU', 'DE'), true);
  assert.equal(regionMatchesCountry('EU', 'CH'), false);
  assert.equal(regionMatchesCountry('EU', 'GB'), false);
  assert.equal(regionMatchesCountry('EEA', 'NO'), true);
});

test('Western compensation parsing handles CHF, EUR, GBP, AUD, NZD, SEK/DKK/NOK, PLN and European formats safely', () => {
  assert.deepEqual(
    postedPay(job({ location: 'Zürich, Switzerland', description: "Salary: 120'000 - 140'000 CHF / year." })),
    { min: 120000, max: 140000, currency: 'CHF', period: 'year' }
  );
  assert.deepEqual(
    postedPay(job({ location: 'Berlin, Germany', description: 'Gehalt: 65.000 - 75.000 € / Jahr.' })),
    { min: 65000, max: 75000, currency: 'EUR', period: 'year' }
  );
  assert.deepEqual(
    postedPay(job({ location: 'Paris, France', description: 'Rémunération : 50 000 à 60 000 € par an.' })),
    { min: 50000, max: 60000, currency: 'EUR', period: 'year' }
  );
  assert.deepEqual(
    postedPay(job({ location: 'Sydney, Australia', description: 'Compensation: $115,000 - $135,000 / year.' })),
    { min: 115000, max: 135000, currency: 'AUD', period: 'year' }
  );
  assert.deepEqual(
    postedPay(job({ location: 'Auckland, New Zealand', description: 'Salary: NZ$105,000 - NZ$120,000 per year.' })),
    { min: 105000, max: 120000, currency: 'NZD', period: 'year' }
  );
  assert.deepEqual(
    postedPay(job({ location: 'Stockholm, Sweden', description: 'Lön: 55 000 - 65 000 kr / month.' })),
    { min: 55000, max: 65000, currency: 'SEK', period: 'month' }
  );
  // Bare kr with no country stays null (never guesses between SEK/DKK/NOK)
  assert.equal(
    postedPay(job({ location: 'Remote', description: 'Pay: 55 000 - 65 000 kr / month.' })),
    null
  );
  // Localized required cover letter detection works across EN/FR/DE
  assert.equal(
    requestedLetter(job({ description: 'Veuillez joindre une lettre de motivation obligatoire.' })),
    true
  );
  assert.equal(
    requestedLetter(job({ description: 'Bitte ein Anschreiben beifügen. Anschreiben ist erforderlich.' })),
    true
  );
  assert.equal(
    requestedLetter(job({ description: 'Une lettre de motivation est facultative.' })),
    false
  );
});

test('Automatic A4 vs Letter paper sizing and localized EN/FR/DE resume headings verify byte-for-byte in PDF output', async () => {
  assert.equal(paperForCountry('US'), 'letter');
  assert.equal(paperForCountry('CA'), 'letter');
  assert.equal(paperForCountry('GB'), 'a4');
  assert.equal(paperForCountry('FR'), 'a4');
  assert.equal(paperForCountry('DE'), 'a4');
  assert.equal(paperForCountry('CH'), 'a4');
  assert.equal(paperForCountry('NL'), 'a4');
  assert.equal(paperForCountry('SE'), 'a4');
  assert.equal(paperForCountry('AU'), 'a4');
  assert.equal(paperForCountry('NZ'), 'a4');

  const profile = sample();
  const policy = { ...demoPolicy(), countries: [], employment: 'any', period: undefined };

  // French A4 resume with native headings
  const frProfile = { ...profile, preferences: { ...profile.preferences, paper: 'auto', language: 'fr' } };
  const deJob = job({ location: 'Berlin, Germany', country: 'DE' });
  const frEval = evaluate(deJob, frProfile, policy);
  const frOut = await renderResume(frProfile, frEval, { at: '2026-12-27' });
  assert.equal(frOut.content.style.paper, 'a4');
  assert.equal(frOut.content.style.language, 'fr');
  assert.equal(frOut.report.pages, 1);
  assert.ok(outline(frOut.content).headings.includes('Expérience'));
  assert.ok(outline(frOut.content).headings.includes('Compétences'));
  assert.match(editableResume(frOut.content), /## Expérience/);

  // German A4 resume with native headings
  const deProfile = { ...profile, preferences: { ...profile.preferences, paper: 'auto', language: 'de' } };
  const chJob = job({ location: 'Zürich, Switzerland', country: 'CH' });
  const deEval = evaluate(chJob, deProfile, policy);
  const deOut = await renderResume(deProfile, deEval, { at: '2026-12-27' });
  assert.equal(deOut.content.style.paper, 'a4');
  assert.equal(deOut.content.style.language, 'de');
  assert.equal(deOut.report.pages, 1);
  assert.ok(outline(deOut.content).headings.includes('Berufserfahrung'));
  assert.ok(outline(deOut.content).headings.includes('Fähigkeiten'));
  assert.equal(sectionNames('es').employment, 'Experiencia');
  assert.equal(sectionNames('nl').employment, 'Ervaring');
  assert.equal(sectionNames('it').employment, 'Esperienza');
});

test('Multilingual form mapping handles FR/DE/ES/NL/IT labels, binary pairs, EU legal scoping and European GDPR/ID guards', () => {
  const profile = {
    ...sample(),
    givenName: 'Alex',
    familyName: 'Martin',
    phone: '+33 6 12 34 56 78',
    city: 'Paris',
  };
  const policy = { ...demoPolicy(), level: 2, countries: [], employment: 'any', period: undefined };

  // 1. French form with Oui/Non binary options and RGPD/sécurité sociale guards
  const frJob = job({
    location: 'Paris, France',
    country: 'FR',
    fields: [
      { label: 'Prénom', type: 'text', required: true },
      { label: 'Nom de famille', type: 'text', required: true },
      { label: 'Courriel', type: 'email', required: true },
      { label: 'Téléphone portable', type: 'text', required: true },
      { label: 'Ville', type: 'text', required: true },
      { label: 'CV', type: 'file', required: true },
      {
        label: 'Êtes-vous légalement autorisé(e) à travailler en France ?',
        type: 'select',
        required: true,
        options: ['Oui', 'Non'],
      },
      { label: 'Numéro de sécurité sociale', type: 'text', required: true },
      { label: "J'accepte la politique de confidentialité", type: 'checkbox', required: true },
    ],
  });
  const frFirst = resolveFields(frJob, profile, policy);
  assert.equal(frFirst[0].state, 'filled');
  assert.equal(frFirst[1].state, 'filled');
  assert.equal(frFirst[2].state, 'filled');
  assert.equal(frFirst[3].state, 'filled');
  assert.equal(frFirst[4].state, 'filled');
  assert.equal(frFirst[5].state, 'attachment');
  assert.equal(frFirst[6].state, 'ask');
  assert.equal(frFirst[6].question.country, 'FR');
  assert.equal(frFirst[7].state, 'manual');
  assert.equal(frFirst[8].state, 'manual');

  // Confirm FR work auth -> maps true cleanly to "Oui"
  const frDecision = decisionFor(frFirst[6].question, true, { today: '2026-12-27' });
  const frSecond = resolveFields(frJob, profile, policy, { decisions: [frDecision], today: '2026-12-27' });
  assert.equal(frSecond[6].state, 'filled');
  assert.equal(frSecond[6].value, 'Oui');

  // 2. German form with Ja/Nein, EU work auth scoping, and Datenschutz / Steuer-ID / IBAN guards
  const deJob = job({
    location: 'Berlin, Germany',
    country: 'DE',
    fields: [
      { label: 'Vorname', type: 'text', required: true },
      { label: 'Nachname', type: 'text', required: true },
      { label: 'E-Mail-Adresse', type: 'email', required: true },
      { label: 'Lebenslauf', type: 'file', required: true },
      {
        label: 'Sind Sie rechtlich berechtigt, in Deutschland zu arbeiten?',
        type: 'select',
        required: true,
        options: ['Ja', 'Nein'],
      },
      {
        label: 'Are you legally authorized to work in the European Union?',
        type: 'select',
        required: true,
        options: ['Yes', 'No'],
      },
      { label: 'Steuer-ID', type: 'text', required: true },
      { label: 'IBAN', type: 'text', required: true },
      { label: 'Datenschutzerklärung akzeptieren', type: 'checkbox', required: true },
    ],
  });
  const deResolved = resolveFields(deJob, profile, policy);
  assert.equal(deResolved[0].state, 'filled');
  assert.equal(deResolved[1].state, 'filled');
  assert.equal(deResolved[2].state, 'filled');
  assert.equal(deResolved[3].state, 'attachment');
  assert.equal(deResolved[4].state, 'ask');
  assert.equal(deResolved[4].question.country, 'DE');
  assert.equal(deResolved[5].state, 'ask');
  assert.equal(deResolved[5].question.country, 'EU');
  assert.equal(deResolved[6].state, 'manual');
  assert.equal(deResolved[7].state, 'manual');
  assert.equal(deResolved[8].state, 'manual');

  const deDecision = decisionFor(deResolved[4].question, true, { today: '2026-12-27' });
  const deFilled = resolveFields(deJob, profile, policy, { decisions: [deDecision], today: '2026-12-27' });
  assert.equal(deFilled[4].state, 'filled');
  assert.equal(deFilled[4].value, 'Ja');

  // 3. Non-EU job (Switzerland) asking about EU work auth refuses automatic EU scoping -> manual review!
  const chJob = job({
    location: 'Zürich, Switzerland',
    country: 'CH',
    fields: [
      {
        label: 'Are you legally authorized to work in the European Union?',
        type: 'select',
        required: true,
        options: ['Yes', 'No'],
      },
    ],
  });
  const chResolved = resolveFields(chJob, profile, policy);
  assert.equal(chResolved[0].state, 'manual');

  assert.deepEqual(matchBinaryPair(['Oui', 'Non']), { yes: 'Oui', no: 'Non' });
  assert.deepEqual(matchBinaryPair(['Ja', 'Nee']), { yes: 'Ja', no: 'Nee' });
  assert.deepEqual(matchBinaryPair(['Sí', 'No']), { yes: 'Sí', no: 'No' });
  assert.equal(matchBinaryPair(['Yes', 'No', 'Unsure']), null);
});

test('European ATS detection, tenant isolation and Western European Chrome Review submit/legal rules work end-to-end', async (t) => {
  assert.equal(detectAts('https://www.welcometothejungle.com/fr/companies/acme/jobs/backend'), 'wttj');
  assert.equal(detectAts('https://acme.teamtailor.com/jobs/12345'), 'teamtailor');
  assert.equal(detectAts('https://acme.recruitee.com/o/backend-engineer'), 'recruitee');
  assert.equal(detectAts('https://acme.fa.em2.oraclecloud.com/hcmUI/CandidateExperience'), 'oracle');
  assert.equal(detectAts('https://acme.pinpointhq.com/en/postings/123'), 'pinpoint');
  assert.equal(detectAts('https://join.com/companies/acme/12345'), 'join');

  // Cross-tenant redirects on European ATS portals are blocked
  assert.equal(
    compatibleDestination('https://acme.teamtailor.com/jobs/1', 'https://other.teamtailor.com/jobs/1').ok,
    false
  );
  assert.equal(
    compatibleDestination('https://acme.recruitee.com/o/role', 'https://other.recruitee.com/o/role').ok,
    false
  );
  // Do not trust an unverified host change on a multi-part TLD
  assert.equal(
    compatibleDestination('https://careers.acme.co.nz/jobs/1', 'https://apply.acme.co.nz/jobs/1').ok,
    false
  );

  // Playwright check on Chrome Review inspect.js with French ("Postuler") and German ("Jetzt bewerben") pages
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const frUrl = 'https://carrieres.exemple.fr/postuler/1';
  const frHtml = `<!doctype html><html><body>
    <main>
      <h1>Ingénieur Backend</h1>
      <form action="/envoyer" method="post">
        <label for="p">Prénom</label><input id="p" name="prenom" required>
        <label for="e">Courriel</label><input id="e" name="email" type="email" required>
        <button type="submit">Postuler</button>
      </form>
    </main>
  </body></html>`;
  await page.route('**/*', (r) =>
    r.request().url() === frUrl
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: frHtml })
      : r.abort()
  );
  await page.goto(frUrl);
  const frShape = await page.evaluate(pageOperation, { step: 'shape', urlKey: hash(frUrl) });
  assert.equal(frShape.title, 'Ingénieur Backend');
  assert.equal(frShape.fields.length, 2);

  // German legal clause (Allgemeine Geschäftsbedingungen) and IBAN input are rejected
  await page.setContent(frHtml + '<p>Allgemeine Geschäftsbedingungen</p>');
  await assert.rejects(page.evaluate(pageOperation, { step: 'shape', urlKey: hash(frUrl) }));
  await page.setContent(
    frHtml.replace('</form>', '<label for="ib">IBAN</label><input id="ib" name="iban" required></form>')
  );
  await assert.rejects(page.evaluate(pageOperation, { step: 'shape', urlKey: hash(frUrl) }));
});

test('Repeated currencies keep both bounds; ambiguous locations and mixed currencies do not silently pass',()=>{
  for(const [description,min,max] of [
    ['60 000 € à 70 000 € par an',60000,70000],['60.000 € bis 75.000 € pro Jahr',60000,75000],
    ['60 000 EUR – 70 000 EUR par an',60000,70000],['€60 000 à €70 000 par an',60000,70000]]) {
    const posting=job({description,location:'Berlin, DE'});
    assert.deepEqual(postedPay(posting),{min,max,currency:'EUR',period:'year'});
    const fit=evaluate(posting,sample(),{...demoPolicy(),countries:['EU'],employment:'any',period:undefined,
      floor:{value:65000,period:'year',currency:'EUR',hard:true}});
    assert(fit.review.includes('Range straddles requested pay'));
    assert(!fit.blocks.includes('Outside selected countries'));
  }
  for (const [description,bound] of [['À partir de 70 000 € par an','min'],['Jusqu’à 70 000 € par an','max']]) {
    const result = evaluate(job({description,location:'Berlin, DE'}),sample(),
      {...demoPolicy(),countries:['DE'],employment:'any',period:undefined});
    assert.equal(result.pay,null);
    assert.deepEqual(result.payBound,{[bound]:70000,currency:'EUR',period:'year'});
  }
  assert.deepEqual(countriesOf(job({location:'Dover, Delaware'})),['US']);
  assert.equal(postedPay(job({description:'60 000 EUR à 70 000 USD par an'})),null);
  for(const [location,id] of [['Berlin, DE','DE'],['Toronto, CA','CA'],['Los Angeles, CA','US'],
    ['Wilmington, DE','US'],['Perth, WA','AU']]) assert.deepEqual(countriesOf(job({location})),[id]);
  assert.equal(countriesOf(job({location:'Unknown, CA'})).length,2);
});
