import { z } from 'zod';
import { directions, directionNames, titleCase } from './directions.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assert, atomicSave, hash, privateDir, safeMessage, parse } from '../common/safety.mjs';
import { preferencePatch } from '../profile/schema.mjs';
import { layouts, compositions } from './composition.mjs';
import { planResume, renderPlan, comparisonBook } from './pdf.mjs';
import { editableResume } from './packet.mjs';

// Deliberately separate from candidate and content preferences: a temporary
// style trial cannot enable a link, rewrite a fact or undo a disclosure rule.
export const directionSelection = z.union([
  z.enum(['all', 'recommended']),
  z
    .array(z.enum(directionNames))
    .min(1)
    .max(directionNames.length)
    .refine((ids) => ids.length === new Set(ids).size, 'Choose distinct directions.'),
]);
export const trialSchema = preferencePatch.pick({
  headerFrom: true,
  typeFrom: true,
  sectionsFrom: true,
  entriesFrom: true,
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
export async function variation(state, item, layout, { monochrome = false, trial = {}, direction } = {}) {
  permitRender(state, item);
  assert(layouts.includes(layout), 'Unknown body layout.');
  assert(!direction || directionNames.includes(direction), 'Unknown art direction.');
  const p = state.profile,
    role = item.evaluation.domain.code;
  const tuning = parse(trialSchema, trial, 'design trial');
  const local = {
    ...p.byRole?.[role],
    ...tuning,
    layout: direction ? 'auto' : layout,
    direction: direction || 'auto',
    ...(monochrome ? { inspiration: 'monochrome' } : {}),
  };
  // Change only this role's visual settings, never evidence or priorities.
  const person = { ...p, byRole: { ...p.byRole, [role]: local } };
  const plan = planResume(person, item.evaluation, state);
  const saved = p.byRole?.[role]?.direction ?? p.preferences.direction;
  if (direction && saved && saved !== 'auto') plan.content.style.art.preferred = direction === saved;
  const { pdf, content, report: r } = await renderPlan(plan, item.evaluation);
  const facts = hash([editableResume(content), r.structure.order, r.shown, r.languages, r.distinctions]);
  const details = {
    layout: r.style.layout,
    ...(direction && { direction, art: r.style.art }),
    quality: r.quality,
    description: direction ? directions[direction].description : compositions[layout].description,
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
  return {
    pdf,
    details,
    layout: plan.layout,
    bookmark: direction ? titleCase(direction) : compositions[layout].title,
  };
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
  const selection =
    options.directions === undefined ? null : parse(directionSelection, options.directions, 'directions');
  assert(
    selection || !Object.keys(trial).some((k) => k.endsWith('From')),
    'Mix layers with a named direction.'
  );
  const ids = !selection ? layouts : Array.isArray(selection) ? selection : directionNames;
  for (const id of ids) {
    const direction = selection ? id : undefined;
    const layout = direction ? directions[id].layout : id;
    try {
      variants.push(await variation(state, item, layout, { ...options, direction }));
    } catch (e) {
      unavailable.push({ layout, direction, reason: safeMessage(e) });
    }
    assert(db.revision() === state.revision, 'Workspace changed during comparison. Start again.');
  }
  assert(variants.length, 'No readable alternative. Check the profile, evidence and space requirements.');
  // Prefer intact evidence over aesthetics. Offer different silhouettes, not five recolors.
  const ranked = [...variants].sort(
    (a, b) => a.details.cuts - b.details.cuts || b.details.quality.total - a.details.quality.total
  );
  if (selection === 'recommended') {
    const unique = new Set(),
      chosen = [],
      rest = [];
    for (const v of ranked) {
      (unique.has(v.details.layout) ? rest : chosen).push(v);
      unique.add(v.details.layout);
    }
    variants.splice(0, variants.length, ...chosen.concat(rest).slice(0, 5));
  }
  const book = await comparisonBook(variants);
  assert(db.revision() === state.revision, 'Workspace changed during comparison. Start again.');
  const parent = privateDir(join(db.home, 'designs'));
  const dir = mkdtempSync(join(parent, item.id + '-'));
  try {
    const folder = 'designs/' + basename(dir);
    const bookFile = 'Compare-layouts.pdf';
    atomicSave(join(dir, bookFile), book);
    const pages = variants.map(({ pdf, details }, i) => {
      const file = (details.direction || details.layout) + '.pdf';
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
      suggested: ranked[0].details.direction || ranked[0].details.layout,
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
