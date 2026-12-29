import { mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { isSupportedNode, nodeVersionMessage } from '../src/common/node-version.mjs';
import { root, loadJson, atomicSave, privateDir } from '../src/common/safety.mjs';
import { normalize } from '../src/discovery/jobs.mjs';
import { candidate } from '../src/profile/schema.mjs';
import { criteria, evaluate } from '../src/campaign/evaluate.mjs';
import { planResume, renderPlan, comparisonBook } from '../src/resume/pdf.mjs';
import { editableResume } from '../src/resume/packet.mjs';

const read = (name) => loadJson(join(root, 'examples/comparison', name + '.json'));
export const variants = ['student', 'experienced', 'transition'];
export const sampleDate = '2026-12-01T12:00:00Z';
export function comparisonCase(name) {
  if (!variants.includes(name)) throw new Error('Choose an example from the comparison set.');
  const job = normalize(read('role')[0], { synthetic: true, seenAt: sampleDate });
  const person = candidate(read(name));
  const evaluation = evaluate(job, person, criteria(), { today: sampleDate.slice(0, 10) });
  return { job, person, evaluation };
}
// The role and observation date are held constant. None of the examples
// sets a section order. The three outputs are not real applications.
export async function compare(output) {
  const root = mkdtempSync(join(privateDir(resolve(output)), 'comparison-'));
  const reports = [],
    pages = [];
  for (const name of variants) {
    const { job, person, evaluation } = comparisonCase(name);
    const plan = planResume(person, evaluation, { at: sampleDate });
    const result = await renderPlan(plan, evaluation);
    const label = {
      student: 'Student',
      experienced: 'Experienced analyst',
      transition: 'Career transition',
    }[name];
    pages.push({ layout: plan.layout, bookmark: label + ' / ' + result.report.style.layout });
    const { report, content, pdf } = result;
    atomicSave(join(root, name + '.pdf'), pdf);
    atomicSave(join(root, name + '.md'), editableResume(content));
    reports.push({ example: name, listing: job.id, title: job.title, ...report });
  }
  const comparison = 'Compare-profiles.pdf';
  atomicSave(join(root, comparison), await comparisonBook(pages));
  atomicSave(join(root, 'review.json'), JSON.stringify(reports, null, 2) + '\n');
  return {
    root,
    comparison,
    fictional: true,
    pages: reports.map((r) => ({
      profile: r.example,
      sections: r.structure.headings,
      layout: r.style.layout,
      style: r.style.style,
      colorSource: r.style.inspiration,
      words: r.words,
      fill: r.fillPercent,
      omissions: r.omissions.length,
    })),
  };
}
if (import.meta.main) {
  if (!isSupportedNode()) {
    console.error('Sprintflare: ' + nodeVersionMessage());
    process.exit(1);
  }
  console.log(JSON.stringify(await compare(process.argv[2] || '.sprintflare/examples'), null, 2));
}
