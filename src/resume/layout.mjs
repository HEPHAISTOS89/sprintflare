import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { assert } from '../common/safety.mjs';
import { sectionsFor } from './structure.mjs';
import { shorten } from './editor.mjs';
import { compositions, layoutOrder, rhythm, rowPlan } from './composition.mjs';

const require = createRequire(import.meta.url);
const fontMap = {
  sans: ['ibm-plex-sans', 400],
  medium: ['ibm-plex-sans', 500],
  strong: ['ibm-plex-sans', 600],
  bold: ['ibm-plex-sans', 700],
  serif: ['source-serif-4', 400],
  serifStrong: ['source-serif-4', 600],
};

const sizes = { a4: [595.28, 841.89], letter: [612, 792] };
const recipes = [
  { label: 'relaxed', body: 11, step: 15.2, section: 18.5, gap: 11, after: 4.2, margin: 46 },
  { label: 'regular', body: 10.6, step: 14.3, section: 15, gap: 9, after: 3.5, margin: 43 },
  { label: 'focused', body: 10.25, step: 13.65, section: 12.5, gap: 7.5, after: 2.9, margin: 41 },
  { label: 'compact', body: 10, step: 13.1, section: 10.5, gap: 6, after: 2.4, margin: 38 },
];
// Only cache bundled font bytes, never a PDFKit document or candidate content.
// Keep mutable shaping and subsetting state isolated to the current document.
const fontBytes = new Map();
export function warmFonts() {
  if (fontBytes.size === 2 * Object.keys(fontMap).length) return;
  for (const [key, [family, weight]] of Object.entries(fontMap)) {
    for (const part of ['', '-ext']) {
      const path = require.resolve(
        '@fontsource/' + family + '/files/' + family + '-latin' + part + '-' + weight + '-normal.woff'
      );
      fontBytes.set(key + part, readFileSync(path));
    }
  }
}
export function configureFonts(doc) {
  warmFonts();
  for (const [face, bytes] of fontBytes) doc.registerFont(face, bytes);
}
function measurer(doc) {
  const measured = new Map(),
    glyphs = new Map();
  function supports(font, char) {
    const id = font + ':' + char;
    if (!glyphs.has(id)) glyphs.set(id, doc.font(font)._font.font.hasGlyphForCodePoint(char.codePointAt(0)));
    return glyphs.get(id);
  }
  return function measure(text, font, size) {
    const cache = font + '_' + size + '_' + text;
    if (measured.has(cache)) return measured.get(cache);
    const runs = [];
    for (const c of text) {
      const face = supports(font, c) ? font : supports(font + '-ext', c) ? font + '-ext' : null;
      assert(face, 'A character is outside the bundled Latin fonts. Provide an approved transliteration.');
      if (runs.at(-1)?.font === face) runs.at(-1).text += c;
      else runs.push({ font: face, text: c });
    }
    let width = 0;
    for (const run of runs) {
      run.offset = width;
      run.width = doc
        .font(run.font)
        .fontSize(size)
        .widthOfString(run.text, { features: { liga: false, clig: false } });
      width += run.width;
    }
    const result = { width, runs };
    measured.set(cache, result);
    return result;
  };
}
function compose(c, r, measure) {
  const classic = c.style.style === 'classic',
    editorial = c.style.style === 'editorial';
  const [width, height] = sizes[c.style.paper],
    left = r.margin,
    right = width - left,
    max = right - left;
  const [ink, muted, hair] = c.style.monochrome
    ? ['#141414', '#414141', '#BBBBBB']
    : ['#162233', '#3C4D61', '#BCC7D0'];
  const accent = c.style.accent,
    body = classic ? 'serif' : 'sans';
  const themed = c.style.inspiration === 'school' || c.style.inspiration === 'employer';
  const items = [],
    rules = [],
    texts = [],
    links = [];
  let y = r.margin - 4;
  function rule(x, x2, yy, color = hair, thickness = 0.55) {
    if (x2 > x) rules.push({ x, x2, y: yy, color, thickness });
  }
  function add(text, x, top, font, size, color = ink, align = 'left') {
    assert(!/[\r\n]/.test(text), 'Unexpected line break.');
    const { width: w, runs } = measure(text, font, size);
    const start = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (start < left - 0.1 || start + w > right + 0.1)
      throw new RangeError('Resume line exceeds safe width.');
    for (const run of runs)
      items.push({
        x: start + run.offset,
        y: top,
        text: run.text,
        width: run.width,
        font: run.font,
        size,
        color,
      });
    texts.push(text);
    return w;
  }
  function link(href, x, top, w, size) {
    // The active rectangle follows the label, never the entire row.
    const h = size * 1.22;
    links.push({ href, x, y: top, width: w, height: h });
    rule(x, x + w, top + h, accent, 0.46);
  }
  function wrap(text, width, font, size) {
    const lines = [];
    let prefix = '';
    const parts = text.trim().split(/\s+/);
    const words = [];
    for (let i = 0; i < parts.length; i++) {
      const pair = parts[i] + ' ' + (parts[i + 1] || '');
      if (
        /^(?:REST APIs|GitLab CI\/CD|GitHub Actions|Machine learning|Power BI|React Native|Data quality|Google Play|App Store|A\/B testing)[.,]?$/i.test(
          pair
        )
      ) {
        words.push(pair);
        i++;
      } else words.push(parts[i]);
    }
    for (const word of words) {
      const proposal = prefix ? prefix + ' ' + word : word;
      if (measure(proposal, font, size).width <= width) {
        prefix = proposal;
        continue;
      }
      if (!prefix || measure(word, font, size).width > width)
        throw new RangeError('An unbreakable item is too long for one line.');
      lines.push(prefix);
      prefix = word;
    }
    if (prefix) lines.push(prefix);
    // Avoid orphaned words without stretching spaces or changing the copy.
    if (lines.length > 1) {
      const words = lines.at(-2).split(' ');
      while (words.length > 4 && measure(lines.at(-1), font, size).width < width * 0.24) {
        const next = words.at(-1) + ' ' + lines.at(-1);
        if (measure(next, font, size).width > width) break;
        lines[lines.length - 1] = next;
        words.pop();
        lines[lines.length - 2] = words.join(' ');
      }
    }
    return lines;
  }
  function paragraph(text, font, size, step, color = ink, indent = 0, center = false) {
    for (const line of wrap(text, max - indent, font, size)) {
      add(line, center ? width / 2 : left + indent, y, font, size, color, center ? 'center' : 'left');
      y += step;
    }
  }
  const art = c.style.art;
  const header = art?.header;
  const center = art ? ['center', 'meridian'].includes(header) : classic;
  const bands = [];
  const startY = y;
  const inset = ['frame', 'rail', 'flag'].includes(header) ? 16 : 0;
  if (header === 'bureau' || header === 'dispatch') {
    rule(left, right, y, accent, header === 'bureau' ? 4 : 1.2);
    y += 6;
  } else if (header === 'atlas') {
    band(left, startY, max * 0.18, 4, accent);
    y += 8;
  } else if (header === 'grid') {
    for (let i = 0; i < 12; i++)
      rule(left + (i * max) / 12, left + ((i + 1) * max) / 12 - 3, y, i < 3 ? accent : hair, 2.8);
    y += 8;
  } else if (header === 'frame') {
    y += 8;
  } else if (header === 'masthead') {
    rule(left, right, y, ink, 2.4);
    y += 5;
  } else if (!art && !classic) {
    rule(left, right, y, editorial ? accent : hair, editorial ? 1.6 : 0.8);
    if (!editorial) rule(left, left + 66, y, accent, 3.7);
    y += 10.5;
  }
  const nameFace = classic || editorial ? 'serifStrong' : 'bold';
  const displayFace = header === 'light' ? 'medium' : header === 'signature' ? 'serif' : nameFace;
  let nameSize =
    {
      block: 38,
      frame: 31,
      signature: 40,
      masthead: 37,
      light: 32,
      grid: 28,
      flag: 34,
      rail: 31,
      center: 29,
      underline: 31,
    }[header] || (classic ? 29 : editorial ? 35 : 32);
  if (art && r.label === 'tight') nameSize -= 5;
  while (nameSize > 21 && measure(c.name, displayFace, nameSize).width > max - inset) nameSize--;
  const reversed = header === 'flag';
  const flushRight = ['signature', 'light'].includes(header);
  const nameWidth = measure(c.name, displayFace, nameSize).width;
  const split =
    c.headline &&
    ['grid', 'masthead', 'block', 'underline', 'bureau', 'dispatch', 'atlas'].includes(header) &&
    nameWidth + 24 + measure(c.headline, 'medium', r.body + 1).width < max;
  if (reversed) y += 3;
  if (flushRight && nameWidth <= max)
    rule(left, right - nameWidth - 20, y + nameSize * 0.75, accent, header === 'light' ? 0.5 : 1.6);
  paragraph(
    c.name,
    displayFace,
    nameSize,
    nameSize * 1.2,
    reversed ? '#FFFFFF' : header === 'signature' ? accent : ink,
    flushRight ? Math.max(0, max - nameWidth - 0.01) : inset,
    center
  );
  if (reversed) {
    band(left, startY, max, y - startY + 5, accent);
    y += 10;
  }
  if (split) {
    add(c.headline, right, y - nameSize * 0.55, 'medium', r.body + 1, accent, 'right');
  } else if (c.headline) {
    paragraph(
      c.headline,
      classic ? 'serif' : 'medium',
      r.body + 2,
      r.step + 3,
      themed ? ink : accent,
      flushRight
        ? Math.max(0, max - measure(c.headline, classic ? 'serif' : 'medium', r.body + 2).width - 0.01)
        : inset,
      center
    );
    y += 2;
  }
  const contactSize = Math.max(r.body - 1, 9.4);
  const separator = '   ·   ',
    sepWidth = measure(separator, 'sans', contactSize).width;
  const groups = [];
  let group = { items: [], width: 0 };
  for (const contact of c.contact) {
    const font = contact.href ? 'medium' : 'sans';
    const w = measure(contact.label, font, contactSize).width;
    if (group.items.length && group.width + sepWidth + w > max - inset) {
      groups.push(group);
      group = { items: [], width: 0 };
    }
    if (group.items.length) group.width += sepWidth;
    group.width += w;
    group.items.push({ ...contact, font });
  }
  if (group.items.length) groups.push(group);
  for (const row of groups) {
    let x = flushRight ? right - row.width : center ? (width - row.width) / 2 : left + inset;
    for (const [i, { label, href, font }] of row.items.entries()) {
      if (i) x += add(separator, x, y, 'sans', contactSize, muted);
      const w = add(label, x, y, font, contactSize, href ? (themed ? ink : accent) : muted);
      if (href) link(href, x, y, w, contactSize);
      x += w;
    }
    y += contactSize * 1.4;
  }
  if (header === 'rail') {
    band(left, startY + 3, 3, y - startY - 4, accent);
  } else if (header === 'frame') {
    band(left, startY, 3, y + 7 - startY, accent);
    band(left + 3, startY, max - 3, y + 7 - startY, c.style.monochrome ? '#F4F4F4' : '#F0F4F6');
    y += 7;
  } else if (header === 'block' || header === 'underline' || header === 'masthead') {
    rule(left, right, y + 5, header === 'block' ? ink : accent, header === 'block' ? 3 : 1);
    if (header === 'underline') rule(left, left + max * 0.23, y + 5, accent, 3);
    y += 6;
  } else if (['meridian', 'alpine', 'dispatch'].includes(header)) {
    rule(left, right, y + 4, accent, header === 'dispatch' ? 3.3 : 0.6);
    if (header === 'alpine') rule(left, right, y + 7, hair, 0.6);
    y += 8;
  } else if (header === 'signature') {
    rule(right - max * 0.15, right, y + 5, accent, 1.3);
    y += 5;
  } else if (center) {
    rule(left, right, y + 6, ink, 1.2);
    rule(left, right, y + 8.5, ink, 0.45);
    y += 7;
  }
  if (c.summary) {
    y += r.gap;
    paragraph(c.summary, body, r.body, r.step);
  }
  const design = compositions[c.style.layout];
  const sectionStyle = art?.sections || design.sections;
  const blocks = [],
    rows = [],
    headings = [];
  const upper = (title) => (editorial ? title : title.toUpperCase());
  const headFace = editorial || classic ? 'serifStrong' : 'bold';
  const dateSize = Math.max(9.3, r.body - 0.85);
  const longestDate = Math.max(
    0,
    ...c.groups.flatMap((g) => g.entries.map((e) => measure(e.dates || '', 'medium', dateSize).width))
  );
  const timeIndent = Math.min(126, Math.max(82, longestDate + 26));
  const marginIndent = Math.round(max * (sectionStyle === 'index' ? 0.213 : 0.188));
  const ruleWidth = classic ? 0.55 : 0.68;
  function band(x, top, w, h, color) {
    if (w > 0 && h > 0) bands.push({ x, y: top, width: w, height: h, color });
  }
  function label(title) {
    y += r.section;
    let x = left + design.inset;
    let minY = y;
    const top = y;
    switch (sectionStyle) {
      case 'flank':
      case 'smallcaps': {
        const flank = sectionStyle === 'flank';
        const size = flank ? 14 : 11.4;
        const w = add(
          flank ? title : title.toUpperCase(),
          flank ? right : left,
          y,
          headFace,
          size,
          accent,
          flank ? 'right' : 'left'
        );
        if (flank) rule(left, right - w - 12, y + size * 0.72, hair, 0.75);
        else rule(left, right, y + size * 1.22, muted, 0.6);
        y += size * 1.25 + r.after + 2;
        break;
      }
      case 'bar':
      case 'quiet':
      case 'tab':
      case 'notch': {
        const tab = sectionStyle === 'tab';
        const notch = sectionStyle === 'notch';
        const size = tab ? 10 : notch ? 13 : sectionStyle === 'quiet' ? 11.6 : 11;
        const text = notch || sectionStyle === 'quiet' ? title : title.toUpperCase();
        const w = measure(text, headFace, size).width;
        if (tab) {
          band(left, y, w + 15, 16, accent);
          rule(left + w + 15, right, y + 15.6, accent, 0.8);
        } else if (notch) band(left, y + 2, 4, size, accent);
        else
          rule(
            left,
            right,
            y - r.section * 0.42,
            sectionStyle === 'bar' ? ink : hair,
            sectionStyle === 'bar' ? 1.4 : 0.55
          );
        add(
          text,
          left + (tab ? 7.5 : notch ? 10 : 0),
          y + (tab ? 1.6 : 0),
          sectionStyle === 'quiet' ? 'medium' : headFace,
          size,
          tab ? '#FFFFFF' : notch ? ink : accent
        );
        y += (tab ? 16 : size * 1.24) + r.after + 1;
        break;
      }
      case 'groove':
      case 'index':
      case 'margin': {
        if (sectionStyle === 'margin') {
          rule(left, right, y - r.section * 0.43, hair, ruleWidth);
          rule(left, left + 27, y - r.section * 0.43, accent, 1.7);
        } else if (sectionStyle === 'index') rule(left, left + marginIndent - 12, y - 3, accent, 0.85);
        const size = editorial ? 12.6 : classic ? 10.7 : 10;
        const lines = wrap(upper(title), marginIndent - 10, headFace, size);
        for (const [i, line] of lines.entries())
          add(line, left, y + 0.8 + i * size * 1.2, headFace, size, accent);
        if (sectionStyle === 'groove') {
          rule(left, left + marginIndent - 10, y + size * 1.2 * lines.length + 2, accent, 0.85);
          rule(left + marginIndent, right, y - 3, hair);
        }
        x = left + marginIndent;
        minY = y + lines.length * size * 1.2 + 0.8;
        break;
      }
      case 'open': {
        const size = classic || editorial ? 14.4 : 12;
        add(upper(title), left, y, headFace, size, accent);
        y += size * 1.25 + r.after + 1.8;
        break;
      }
      case 'center': {
        const size = classic ? 11.8 : editorial ? 15.3 : 11.4;
        const w = add(upper(title), width / 2, y, headFace, size, accent, 'center');
        const span = Math.min(95, (max - w) / 2 - 11);
        const x1 = (width - w) / 2 - 11,
          x2 = (width + w) / 2 + 11;
        rule(x1 - span, x1, y + size * 0.72, muted, 0.5);
        rule(x2, x2 + span, y + size * 0.72, muted, 0.5);
        y += size * 1.25 + r.after + 2;
        break;
      }
      case 'band': {
        const size = editorial ? 12.4 : 10.6;
        const h = size * 1.27 + 6;
        const color = c.style.monochrome ? '#EFEFEF' : '#EDF1F4';
        band(left, y, max, h, color);
        band(left, y, 2.4, h, accent);
        add(upper(title), left + 8.6, y + 2.6, headFace, size, accent);
        y += h + r.after + 1.6;
        break;
      }
      case 'chapter': {
        const size = classic ? 16.5 : editorial ? 18.4 : 16.2;
        const f = classic ? 'serifStrong' : editorial ? 'serifStrong' : 'strong';
        add(classic ? title.toUpperCase() : title, left, y, f, size, accent);
        y += size * 1.23 + r.after;
        break;
      }
      default: {
        const size = editorial ? 15 : classic ? 11.6 : 10.9;
        const w = add(upper(title), left, y, headFace, size, accent);
        rule(left + w + 10, right, y + size * 0.74, classic ? muted : hair, classic ? 0.5 : 0.55);
        y += size * 1.25 + r.after + 1.5;
      }
    }
    headings.push({ title, top, indent: x - left });
    return { x, minY };
  }

  // Keep the title, affiliation and date in the same entry. On a long
  // affiliation, wrap its words; never overlay a right-aligned date.
  function entry(e, group, x, position) {
    const keepTogether = art?.adaptiveRows && ['balanced', 'tight'].includes(r.label);
    const row = rowPlan(keepTogether ? { ...c.style, entryStyle: 'inline' } : c.style, group, e, r.label);
    const dates = e.dates || '';
    const top = y;
    const start = x;
    let minY = y;
    const titleFont = classic ? 'serifStrong' : 'strong',
      titleSize = r.body + 1.35;
    const dateW = dates ? measure(dates, 'medium', dateSize).width + 16 : 0;
    const org = [e.organization, e.location].filter(Boolean).join('   ·   ');
    let placement = row.dates;
    if (placement === 'left') {
      x += timeIndent;
      const line = x - 13;
      if (dates) {
        const lines = wrap(dates, timeIndent - 24, 'medium', dateSize);
        for (const [n, label] of lines.entries())
          add(label, start, top + 1.2 + n * (dateSize + 2), 'medium', dateSize, muted);
        minY = top + 1.2 + lines.length * (dateSize + 2);
      }
      band(line - 1.9, top + titleSize * 0.6, 3.8, 3.8, accent);
    }
    if (dateW > (right - x) * 0.45 && placement !== 'left') placement = 'below';
    const available = right - x;
    // A date must never interrupt a wrapped title in extracted text.
    if (dates && placement === 'right' && measure(e.title, titleFont, titleSize).width > available - dateW)
      placement = 'byline';
    if (
      placement === 'byline' &&
      dates &&
      org
        .split(/\s+/)
        .some((w) => measure(w, classic ? 'serif' : 'medium', r.body - 0.1).width > available - dateW)
    )
      placement = 'below';
    const titleWidth = available - (placement === 'right' ? dateW : 0);
    const divider = row.concise ? '   ·   ' : '   /   ';
    const orgFont = row.concise ? 'medium' : titleFont;
    const orgSize = row.concise ? r.body : titleSize;
    const inlineWidth =
      measure(e.title, titleFont, titleSize).width + measure(divider + org, orgFont, orgSize).width;
    const inline = placement !== 'byline' && row.inline && inlineWidth <= titleWidth;
    const lines = inline ? [e.title] : wrap(e.title, titleWidth, titleFont, titleSize);
    for (const [n, line] of lines.entries()) {
      const w = add(line, x, y, titleFont, titleSize, e.link && !themed ? accent : ink);
      if (e.link) link(e.link, x, y, w, titleSize);
      if (inline) add(divider + org, x + w, y, orgFont, orgSize, row.concise ? muted : ink);
      if (n === lines.length - 1 && dates && placement === 'right')
        add(dates, right, y + 1.4, 'medium', dateSize, muted, 'right');
      y += r.step + 1.2;
    }
    if (!inline) {
      const f = classic ? 'serif' : 'medium',
        s = r.body - 0.1;
      const orgWidth = available - (placement === 'byline' ? dateW : 0);
      const lines = wrap(org, orgWidth, f, s);
      for (const [n, line] of lines.entries()) {
        add(line, x, y, f, s, muted);
        if (n === lines.length - 1 && dates && placement === 'byline')
          add(dates, right, y + 0.5, 'medium', dateSize, muted, 'right');
        y += r.step - 0.3;
      }
    }
    if (dates && placement === 'below') paragraph(dates, 'medium', dateSize, r.step, muted, x - left);
    for (const [n, f] of e.facts.entries()) {
      const mark = c.style.list === 'bullet' ? '•' : c.style.list === 'dash' ? '–' : n + 1 + '.';
      y += r.after;
      add(mark, x + 1, y, 'medium', r.body, themed ? muted : accent);
      paragraph(f.text, body, r.body, r.step, ink, x - left + (c.style.list === 'numbered' ? 18 : 13.5));
    }
    y = Math.max(y, minY);
    if (placement === 'left') {
      band(x - 13.32, top + titleSize * 0.6 + 5, 0.64, y - top - titleSize * 0.6 - 6, hair);
    }
    rows.push({
      id: e.id,
      kind: e.kind,
      top,
      bottom: y,
      indent: x - left,
      dates: dates ? placement : 'none',
      affiliation: inline ? 'inline' : 'stacked',
      position,
    });
  }

  for (const group of sectionsFor(c)) {
    const { x, minY } = label(group.name);
    const top = y;
    if (group.kind === 'skills' || group.kind === 'languages') {
      paragraph(
        c[group.kind].join(group.kind === 'skills' ? ', ' : '  ·  '),
        body,
        r.body,
        r.step,
        ink,
        x - left
      );
    } else {
      for (const [i, e] of group.entries.entries()) {
        if (i) y += r.gap;
        entry(e, group, x, i);
      }
    }
    y = Math.max(y, minY);
    if (sectionStyle === 'index') band(x - 8, top, 0.6, y - top, hair);
    if (sectionStyle === 'chapter') band(left + 2, top + 1, 1.1, y - top - 2, hair);
    blocks.push({ kind: group.kind, top, bottom: y });
  }
  const end = Math.max(y, ...items.map((i) => i.y + i.size * 1.28));
  return {
    items,
    rules,
    bands,
    blocks,
    headings,
    rows,
    texts,
    links,
    width,
    height,
    end,
    left,
    density: r.label,
    body: r.body,
    remaining: height - left - end,
    fill: Math.round((100 * (end - left)) / (height - 2 * left)),
  };
}

