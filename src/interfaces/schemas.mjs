import { observationsSchema } from '../campaign/observations.mjs';
import { z } from 'zod';
import { assert } from '../common/safety.mjs';
import { profileSchema } from '../profile/schema.mjs';
import { proposalInput } from '../profile/memory.mjs';
import { phraseInput } from '../profile/phrases.mjs';
import { githubSchema } from '../profile/github.mjs';
import { hostMemorySchema } from '../profile/host-memory.mjs';
import { practiceMandate, practiceReceipt } from '../simulation/delivery.mjs';
import { historySchema } from '../discovery/history.mjs';
import { metricSchema } from '../profile/card.mjs';
import { votes, comparison } from '../campaign/pilot.mjs';
import { eventsSchema } from '../campaign/outcomes.mjs';
import { criteriaSchema } from '../campaign/evaluate.mjs';
import { jobInput } from '../discovery/jobs.mjs';
import { boardSchema } from '../discovery/boards.mjs';
import { surfacesSchema } from '../simulation/environment.mjs';

const formats = {
  votes,
  comparison,
  mandate: practiceMandate,
  receipt: practiceReceipt,
  history: historySchema,
  measurement: metricSchema,
  events: eventsSchema,
  observations: observationsSchema,
  profile: profileSchema,
  policy: criteriaSchema,
  jobs: z.array(jobInput).min(1).max(10000),
  boards: z.array(boardSchema).min(1).max(500),
  github: githubSchema,
  'host-memory': hostMemorySchema,
  capabilities: surfacesSchema,
  proposal: z.union([proposalInput, phraseInput]),
};
export const schemaNames = Object.freeze(Object.keys(formats));
export function inputSchema(name) {
  assert(Object.hasOwn(formats, name), 'Choose an input type: ' + Object.keys(formats).join(', ') + '.');
  // Cross-field validation, privacy checks, dates and overlap tests also run
  // on ingestion. A structural schema cannot validate those business rules.
  const schema = z.toJSONSchema(formats[name], { io: 'input', target: 'draft-2020-12' });
  if (name === 'policy') delete schema.properties.level;
  return schema;
}
