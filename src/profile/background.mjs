import { key, now } from '../common/safety.mjs';
import { currentSource, visibleRecognition, eligibleFacts } from './schema.mjs';

const modes = ['speaking', 'writing', 'reading', 'listening'];
export function languageLabel(l) {
  if (typeof l === 'string') return l;
  const detail = [l.level, ...modes.filter((m) => l[m]).map((m) => m + ': ' + l[m]), l.cefr].filter(
    Boolean
  );
  return l.name + (detail.length ? ' (' + detail.join('; ') + ')' : '');
}
export function languageRecords(profile, snapshots = {}, today = now().slice(0, 10)) {
  const { hide, avoid } = profile.preferences;
  return profile.languages.flatMap((l, i) => {
    const label = languageLabel(l);
    if (avoid.some((x) => key(label).includes(key(x)))) return [];
    // Older display strings are not machine-readable proficiency decisions.
    if (typeof l === 'string') return [{ id: 'legacy:' + i, label, legacy: true }];
    if (
      l.allowed !== 'resume' ||
      hide.includes(l.id) ||
      hide.includes(l.document) ||
      !currentSource(l, snapshots) ||
      (l.expires && l.expires < today)
    )
      return [];
    return [{ ...l, label }];
  });
}
export function receivedAwards(profile, snapshots = {}) {
  const valid = new Set(eligibleFacts(profile, snapshots).map((f) => f.entryId));
  return profile.entries.filter(
    (e) => visibleRecognition(e, profile, snapshots, true) && (!e.facts.length || valid.has(e.id))
  );
}
export function backgroundCounts(profile, snapshots = {}, today) {
  const languages = languageRecords(profile, snapshots, today);
  return {
    languages: languages.length,
    structured: languages.filter((l) => !l.legacy).length,
    received: receivedAwards(profile, snapshots).length,
    separateStages: profile.entries.filter(
      (e) => visibleRecognition(e, profile, snapshots) && e.recognition.status !== 'received'
    ).length,
  };
}
export function recognitionTitle(entry) {
  const stage = entry.recognition.status;
  return stage === 'received'
    ? entry.title
    : (stage === 'finalist' ? 'Finalist: ' : 'Nominee: ') + entry.title;
}
