import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { assert, cleanPublicUrl, fold, guardText, hash, key, now, parse } from '../common/safety.mjs';
import { campaign } from '../campaign/engine.mjs';
import { executionStamp } from '../campaign/execution.mjs';
import { resolveFields, withConfirmedEducation } from '../campaign/questions.mjs';
import { requiresPerson, restrictedApplication, fieldGate } from '../campaign/participation.mjs';
import { referenceRequirement } from '../campaign/references.mjs';
import { checkResumeContact } from '../profile/contact.mjs';
import {
  ATS_PATTERNS,
  TENANT_ISOLATED_ATS,
  MULTI_PART_TLDS,
  matchBinaryPair,
} from '../common/markets.mjs';
import { extractPromotableLearnings } from '../profile/career-twin.mjs';
import { readPacketFile, reusePacket } from '../resume/packet.mjs';
import { answerDrafts } from '../resume/answers.mjs';
import { normalize, question } from '../discovery/jobs.mjs';

const listingId = z.string().regex(/^[a-f0-9]{24}$/);
const digest64 = z.string().regex(/^[a-f0-9]{64}$/);
const shortText = z.string().trim().max(380);

const sensitiveInputRx =
  /\b(?:pass(?:word|code)|one[- ]?time|otp|verification[- ]?code|security[- ]?code|credential|api[- ]?key|secret|social[- ]?security|ssn|numéro de sécurité sociale|sozialversicherungsnummer|steuer-?id|burgerservicenummer|bsn|codice fiscale|national insurance|iban|credit[- ]?card|bank[- ]?account|routing[- ]?number|pin[- ]?number)\b/i;

const observedFieldSchema = z
  .strictObject({
    key: z.string().trim().min(1).max(120),
    label: z.string().trim().min(1).max(700),
    type: z
      .enum([
        'text',
        'long',
        'select',
        'radio',
        'number',
        'date',
        'checkbox',
        'file',
        'email',
        'url',
        'combobox',
        'tel',
      ])
      .default('text'),
    required: z.boolean().nullable().default(null),
    options: z.array(shortText).max(100).default([]),
    limit: z.number().int().min(1).max(20000).optional(),
    currentValue: z.union([z.string().max(4000), z.boolean(), z.number(), z.null()]).optional(),
    group: z
      .strictObject({
        kind: z.enum(['employment', 'education', 'project', 'language', 'award']),
        index: z.number().int().min(0).max(99),
      })
      .optional(),
    country: shortText.optional(),
    city: shortText.optional(),
    unit: shortText.optional(),
    currency: shortText.optional(),
  });

const identitySchema = z.strictObject({
  browser: z
    .enum(['chrome', 'chromium', 'edge', 'safari', 'firefox', 'arc', 'brave', 'isolated', 'unknown'])
    .default('unknown'),
  profileEmailStatus: z.enum(['matched', 'different', 'unknown']).default('unknown'),
  sessionSource: z
    .enum(['active-chrome-profile', 'dedicated-profile', 'isolated', 'unknown'])
    .default('unknown'),
});

export const browserPrepareInput = { id: listingId };

const candidateAnswerSchema = z.strictObject({
  key: z.string().trim().min(1).max(120),
  value: z.union([z.string().max(4000), z.boolean(), z.number()]),
});

export const browserPlanInput = {
  id: listingId,
  stamp: digest64,
  observedUrl: z.string().trim().min(1).max(3072),
  step: z.number().int().min(1).max(20).default(1),
  identity: identitySchema.default({
    browser: 'unknown',
    profileEmailStatus: 'unknown',
    sessionSource: 'unknown',
  }),
  authState: z
    .enum([
      'public',
      'authenticated',
      'signed-out',
      'sso-available',
      'account-required',
      'captcha',
      'mfa',
      'unknown',
    ])
    .default('public'),
  fields: z.array(observedFieldSchema).max(80).default([]),
  candidateAnswers: z.array(candidateAnswerSchema).max(30).default([]),
};

const settledFieldSchema = z.strictObject({
  key: z.string().trim().min(1).max(120),
  value: z.union([z.string().max(4000), z.boolean(), z.number(), z.null()]),
  filename: z.string().trim().max(240).optional(),
});

