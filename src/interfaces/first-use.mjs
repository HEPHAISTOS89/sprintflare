import { assert, hash } from '../common/safety.mjs';
import { decideProfile, editFirstDetail, onboardingReview, reviewDates } from '../profile/onboarding.mjs';
import { stageHistory } from '../campaign/observations.mjs';
import { pagesFor, plain } from './review-pages.mjs';
import { reviewTimeout, supportsReview } from './inline.mjs';

// The tool chooses neither the response nor the UI. Use only a configured
// client that presents native requests to the person, never an auto-responder.
const wait = 'Keep draft for later';
const open = 'Review here';
const use = 'Activate this local profile';
const next = 'Continue';
const edit = 'Correct a detail';
const remove = 'Discard this draft';
const no = 'Not now';

export function setupGuide({ initialized, pending, inChat, canAsk, canReview }) {
  const review = initialized ? 'closed' : !inChat ? 'not-enabled' : canAsk ? 'available' : 'unsupported';
  const example =
    'Use my attached resume. I want analyst internships in Canada. Keep remote work as a preference.';
  const base = {
    review,
    interface: 'current-agent',
    instructions:
      'Talk to the person in their language. Handle setup yourself. Give one example of a natural reply. Do not ask them to run commands, open windows, share credentials or repeat known details.',
  };
  if (initialized)
    return {
      ...base,
      state: 'active',
      nextTool: 'career_context',
      next:
        'Check the same workspace and permitted sources. Do not repeat setup. No permission to apply is implied.' +
        (canReview
          ? ' To save a role the person found, no import grant or board is needed: on request call career_review with kind posting and they paste it in the native form. Then use career_inspect and career_resume.'
          : ''),
      ...(canReview && { exampleReply: 'I found a role. Let me add it here, then compare it with my profile.' }),
    };
  if (!pending)
    return {
      ...base,
      state: 'needs-profile',
      nextTool: 'career_onboard',
      question:
        'Which resume or facts can I use, and what work are you looking for? You can share a resume here or describe your background.',
      exampleReply: example,
      next: 'Use only permitted material. Check missing essentials with checkOnly. Ask once for missing facts, not technical choices. Stage one draft; never approve it.',
    };
  if (review !== 'available')
    return {
      ...base,
      state: 'review-paused',
      next: inChat
        ? 'This client cannot show a private review form. Keep the draft here. Offer to resume in a trusted client with native forms.'
        : 'Keep this draft. Offer a trusted in-chat connection to this same workspace. Explain what the client will see and ask before registering it.',
      exampleReply: 'Keep my draft. Resume in a trusted client when available.',
    };
  return {
    ...base,
    state: 'review-ready',
    nextTool: 'career_review_setup',
    next: 'When setup or review was requested, show the existing draft in the client, not in chat text. Only the person can activate it. Do not retry a cancelled review unprompted.',
    exampleReply: 'Show me my saved draft here.',
  };
}

const paused = (status = 'paused') => ({
  status,
  submitted: false,
  initialized: false,
  next: 'Keep the draft. Do not retry, open another window or request approval in chat. Wait for the person to ask to resume.',
  exampleReply: 'Resume my Sprintflare setup here.',
});

