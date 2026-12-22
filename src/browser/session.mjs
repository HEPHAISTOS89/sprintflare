import { checkResumeContact } from '../profile/contact.mjs';
import { z } from 'zod';
import { assert, cleanPublicUrl, guardText, hash, now } from '../common/safety.mjs';
import { browserReview, executionBridge, formScanner } from '../campaign/execution.mjs';
import { question } from '../discovery/jobs.mjs';
import { bucket } from './requests.mjs';

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.number().int().min(0).max(2000);
const coverage = z.strictObject({ route: z.enum(['login', 'challenge', 'form', 'unknown']),
  controls: count, required: count, invalidRequired: count, files: count });
const structure = z.strictObject({
  title: z.string().max(500), path: z.string().regex(/^\/(?!\/)[A-Za-z0-9_./-]{0,320}$/),
  fields: z.array(question).min(1).max(30),
  names: z.array(z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/i)).max(30),
  copyDigest: digest,
});
const readback = z.strictObject({ valid: z.boolean(), hashes: z.array(digest.nullable()).max(30) });

function valuesOf(page) {
  return page.controls.map(({ type, values }) => {
    if (!values.length) return { digest: null, preview: '(blank)', value: null };
    assert(values.length === 1 && type !== 'checkbox', 'No new consent.');
    const [v] = values;
    if (type === 'file') {
      assert(v.length <= 600000, 'Document exceeds the local bridge limit.');
      const digest = hash(v);
      return { digest, preview: 'Resume.pdf · SHA-256 ' + digest, value: v.toString('base64') };
    }
    assert(typeof v === 'string', 'Unsupported typed field.');
    return { digest: hash(values), preview: v, value: v };
  });
}

// One locally reviewed popup, one top-level document, one queue entry.
// The popup never gets to supply a posting ID, action, file path or grant.
export async function chromeSession(w, urlKey, exchange, signal, identity) {
  digest.parse(urlKey);
  const jobs = w.db.values('jobs').filter(j => hash(j.url) === urlKey);
  assert(jobs.length === 1, 'No unique posting.');
  const [{ id }] = jobs;
  const record = w.db.get(bucket, id);
  assert(record?.status === 'waiting', 'No pending request.');
  const { request, action, expires, stamp } = record;
  const fresh = () => !signal?.aborted && Date.now() < Date.parse(expires);
  function review() {
    assert(fresh() && identity.check(), 'Expired request.');
    const r = browserReview(w, id, action);
    assert(r.stamp === stamp && cleanPublicUrl(r.job.url) === r.job.url && hash(r.job.url) === urlKey,
      'Refresh the changed posting.');
    return r;
  }
  const { job, page } = review();
  if (page) {
    assert(identity.canWrite, 'Switch Chrome profiles.');
    const pdf = page.controls.find(c => c.type === 'file' && c.values.length);
    const contact = await checkResumeContact(pdf.values[0], w.db.get('profile').email);
    assert(contact.status === 'matched', 'The PDF contact must match the approved candidate.');
    review();
  }
  const origin = new URL(job.url).origin;
  const first = await exchange({ kind: 'review', route: identity.route, action, company: job.company,
    title: job.title, origin, expires, step: action === 'inspect' ? 'inspect' : 'shape', urlKey });
  let seal, shape;
  if (action === 'inspect') {
    coverage.parse(first);
    assert(first.invalidRequired <= first.required && first.required <= first.controls, 'Bad counts.');
  } else {
    const data = structure.parse(first);
    assert(!guardText(JSON.stringify(first)).length && first.title === job.title &&
      first.fields.length === first.names.length && new Set(first.names).size === first.names.length &&
      new URL(first.path, origin).href === origin + first.path, 'Unexpected form.');
    shape = data;
    seal = hash(shape);
    assert(!record.requiredSeal || record.requiredSeal === seal, 'Page changed since validation.');
    if (page) {
      assert(hash(shape.fields.map(f => question.parse(f))) === hash(job.fields), 'Schema changed.');
      const values = valuesOf(page);
      const answer = await exchange({ kind: 'confirm', action, destination: origin + first.path,
        rows: page.controls.map((c, i) => ({ label: c.label, preview: values[i].preview })) });
      assert(answer === (action === 'submit_application' ? 'submit-once' : 'approve'), 'Not approved.');
    }
  }
  const check = review();
  w.db.write('chrome.claim', () => {
    const saved = w.db.get(bucket, id);
    assert(saved?.request === request && saved.status === 'waiting' && fresh(), 'Already claimed.');
    w.db.set(bucket, id, { ...record, status: 'claimed' });
  }, check.revision);
  const claimedRevision = check.revision + 1;
  const finish = (status, extra = {}) => {
    w.db.write('chrome.finish', () => {
      const saved = w.db.get(bucket, id);
      assert(saved?.request === request && saved.status === 'claimed', 'Stale receipt.');
      w.db.set(bucket, id, { ...record, status, at: now(), ...extra });
    });
    return { kind: 'result', status, ...extra.coverage && { coverage: extra.coverage } };
  };
  if (action === 'inspect') return finish('inspected', { coverage: first });
  const verifyClaim = () => fresh() && w.db.revision() === claimedRevision &&
    w.db.get(bucket, id)?.request === request;
  const values = page ? valuesOf(page) : [];
  const op = async (step) => {
    if (step !== 'send') assert(verifyClaim(), 'Workspace changed during review.');
    else {
      // This journal entry must have been durably written by executionBridge before dispatch.
      const last = w.db.get('host', id)?.events.at(-1);
      assert(fresh() && w.db.revision() === claimedRevision + 1 &&
        last?.kind === 'attempt' && last.version === job.version &&
        last.document === values.find((_,i) => page.controls[i].type === 'file')?.digest, 'No matching attempt.');
    }
    const result = await exchange({ kind: 'control', step, urlKey, shape,
      expected: values.map(x => x.digest), until: Date.parse(expires),
      ...(step === 'fill' ? { values: values.map(x => x.value) } : {}) });
    if (step === 'send') return;
    const read = readback.parse(result);
    return read.valid && read.hashes.length === values.length &&
      read.hashes.every((h,i) => h === values[i].digest);
  };
  const portal = {
    grant(key, name) { return key === id && name === action && verifyClaim() ? { stamp, expires } : null; },
    async scan() { return { posting: id, fields: shape.fields }; },
    async fill_form(_, packet) {
      assert(hash(packet) === hash(page), 'Different reviewed packet.');
      assert(await op('fill'), 'Fill was not confirmed.');
    },
    // Never accept a boolean assertion from a model. The isolated browser
    // must return a fresh per-control digest including the actual PDF bytes.
    async validate_application() { return await op('check') ? page : null; },
    async submit_application() { await op('send'); },
  };
  if (action === 'scan') {
    const r = await formScanner(w, { portal })({ ids: [id], source: 'host' }, { signal });
    return finish(r.items[0].status);
  }
  const result = await executionBridge(w, portal)(action, id, signal);
  return finish(result.status, ['filled', 'validated'].includes(result.status) ? { seal } : {});
}