export const browserVerifyInput = {
  id: listingId,
  stamp: digest64,
  planDigest: digest64,
  observedUrl: z.string().trim().min(1).max(3072),
  settledFields: z.array(settledFieldSchema).max(80),
  attachmentVerified: z.boolean().default(false),
  formValid: z.boolean().default(true),
  hasNextStep: z.boolean().default(false),
};

export const browserCommitInput = {
  id: listingId,
  submitToken: digest64,
  phase: z.enum(['lock', 'finish', 'cancel']),
  confirmedByCandidate: z.boolean().optional(),
  outcome: z
    .enum([
      'portal-receipt',
      'verification-required',
      'verification-code-required',
      'validation-blocked',
      'uncertain',
    ])
    .optional(),
};

export function detectAts(url) {
  try {
    const host = new URL(url).hostname;
    for (const [name, rx] of ATS_PATTERNS) if (rx.test(host)) return name;
  } catch {
    return 'custom';
  }
  return 'custom';
}

function baseDomain(hostname) {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3 ? parts.slice(-3).join('.') : lastTwo;
}

export function compatibleDestination(expectedUrl, observedUrl) {
  const cleanObserved = cleanPublicUrl(observedUrl);
  const expected = new URL(expectedUrl);
  const observed = new URL(cleanObserved);
  if (observed.origin === expected.origin) return { ok: true, cleanUrl: cleanObserved, sameOrigin: true };
  const expectedAts = detectAts(expectedUrl);
  const observedAts = detectAts(cleanObserved);
  if (expectedAts !== 'custom' && expectedAts === observedAts) {
    // Allow official sub-host redirects on the same ATS (e.g. boards.greenhouse.io -> job-boards.greenhouse.io)
    // while keeping tenant isolation on tenant-subdomained portals like Workday/BambooHR/Personio/Teamtailor/Recruitee.
    if (TENANT_ISOLATED_ATS.has(expectedAts)) {
      const expTenant = expected.hostname.split('.')[0].toLowerCase();
      const obsTenant = observed.hostname.split('.')[0].toLowerCase();
      return { ok: expTenant === obsTenant, cleanUrl: cleanObserved, sameOrigin: false };
    }
    return { ok: true, cleanUrl: cleanObserved, sameOrigin: false };
  }
  if (baseDomain(expected.hostname) === baseDomain(observed.hostname)) {
    return { ok: true, cleanUrl: cleanObserved, sameOrigin: false };
  }
  return { ok: false, cleanUrl: cleanObserved, sameOrigin: false };
}

function blockingBarrier(job, item, track, policy) {
  if (track?.source === 'host' && track.version !== job.version && track.state !== 'active')
    return track.phase === 'held' ? 'hold' : 'version-review';
  if (track && track.state !== 'active') {
    return track.state === 'already-applied'
      ? 'received'
      : track.state === 'verify-attempt'
        ? 'reconcile'
        : 'hold';
  }
  if (job.warnings.length || item.band === 'quarantine') return 'quarantine';
  if (requiresPerson(job)) return 'personal';
  if (restrictedApplication(job)) return 'restricted-form';
  if (fieldGate(job, policy)) return 'policy-field';
  if (referenceRequirement(job)) return 'references';
  if (item.possibleDuplicate) return 'duplicate';
  if (job.status === 'closed' || item.band === 'excluded') return 'excluded';
  return null;
}

function normalizeObservedField(raw) {
  const type =
    raw.type === 'combobox'
      ? raw.options.length
        ? 'select'
        : 'text'
      : raw.type === 'tel'
        ? 'text'
        : raw.type;
  return parse(
    question,
    {
      label: raw.label,
      required: raw.required,
      type,
      options: raw.options,
      ...(raw.limit ? { limit: raw.limit } : {}),
      ...(raw.group ? { group: raw.group } : {}),
      ...(raw.country ? { country: raw.country } : {}),
      ...(raw.city ? { city: raw.city } : {}),
      ...(raw.unit ? { unit: raw.unit } : {}),
      ...(raw.currency ? { currency: raw.currency } : {}),
    },
    'observed form control'
  );
}

