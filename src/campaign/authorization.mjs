import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { detectCountries } from '../common/markets.mjs';
import { titleMatches } from '../discovery/jobs.mjs';
import { assert, guardText, hash, now } from '../common/safety.mjs';

// Existing workspaces retain their previous ceiling. A new personal workspace
// has no ambient dispatch authority: each attempt still needs a trusted grant.
export function allowsAction(policy, action, intent = false) {
  if (policy.level === 0) return false;
  if (action === 'prepare') return true;
  if (intent && policy.level === 1) return ['fill', 'submit'].includes(action);
  return policy.level >= ({ fill: 2, account: 3, submit: 4 }[action] ?? Infinity);
}

export const mandateInput = {
  action: z.enum(['authorize', 'remember', 'status', 'pause', 'resume', 'revoke']),
  titles: z
    .array(
      z
        .string()
        .trim()
        .min(2)
        .max(100)
        .regex(/^[^\r\n]+$/),
    )
    .min(1)
    .max(30)
    .optional(),
  countries: z
    .array(z.string().regex(/^[A-Z]{2}$/))
    .min(1)
    .max(20)
    .optional(),
  employment: z.enum(['internship', 'full_time', 'part_time', 'contract', 'temporary', 'any']).optional(),
  submitTokens: z
    .array(z.string().regex(/^[a-f0-9]{64}$/))
    .max(50)
    .optional(),
  dailyLimit: z.number().int().min(1).max(1000).optional(),
  totalLimit: z.number().int().min(1).max(10000).optional(),
  validUntil: z.iso.datetime().optional(),
};

const owner = (db) => hash([db.workspaceId, db.get('profile'), db.get('policy')]);
export function standingMatch(db, job) {
  const m = db.get('dispatch');
  if (!m?.standing || summary(m).status !== 'active' || owner(db) !== m.owner) return false;
  const countries = detectCountries(job);
  return (
    countries.length === 1 &&
    m.countries.includes(countries[0]) &&
    m.titles.some((title) => titleMatches(job.title, title)) &&
    (m.employment === 'any' || job.employment === m.employment)
  );
}

// While a campaign controls dispatch, another adapter cannot bypass its
// scope, pause, or quotas using an unrelated short-lived grant.
export function independentDispatchAllowed(db) {
  const m = db.get('dispatch');
  return !m || m.status === 'revoked';
}

const day = () => now().slice(0, 10);
const binding = (t) => hash([t.id, t.stamp, t.planDigest, t.resumeSha256, t.observedUrl]);
function summary(m) {
  if (!m) return { status: 'none' };
  return {
    id: m.id,
    standing: !!m.standing,
    titles: m.titles,
    countries: m.countries,
    employment: m.employment,
    status: m.validUntil && Date.parse(m.validUntil) <= Date.now() ? 'expired' : m.status,
    validUntil: m.validUntil,
    dailyLimit: m.dailyLimit,
    totalLimit: m.totalLimit,
    today: m.usage[day()] || 0,
    attempts: m.used.length,
    jobs: Object.keys(m.targets),
  };
}

