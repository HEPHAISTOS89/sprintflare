// Art direction never edits the candidate's statements or changes reading order.
// A preset is a composition of layers, not a template with a separate renderer.
import { printableColor } from './presentation.mjs';

function design(layout, header, sections, face, accent, entries, roles, description) {
  return { layout, header, sections, face, accent, entries, roles: roles.split(' '), description };
}
export const directions = {
  bureau: design(
    'margin',
    'bureau',
    'groove',
    'technical',
    '#1B334C',
    'inline',
    'finance software backend',
    'A compact title block and underlined margin index.'
  ),
  atlas: design(
    'timeline',
    'atlas',
    'quiet',
    'technical',
    '#195645',
    'inline',
    'data civil platform',
    'Fine date rail, open titles and a single asymmetric marker.'
  ),
  meridian: design(
    'axis',
    'meridian',
    'smallcaps',
    'classic',
    '#41374E',
    'inline',
    'research finance general',
    'Centered serif name with ruled, left-aligned small headings.'
  ),
  dispatch: design(
    'ledger',
    'dispatch',
    'bar',
    'technical',
    '#24384F',
    'inline',
    'product platform backend',
    'Two-weight masthead with short, tightly organized rows.'
  ),
  alpine: design(
    'axis',
    'alpine',
    'flank',
    'editorial',
    '#185366',
    'inline',
    'general product software',
    'An airy double rule and right-aligned section headings.'
  ),
  monolith: design(
    'axis',
    'block',
    'bar',
    'technical',
    '#232329',
    'inline',
    'software backend platform',
    'Strong nameplate, solid dividers and concise rows.'
  ),
  editorial: design(
    'chapter',
    'masthead',
    'chapter',
    'editorial',
    '#923628',
    'byline',
    'marketing product',
    'Serif masthead with indented chapters and prominent titles.'
  ),
  heritage: design(
    'folio',
    'center',
    'center',
    'classic',
    '#63334A',
    'stacked',
    'research finance',
    'Formal centered titles and a quiet serif reading column.'
  ),
  precision: design(
    'margin',
    'rail',
    'margin',
    'technical',
    '#125594',
    'inline',
    'software backend data machine',
    'Narrow index with left-aligned section labels.'
  ),
  executive: design(
    'axis',
    'underline',
    'rule',
    'classic',
    '#183A53',
    'byline',
    'finance product',
    'Classical headings and dates aligned to the organization.'
  ),
  blueprint: design(
    'timeline',
    'grid',
    'tab',
    'technical',
    '#144B97',
    'stacked',
    'civil platform backend',
    'A measured date rail anchored by solid section tabs.'
  ),
  chronicle: design(
    'timeline',
    'masthead',
    'open',
    'editorial',
    '#71482C',
    'inline',
    'product research',
    'Chronological spine and compact inline affiliations.'
  ),
  portfolio: design(
    'chapter',
    'frame',
    'notch',
    'technical',
    '#006657',
    'stacked',
    'mobile software marketing',
    'Offset work titles, accent notches and a framed introduction.'
  ),
  signature: design(
    'axis',
    'signature',
    'open',
    'editorial',
    '#773A78',
    'inline',
    'marketing general',
    'Fine serif display name and open, mixed-case headings.'
  ),
  ledger: design(
    'ledger',
    'block',
    'band',
    'technical',
    '#215052',
    'inline',
    'finance data',
    'Compact entries separated by lightly tinted bands.'
  ),
  research: design(
    'margin',
    'center',
    'index',
    'classic',
    '#2E5151',
    'byline',
    'research machine',
    'Side references and aligned affiliations for academic work.'
  ),
  canvas: design(
    'margin',
    'frame',
    'index',
    'editorial',
    '#993B35',
    'stacked',
    'marketing product mobile',
    'An inset masthead and open editorial side notes.'
  ),
  momentum: design(
    'axis',
    'flag',
    'notch',
    'technical',
    '#A13314',
    'stacked',
    'product marketing',
    'Vertical marks separate distinct groups of achievements.'
  ),
  nordic: design(
    'axis',
    'light',
    'quiet',
    'technical',
    '#355769',
    'byline',
    'general data',
    'Understated type with fine rules above each section.'
  ),
  foundation: design(
    'ledger',
    'underline',
    'tab',
    'technical',
    '#473E89',
    'inline',
    'general software civil',
    'Compact study and work entries with contrasting labels.'
  ),
};
export const directionNames = Object.keys(directions);
export const designLayers = ['direction', 'headerFrom', 'typeFrom', 'entriesFrom', 'sectionsFrom'];
export const titleCase = (id) => id[0].toUpperCase() + id.slice(1);