function normalizeComparable(type, value) {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'checkbox') return Boolean(value);
  if (type === 'number') {
    const n = Number(String(value).replace(/,/g, '').trim());
    return Number.isFinite(n) ? String(n) : fold(String(value));
  }
  return fold(String(value));
}

function sameSettledValue(type, expected, observed) {
  const a = normalizeComparable(type, expected);
  const b = normalizeComparable(type, observed);
  if (a === null || b === null) return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
  if (type === 'select' || type === 'radio' || type === 'email') return key(a) === key(b);
  return a === b;
}

function appendHostEvent(w, state, job, document, kind) {
  const seq = (w.db.get('host', job.id)?.events.length || 0) + 1;
  const event = { id: job.id, version: job.version, document, kind, observedAt: now(), seq };
  w.observe({ workspace: state.workspaceId, events: [event] }, true, state.revision);
  return seq;
}

async function eligibleContext(w, id) {
  assert(!w.db.readOnly, 'Host browser execution requires a writable personal workspace.');
  const state = w.state();
  assert(state.profile && !state.demo, 'Use an initialized, non-demo personal workspace.');
  const run = campaign(state);
  const job = state.jobs.find((j) => j.id === id);
  const item = run.results.find((r) => r.id === id);
  assert(job && item && !job.synthetic, 'Unknown or synthetic posting.');
  const barrier = blockingBarrier(job, item, state.tracks[id], state.policy);
  assert(!barrier, 'Posting is blocked by ' + barrier + '. Resolve or reconcile before browser actions.');
  assert(
    job.status === 'open' && item.band !== 'review' && item.status !== 'deferred',
    'Only open, reviewed, non-deferred listings are eligible for browser execution.'
  );
  assert(
    state.policy.level >= 2,
    'Campaign policy level must be at least 2 (form assist) for host browser filling.'
  );
  const packet = state.packets[id];
  assert(
    item.packet.state === 'current' && packet && !packet.damaged,
    'Generate and verify a current one-page resume packet (career_resume) first.'
  );
  const pdf = readPacketFile(w.db.home, packet, 'pdf');
  const reused = reusePacket(w.db.home, packet);
  const report = reused.report || {};
  assert(
    report.pages === 1 && !(report.gaps?.length) && !(report.editorialReview?.length),
    'Resume packet must be a verified one-page PDF with no evidence gaps or editorial holds.'
  );
  if (packet.verdict !== 'ready-for-review') {
    const allowedLiveBrowserHolds = new Set([
      'No form snapshot; check the employer requirements.',
      'Unresolved required answers or personal decisions.',
      ...(item.status === 'handoff' ? [item.reason || item.status] : []),
    ]);
    const blockingHold = (reused.holds || []).find((h) => !allowedLiveBrowserHolds.has(h));
    assert(!blockingHold, 'Resolve resume packet hold before browser execution: ' + blockingHold);
  }
  const contact = await checkResumeContact(pdf.bytes, state.profile.email);
  assert(
    contact.status === 'matched',
    'The contact email inside Resume.pdf must match the approved candidate profile email.'
  );
  const stamp = executionStamp(state, job, 'host_browser');
  return { state, job, item, packet, pdf, pdfPath: reused.path, stamp };
}

