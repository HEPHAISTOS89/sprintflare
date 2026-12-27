import { key } from '../common/safety.mjs';
import { paperForCountry } from '../common/markets.mjs';

const palette = { forest: '#115847', plum: '#6B355D', ink: '#222E3D', cobalt: '#194E9E' };
const rgb = (color) =>
  color
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
function ratio(values) {
  const [r, g, b] = values
    .map((n) => n / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.05 + 0.2126 * r + 0.7152 * g + 0.0722 * b);
}
// At least 6:1 against this renderer's white paper. Only darken the hue;
// never use separate foreground colors from two organizations.
export function printableColor(color) {
  const channels = rgb(color);
  let result = channels;
  for (let i = 99; i >= 0 && ratio(result) < 6; i--)
    result = channels.map((c) => Math.floor((c * i) / 100));
  const accent =
    '#' +
    result
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  return {
    accent,
    contrast: Math.floor(ratio(result) * 100) / 100,
    darkened: accent !== color.toUpperCase(),
  };
}

export function presentation(profile, evaluation, visibleEntries) {
  const p = profile.preferences,
    d = evaluation.domain,
    choices = profile.themes || [];
  const schools = visibleEntries.filter((e) => e.kind === 'education');
  const school =
    schools.find((e) => e.primary) ||
    (!profile.primaryEducation && schools.length === 1 ? schools[0] : null);
  const employerRule = choices.find((t) => t.scope === 'employer' && key(t.company) === evaluation.target);
  const schoolRule = choices.find((t) => t.scope === 'school' && t.entry === school?.id);
  const intent = p.inspiration || 'auto';
  const rule =
    intent === 'auto'
      ? employerRule || schoolRule
      : intent === 'employer'
        ? employerRule
        : intent === 'school'
          ? schoolRule
          : null;
  const style = p.style === 'auto' ? rule?.style || d.style : p.style;
  const defaultColor = { technical: 'cobalt', classic: 'ink', editorial: 'forest' }[style];
  const customColor = p.color === 'auto' && rule;
  const color =
    intent === 'monochrome' ? 'ink' : customColor ? 'custom' : p.color === 'auto' ? defaultColor : p.color;
  const inspiration =
    intent === 'monochrome' ? 'monochrome' : p.color !== 'auto' ? 'personal' : rule?.scope || 'profession';
  const sourceColor = intent === 'monochrome' ? '#222222' : customColor ? rule.accent : palette[color];
  return {
    style,
    color,
    inspiration,
    sourceColor: sourceColor.toUpperCase(),
    ...printableColor(sourceColor),
    typography: p.style !== 'auto' ? 'personal' : rule?.style ? rule.scope : 'profession',
    paper: p.paper === 'auto' ? paperForCountry(evaluation.country) : p.paper,
    language: p.language || 'en',
    monochrome: intent === 'monochrome',
    list: p.list,
    voice: p.voice,
  };
}
