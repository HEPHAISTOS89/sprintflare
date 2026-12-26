// Regenerate after scripts/showcase.mjs. These are actual PDF excerpts, not
// mock agent screens. Keep every word at the source position and scale.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadImage } from '@napi-rs/canvas';
import assert from 'node:assert/strict';

const media = new URL('../docs/media/', import.meta.url);
const cases = [
  { role: 'Software Engineering Intern', skills: 'TypeScript + PostgreSQL', page: 'camille-software', mark: 165, h: 228 },
  { role: 'Data Analyst Intern', skills: 'Python + SQL', page: 'camille-data', mark: 120, h: 200 },
];
for (const row of cases) {
  const webp = readFileSync(new URL('resumes/' + row.page + '.webp', media));
  const image = await loadImage(webp);
  assert(image.width === 1100 && image.height > 1100, 'Check the crop against the original one-page output.');
  row.source = 'data:image/webp;base64,' + webp.toString('base64');
}

function compare(phone, motion) {
  const width = phone ? 510 : 1000, bar = phone ? 66 : 64;
  const height = cases.reduce((n, row) => n + bar + (phone ? 94 : row.h), 0);
  let y = 0;
  const excerpts = cases.map(({ role, skills, source, mark, h }, i) => {
    const crop = phone ? 94 : h;
    const content = `<g transform="translate(0 ${y})">
    <rect width="${width}" height="${bar}" fill="#122c2e"/>
    <text x="${phone ? 20 : 32}" y="41" font-size="23" font-weight="700" fill="#ff946b">0${i + 1}</text>
    <text x="${phone ? 65 : 86}" y="41" font-size="${phone ? 25 : 27}" fill="#fffaf4" font-weight="600">${role}</text>
    ${phone ? '' : `<text x="968" y="40" text-anchor="end" font-size="22" fill="#a8ded1">${skills}</text>`}
    <svg y="${bar}" width="${width}" height="${crop}" viewBox="${phone ? 58 : 50} 365 ${width} ${crop}" overflow="hidden">
      <image width="1100" height="1424" href="${source}"/>
      <path class="highlight" d="M79 433 H${79 + mark}" stroke="${i === 0 ? '#ff7845' : '#30ad95'}" stroke-opacity=".27" stroke-width="29"/>
    </svg>
  </g>`;
    y += bar + crop;
    return content.replace(/ +$/gm, '');
  }).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
  <title id="title">One student, two first projects</title>
  <desc id="desc">Excerpts from two generated resumes. The software role leads with a course planner. The data role leads with a study of late buses. The role labels and highlighting are annotations.</desc>
  <style>text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}${motion ? `
  @media(prefers-reduced-motion:no-preference){
    .highlight{stroke-dasharray:170;animation:trace 7s ease-in-out infinite}
    g:last-of-type .highlight{animation-delay:1.2s}
    @keyframes trace{0%,95%,100%{stroke-dashoffset:170}18%,84%{stroke-dashoffset:0}}
  }` : ''}</style>
  ${excerpts}
</svg>
`;
}
for (const [suffix, phone, motion] of [['', false, true], ['-still', false, false], ['-phone', true, false]])
  writeFileSync(new URL('two-jobs' + suffix + '.svg', media), compare(phone, motion));