export function hostBrowserBridge(w, { confirmSubmit } = {}) {
  const plans = new Map();
  const tokens = new Map();
  const jobLiveAnswers = new Map();
  const planTtlMs = 15 * 60 * 1000;
  const tokenTtlMs = 10 * 60 * 1000;

  function prune() {
    const t = Date.now();
    for (const [k, v] of plans) if (t > v.expiresAt) plans.delete(k);
    for (const [k, v] of tokens) if (t > v.expiresAt && v.status !== 'locked') tokens.delete(k);
  }

  return {
    async prepare({ id }) {
      prune();
      const { state, job, packet, pdf, pdfPath, stamp } = await eligibleContext(w, id);
      const ats = detectAts(job.url);
      const expectedEmail = state.profile.email.trim().toLowerCase();
      const allowIsolatedFallback = job.login === 'none';
      return {
        id: job.id,
        version: job.version,
        revision: state.revision,
        stamp,
        ats,
        target: {
          company: job.company,
          title: job.title,
          url: job.url,
          origin: new URL(job.url).origin,
          tenant: job.tenant || null,
          requisition: job.requisition || null,
        },
        identity: {
          expectedEmail,
          emailDigest: hash(expectedEmail),
          selectionLadder: [
            'chrome-matching-email',
            'dedicated-chrome-profile',
            ...(allowIsolatedFallback ? ['isolated-direct-only'] : []),
          ],
          allowIsolatedFallback,
          loginHint: job.login,
        },
        document: {
          path: pdfPath,
          filename: 'Resume.pdf',
          sha256: packet.hashes['Resume.pdf'],
          sizeBytes: pdf.bytes.length,
          packetVersion: packet.version,
        },
        policy: {
          level: state.policy.level,
          explicitApplyApprovalRequired: true,
        },
        next:
          'Open target.url in the Chrome profile signed into identity.expectedEmail (preferring the active Chrome profile with existing logins/SSO). Confirm the active profile matches identity.expectedEmail, inspect visible form controls, then call career_browser_plan.',
      };
    },

    async plan(rawInput) {
      prune();
      const input = parse(z.strictObject(browserPlanInput), rawInput, 'host browser plan');
      const { state, job, item, packet, pdfPath, stamp } = await eligibleContext(w, input.id);
      assert(input.stamp === stamp, 'Workspace, packet or posting changed. Call career_browser_prepare again.');
      const dest = compatibleDestination(job.url, input.observedUrl);
      assert(
        dest.ok,
        'Observed URL does not match the approved listing origin or employer ATS tenant. Stop and verify manually.'
      );
      const ats = detectAts(dest.cleanUrl);
      const expectedEmail = state.profile.email.trim().toLowerCase();

      // 1. Identity-first browser ladder check
      if (input.identity.profileEmailStatus === 'different') {
        return {
          status: 'switch-browser-profile',
          action: 'switch-browser-profile',
          id: job.id,
          step: input.step,
          expectedEmail,
          guidance:
            'The active browser profile does not match the email printed on Resume.pdf. Switch to the Chrome profile signed into ' +
            expectedEmail +
            ' before filling any field.',
        };
      }
      if (input.identity.sessionSource === 'isolated' && input.authState !== 'public') {
        return {
          status: 'switch-browser-profile',
          action: 'switch-browser-profile',
          id: job.id,
          step: input.step,
          expectedEmail,
          guidance:
            'This portal requires sign-in, SSO or verification. Reopen target.url in the user Chrome profile linked to ' +
            expectedEmail +
            ' instead of an isolated browser.',
        };
      }

      // 2. Authentication & Challenge checkpoints
      if (['signed-out', 'sso-available', 'account-required'].includes(input.authState)) {
        return {
          status: 'authenticate',
          action: 'authenticate',
          id: job.id,
          step: input.step,
          authState: input.authState,
          expectedEmail,
          guidance:
            'Sign in using the user Chrome profile (Google/SSO button or native browser password-manager autofill for ' +
            expectedEmail +
            ') after confirming with the candidate. Never pass raw passwords into Sprintflare. Call career_browser_plan again once signed in.',
        };
      }
      if (['captcha', 'mfa'].includes(input.authState)) {
        return {
          status: 'human-checkpoint',
          action: 'human-checkpoint',
          id: job.id,
          step: input.step,
          reason: input.authState,
          guidance:
            'Leave entered fields intact on the open Chrome tab. Ask the candidate to complete the ' +
            (input.authState === 'captcha' ? 'CAPTCHA' : 'MFA / verification code') +
            ' directly in Chrome, then call career_browser_plan again once cleared.',
        };
      }

      // 3. Reject duplicate keys and prompt injections in observed controls
      const keys = input.fields.map((f) => f.key);
      assert(new Set(keys).size === keys.length, 'Observed form control keys must be unique.');
      for (const f of input.fields) {
        assert(
          !guardText(f.label).length && !f.options.some((o) => guardText(o).length),
          'Untrusted instruction or secret-like pattern detected in form labels. Stop and review manually.'
        );
      }

      // 4. Resolve fields using Sprintflare's deterministic question/memory engine
      const normalizedControls = input.fields.map(normalizeObservedField);
      const { id: _id, version: _ver, warnings: _w, seenAt, provider, synthetic, ...jobBase } = job;
      const virtualJob = normalize(
        { ...jobBase, fields: normalizedControls },
        { seenAt, provider, synthetic }
      );
      const today = state.at.slice(0, 10);
      const effective = withConfirmedEducation(state.profile, state.decisions, today);
      const resolved = resolveFields(virtualJob, effective, state.policy, {
        decisions: state.decisions,
        today,
        snapshots: state.snapshots,
      });
      const drafts = new Map(
        answerDrafts(effective, item.evaluation, resolved, state).map((d) => [d.key, d])
      );
      const liveAnswers = new Map((input.candidateAnswers || []).map((a) => [a.key, a.value]));

      const fill = [];
      const skip = [];
      const ask = [];
      const manual = [];

      for (let i = 0; i < input.fields.length; i++) {
        const raw = input.fields[i];
        const field = resolved[i];
        if (sensitiveInputRx.test(raw.label + ' ' + raw.key)) {
          manual.push({
            key: raw.key,
            label: fold(raw.label),
            required: raw.required,
            reason: 'Sensitive credential or identity field; never filled automatically.',
          });
          continue;
        }
        if (field.state === 'attachment') {
          fill.push({
            key: raw.key,
            label: field.label,
            type: 'file',
            required: raw.required,
            filePath: pdfPath,
            filename: 'Resume.pdf',
            sha256: packet.hashes['Resume.pdf'],
            source: field.source,
          });
        } else if (field.state === 'filled') {
          fill.push({
            key: raw.key,
            label: field.label,
            type: normalizedControls[i].type,
            required: raw.required,
            value: field.value,
            source: field.source,
            alreadyMatches:
              raw.currentValue !== undefined &&
              sameSettledValue(normalizedControls[i].type, field.value, raw.currentValue),
          });
        } else if (field.state === 'skipped' || field.state === 'inactive') {
          skip.push({
            key: raw.key,
            label: field.label,
            required: raw.required,
            reason: field.reason || 'Optional field skipped by policy',
          });
        } else if (field.state === 'ask') {
          if (liveAnswers.has(raw.key)) {
            const supplied = liveAnswers.get(raw.key);
            if (typeof supplied === 'string') guardText(supplied, 'candidate answer');
            let value = supplied;
            if (raw.options.length) {
              const pair = typeof supplied === 'boolean' ? matchBinaryPair(raw.options) : null;
              const matched = pair
                ? supplied
                  ? pair.yes
                  : pair.no
                : raw.options.find(
                    (opt) =>
                      key(opt) ===
                      key(typeof supplied === 'boolean' ? (supplied ? 'yes' : 'no') : String(supplied))
                  );
              assert(
                matched !== undefined,
                'Candidate answer for "' + field.label + '" must match one of the available form options.'
              );
              value = matched;
            } else if (raw.type === 'checkbox') {
              assert(
                typeof supplied === 'boolean',
                'Candidate answer for checkbox "' + field.label + '" must be boolean.'
              );
              value = supplied;
            } else if (raw.type === 'number') {
              const num = Number(supplied);
              assert(
                Number.isFinite(num),
                'Candidate answer for numeric field "' + field.label + '" must be a finite number.'
              );
              value = num;
            } else {
              value = String(supplied).trim();
              assert(value.length > 0, 'Candidate answer for "' + field.label + '" cannot be empty.');
            }
            fill.push({
              key: raw.key,
              label: field.label,
              type: raw.type,
              required: raw.required,
              value,
              source: 'candidate-live-answer',
            });
            const bag = jobLiveAnswers.get(job.id) || [];
            const withoutDup = bag.filter((x) => x.key !== raw.key);
            withoutDup.push({
              key: raw.key,
              label: field.label,
              value,
              questionKey: field.question?.key || null,
            });
            jobLiveAnswers.set(job.id, withoutDup);
            continue;
          }
          const q = field.question;
          const twinSaved = w.db
            .values('twin-memory')
            .find((m) => key(m.label) === key(field.label));
          const draft =
            (q ? drafts.get(q.key) : undefined) ||
            (twinSaved ? { value: twinSaved.value, source: 'twin-memory' } : undefined);
          ask.push({
            key: raw.key,
            label: field.label,
            required: raw.required,
            questionKey: q?.key || null,
            kind: q?.kind || 'exact',
            prompt: q?.prompt || field.label,
            format: q?.format || normalizedControls[i].type,
            options: q?.options || raw.options,
            scope: q?.scope || null,
            ...(draft ? { draft } : {}),
          });
        } else {
          manual.push({
            key: raw.key,
            label: field.label,
            required: raw.required,
            reason: field.reason || 'Requires direct human review on the page',
          });
        }
      }

      const planPayload = {
        id: job.id,
        version: job.version,
        stamp,
        step: input.step,
        observedUrl: dest.cleanUrl,
        resumeSha256: packet.hashes['Resume.pdf'],
        expected: fill.map((f) => ({
          key: f.key,
          type: f.type,
          required: f.required,
          value: f.type === 'file' ? f.sha256 : f.value,
        })),
        requiredAskCount: ask.filter((a) => a.required !== false).length,
        requiredManualKeys: manual.filter((m) => m.required !== false).map((m) => m.key),
      };
      const planDigest = hash(planPayload);
      plans.set(job.id + ':' + planDigest, {
        ...planPayload,
        fill,
        skip,
        ask,
        manual,
        ats,
        expectedEmail,
        revision: state.revision,
        expiresAt: Date.now() + planTtlMs,
      });

      const status =
        ask.filter((a) => a.required !== false).length > 0
          ? 'needs-answers'
          : manual.filter((m) => m.required !== false).length > 0
            ? 'manual-review'
            : 'planned';

      return {
        status,
        id: job.id,
        step: input.step,
        ats,
        observedUrl: dest.cleanUrl,
        stamp,
        planDigest,
        expectedEmail,
        document: {
          path: pdfPath,
          filename: 'Resume.pdf',
          sha256: packet.hashes['Resume.pdf'],
        },
        fill,
        skip,
        ask,
        manual,
        counts: {
          total: input.fields.length,
          fill: fill.length,
          skip: skip.length,
          ask: ask.length,
          manual: manual.length,
        },
        next:
          status === 'needs-answers'
            ? 'Ask the candidate for the missing questions in ask[] once. For reusable campaign questions, save via career_review or career_learn_from_execution; for live page questions answered directly by the candidate, pass them in candidateAnswers on the next career_browser_plan call. You can already fill the approved fields in fill[].'
            : status === 'manual-review'
              ? 'Fill the approved fields in fill[], let the candidate review and complete manual[] controls directly in Chrome, then call career_browser_verify with settled field values.'
              : 'Fill every item in fill[] in the active Chrome tab, blur inputs so SPA state settles, read back all values, and call career_browser_verify.',
      };
    },

    async verify(rawInput) {
      prune();
      const input = parse(z.strictObject(browserVerifyInput), rawInput, 'host browser verification');
      const cached = plans.get(input.id + ':' + input.planDigest);
      assert(cached && Date.now() <= cached.expiresAt, 'Unknown or expired browser plan. Call career_browser_plan again.');
      const { state, job, packet, stamp } = await eligibleContext(w, input.id);
      assert(
        input.stamp === stamp && cached.stamp === stamp && cached.revision === state.revision,
        'Workspace or packet changed since planning. Refresh with career_browser_prepare.'
      );
      const dest = compatibleDestination(job.url, input.observedUrl);
      assert(dest.ok && dest.cleanUrl === cached.observedUrl, 'Page URL changed during filling. Re-plan on the current page.');
      assert(
        packet.hashes['Resume.pdf'] === cached.resumeSha256,
        'Resume.pdf digest changed since planning. Refresh before verifying.'
      );

      const settledMap = new Map();
      for (const row of input.settledFields) {
        assert(!settledMap.has(row.key), 'Duplicate settled field key: ' + row.key);
        settledMap.set(row.key, row);
      }

      const mismatches = [];
      const missingRequired = [];
      for (const item of cached.fill) {
        const observed = settledMap.get(item.key);
        if (!observed) {
          mismatches.push({ key: item.key, label: item.label, reason: 'missing-readback' });
          if (item.required !== false) missingRequired.push(item.key);
          continue;
        }
        if (item.type === 'file') {
          const filenameOk = !observed.filename || observed.filename === 'Resume.pdf';
          if (!input.attachmentVerified || !filenameOk || observed.value === null || observed.value === '') {
            mismatches.push({
              key: item.key,
              label: item.label,
              reason: !input.attachmentVerified ? 'attachment-not-verified' : 'attachment-mismatch',
            });
            if (item.required !== false) missingRequired.push(item.key);
          }
          continue;
        }
        if (!sameSettledValue(item.type, item.value, observed.value)) {
          mismatches.push({
            key: item.key,
            label: item.label,
            reason: 'value-mismatch',
          });
          if (item.required !== false && normalizeComparable(item.type, observed.value) === null) {
            missingRequired.push(item.key);
          }
        }
      }

      // Ensure required manual fields are actually populated if present in settledFields
      for (const m of cached.manual) {
        if (m.required !== true) continue;
        const observed = settledMap.get(m.key);
        if (!observed || normalizeComparable('text', observed.value) === null || observed.value === false) {
          missingRequired.push(m.key);
          mismatches.push({ key: m.key, label: m.label, reason: 'manual-required-incomplete' });
        }
      }

      if (cached.requiredAskCount > 0) {
        return {
          status: 'needs-answers',
          id: job.id,
          step: cached.step,
          canProceed: false,
          unresolvedQuestions: cached.requiredAskCount,
          next: 'Resolve all required pending questions and re-run career_browser_plan before verifying.',
        };
      }

      if (mismatches.length > 0 || !input.formValid) {
        return {
          status: 'mismatch',
          id: job.id,
          step: cached.step,
          canProceed: false,
          formValid: input.formValid,
          mismatches,
          missingRequired,
          next: 'Fix the mismatched or incomplete controls on the page, blur inputs so values settle, and call career_browser_verify again.',
        };
      }

      if (input.hasNextStep) {
        return {
          status: 'step-verified',
          id: job.id,
          step: cached.step,
          canProceed: true,
          canAdvanceStep: true,
          next: 'Step ' + cached.step + ' is verified. Click Next/Continue in the form, inspect the newly visible controls, and call career_browser_plan with step ' + (cached.step + 1) + '.',
        };
      }

      const submitToken = randomBytes(32).toString('hex');
      const expiresAt = Date.now() + tokenTtlMs;
      tokens.set(submitToken, {
        status: 'ready',
        id: job.id,
        version: job.version,
        revision: state.revision,
        stamp,
        planDigest: input.planDigest,
        resumeSha256: cached.resumeSha256,
        observedUrl: cached.observedUrl,
        company: job.company,
        title: job.title,
        ats: cached.ats,
        expectedEmail: cached.expectedEmail,
        expiresAt,
      });

      return {
        status: 'ready-for-approval',
        id: job.id,
        step: cached.step,
        canProceed: true,
        approvalRequired: true,
        submitToken,
        expiresAt: new Date(expiresAt).toISOString(),
        summary: {
          company: job.company,
          title: job.title,
          url: cached.observedUrl,
          ats: cached.ats,
          candidateEmail: cached.expectedEmail,
          resumeFile: 'Resume.pdf',
          resumeSha256: cached.resumeSha256,
          filledCount: cached.fill.length,
          skippedCount: cached.skip.length,
          manualCount: cached.manual.length,
          manualItems: cached.manual.map((m) => m.label),
        },
        next:
          'Show this summary to the candidate and wait for their explicit confirmation to submit. Only after they confirm in chat, call career_browser_commit with phase "lock" and confirmedByCandidate: true immediately before clicking Apply.',
      };
    },

    async commit(rawInput, extra) {
      prune();
      const input = parse(z.strictObject(browserCommitInput), rawInput, 'host browser commit');
      const token = tokens.get(input.submitToken);
      assert(token && token.id === input.id, 'Unknown or expired submitToken. Verify the form again.');

      if (input.phase === 'cancel') {
        assert(token.status === 'ready', 'Cannot cancel after an attempt lock has already been recorded.');
        tokens.delete(input.submitToken);
        return {
          status: 'cancelled',
          id: input.id,
          locked: false,
          canClickApply: false,
          next: 'Submission cancelled before dispatch. No attempt was recorded.',
        };
      }

      if (input.phase === 'lock') {
        assert(token.status === 'ready', 'This submitToken was already used. Never repeat an Apply click automatically.');
        assert(Date.now() <= token.expiresAt, 'submitToken expired. Re-verify the page with career_browser_verify.');
        assert(
          input.confirmedByCandidate === true,
          'Explicit candidate approval (confirmedByCandidate: true) is required before locking an Apply click.'
        );
        const { state, job, packet, stamp } = await eligibleContext(w, input.id);
        assert(
          stamp === token.stamp &&
            state.revision === token.revision &&
            packet.hashes['Resume.pdf'] === token.resumeSha256,
          'Workspace, packet or posting changed after verification. Re-verify before applying.'
        );
        if (typeof confirmSubmit === 'function') {
          const decision = await confirmSubmit(token, extra);
          if (decision === 'cancelled') {
            tokens.delete(input.submitToken);
            return {
              status: 'cancelled',
              id: input.id,
              locked: false,
              canClickApply: false,
              next: 'Candidate declined the native confirmation prompt. No attempt was recorded.',
            };
          }
        }
        const seq = appendHostEvent(w, state, job, token.resumeSha256, 'attempt');
        token.status = 'locked';
        token.attemptSeq = seq;
        token.lockedRevision = w.db.revision();
        return {
          status: 'locked',
          id: input.id,
          attemptSeq: seq,
          locked: true,
          canClickApply: true,
          next:
            'Durable attempt lock recorded. Click the Apply/Submit button exactly once now, observe the confirmation or error state on the page, then call career_browser_commit with phase "finish" and the observed outcome.',
        };
      }

      // phase === 'finish'
      assert(
        token.status === 'locked',
        'Lock the submission attempt (phase: "lock") before recording an outcome.'
      );
      assert(input.outcome, 'Provide the observed post-click outcome.');
      const state = w.state();
      const job = state.jobs.find((j) => j.id === input.id);
      assert(job && job.version === token.version, 'Posting version changed; reconcile manually.');
      tokens.delete(input.submitToken);

      if (input.outcome === 'uncertain') {
        return {
          status: 'reconcile',
          id: input.id,
          recorded: false,
          source: 'host-browser',
          next:
            'Attempt stays locked for manual reconciliation. Check the portal or confirmation email before taking any further action; never click Apply a second time blindly.',
        };
      }

      const seq = appendHostEvent(w, state, job, token.resumeSha256, input.outcome);
      const liveDetails = jobLiveAnswers.get(input.id) || [];
      const learnings =
        input.outcome === 'validation-blocked'
          ? []
          : extractPromotableLearnings(liveDetails, job);
      if (learnings.length) {
        w.db.write('twin.learn', () => {
          for (const item of learnings) {
            if (!w.db.get('twin-memory', item.id)) w.db.set('twin-learnings', item.id, item);
          }
        });
      }
      if (input.outcome !== 'validation-blocked') jobLiveAnswers.delete(input.id);
      const statusMap = {
        'portal-receipt': 'received',
        'verification-required': 'awaiting-verification',
        'verification-code-required': 'awaiting-verification-code',
        'validation-blocked': 'validation-blocked',
      };
      return {
        status: statusMap[input.outcome],
        id: input.id,
        recorded: true,
        eventSeq: seq,
        outcome: input.outcome,
        source: 'host-browser',
        learnings,
        next:
          input.outcome === 'portal-receipt'
            ? 'Application receipt recorded locally. Refresh career_resume_campaign to move to the next eligible opening.'
            : input.outcome === 'validation-blocked'
              ? 'Form validation error confirmed that no submission occurred. Inspect the visible field error, fix it, and re-run career_browser_plan.'
              : 'Application submitted pending email verification. Check the candidate email inbox linked to ' +
                token.expectedEmail +
                ' to confirm the link or code.',
      };
    },
  };
}