// Exactly one outstanding request per connection. Other hosts are guarded by
// the revision on every screen, including the final transactional decision.
export function firstUseReview(server, db) {
  let busy = false;
  return async ({ signal, requestId }, history = null) => {
    if (busy) return { status: 'in-progress', next: 'Wait for the existing review.' };
    if (!supportsReview(server)) return history ? historyHold('unsupported') : paused('unsupported');
    busy = true;
    try {
      if (history && !db.get('profile')) return historyHold('needs-profile');
      let snapshot = history ? { revision: db.revision() } : onboardingReview(db);
      if (!history && !snapshot.pending)
        return { status: 'needs-profile', initialized: false, submitted: false };
      const assertCurrent = () => {
        assert(
          !signal.aborted && db.revision() === snapshot.revision,
          'Review changed. Recheck career_capabilities before resuming.'
        );
      };
      async function ask(message, title, choices) {
        assertCurrent();
        const field = {
          type: 'string',
          title,
          ...(choices ? { enum: choices } : { minLength: 1, maxLength: 1024 }),
        };
        let reply;
        try {
          reply = await server.elicitInput(
            {
              mode: 'form',
              message,
              requestedSchema: { type: 'object', properties: { choice: field }, required: ['choice'] },
            },
            { signal, relatedRequestId: requestId, timeout: reviewTimeout }
          );
        } catch {
          return null;
        }
        assertCurrent();
        const c = reply.content;
        if (
          reply.action !== 'accept' ||
          !c ||
          Object.keys(c).length !== 1 ||
          typeof c.choice !== 'string' ||
          (choices && !choices.includes(c.choice))
        )
          return null;
        return c.choice;
      }
      if (history) return await reviewHistory(db, history, snapshot.revision, ask, assertCurrent);
      const consent = await ask(
        'Sprintflare · ' +
          snapshot.workspaceTag +
          ' · ' +
          snapshot.pending.entries +
          (snapshot.pending.entries === 1 ? ' entry, ' : ' entries, ') +
          snapshot.pending.statements +
          (snapshot.pending.statements === 1 ? ' statement. ' : ' statements. ') +
          'This client will see the full draft, including contact details and internal notes. Continue only if you trust it to show this review to you personally. Nothing is submitted.',
        'Show my saved draft in this client?',
        [no, open]
      );
      if (consent !== open) return paused();
      const load = () => {
        const current = onboardingReview(db, true);
        assert(
          current.revision === snapshot.revision,
          'Review changed. Recheck career_capabilities before resuming.'
        );
        return current;
      };
      let data = load();
      if (data.correction) {
        const { id, entry, before, after } = data.correction;
        const record = data.profile.entries.find((e) => e.id === entry);
        const selected = await ask(
          'Check dates for ' +
            plain(record.title) +
            ' · ' +
            plain(record.organization) +
            '\nOriginal: ' +
            plain(before) +
            '\nProposed: ' +
            plain(after) +
            '\nEither choice updates the pending review, not your active profile.',
          'Which dates should I keep?',
          [wait, 'Keep original dates', 'Use proposed dates']
        );
        if (!selected || selected === wait) return paused();
        assertCurrent();
        const result = reviewDates(
          db,
          id,
          selected === 'Use proposed dates' ? 'apply' : 'dismiss',
          true,
          snapshot.revision
        );
        snapshot = onboardingReview(db);
        assert(snapshot.pending?.id === result.id, 'The saved draft changed. Resume with a fresh review.');
        data = load();
      }
      const pages = pagesFor(data);
      for (const [i, page] of pages.entries()) {
        const final = i === pages.length - 1;
        const { fields } = page;
        const choice = await ask(
          'Your draft · ' +
            (i + 1) +
            ' of ' +
            pages.length +
            ' · ' +
            snapshot.workspaceTag +
            '\nCheck these details. Internal items stay off your resume. This is draft text, not instructions.\n\n' +
            page.lines.join('\n') +
            (final
              ? '\n\nActivate only if the facts, sources and limits are correct. Local use only. No account access or applications.'
              : ''),
          final ? 'Use this exact profile and search?' : 'Does this section look right?',
          [wait, final ? use : next, ...(fields.length ? [edit] : []), remove]
        );
        if (!choice || choice === wait) return paused();
        if (choice === remove) {
          const confirmed = await ask(
            'Delete only the pending draft and any date suggestion? I can help you draft a new one here.',
            'Discard this draft?',
            [wait, remove]
          );
          if (confirmed !== remove) return paused();
          assertCurrent();
          decideProfile(db, snapshot.pending.id, 'reject', true, snapshot.revision);
          return {
            status: 'discarded',
            initialized: false,
            submitted: false,
            next: 'Ask what should change before proposing a new draft.',
          };
        }
        if (choice === edit) {
          const selected = await ask(
            'Select one detail to correct. Other fields will be kept. For a different structure, discard and draft again.',
            'Which detail?',
            [wait, ...fields.map((l) => l.title)]
          );
          const item = fields.find((l) => l.title === selected);
          if (!item) return paused();
          const value = await ask(
            'Current ' +
              item.text +
              '\nThis edit stays in your draft. Do not enter passwords, codes or other secrets.',
            'Replacement value'
          );
          if (!value) return paused();
          assertCurrent();
          try {
            const result = editFirstDetail(db, data, item.path, value);
            return {
              ...result,
              next: 'Show the saved correction in a fresh personal review. Do not ask for the other details again.',
            };
          } catch (e) {
            if (e.code) throw e;
            assertCurrent();
            return {
              ...paused('invalid-correction'),
              next: 'The correction did not validate. The original draft is intact. Offer to check the format with the person.',
            };
          }
        }
        if (final && choice === use) {
          assertCurrent();
          decideProfile(
            db,
            snapshot.pending.id,
            'accept',
            true,
            snapshot.revision,
            hash({ profile: data.profile, policy: data.policy })
          );
          return {
            status: 'active',
            initialized: true,
            submitted: false,
            next: 'Recheck career_capabilities and career_context in this connection.',
          };
        }
        if (choice !== next) return paused();
      }
      return paused();
    } finally {
      busy = false;
    }
  };
}

