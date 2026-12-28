// Build only from the fictional fixture. No file parameters or profile discovery.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { showcase, page, picture } from './showcase.mjs';
import { directions, directionNames, titleCase } from '../src/resume/directions.mjs';
import { renderResume } from '../src/resume/pdf.mjs';
import { editableResume } from '../src/resume/packet.mjs';

const output = new URL('../docs/media/designs/', import.meta.url);
const fixture = 'camille-software';
const [person] = showcase[fixture];
const { evaluation } = await page(fixture);
const images = new Map();
let baseline;
for (const direction of directionNames) {
  const { pdf, content, report } = await renderResume(
    {
      ...person,
      preferences: { ...person.preferences, direction },
    },
    evaluation,
    { at: '2026-12-01T12:00:00Z' }
  );
  assert.equal(report.quality.cuts, 0);
  baseline ??= editableResume(content);
  assert.equal(editableResume(content), baseline);
  images.set(direction, await picture(pdf, 1100));
}
mkdirSync(output, { recursive: true });
for (const [id, bytes] of images) writeFileSync(new URL(id + '.webp', output), bytes);

const feature = ['precision', 'editorial', 'blueprint'];
// Contact sheets crop only the promotional thumbnail, never the source PDF.
for (const mobile of [false, true]) {
  const w = mobile ? 910 : 714,
    edge = 40;
  const canvas = createCanvas(mobile ? 990 : 2302, mobile ? 1157 : 1080);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e5ecea';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, id] of feature.entries()) {
    const x = edge + (mobile ? 0 : i * (edge + w)),
      // Leave white space below the last education row on each mobile crop.
      y = mobile ? [28, 378, 773][i] : 36,
      h = mobile ? [245, 290, 266][i] : 924;
    ctx.fillStyle = '#1a3939';
    ctx.font = 'bold 41px sans-serif';
    ctx.fillText(titleCase(id), x, y + 42);
    const img = await loadImage(images.get(id));
    ctx.save();
    ctx.shadowColor = '#102F3029';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(img, 0, 0, img.width, mobile ? (h * img.width) / w : img.height, x, y + 74, w, h);
    ctx.restore();
  }
  writeFileSync(new URL(mobile ? 'trio-phone.webp' : 'trio.webp', output), await canvas.encode('webp', 94));
}

const gallery = [
  '# Twenty ways to tell the same story',
  '',
  'Camille Roy · Software engineering internship · One page per design. Open any page at full size.',
  '',
  '_All sample candidates, companies, and universities are fictional._',
  '',
  '> Show me five different designs for my resume. Keep the facts and links exactly the same. Tell me if any design cannot fit.',
  '',
  'These are actual PDF renders. The name of each design is also how you can ask for it in your agent.',
  '',
];
const order = [...feature, ...directionNames.filter((id) => !feature.includes(id))];
for (let i = 0; i < order.length; i += 2) {
  const pair = order.slice(i, i + 2);
  const row = (fn) => '| ' + pair.map(fn).join(' | ') + ' |';
  gallery.push(
    row(titleCase),
    '| :--- | :--- |',
    row((id) => {
      const url = 'media/designs/' + id + '.webp';
      return '[![' + titleCase(id) + ' resume](' + url + ')](' + url + ')';
    }),
    row((id) => directions[id].description),
    ''
  );
}
gallery.push(
  '## Make it yours',
  '',
  '> Use the header from Heritage, the type from Editorial and the experience rows from Bureau. Keep the section layout from Precision. Show me the result before saving anything.',
  '',
  'A preview does not change your profile. Save a preference for just one role or for all roles after review. [How it works](workflows.md#art-direction) · [Back to samples](../README.md#sample-resumes)',
  ''
);
writeFileSync(new URL('../docs/designs.md', import.meta.url), gallery.join('\n'));
