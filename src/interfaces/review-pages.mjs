const label = (word) =>
  String(word)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (s) => s.toUpperCase())
    .replace(/^Github$/, 'GitHub')
    .replace(/^Linkedin$/, 'LinkedIn');
// Keep draft text inert even in clients rendering Markdown. Preserve the
// full value, including all links, without making links actionable.
export function plain(value) {
  return String(value)
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replaceAll('://', ':\u200b//')
    .replaceAll('@', '@\u200b')
    .replace(/([\\`*_<>[\]~|])/g, '\\$1');
}
const levelName = ['Research only', 'Prepare documents', 'Assist', 'Supervised', 'Delegated'];
const describe = (value) => (typeof value === 'boolean' ? (value ? 'yes' : 'no') : plain(value));

// A human review, not a JSON dump. Group defaults, keep sources next to their
// claims, and include less common fields rather than silently truncating them.
export function pagesFor({ profile, policy }) {
  const { entries, preferences, byRole, themes, ...contact } = profile;
  const pages = [];
  let page = { lines: [], fields: [], size: 0 };
  function line(text, fields = []) {
    if (page.size && (page.size + text.length > 3400 || page.fields.length + fields.length > 36)) {
      pages.push(page);
      page = { lines: [], fields: [], size: 0 };
    }
    page.lines.push(text);
    page.fields.push(...fields);
    page.size += text.length + 2;
  }
  function field(title, path, value) {
    return { title, path, text: title + ': ' + plain(value) };
  }
  function visit(obj, path, title = '') {
    for (const [key, val] of Object.entries(obj)) {
      const name = Array.isArray(obj)
        ? title + ' ' + (Number(key) + 1)
        : [title, label(key)].filter(Boolean).join(' · ');
      const keyPath = [...path, key];
      if (Array.isArray(val) && val.every((v) => typeof v === 'string')) {
        // Keep very long lists reviewable without cutting individual values.
        for (let i = 0; i < val.length; i += 8) {
          const items = val.slice(i, i + 8);
          const edits = [
            'titles',
            'locations',
            'countries',
            'avoidCompanies',
            'avoidLocations',
            'excludeTitles',
          ].includes(key)
            ? items.map((v, j) => field(name + ' ' + (i + j + 1), [...keyPath, String(i + j)], v))
            : [];
          line(name + ': ' + items.map(plain).join(' · '), edits);
        }
      } else if (typeof val === 'object') visit(val, keyPath, name);
      else {
        const editable =
          typeof val === 'string' &&
          !['id', 'source', 'reviewedOn', 'confirmed', 'allowed', 'noCurrentConnections'].some((k) =>
            keyPath.includes(k)
          );
        line(name + ': ' + describe(val), editable ? [field(name, keyPath, val)] : []);
      }
    }
  }

  line('Contact and background');
  visit(contact, ['profile']);
  for (const [i, entry] of entries.entries()) {
    const { id, kind, title, organization, facts, ...details } = entry;
    const path = ['profile', 'entries', String(i)];
    const name = label(kind) + ' ' + (i + 1);
    line('\n' + name + '   ·   ' + plain(title) + ' — ' + plain(organization) + '  (' + plain(id) + ')', [
      field(name + ' · Title', [...path, 'title'], title),
      field(name + ' · Organization', [...path, 'organization'], organization),
    ]);
    visit(details, path, name);
    for (const [j, fact] of facts.entries()) {
      const { id: ref, text, source, allowed, ...proof } = fact;
      const claim = name + ' · Claim ' + (j + 1);
      const loc = [...path, 'facts', String(j)];
      line(
        '• ' +
          plain(text) +
          '\n    Source: ' +
          plain(source) +
          ' · ' +
          (allowed === 'resume' ? 'Resume' : 'Internal only') +
          ' (' +
          plain(ref) +
          ')',
        [field(claim, [...loc, 'text'], text)]
      );
      visit(proof, loc, claim);
    }
  }
  const {
    label: search,
    level,
    maxDrafts,
    humanMinutes,
    maxSnapshotDays,
    executionOrder,
    references,
    restrictedForms,
    allowSyntheticAccounts,
    ...terms
  } = policy;
  line('\nSearch   ·   ' + plain(search));
  visit(terms, ['policy']);
  line(
    'Level ' +
      level +
      ' · ' +
      levelName[level] +
      ' · ' +
      maxDrafts +
      ' drafts · ' +
      humanMinutes +
      ' review minutes · recheck after ' +
      maxSnapshotDays +
      ' days.'
  );
  const rule = (v) => (v === 'exclude-required' ? 'exclude' : 'review');
  line(
    (executionOrder === 'direct-first' ? 'No-account forms first' : 'Ranked order') +
      ' · required references: ' +
      rule(references) +
      ' · restricted forms: ' +
      rule(restrictedForms) +
      ' · simulated accounts: ' +
      describe(allowSyntheticAccounts) +
      '.'
  );
  const { list, voice, maxBullets, includeOptionalLinks, optionalFields, ...style } = preferences;
  line(
    '\nResume   ·   ' +
      plain(voice) +
      ' wording · ' +
      plain(list) +
      ' list · up to ' +
      maxBullets +
      ' points per entry.'
  );
  line(
    'Form fields: ' + plain(optionalFields) + ' · optional links: ' + describe(includeOptionalLinks) + '.'
  );
  const automatic = Object.entries(style)
    .filter(([, v]) => v === 'auto')
    .map(([k]) => label(k).toLowerCase());
  if (automatic.length) line('Automatic: ' + automatic.join(', ') + '.');
  visit(Object.fromEntries(Object.entries(style).filter(([, v]) => v !== 'auto')), [
    'profile',
    'preferences',
  ]);
  visit({ byRole, themes }, ['profile']);
  pages.push(page);
  return pages;
}