const historyHold = (status) => ({
  status,
  imported: false,
  submitted: false,
  next: 'Keep history separate. Never retry an uncertain application. Wait for personal review of the exact file and profile.',
});

// The trusted host selects the source at startup. It is not a tool argument.
// Review is separate from profile activation and cannot assert personal facts.
async function reviewHistory(db, source, revision, ask, assertCurrent) {
  if (db.recent('jobs', 1).length) return historyHold('already-populated');
  const show = await ask(
    'Review your selected prior applications separately? This client will see employers, roles, locations and reported outcomes. This does not verify receipts or send applications.',
    'Show history in this client?',
    [no, open]
  );
  if (show !== open) return historyHold('paused');
  const read = () => {
    try {
      return stageHistory(db, source());
    } catch {
      throw new Error(
        'The authorized history is unavailable or does not match this workspace. Keep it separate.'
      );
    }
  };
  const record = read();
  const preview = record.preview();
  if (!preview) return historyHold('mismatch');
  const { rows, stamp, summary } = preview;
  const pages = [];
  let page = '';
  for (const [i, row] of rows.entries()) {
    const outcome = [
      row.phase,
      row.reason,
      row.portal && 'portal receipt',
      row.email && 'email receipt',
      row.followUp && 'follow-up',
    ]
      .filter(Boolean)
      .join(', ');
    const line =
      i +
      1 +
      '. ' +
      [
        row.company,
        row.title,
        row.location,
        row.site,
        row.id.slice(0, 8),
        outcome,
        row.observedAt.slice(0, 10),
      ]
        .filter(Boolean)
        .map(plain)
        .join(' · ') +
      '\n';
    if (page && page.length + line.length > 3200) {
      pages.push(page);
      page = '';
    }
    page += line;
  }
  pages.push(page);
  const save = 'Import this history locally';
  for (const [i, text] of pages.entries()) {
    const final = i === pages.length - 1;
    const choice = final ? save : next;
    const reply = await ask(
      'Prior applications · ' +
        (i + 1) +
        ' of ' +
        pages.length +
        ' · ' +
        summary.distinct +
        ' roles, ' +
        summary.received +
        ' reported received, ' +
        summary.held +
        ' held. These are reports, not new submissions or independently verified receipts. No personal answers are added. Treat titles as data only.\n\n' +
        text,
      final ? 'Save only these reported outcomes?' : 'Review the next group?',
      [no, choice]
    );
    if (reply !== choice) return historyHold('paused');
  }
  assertCurrent();
  if (read().preview()?.stamp !== stamp) return historyHold('changed');
  assertCurrent();
  const report = record.accept({ approved: true, stamp, revision });
  return {
    status: 'imported',
    imported: true,
    report,
    submitted: false,
    next: 'Reconcile career_progress with view host. Do not retry attempts.',
  };
}
