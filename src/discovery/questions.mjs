import { assert, fold, guardText, key } from '../common/safety.mjs';
import { htmlToText } from '../../vendor/career-ops/providers/_html-to-text.mjs';
import { normalize } from './jobs.mjs';
import { disclosed } from './public-row.mjs';

const types = {
  input_text: 'text',
  input_file: 'file',
  textarea: 'long',
  multi_value_single_select: 'select',
};
function mapQuestion(input, protection) {
  const label = fold(htmlToText(input?.label || ''));
  assert(label, 'Missing field label.');
  if (!protection && input.description && fold(htmlToText(input.description))) protection = 'instruction';
  const controls = Array.isArray(input.fields) ? input.fields : [];
  if (controls.some((c) => c.type === 'input_hidden')) protection = 'hidden';
  const file =
    controls.length === 2 &&
    controls.some((c) => c.type === 'input_file') &&
    controls.some((c) => c.type === 'textarea');
  const control = file ? controls.find((c) => c.type === 'input_file') : controls[0];
  const type = control && Object.hasOwn(types, control.type) ? types[control.type] : null;
  if (!protection && (!type || (controls.length !== 1 && !file))) protection = 'unsupported';
  const options = type === 'select' && !protection ? (control.values || []).map((v) => fold(v.label)) : [];
  if (type === 'select' && !options.length && !protection) protection = 'unsupported';
  return {
    label,
    required: typeof input.required === 'boolean' ? input.required : null,
    type: type || 'text',
    options,
    protection,
  };
}

export function questionBoard(job, specs) {
  if (job.provider !== 'greenhouse' || job.warnings.length) return null;
  const url = new URL(job.url);
  if (!/^(?:job-boards|boards)\.greenhouse\.io$/.test(url.hostname)) return null;
  const parts = url.pathname.match(/^\/([a-zA-Z0-9_-]{1,90})\/jobs\/([0-9]{1,20})\/?$/);
  if (!parts) return null;
  const [, board, id] = parts;
  if (
    !specs.some(
      (s) =>
        s.provider === 'greenhouse' &&
        s.board === board &&
        s.company === job.company &&
        (!s.only || s.only.includes(id))
    )
  )
    return null;
  return {
    board,
    id,
    url: 'https://boards-api.greenhouse.io/v1/boards/' + board + '/jobs/' + id + '?questions=true',
  };
}

// Only a public schema is read. No HTML form is opened or modified, and no
// location coordinates, applicant fields, hidden values or option IDs are kept.
export function greenhouseQuestions(job, doc, specs) {
  const expected = questionBoard(job, specs);
  assert(disclosed(doc), 'Posting is no longer publicly available.');
  assert(
    expected && expected.id === String(doc?.id) && key(job.title) === key(doc?.title),
    'Question schema identity mismatch.'
  );
  assert(
    doc.absolute_url &&
      new URL(doc.absolute_url).origin === new URL(job.url).origin &&
      new URL(doc.absolute_url).pathname === new URL(job.url).pathname,
    'Question schema location mismatch.'
  );
  assert(
    !job.requisition || doc.requisition_id == null || job.requisition === String(doc.requisition_id),
    'Different requisition.'
  );
  assert(
    Array.isArray(doc.questions) && doc.questions.length <= 140,
    'Question schema missing or too large.'
  );
  const groups = [
    doc.questions,
    doc.location_questions || [],
    doc.compliance || [],
    doc.demographic_questions || {},
  ];
  assert(!guardText(JSON.stringify(groups)).length, 'Untrusted question metadata.');
  const fields = [
    ...doc.questions.map((q) => mapQuestion(q)),
    ...(doc.location_questions || []).map((q) => mapQuestion(q, 'location')),
  ];
  for (const group of doc.compliance || [])
    for (const q of group.questions || []) fields.push(mapQuestion(q, 'personal'));
  for (const q of doc.demographic_questions?.questions || []) fields.push(mapQuestion(q, 'personal'));
  for (const c of doc.data_compliance || []) {
    if (c.requires_consent || c.requires_processing_consent || c.requires_retention_consent)
      fields.push({
        label: 'Review employer data consent',
        required: true,
        type: 'checkbox',
        protection: 'personal',
      });
  }
  if (doc.education?.required)
    fields.push({
      label: 'Review employer education requirements',
      required: true,
      protection: 'unsupported',
    });
  const { id, version, provider, seenAt, synthetic, warnings, ...base } = job;
  const next = normalize(
    { ...base, fields, description: doc.content || job.description },
    { provider, seenAt, synthetic }
  );
  assert(!next.warnings.length && next.id === id, 'Untrusted question schema or listing mismatch.');
  return next;
}