export function direct(style, p, domain) {
  const base = directions[p.direction];
  if (!base) return;
  const type = directions[p.typeFrom] ?? base;
  const sections = directions[p.sectionsFrom] ?? base;
  const customLayout = p.layout && p.layout !== 'auto';
  if (!customLayout) style.layout = sections.layout;
  style.requestedLayout = style.layout;
  style.layoutReason = customLayout
    ? 'Your saved structure overrides the art direction.'
    : sections.description;
  const isPersonal = style.typography !== 'profession';
  if (directions[p.typeFrom] || !isPersonal) {
    style.style = type.face;
    style.typography = directions[p.typeFrom] ? p.typeFrom : p.direction;
  }
  if (style.inspiration === 'profession') {
    style.color = 'custom';
    style.sourceColor = base.accent;
    Object.assign(style, printableColor(base.accent));
  }
  if (style.entryStyle === 'auto') style.entryStyle = (directions[p.entriesFrom] ?? base).entries;
  style.art = {
    direction: p.direction,
    header: (directions[p.headerFrom] ?? base).header,
    sections: customLayout ? undefined : sections.sections,
    adaptiveRows: (!p.entryStyle || p.entryStyle === 'auto') && !directions[p.entriesFrom],
    roleFit: base.roles.includes(domain.code),
  };
}

// A local, explainable comparison heuristic, NOT a recruiter score or ATS prediction.
// It runs only after geometric checks, PDF text readback and link verification.
export function designQuality(content, page, ledger) {
  const s = content.style;
  const ratio = (value) => Math.min(1, Math.max(0, value));
  const rows = page.rows;
  const cuts = ledger.omissions.filter((o) => o.why === 'One-page limit').length;
  const height = page.height - 2 * page.left;
  const space = page.headings.slice(1).map((h, i) => h.top - page.blocks[i].bottom);
  const smallest = Math.min(...page.items.map((a) => a.size));
  const matches = s.art?.roleFit || !s.art ? 1 : 0.65;
  const parts = {
    readability: [20, 0.6 * ratio((page.body - 8) / 3) + 0.4 * ratio(s.contrast / 7)],
    hierarchy: [
      15,
      0.6 * ratio(page.items[0].size / (page.body * 2.6)) + 0.4 * ratio(Math.min(10, ...space) / 10),
    ],
    profession: [15, matches],
    balance: [15, ratio(1 - Math.abs(page.remaining / height - 0.085) * 1.6)],
    typography: [10, ratio(smallest / 10)],
    space: [10, ratio(1 - cuts / Math.max(1, ledger.shown.length + cuts) - Math.max(0, 72 - page.fill) / 72)],
    preference: [10, s.art && s.art.preferred === false ? 0 : 1],
    alignment: [5, 1 - rows.filter((r) => r.dates === 'below').length / Math.max(1, rows.length)],
  };
  const points = Object.fromEntries(
    Object.entries(parts).map(([key, [weight, factor]]) => [key, Math.round(weight * factor * 10) / 10])
  );
  return {
    total: Math.round(Object.values(points).reduce((a, b) => a + b, 0)),
    points,
    cuts,
    review: cuts > 0 || page.fill < 65,
    method: 'local-design-v1',
  };
}
