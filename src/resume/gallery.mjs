import { mkdtempSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assert, atomicSave, hash, privateDir, safeMessage, parse } from '../common/safety.mjs';
import { preferencePatch } from '../profile/schema.mjs';
import { layouts, compositions } from './composition.mjs';
import { planResume, renderPlan, comparisonBook } from './pdf.mjs';
import { editableResume } from './packet.mjs';

// Deliberately separate from candidate and content preferences: a temporary
// style trial cannot enable a link, rewrite a fact or undo a disclosure rule.
export const trialSchema = preferencePatch.pick({
  style: true,
  entryStyle: true,
  spacing: true,
  list: true,
  color: true,
  inspiration: true,
  paper: true,
  language: true,
});

export function permitRender(state, item) {
  assert(state.policy.level > 0, 'Research mode cannot create documents.');
  assert(
    item &&
      !['skip', 'already-applied', 'verify-attempt', 'deferred', 'excluded', 'quarantine'].includes(
        item.status
      ) &&
      !item.possibleDuplicate,
    'This listing was set aside or duplicates another requisition.'
  );
}
export async function variation(state, item, layout, { monochrome = false, trial = {} } = {}) {
  permitRender(state, item);
  assert(layouts.includes(layout), 'Unknown body layout.');
  const p = state.profile,
    role = item.evaluation.domain.code;
  const tuning = parse(trialSchema, trial, 'design trial');
  const local = {
    ...p.byRole?.[role],
    ...tuning,
    layout,
    ...(monochrome ? { inspiration: 'monochrome' } : {}),
  };
  // Change only this role's visual settings, never evidence or priorities.
  const person = { ...p, byRole: { ...p.byRole, [role]: local } };
  const plan = planResume(person, item.evaluation, state);
  const { pdf, content, report: r } = await renderPlan(plan, item.evaluation);
  const facts = hash([editableResume(content), r.structure.order, r.shown, r.languages, r.distinctions]);
  const details = {
    layout,
    description: compositions[layout].description,
    role,
    style: r.style.style,
    entryStyle: r.style.entryStyle,
    spacing: r.style.spacing,
    list: r.style.list,
    paper: r.style.paper,
    inspiration: r.style.inspiration,
    density: r.density,
    body: r.bodySize,
    fill: r.fillPercent,
    pages: r.pages,
    links: r.verifiedLinks,
    statements: r.shown.length,
    omitted: r.omissions.length,
    cuts: r.omissions.filter((o) => o.why === 'One-page limit').length,
    gaps: r.gaps.length,
    facts,
    sha256: r.sha256,
  };
  return { pdf, details, layout: plan.layout, bookmark: compositions[layout].title };
}

// Rasterize only our verified, in-memory bytes, not an uploaded file.
// No third-party viewer, file URLs, raw contacts in a JSON response or
// persistent thumbnails. Every Studio preview is made from actual PDF ink.
export async function previewImage(pdf) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const task = getDocument({
    data: Uint8Array.from(pdf),
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    assert(doc.numPages === 1, 'Preview must contain one page.');
    const page = await doc.getPage(1),
      viewport = page.getViewport({ scale: 1.8 });
    const w = Math.ceil(viewport.width),
      h = Math.ceil(viewport.height);
    assert(w <= 1200 && h <= 1600, 'Outside supported preview size.');
    const canvas = createCanvas(w, h);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    return canvas.toBuffer('image/png');
  } finally {
    await task.destroy();
  }
}

// Alternative files are deliberately outside the immutable packet history.
// They do not change the remembered taste or count as additional applications.
export async function saveGallery(db, state, item, options = {}) {
  permitRender(state, item);
  const trial = parse(trialSchema, options.trial ?? {}, 'design trial');
  const variants = [],
    unavailable = [];
  for (const layout of layouts) {
    try {
      variants.push(await variation(state, item, layout, options));
    } catch (e) {
      unavailable.push({ layout, reason: safeMessage(e) });
    }
    assert(db.revision() === state.revision, 'Workspace changed during comparison. Start again.');
  }
  assert(variants.length, 'No readable alternative. Check the profile, evidence and space requirements.');
  const book = await comparisonBook(variants);
  assert(db.revision() === state.revision, 'Workspace changed during comparison. Start again.');
  const parent = privateDir(join(db.home, 'designs'));
  const dir = mkdtempSync(join(parent, item.id + '-'));
  try {
    const folder = 'designs/' + basename(dir);
    const bookFile = 'Compare-layouts.pdf';
    atomicSave(join(dir, bookFile), book);
    const pages = variants.map(({ pdf, details }, i) => {
      const file = details.layout + '.pdf';
      atomicSave(join(dir, file), pdf);
      return { ...details, page: i + 1, localFile: folder + '/' + file };
    });
    const result = {
      id: item.id,
      revision: state.revision,
      monochrome: !!options.monochrome,
      folder,
      trial,
      book: { localFile: folder + '/' + bookFile, sha256: hash(book), pages: pages.length },
      pages,
      unavailable,
      matchingEvidence: new Set(pages.map((p) => p.facts)).size === 1,
      mode: 'preview-only',
      reminder:
        'Review omissions and dates. Choose a preference separately before preparing the final packet.',
    };
    atomicSave(join(dir, 'index.json'), JSON.stringify(result, null, 2) + '\n');
    assert(db.revision() === state.revision, 'Workspace changed during comparison. Start again.');
    return result;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
