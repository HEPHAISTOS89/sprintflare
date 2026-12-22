import { key } from '../common/safety.mjs';
import { receivedAwards, languageRecords } from '../profile/background.mjs';
import { matchesLevel, spoken } from './languages.mjs';

const properties = {
  award: {
    title: ['name', 'title', 'award title', 'award name', 'honor name', 'name of award'],
    organization: ['issuer', 'awarding organization', 'organization', 'awarded by', 'issuing institution'],
    dates: ['date', 'year', 'date awarded', 'year awarded'],
  },
  language: {
    name: ['language', 'name', 'language name'],
    level: ['level', 'proficiency', 'proficiency level'],
    speaking: ['speaking', 'spoken', 'speaking proficiency', 'spoken proficiency'],
    writing: ['writing', 'written', 'writing proficiency', 'written proficiency'],
    reading: ['reading', 'reading proficiency'],
    listening: ['listening', 'listening proficiency'],
    cefr: ['cefr', 'cefr level'],
  },
};
export function backgroundField(field, s) {
  if (['file', 'checkbox'].includes(field.type)) return null;
  if (field.group) {
    const { kind, index } = field.group;
    if (!Object.hasOwn(properties, kind)) return null;
    const match = Object.entries(properties[kind]).find(([, names]) => names.includes(s));
    return match ? { kind, index, property: match[0] } : { kind: 'unmapped' };
  }
  if (
    /^(?:(?:please )?(?:list|provide) (?:your |any )?)?(?:honou?rs? (?:and|&) awards?|awards? (?:and|&) honou?rs?|awards|awards received|honou?rs)$/.test(
      s
    )
  )
    return { kind: 'recognitions', category: /^honou?rs$/.test(s) ? 'honor' : null };
  const honor = s.match(
    /^(?:(?:please )?list (?:your |any )?)?(scholarship|fellowship|prize|grant)s(?: received)?$/
  );
  if (honor) return { kind: 'recognitions', category: honor[1] };
  if (
    /^(?:which languages do you speak|what languages do you speak|languages spoken|spoken languages|list the languages you speak)$/.test(
      s
    )
  )
    return { kind: 'spoken' };
  if (
    /^(?:languages and proficiency|languages with proficiency levels|languages and proficiency levels)$/.test(
      s
    )
  )
    return { kind: 'levels' };
  const proficiency = s.match(
    /^(?:what is your |your )?(?:(spoken|written|reading|listening) )?(?:level of )?(?:proficiency|fluency)(?: level)? in ([\p{L} .'-]{2,45})$/u
  );
  if (proficiency)
    return {
      kind: 'proficiency',
      name: proficiency[2],
      property:
        { spoken: 'speaking', written: 'writing', reading: 'reading', listening: 'listening' }[
          proficiency[1]
        ] || 'level',
    };
  const cefr = s.match(/^(?:what is your )?cefr level (?:in|for) ([\p{L} .'-]{2,45})$/u);
  if (cefr) return { kind: 'proficiency', name: cefr[1], property: 'cefr' };
  const speak = s.match(/^do you speak ([\p{L} .'-]{2,45}?)( fluently)?$/u);
  if (speak)
    return { kind: 'ability', name: speak[1], property: 'speaking', need: speak[2] ? 'fluent' : 'spoken' };
  const fluent = s.match(/^are you fluent in (?:(spoken|written) )?([\p{L} .'-]{2,45})$/u);
  if (fluent)
    return {
      kind: 'ability',
      name: fluent[2],
      property: fluent[1] ? (fluent[1] === 'spoken' ? 'speaking' : 'writing') : 'level',
      need: 'fluent',
    };
  return null;
}
export function backgroundValue(concept, profile, snapshots, today) {
  const { kind, index, property, name, category, need } = concept;
  let source = 'profile.' + kind,
    value;
  if (kind === 'award' || kind === 'recognitions') {
    const list = receivedAwards(profile, snapshots).filter(
      (e) => !category || e.recognition.category === category
    );
    if (kind === 'award') {
      const a = list[index];
      if (!a) return null;
      source = 'entry.' + a.id + '.' + property;
      value = a[property];
    } else if (list.length) {
      value = list.map((a) => [a.title, a.organization, a.dates].filter(Boolean).join(' — ')).join('; ');
    }
  } else {
    const rows = languageRecords(profile, snapshots, today).filter((l) => !l.legacy);
    if (kind === 'spoken')
      value = rows
        .filter((l) => matchesLevel(spoken(l), 'spoken'))
        .map((l) => l.name)
        .join(', ');
    if (kind === 'levels') value = rows.map((l) => l.label).join(', ');
    if (['language', 'proficiency', 'ability'].includes(kind)) {
      const l = kind === 'language' ? rows[index] : rows.find((item) => key(item.name) === name);
      if (!l) return null;
      source = 'language.' + l.id + '.' + property;
      value = l[property];
      if (kind === 'ability') {
        const level = property === 'speaking' ? spoken(l) : value;
        if (!matchesLevel(level, need)) return null;
        value = true;
      } else if (value && !['name', 'cefr'].includes(property))
        value = value[0].toUpperCase() + value.slice(1);
    }
  }
  return value ? { source, value } : null;
}
