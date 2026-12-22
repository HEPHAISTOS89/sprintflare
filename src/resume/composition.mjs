import { distinct } from '../common/safety.mjs';

// Layout changes the document body, not the facts or the reading order.
// Every grammar keeps one stream of evidence. The margin may carry one
// heading OR the associated date, never an unrelated second text column.
export const compositions = {
  axis: {
    title: 'Axis',
    description: 'Full-width entries with rules running out from each heading.',
    sections: 'rule',
    dates: 'right',
    inset: 0,
  },
  margin: {
    title: 'Margin',
    description: 'Section names sit beside their evidence in a narrow margin.',
    sections: 'margin',
    dates: 'right',
    inset: 0,
  },
  timeline: {
    title: 'Timeline',
    description: 'Dates anchor the left edge of each role along a quiet time line.',
    sections: 'open',
    dates: 'left',
    inset: 0,
  },
  folio: {
    title: 'Folio',
    description: 'Centered section headings with a short rule on either side.',
    sections: 'center',
    dates: 'byline',
    inset: 0,
  },
  ledger: {
    title: 'Ledger',
    description: 'Light section bands and compact rows separate dense records.',
    sections: 'band',
    dates: 'right',
    inset: 5,
  },
  chapter: {
    title: 'Chapter',
    description: 'Large section titles introduce indented blocks of work and study.',
    sections: 'chapter',
    dates: 'byline',
    inset: 17,
  },
};
export const layouts = Object.keys(compositions);

// Deliberately avoid identity hashes, random seeds and demographic proxies.
// Repeated preparation must produce the same plan from the same evidence.
export function composeIntent(p, domain, entries, plan) {
  const requested = p.layout || 'auto';
  const work = entries.filter((e) => e.kind === 'employment');
  const dated = entries.filter((e) => e.dates);
  const facts = entries.flatMap((e) => e.facts);
  const short = entries.filter((e) => !e.facts.length || e.kind === 'award');
  const volume = facts.reduce((v, f) => v + f.text.length, 0);
  const choose = (layout, reason) => ({ layout, reason });
  const primary =
    requested !== 'auto'
      ? choose(requested, 'Your saved page layout takes precedence.')
      : work.length >= 3 && work.every((e) => e.dates) && plan.order[0] === 'employment'
        ? choose('timeline', 'Several dated positions make a chronological margin useful.')
        : short.length >= 3 ||
            volume >= 2250 ||
            (['finance', 'civil'].includes(domain.code) && entries.length >= 4)
          ? choose('ledger', 'Several compact records benefit from distinct, easy-to-scan rows.')
          : plan.order.length >= 6 && volume <= 1650
            ? choose('margin', 'Many short sections fit together with the labels in the margin.')
            : ['publication', 'research', 'education'].includes(plan.order[0]) &&
                ['research', 'finance', 'civil'].includes(domain.code)
              ? choose('folio', 'Academic records and sources benefit from a clear byline.')
              : ['project', 'leadership', 'volunteering'].includes(plan.order[0]) ||
                  ['product', 'marketing'].includes(domain.code)
                ? choose('chapter', 'A project or narrative body benefits from prominent section breaks.')
                : dated.length >= 4 && work.length >= 2 && volume < 1700
                  ? choose('timeline', 'Dates link a sequence of roles and milestones.')
                  : choose('axis', 'Full lines leave room for detailed descriptions.');
  return {
    layout: primary.layout,
    layoutReason: primary.reason,
    requestedLayout: requested,
    entryStyle: p.entryStyle || 'auto',
    spacing: p.spacing || 'auto',
  };
}

export function layoutOrder(c) {
  const { layout, requestedLayout } = c.style;
  if (requestedLayout !== 'auto') return [layout];
  return distinct([layout, 'axis', 'ledger', 'margin', ...layouts]);
}

// Adjust line length and vertical rhythm to the content; never stretch
// glyphs, scale a page, abbreviate facts or request a font smaller than 10 pt.
export function rhythm(recipe, style) {
  const weight = { relaxed: 1.16, compact: 0.85 }[style.spacing] || 1;
  const section = style.layout === 'margin' ? 1.28 : style.layout === 'chapter' ? 1.06 : 1;
  return {
    ...recipe,
    section: recipe.section * weight * section,
    gap: recipe.gap * weight,
    after: Math.max(1.8, recipe.after * weight),
    step: recipe.step + (weight - 1) * 3,
  };
}

export function rowPlan(style, group, entry, density) {
  const kind = group.kind;
  const design = compositions[style.layout];
  const concise =
    ['award', 'leadership', 'certification', 'publication', 'presentation'].includes(kind) ||
    (kind === 'education' && !entry.facts.length && density === 'compact');
  const auto = style.entryStyle === 'auto';
  const byline = auto ? design.dates === 'byline' : style.entryStyle === 'byline';
  const inline = auto
    ? concise || kind === 'project' || style.layout === 'ledger'
    : style.entryStyle === 'inline';
  const dates = design.dates === 'left' ? 'left' : byline && !inline ? 'byline' : 'right';
  return { dates, inline, concise: concise || style.layout === 'ledger' || style.entryStyle === 'inline' };
}
