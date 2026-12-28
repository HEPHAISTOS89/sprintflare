// README pictures of real resumes: node scripts/showcase.mjs, then node scripts/media.mjs
// The people, employers and jobs are fictional. The pages are what the resume engine produces for them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { normalize } from '../src/discovery/jobs.mjs';
import { candidate } from '../src/profile/schema.mjs';
import { criteria, evaluate } from '../src/campaign/evaluate.mjs';
import { planResume, renderPlan } from '../src/resume/pdf.mjs';
import { expectedRoles, profileFor } from './profiles.mjs';

const at = '2026-12-01T12:00:00Z';
const out = new URL('../docs/media/resumes/', import.meta.url);
const fact = (id, text, ...skills) => ({ id, text, skills, source: 'Fictional example' });
const said = 'Applicant statement';
const camille = candidate({
  name: 'Camille Roy',
  headline: 'Computer science student',
  email: 'camille.roy@example.org',
  city: 'Montréal, QC',
  experienceYears: 0,
  currentStudy: { level: 'bachelor', enrolled: true, through: '2027-12-31' },
  primaryEducation: 'degree',
  skills: ['TypeScript', 'React', 'PostgreSQL', 'Python', 'SQL', 'pandas', 'Testing', 'Excel', 'Git', 'Data quality'],
  languages: [
    { id: 'fr', name: 'French', level: 'native', source: said },
    { id: 'en', name: 'English', level: 'fluent', source: said },
  ],
  entries: [
    {
      id: 'planner',
      kind: 'project',
      title: 'Course planner',
      organization: 'Web app for my faculty',
      dates: '2026',
      facts: [
        fact('p1', 'Built a web app in TypeScript and React that shows students which courses still fit in their week.', 'TypeScript', 'React'),
        fact('p2', 'Stored timetables in PostgreSQL and wrote the query that finds overlapping classes before a student registers.', 'PostgreSQL', 'SQL'),
        fact('p3', 'Wrote automated tests for 40 real timetables, including evening classes that end after midnight.', 'Testing', 'TypeScript'),
      ],
    },
    {
      id: 'buses',
      kind: 'project',
      title: 'Late buses',
      organization: 'Statistics course project',
      dates: '2026',
      facts: [
        fact('t1', 'Used Python and pandas to compare three months of bus arrivals with the published schedule.', 'Python', 'pandas'),
        fact('t2', 'Found and removed 212 duplicate stop records before calculating the average delay.', 'Data quality', 'Python'),
        fact('t3', 'Presented the five least reliable routes to the class with a chart for each one.', 'Visualization'),
      ],
    },
    {
      id: 'library',
      kind: 'employment',
      title: 'Library assistant',
      organization: 'Campus library',
      dates: 'Sep 2025 – Present',
      facts: [
        fact('l1', 'Replaced a paper sign-in sheet with an Excel log that two other assistants now use every shift.', 'Excel'),
        fact('l2', 'Help about 30 students per shift find books, printers and quiet rooms.', 'Customer service'),
      ],
    },
    {
      id: 'degree',
      kind: 'education',
      title: 'B.Sc. in Computer Science',
      organization: 'Université du Fleuve',
      dates: 'Expected December 2027',
      facts: [],
    },
  ],
});
const person = (role) => profileFor(expectedRoles.indexOf(role));
const job = (title, company, description) => ({
  title,
  company,
  description,
  url: 'https://board.example.invalid/' + title.toLowerCase().replaceAll(' ', '-'),
  country: 'CA',
  location: 'Montréal, QC',
  status: 'open',
  employment: 'full_time',
  workplace: 'hybrid',
  login: 'none',
});
// The first two show one person and two jobs. The others show one person per field.
export const showcase = {
  'camille-software': [camille, job('Software Engineering Intern', 'Maple Booking', 'Build features for our booking website. Required: TypeScript and PostgreSQL. Preferred: React, automated testing and Docker.')],
  'camille-data': [camille, job('Data Analyst Intern', 'Rive Transit', 'Study how our buses perform and explain it to planners. Required: Python and SQL. Preferred: pandas, data quality, Excel and Tableau.')],
  marketing: [person('marketing'), job('Marketing Specialist', 'Orchard Books', 'Plan campaigns for our shops. Required: content strategy and email marketing. Preferred: analytics, A/B testing and copywriting.')],
  finance: [person('finance'), job('Financial Analyst', 'Lark Foods', 'Prepare monthly reporting. Required: Excel and forecasting. Preferred: reconciliation, SQL and budgeting.')],
  civil: [person('civil'), job('Civil Engineering Intern', 'Northbank Works', 'Help improve road safety. Required: AutoCAD and GIS. Preferred: Civil 3D, traffic safety and surveying.')],
  product: [person('product'), job('Product Manager', 'Clinic Hours', 'Improve appointment booking. Required: user research and prioritization. Preferred: roadmap, analytics and accessibility.')],
  research: [person('research'), job('Research Assistant', 'River Institute', 'Support field studies. Required: experimental design and statistics. Preferred: R, technical writing and simulation.')],
  backend: [person('backend'), job('Backend Engineer', 'Ferry Line', 'Build booking services. Required: PostgreSQL and Python. Preferred: Go, Linux and distributed systems.')],
};
export async function page(name) {
  const [who, raw] = showcase[name];
  const evaluation = evaluate(normalize(raw, { synthetic: true, seenAt: at }), who, criteria(), { today: at.slice(0, 10) });
  const { pdf } = await renderPlan(planResume(who, evaluation, { at }), evaluation);
  return { evaluation, pdf };
}
export async function picture(pdf, width) {
  const task = getDocument({ data: Uint8Array.from(pdf), isEvalSupported: false, useSystemFonts: false });
  const doc = await task.promise;
  if (doc.numPages !== 1) throw new Error('A showcase resume must fit on one page.');
  const sheet = await doc.getPage(1);
  const viewport = sheet.getViewport({ scale: width / sheet.getViewport({ scale: 1 }).width });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  await sheet.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  await task.destroy();
  // A thin edge, so a white page stays visible on a white README
  const edge = canvas.getContext('2d');
  edge.strokeStyle = '#c9d1d3';
  edge.lineWidth = 4;
  edge.strokeRect(0, 0, canvas.width, canvas.height);
  return canvas.encode('webp', 88);
}
if (import.meta.main) {
  mkdirSync(out, { recursive: true });
  for (const name of Object.keys(showcase)) {
    const { evaluation, pdf } = await page(name);
    const image = await picture(pdf, 1100);
    writeFileSync(new URL(name + '.webp', out), image);
    const missing = evaluation.requirements.filter((r) => !r.evidence.length).map((r) => r.skill);
    console.log(`${name}: ${Math.round(image.length / 1024)} KB, matched ${evaluation.matched.join(', ')}; not in the profile: ${missing.join(', ') || 'none'}`);
  }
}