// One active rule per workspace: a reviewed exact batch or an explicit standing scope.
export function dispatchAuthority(db, confirm) {
  const current = () => db.get('dispatch');
  function check(m, t) {
    assert(summary(m).status === 'active', 'Campaign stopped or expired. Review the mandate.');
    const job = db.get('jobs', t.id);
    const inScope = m.standing
      ? job?.version === t.version && standingMatch(db, job) && !t.needsPersonalDecision
      : m.targets[t.id] === binding(t);
    assert(
      inScope && !m.used.includes(t.id),
      'Posting, candidate, form or packet outside the approved batch.',
    );
    assert(
      (!m.totalLimit || m.used.length < m.totalLimit) && (m.usage[day()] || 0) < m.dailyLimit,
      'Campaign submission budget reached.',
    );
  }
  return {
    async manage(args, forms, extra) {
      const revision = db.revision();
      const prior = current();
      if (args.action === 'status')
        return prior?.standing && owner(db) !== prior.owner && prior.status === 'active'
          ? { ...summary(prior), status: 'review-changes' }
          : summary(prior);
      if (args.action !== 'authorize' && args.action !== 'remember')
        assert(Object.keys(args).length === 1, 'Choose one mandate action without changes.');

      let next;
      if (args.action === 'remember') {
        const policy = db.get('policy');
        const titles = args.titles || policy.titles;
        const countries = args.countries || policy.countries;
        const employment = args.employment || policy.employment;
        assert(
          !args.submitTokens &&
            !args.validUntil &&
            titles.length &&
            countries.length &&
            !guardText(titles.join(' ')).length &&
            args.dailyLimit,
          'Confirm job titles, countries and a daily budget.',
        );
        assert(
          !prior ||
            ['revoked', 'expired'].includes(summary(prior).status) ||
            (prior.standing && prior.owner !== owner(db)),
          'Revoke the previous mandate before replacing it.',
        );
        next = {
          id: randomUUID(),
          status: 'active',
          standing: true,
          owner: owner(db),
          dailyLimit: args.dailyLimit,
          totalLimit: args.totalLimit || null,
          validUntil: null,
          titles,
          countries,
          employment,
          used: [],
          usage: {},
          targets: {},
        };
        const message = [
          'Remember automatic applications until you disable them?',
          db.get('profile').email,
          'Current and future matching postings; all saved exclusions and filters still apply.',
          'Title matches: ' + titles.join(', '),
          'Countries: ' + countries.join(', '),
          'Contract: ' + employment,
          args.dailyLimit +
            ' attempts per UTC day' +
            (args.totalLimit ? ', ' + args.totalLimit + ' total' : ''),
          'Allow your agent to prefill (sites may autosave), upload the verified resume and submit.',
          'No new accounts, email permissions or new agreements. Say pause or disable automatic applications at any time.',
        ].join('\n');
        if (!(await confirm(message, extra))) return { status: 'not-authorized' };
      } else if (args.action === 'authorize') {
        assert(!args.titles && !args.countries && !args.employment, 'A fixed batch cannot add role filters.');
        assert(
          forms.length && new Set(forms.map((t) => t.id)).size === forms.length,
          'Select distinct, verified application forms.',
        );
        const { dailyLimit, totalLimit = forms.length, validUntil } = args;
        assert(
          dailyLimit &&
            totalLimit <= forms.length &&
            Date.parse(validUntil) > Date.now() &&
            Date.parse(validUntil) <= Date.now() + 7 * 86400000,
          'Choose a budget and an expiry within seven days.',
        );
        assert(
          !prior || ['revoked', 'expired'].includes(summary(prior).status),
          'Revoke the previous mandate before replacing it.',
        );
        next = {
          id: randomUUID(),
          status: 'active',
          dailyLimit,
          totalLimit,
          validUntil,
          used: [],
          usage: {},
          targets: Object.fromEntries(forms.map((t) => [t.id, binding(t)])),
        };
        const message = [
          'Delegate submission of these exact reviewed forms only?',
          'Candidate: ' + forms[0].expectedEmail,
          'At most ' + dailyLimit + ' attempts per UTC day, ' + totalLimit + ' total, until ' + validUntil,
          'No account creation, mailbox access or new terms. Pause or revoke in chat.',
          ...forms.map((t) => [t.company, t.title, t.observedUrl, t.resumeSha256.slice(0, 16)].join(' | ')),
        ].join('\n');
        if (!(await confirm(message, extra))) return { status: 'not-authorized' };
        assert(
          forms.every((t) => t.expiresAt > Date.now() && t.status === 'ready') &&
            summary(next).status === 'active',
          'Review expired; verify again.',
        );
      } else {
        assert(prior && prior.status !== 'revoked', 'No current mandate.');
        if (args.action === 'resume') {
          assert(summary(prior).status === 'paused', 'Only a paused, unexpired mandate may resume.');
          assert(
            !prior.standing || prior.owner === owner(db),
            'Profile or criteria changed. Review them again.',
          );
          if (
            !(await confirm(
              'Resume automatic applications ' +
                (prior.validUntil
                  ? 'until ' + prior.validUntil
                  : 'until disabled for ' + prior.titles.join(', ') + ' in ' + prior.countries.join(', ')) +
                '? Daily limit: ' +
                prior.dailyLimit,
              extra,
            ))
          )
            return summary(prior);
        }
        next = { ...prior, status: { pause: 'paused', resume: 'active', revoke: 'revoked' }[args.action] };
      }
      db.write('dispatch.' + args.action, () => db.set('dispatch', 'main', next), revision);
      for (const t of forms) {
        t.mandateId = next.id;
        t.wasDelegated = true;
      }
      return summary(next);
    },
    async authorize(t, extra) {
      const m = current();
      assert(
        t.mandateId === (m?.id || null) && !(m?.status === 'revoked' && t.wasDelegated),
        'Dispatch settings changed. Verify again.',
      );
      if (m && m.status !== 'revoked') {
        check(m, t);
        return { mandate: m.id };
      }
      if (
        !(await confirm(
          [
            'Confirm one Apply click for this verified application:',
            t.company,
            t.title,
            t.observedUrl,
            'Candidate email: ' + t.expectedEmail,
            'Resume.pdf SHA-256: ' + t.resumeSha256,
          ].join('\n'),
          extra,
        ))
      )
        return null;
      return { single: true };
    },
    // Executed inside the SAME SQLite transaction as the durable attempt.
    reserve(t, grant) {
      const m = current();
      assert(t.status === 'ready' && t.expiresAt > Date.now(), 'Approval expired or used.');
      if (grant.single) {
        assert(!m || m.status === 'revoked', 'Review changed. Refresh.');
        return;
      }
      assert(m?.id === grant.mandate, 'Mandate changed.');
      check(m, t);
      m.used.push(t.id);
      const date = day();
      m.usage[date] = (m.usage[date] || 0) + 1;
      db.set('dispatch', 'main', m);
    },
  };
}
