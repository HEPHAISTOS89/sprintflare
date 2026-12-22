import { fold, distinct } from '../common/safety.mjs';

// Headings partition material; they are not proof of professional status.
// Keep a mixed heading unresolved rather than forcing its contents into a
// single category. Dates, list symbols and geometry are only taste hints.
const headings = [
  [
    'employment',
    /^(?:(?:(?:work|professional|employment|industry|relevant|professional work|previous) )?(?:experience|employment|history)|expériences?(?: professionnelles?)?)$/i,
  ],
  ['education', /^(?:education|academic background|qualifications|formation|études)$/i],
  [
    'project',
    /^(?:(?:selected|technical|academic|personal|independent|notable|recent|open source|side) )?(?:projects?|portfolio|projets)$/i,
  ],
  ['research', /^(?:research(?: experience| interests?| projects)?|recherche)$/i],
  ['leadership', /^(?:leadership(?: experience| positions)?|campus involvement|service roles)$/i],
  [
    'volunteering',
    /^(?:community(?: service| involvement)?|volunteering|volunteer(?: experience)?|service)$/i,
  ],
  [
    'publication',
    /^(?:(?:selected|recent|peer.reviewed|research) )?(?:publications?|papers?|journal articles|papers & publications)$/i,
  ],
  [
    'presentation',
    /^(?:(?:selected|invited|conference) )?(?:talks?|presentations?|posters?|conferences?)$/i,
  ],
  [
    'certification',
    /^(?:certifications?|credentials|licenses?|licences?)(?: (?:&|and) (?:licenses?|licences?|certifications?))?$/i,
  ],
  [
    'skills',
    /^(?:(?:technical|core|relevant|professional|software|additional) )?(?:skills|competencies|technologies|programming languages|compétences)$/i,
  ],
  ['languages', /^(?:(?:spoken |foreign |world |human )?languages|langues|language proficiency)$/i],
  [
    'award',
    /^(?:awards?|honou?rs|distinctions|scholarships?|recognition|fellowships?|grants?|prizes?)(?: (?:&|and) (?:awards?|honou?rs|distinctions|scholarships?|recognition|fellowships?|grants?|prizes?))*$/i,
  ],
  [
    'mixed',
    /^(?:leadership (?:and|&) (?:awards|honou?rs)|(?:awards|honou?rs) (?:and|&) leadership|publications (?:and|&) presentations|projects (?:and|&) experience|experience (?:and|&) projects)$/i,
  ],
  [
    'other',
    /^(?:profile|profil|summary|professional summary|interests|objective|additional information|additional experience|activities|references|contact|coursework|training|affiliations)$/i,
  ],
];
export function sectionKind(raw) {
  const s = fold(raw)
    .replace(/^#+\s*/, '')
    .replace(/[:\s]*$/, '');
  if (!s || s.length > 64) return null;
  return headings.find(([, match]) => match.test(s))?.[0] || null;
}

export function pageLines(items) {
  const lines = [];
  let previous,
    line = '';
  function flush() {
    if (fold(line)) lines.push(fold(line));
    line = '';
    previous = null;
  }
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const text = fold(item.str);
    if (text) {
      const [x, y] = item.transform.slice(4);
      if (previous) {
        const threshold = Math.max(2, Math.min(item.height, previous.height) * 0.37);
        const dx = x - previous.end;
        if (
          Math.abs(y - previous.y) > threshold ||
          dx < -3 ||
          (dx > 9 && line.length < 66 && sectionKind(line))
        )
          flush();
        else if (dx > 1.8 && !line.endsWith(' ')) line += ' ';
      }
      line += item.str;
      previous = { end: x + item.width, y, height: item.height };
    } else if (item.str && line && !line.endsWith(' ')) line += ' ';
    if (item.hasEOL) flush();
  }
  flush();
  // Some margin headings wrap: do not count "Honors &" as a prize.
  const joined = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      line.length < 30 &&
      lines[i + 1]?.length < 24 &&
      /(?:&|and)$/i.test(line) &&
      sectionKind(line + ' ' + lines[i + 1])
    ) {
      joined.push(line + ' ' + lines[++i]);
    } else joined.push(line);
  }
  return joined;
}

// Use bounded first-page evidence only. A source PDF can be imperfect or
// in someone else's style. It can suggest preferences but never grant them.
export function studyShape(items, view, rotation) {
  const [left, bottom, right, top] = view,
    w = right - left,
    h = top - bottom;
  if (rotation || !Number.isFinite(w * h) || w <= 0 || h <= 0 || items.length > 12000) return null;
  const spans = items
    .filter((t) => t.str?.trim() && t.width > 0 && t.height > 0)
    .map((t) => ({
      x: (t.transform[4] - left) / w,
      center: (t.transform[4] + t.width / 2 - left) / w,
      y: t.transform[5],
      text: fold(t.str),
      size: t.height,
    }))
    .filter((t) => t.x >= 0 && t.x < 1 && t.y > bottom && t.y < top);
  const sections = spans.filter((s) => sectionKind(s.text));
  if (
    sections.length < 2 ||
    sections.length > 32 ||
    distinct(sections.map((s) => sectionKind(s.text))).length < 2
  )
    return null;
  const changes = {},
    signals = [];
  const middle = sections.filter((s) => Math.abs(s.center - 0.5) < 0.028).length;
  const side = sections.filter(
    (s) =>
      s.x < 0.22 &&
      spans.some((t) => Math.abs(t.y - s.y) < 4 && t.x > s.x + 0.11 && t.x < 0.5 && t.text.length > 3)
  ).length;
  const dates = spans.filter(
    (t) =>
      t.x < 0.18 &&
      /^(?:expected )?(?:[a-z]{3,9} )?(?:19|20)\d\d(?:$| *(?:-|–|—|to) *(?:[a-z]{3,9} )?(?:(?:19|20)\d\d|present|current))$/i.test(
        t.text
      )
  );
  const type = spans
    .filter((s) => s.text.length >= 24)
    .map((s) => s.size)
    .sort((a, b) => a - b);
  const body = type[Math.floor(type.length / 2)];
  const large = sections.filter((s) => body && s.size > body * 1.39).length;
  const add = (layout, reason) => {
    changes.layout = layout;
    signals.push(reason);
  };
  if (side >= 2 && side >= sections.length * 0.55)
    add('margin', 'Most section labels sit beside the text.');
  else if (middle >= 2 && middle >= sections.length * 0.66)
    add('folio', 'Most section headings are centered.');
  else if (dates.length >= 2) add('timeline', 'Multiple dates sit in the left margin.');
  else if (large >= 3 && large >= sections.length * 0.66)
    add('chapter', 'Large headings introduce most sections.');
  const styles = { bullet: /^[•●▪]$/, dash: /^[-–—]$/, numbered: /^\d{1,2}\.$/ };
  const hits = Object.keys(styles).filter(
    (k) => spans.filter((s) => s.x < 0.42 && styles[k].test(s.text)).length >= 3
  );
  if (hits.length === 1) {
    changes.list = hits[0];
    signals.push('Repeated list markers: ' + hits[0] + '.');
  }
  if (Math.abs(w - 612) < 3 && Math.abs(h - 792) < 3) changes.paper = 'letter';
  if (Math.abs(w - 595.28) < 3 && Math.abs(h - 841.89) < 3) changes.paper = 'a4';
  if (changes.paper) signals.push('Measured paper: ' + changes.paper + '.');
  if (!signals.length) return null;
  return {
    changes,
    signals,
    status: 'unreviewed',
    note: 'A visual reference only. No text, color, affiliation or claim has been copied into the profile.',
  };
}
