import { designQuality, directionNames } from './directions.mjs';
import PDFDocument from 'pdfkit';
import { assert, fold, hash } from '../common/safety.mjs';
import { selectContent, evidenceLedger } from './editor.mjs';
import { checkAnnotations, checkVisibleText } from './links.mjs';
import { planPage, paint, configureFonts } from './layout.mjs';

const compact = (text) => fold(text).replace(/\s+/gu, '');
export async function verifyDocument(bytes, expected, links = []) {
  const [result] = await verifyPages(bytes, [{ expected, links }]);
  return result;
}
async function verifyPages(bytes, pages) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: Uint8Array.from(bytes),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    assert(
      pdf.numPages === pages.length,
      pages.length === 1
        ? 'PDF verification failed: expected exactly one page.'
        : 'PDF comparison is missing or repeating a page.'
    );
    const outline = pages[0].bookmark ? await pdf.getOutline() : null;
    const audits = [];
    for (const [i, { expected, links, bookmark }] of pages.entries()) {
      const first = await pdf.getPage(i + 1);
      if (bookmark) {
        const item = outline?.[i];
        assert(
          outline?.length === pages.length &&
            item?.title === bookmark &&
            item.dest?.[0]?.num === first.ref.num,
          'A comparison bookmark does not match its page.'
        );
      }
      const { items } = await first.getTextContent({ disableNormalization: true });
      const chunks = items.filter((i) => i.str && i.str.trim());
      const text = items.map((i) => i.str || '').join(' ');
      assert(
        !text.includes('�') && compact(text) === compact(expected),
        'PDF verification failed: extracted text differs from layout.'
      );
      checkVisibleText(text);
      const [, , width, height] = first.view;
      for (const item of chunks) {
        const x = item.transform[4],
          y = item.transform[5];
        assert(
          x >= 25 && y > 24 && x + item.width < width - 24 && y + item.height < height - 18,
          'Text lies outside the printable area.'
        );
      }
      const annotations = await first.getAnnotations();
      checkAnnotations(annotations, links, height);
      audits.push({
        pages: 1,
        noVisibleUrls: true,
        extracted: true,
        ordered: true,
        insideMargins: true,
        interactiveObjects: annotations.length,
        verifiedLinks: new Set(links.map((l) => l.href)).size,
        words: fold(text).split(' ').length,
      });
    }
    return audits;
  } finally {
    await task.destroy();
  }
}
export function planResume(profile, evaluation, options = {}) {
  const content = selectContent(profile, evaluation, options);
  const doc = new PDFDocument({
    autoFirstPage: false,
    compress: true,
    info: {
      Title: profile.name + ' — Resume',
      Author: profile.name,
      Creator: 'Sprintflare',
      Subject: 'Professional resume',
    },
  });
  const layout = planPage(content, doc);
  assert(layout.fill > 0, 'Empty resume.');
  return { content, layout, doc };
}
async function serialize(doc, pages) {
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('error', reject);
    doc.on('data', (v) => chunks.push(v));
    doc.on('end', resolve);
  });
  for (const { layout, bookmark } of pages) {
    paint(layout, doc);
    if (bookmark) doc.outline.addItem(bookmark);
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

// A comparison copy is never a packet. Repaint the accepted coordinates
// instead of rasterizing, scaling, or sending PDFs to a merge service.
export async function comparisonBook(pages) {
  assert(
    pages.length >= 1 && pages.length <= directionNames.length && pages.every((p) => p.bookmark),
    'Choose a supported set of named layouts.'
  );
  const doc = new PDFDocument({
    autoFirstPage: false,
    compress: true,
    info: {
      Title: 'Sprintflare | Page comparison',
      Author: 'Sprintflare',
      Subject: 'For private design review only',
    },
  });
  configureFonts(doc);
  const pdf = await serialize(doc, pages);
  await verifyPages(
    pdf,
    pages.map(({ layout, bookmark }) => ({
      bookmark,
      expected: layout.texts.join('\n'),
      links: layout.links,
    }))
  );
  return pdf;
}

export async function renderResume(profile, evaluation, options = {}) {
  return renderPlan(planResume(profile, evaluation, options), evaluation);
}
export async function renderPlan({ content, layout, doc }, evaluation) {
  const pdf = await serialize(doc, [{ layout }]);
  const text = layout.texts.join('\n');
  const audit = await verifyDocument(pdf, text, layout.links);
  const ledger = evidenceLedger(content, evaluation);
  return {
    pdf,
    text,
    content,
    report: {
      ...ledger,
      quality: designQuality(content, layout, ledger),
      ...audit,
      composition: { ...layout.geometry, sections: layout.headings, entries: layout.rows },
      fillPercent: layout.fill,
      bodySize: layout.body,
      density: layout.density,
      ...(layout.fill < 65
        ? { layoutNote: 'Sparse page: consider another relevant, supported example.' }
        : {}),
      sha256: hash(pdf),
    },
  };
}