// Detect an overlap between text runs, or between a section and its
// successor. The readback and rendered-ink tests check the resulting PDF.
export function auditGeometry(page) {
  const ordered = page.items.filter((i) => i.width > 0).sort((a, b) => a.y - b.y);
  for (const [n, a] of ordered.entries()) {
    for (let i = n + 1; i < ordered.length; i++) {
      const b = ordered[i];
      if (b.y - a.y >= a.size * 0.94) break;
      const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      assert(overlap <= 0.22, 'Two runs of resume text would overlap.');
    }
  }
  for (const [i, block] of page.blocks.entries()) {
    const next = page.headings[i + 1];
    assert(
      block.bottom > block.top && (!next || block.bottom <= next.top),
      'Resume sections must remain separate.'
    );
  }
  for (const b of page.bands)
    assert(
      b.x >= page.left - 0.1 &&
        b.x + b.width <= page.width - page.left + 0.1 &&
        b.y > 23 &&
        b.y + b.height < page.height - 23,
      'A layout element exceeds the printable area.'
    );
  return { checkedRuns: ordered.length, nonOverlapping: true, separateSections: true };
}

export function planPage(content, doc) {
  configureFonts(doc);
  const measure = measurer(doc);
  const choices = layoutOrder(content);
  const first = content.style.layout;
  for (let n = 0; n < 180; n++) {
    let measured = false,
      failure;
    for (const layout of choices) {
      const style = { ...content.style, layout };
      const options = style.art
        ? [
            ...recipes,
            { label: 'balanced', body: 10.1, step: 13.45, section: 11, gap: 6.8, after: 2.6, margin: 37 },
            { label: 'tight', body: 10, step: 12.8, section: 8, gap: 4.2, after: 2, margin: 33 },
          ]
        : recipes;
      for (const r of options) {
        let page;
        try {
          page = compose({ ...content, style }, rhythm(r, style), measure);
        } catch (e) {
          if (!(e instanceof RangeError)) throw e;
          failure = e;
          continue;
        }
        measured = true;
        if (page.remaining >= 0 && content.groups.length) {
          if (layout !== first)
            style.layoutReason =
              'This arrangement retains more content on a readable page than ' +
              compositions[first].title +
              '.';
          content.style = style;
          page.geometry = auditGeometry(page);
          return page;
        }
      }
    }
    if (!measured && failure) throw failure;
    // A requested design is never a reason to silently discard a fact.
    if (content.style.art || !shorten(content)) break;
  }
  throw new Error('Cannot fit essential material on one readable page. Shorten or hide some entries.');
}
export function paint(page, doc) {
  doc.addPage({ size: [page.width, page.height], margin: 0 });
  for (const rect of page.bands)
    doc.save().rect(rect.x, rect.y, rect.width, rect.height).fill(rect.color).restore();
  for (const rule of page.rules)
    doc
      .save()
      .lineWidth(rule.thickness)
      .strokeColor(rule.color)
      .moveTo(rule.x, rule.y)
      .lineTo(rule.x2, rule.y)
      .stroke()
      .restore();
  for (const { x, y, width, height, href } of page.links) doc.link(x, y, width, height, href);
  for (const line of page.items) {
    doc.font(line.font).fontSize(line.size).fillColor(line.color);
    doc.text(line.text, line.x, line.y, { lineBreak: false, features: { liga: false, clig: false } });
  }
}
