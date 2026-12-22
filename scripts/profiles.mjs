// Fictional, independently specified test dossiers. Never merge these with
// a candidate's records. Expected domains do not come from the ranker.
import { candidate } from '../src/profile/schema.mjs';
import { sample } from '../src/simulation/fixtures.mjs';

export const expectedRoles = [
  'backend',
  'software',
  'platform',
  'machine',
  'data',
  'research',
  'product',
  'finance',
  'marketing',
  'civil',
  'mobile',
];
const cases = {
  machine: {
    name: 'Elena Park',
    city: 'Paris, France',
    headline: 'Machine learning · Image retrieval and evaluation',
    degree: 'M.S. in Applied Mathematics',
    title: 'Machine Learning Intern',
    lab: 'Oakfield Photographic Archive',
    work: [
      [
        'Trained a PyTorch classifier to separate photographs from scans of handwritten notes so archivists could review the two collections independently.',
        'PyTorch',
        'Machine learning',
      ],
      [
        'Wrote a Python loader that kept scans from the same donor together when splitting the collection into training and validation sets.',
        'Python',
        'Testing',
      ],
      [
        'Reviewed 120 misclassified items with two archivists and added a separate category for photographs with handwritten captions.',
        'Evaluation',
      ],
    ],
    project: 'Collection quality review',
    detail: 'Reproducible evaluation of a cataloging model',
    research: [
      [
        'Used SQL to identify records with missing labels and flag duplicate scan identifiers before the next evaluation run.',
        'SQL',
        'Data quality',
      ],
      [
        'Compared precision and recall by collection rather than reporting one average that hid errors on older scans.',
        'Evaluation',
        'Statistics',
      ],
      [
        'Documented how handwritten labels and uneven lighting affected performance on the held-out collection.',
        'Technical writing',
      ],
    ],
  },
  research: {
    name: 'Marin Adeyemi',
    city: 'Vancouver, Canada',
    headline: 'Transport research · Travel diaries and survey methods',
    degree: 'M.Sc. in Urban Planning',
    title: 'Research Assistant',
    lab: 'Elm Street Mobility Lab',
    work: [
      [
        'Designed a research protocol to compare residents’ reported travel times with bus schedules on three routes.',
        'Research',
        'Experimental design',
      ],
      [
        'Checked survey responses for missed trips and flagged incomplete diaries rather than treating blank entries as zero travel.',
        'Data quality',
      ],
      [
        'Wrote a Python script to combine the travel diaries with service calendars while keeping participant identifiers out of the analysis file.',
        'Python',
      ],
    ],
    project: 'Transfer times',
    detail: 'Study of uncertainty in passenger arrival times',
    research: [
      [
        'Used descriptive statistics to compare weekday and weekend transfer times, reporting sample sizes alongside each estimate.',
        'Statistics',
      ],
      [
        'Ran a simulation to examine how missing observations affected median wait times under two assumptions about late arrivals.',
        'Simulation',
        'Python',
      ],
      [
        'Presented the limits of the sampling design and documented why a convenience sample could not represent all passengers.',
        'Technical writing',
        'Research',
      ],
    ],
  },
  marketing: {
    name: 'Emilie Laurent',
    city: 'Lyon, France',
    headline: 'Editorial marketing · Independent publishers and bookstores',
    degree: 'B.A. in Communication',
    title: 'Marketing Assistant',
    lab: 'Tamarind Editions',
    work: [
      [
        'Wrote launch emails and product pages for an independent publisher, adapting the copy for readers and bookstore buyers.',
        'Copywriting',
        'Email marketing',
      ],
      [
        'Reviewed search terms with the editorial team and rewrote page titles to distinguish study guides from reading lists.',
        'SEO',
      ],
      [
        'Prepared a shared calendar for author visits, newsletters and in-store displays so stores could coordinate two seasonal campaigns.',
        'Campaigns',
      ],
    ],
    project: 'Bookshop newsletter',
    detail: 'Community event coverage',
    research: [
      [
        'Interviewed booksellers about the details readers needed before attending an author event, then updated the event listing template.',
        'Market research',
        'Content strategy',
      ],
      [
        'Compared click rates for event reminders and catalog releases in the email analytics report, keeping the two audiences separate.',
        'Analytics',
      ],
      [
        'Created a short copywriting guide with examples of author introductions, accessibility information and booking instructions.',
        'Copywriting',
      ],
    ],
  },
  civil: {
    name: 'Imani Hughes',
    city: 'Seattle, WA',
    headline: 'Civil engineering · Street design and field surveys',
    degree: 'B.S. in Civil Engineering',
    title: 'Civil Design Intern',
    lab: 'Granite Crossing Design',
    work: [
      [
        'Prepared preliminary curb layouts in AutoCAD for review by a licensed engineer and marked conflicts with existing utility access points.',
        'AutoCAD',
      ],
      [
        'Compared Civil 3D profiles with survey elevations to identify drainage issues near two proposed crossings.',
        'Civil 3D',
        'Surveying',
      ],
      [
        'Recorded field measurements and photographed curb ramps so the project engineer could check the drawings against site conditions.',
        'Surveying',
      ],
    ],
    project: 'Access to transit',
    detail: 'Street network design studio',
    research: [
      [
        'Mapped gaps in walking routes to bus stops using GIS layers for sidewalks, crossings and transit stops.',
        'GIS',
        'Transportation',
      ],
      [
        'Compared two transportation layouts for a neighborhood street and summarized the tradeoff between crossing distance and bus turning space.',
        'Transportation',
      ],
      [
        'Presented preliminary drawings and a list of unresolved utility conflicts for review rather than treating the design as construction ready.',
        'Technical writing',
      ],
    ],
  },
  mobile: {
    name: 'Rene Patel',
    city: 'Denver, CO',
    headline: 'Mobile engineering · Offline access and accessibility',
    degree: 'B.S. in Computer Science',
    title: 'Mobile Developer Intern',
    lab: 'Juniper Reading Room',
    work: [
      [
        'Built a Flutter screen that allowed readers to save a book list before leaving the library and reopen it without a connection.',
        'Flutter',
      ],
      [
        'Implemented a Dart queue for changes made offline and added a retry state that kept unsynchronized edits visible.',
        'Dart',
      ],
      [
        'Tested the reading list with large text and a screen reader, then changed the order of the controls to match the reading flow.',
        'Accessibility',
        'Testing',
      ],
    ],
    project: 'Edition log',
    detail: 'Offline catalog for a volunteer library',
    research: [
      [
        'Designed a PostgreSQL schema that kept editions separate from titles so volunteers could track books with similar names.',
        'PostgreSQL',
      ],
      [
        'Wrote regression tests for a lost connection during a return and a second attempt to scan the same copy.',
        'Testing',
      ],
      [
        'Added a Flutter summary showing which records were still waiting for the server after a batch of returns.',
        'Flutter',
        'Dart',
      ],
    ],
  },
};
export function profileFor(index) {
  const code = expectedRoles[index],
    input = cases[code];
  if (!input) {
    const profile = sample(['finance', 'product'].includes(code) ? code : 'candidate');
    const alternate = {
      software: 'Software engineering · Developer tools',
      platform: 'Cloud infrastructure · Delivery and monitoring',
      data: 'Data analysis · Shipment and booking records',
    };
    if (alternate[code]) profile.byRole[code] = { headline: alternate[code] };
    return candidate(profile);
  }
  const facts = (rows, tag) =>
    rows.map(([text, ...skills], i) => ({
      id: tag + i,
      text,
      skills,
      source: 'Fictional exercise: ' + tag,
    }));
  const entries = [
    {
      id: 'work',
      kind: 'employment',
      title: input.title,
      organization: input.lab,
      dates: 'May 2025 – Aug 2025',
      facts: facts(input.work, 'role'),
    },
    {
      id: 'field',
      kind: 'project',
      title: input.project,
      organization: input.detail,
      facts: facts(input.research, 'case'),
    },
    {
      id: 'degree',
      kind: 'education',
      title: input.degree,
      organization: 'Hawthorn University',
      dates: '2026',
      facts: [],
    },
  ];
  return candidate({
    name: input.name,
    headline: input.headline,
    city: input.city,
    email: code + '@example.org',
    entries,
    skills: [...new Set(entries.flatMap((e) => e.facts.flatMap((f) => f.skills)))],
  });
}
