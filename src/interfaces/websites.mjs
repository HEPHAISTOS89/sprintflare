import { z } from 'zod';
import { assert, parse } from '../common/safety.mjs';
import { candidate, preferencesSchema } from '../profile/schema.mjs';
import { destination, orderedLinks } from '../resume/links.mjs';

// Local, personal Studio only. A model can suggest preferences through the
// usual review flow, but cannot use it to redirect a candidate's websites.
const address = z.string().trim().max(1024);
const change = z.strictObject({
  revision: z.number().int().nonnegative(),
  approved: z.literal(true),
  links: z.strictObject({ portfolio: address, github: address, linkedin: address }),
  linkOrder: preferencesSchema.shape.linkOrder.unwrap().refine((order) => order.length === 3),
  optionalFields: z.enum(['required-only', 'useful-links', 'useful-evidence']),
});
function personal(db) {
  const profile = db.get('profile');
  assert(profile && !db.get('demo') && !db.get('onboarding'), 'Use a reviewed personal profile.');
  return profile;
}
export function readWebsites(db) {
  return db.read(() => {
    const { links, preferences } = personal(db);
    return { revision: db.revision(), links, linkOrder: orderedLinks(preferences.linkOrder),
      optionalFields: preferences.optionalFields };
  });
}
export function saveWebsites(db, request) {
  const { revision, links, linkOrder, optionalFields } = parse(change, request, 'website review');
  return db.write('profile.websites', () => {
    const profile = personal(db);
    const unique = new Set();
    const next = {};
    for (const [name, value] of Object.entries(links)) {
      if (!value) continue;
      const href = destination(value);
      assert(!unique.has(href), 'Use a different public address for each website.');
      unique.add(href);
      const { hostname, pathname } = new URL(href);
      if (name === 'github' && profile.links.github !== value)
        assert(/^(www\.)?github\.com$/.test(hostname) && /^\/[a-z0-9-]+\/?$/i.test(pathname) &&
          !/^\/(?:login|signup|settings|account|sessions?|organizations|features|explore|search|pricing)\/?$/i.test(pathname),
          'Use a direct GitHub profile, not a repository or a login page.');
      if (name === 'linkedin' && profile.links.linkedin !== value)
        assert(/^([a-z]{2,3}\.)?linkedin\.com$/.test(hostname) && /^\/in\/[^/]+\/?$/.test(pathname),
          'Use a direct LinkedIn profile under /in/.');
      next[name] = value;
    }
    db.set('profile', 'main', candidate({
      ...profile, links: next, preferences: { ...profile.preferences, linkOrder, optionalFields },
    }));
    return { updated: true, submitted: false };
  }, revision);
}
