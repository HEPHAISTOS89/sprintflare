import { contactEvidence } from './contact.mjs';
import { extname } from 'node:path';
import { assert, distinct, fold, guardText, hash, readSmall } from '../common/safety.mjs';
import { skillTerms } from '../campaign/domains.mjs';

import { destination } from '../resume/links.mjs';
import { sectionKind, pageLines, studyShape } from './document-shape.mjs';

// Only collect link proposals. A label is not proof of the destination or
// of authorship, and imported URIs are never visited.
function linkHints() {
  const items = [];
  let withheld = 0;
  function add(label, raw, page) {
    try {
      const href = destination(raw);
      label = fold(label);
      assert(
        items.length < 60 &&
          label.length > 0 &&
          label.length <= 115 &&
          !guardText(label + ' ' + decodeURIComponent(href)).length,
        'Unsafe or unlabeled link.'
      );
      items.push({ label, href, page });
    } catch {
      withheld++;
    }
  }
  return { items, add, summary: () => ({ count: items.length, withheld }) };
}
function readPageLinks(annotations, items, page, links) {
  assert(
    annotations.length <= 150 && items.length <= 50_000,
    'Too many document objects. Provide a simpler export.'
  );
  for (const a of annotations) {
    if (a.subtype !== 'Link' || !a.url?.startsWith('https://')) continue;
    const [x1, y1, x2, y2] = a.rect;
    const label = items
      .filter((t) => {
        if (!t.str) return false;
        const x = t.transform[4] + t.width / 2,
          y = t.transform[5];
        return x >= x1 - 0.5 && x <= x2 + 0.5 && y >= y1 - 2 && y <= y2 + 2;
      })
      .map((t) => t.str)
      .join('');
    links.add(label, a.url, page);
  }
}

// Identify promising lines for review, not recipient status or fluency.
// With default privacy the caller sees counts only, not award names.
function backgroundHints(lines) {
  const out = { recognition: [], languages: [], leadership: [] };
  let context = '';
  for (const raw of lines) {
    const line = raw.replace(/^#+\s*/, '');
    const heading = sectionKind(line);
    if (heading) {
      context = heading;
      continue;
    }
    if (/^#{1,2}\s/.test(raw)) {
      context = '';
      continue;
    }
    if (line.length > 420 || !line) continue;
    const office =
      /\b(?:president|chair|lead(?:er)?|treasurer|coordinator|officer|mentor|director|secretary|captain)\b/i.test(
        line
      );
    const recognition =
      /\b(?:prize|winner|won|dean.s list|honou?rs?|award(?:ed|s)?|scholarships?|fellowships?|laureate|finalist|bourse|prix|distinction)\b/i.test(
        line
      );
    if (context === 'leadership' || (office && context === 'mixed')) out.leadership.push(line);
    else if (
      context === 'award' ||
      (recognition && !['publication', 'presentation', 'languages'].includes(context))
    )
      out.recognition.push(line);
    if (
      (context === 'languages' ||
        /^(?:(?:spoken |foreign )?languages|langues)\s*:/i.test(line) ||
        /\b(?:fluent|native|bilingual|courant|bilingue)\b/i.test(line)) &&
      !/\b(?:programming|scripting|javascript|python|typescript|java|golang|sql|language model|compiler|C\+\+)\b/i.test(
        line
      )
    )
      out.languages.push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, distinct(v).slice(0, 30)]));
}

// Intake does not mutate the candidate. A host or human must distinguish
// employment, projects and education before approving an English profile.
export async function intake(path, { includeText = false } = {}) {
  const bytes = readSmall(path, 6_000_000);
  const ext = extname(path).toLowerCase();
  assert(['.pdf', '.txt', '.md'].includes(ext), 'Supply a text-based PDF, plain text or Markdown export.');
  const pages = [],
    links = linkHints();
  let designHint = null;
  if (ext === '.pdf') {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({
      data: Uint8Array.from(bytes),
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      verbosity: 0,
    });
    try {
      const doc = await task.promise;
      assert(doc.numPages > 0 && doc.numPages <= 15, 'Provide a document of 1–15 pages.');
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        readPageLinks(await page.getAnnotations(), content.items, i, links);
        if (i === 1) designHint = studyShape(content.items, page.view, page.rotate);
        pages.push(pageLines(content.items));
      }
    } finally {
      await task.destroy();
    }
  } else pages.push(bytes.toString('utf8').split(/\r?\n/).map(fold).filter(Boolean));
  const text = pages.flat().join('\n');
  assert(
    text.length >= 30 && text.length <= 150000,
    'Expected readable, bounded document text; image-only documents are not supported.'
  );
  assert(!guardText(text).length, 'Document contains prohibited content. Use a sanitized, factual export.');
  if (ext === '.md') {
    for (const [, label, href] of text.matchAll(
      /(?<!!)\[([^\]\n]{1,115})\]\(<?(https:\/\/[^\s<>]{1,1024})>?\)/g
    ))
      links.add(label, href, 1);
  }
  const headings = pages.flat().filter((t) => t.length < 70 && sectionKind(t));
  const hints = backgroundHints(pages.flat());
  const background = Object.fromEntries(
    Object.entries(hints).map(([name, values]) => [name, values.length])
  );
  return {
    background,
    contact: contactEvidence(text),
    designHint,
    digest: hash(bytes),
    pages: pages.length,
    headings: distinct(headings),
    possibleSkills: skillTerms(text),
    links: links.summary(),
    ...(includeText ? { lines: pages.flat(), linkHints: links.items, backgroundHints: hints } : {}),
    status: 'unreviewed',
    note: 'No profile was changed. Verify extracted text, dates, role and ownership before approval.',
  };
}
