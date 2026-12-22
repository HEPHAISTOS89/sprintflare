// Host-side only. Never accept raw captures through an agent, MCP or the CLI.
import { z } from 'zod';
import { assert, hash, parse } from '../common/safety.mjs';

const category = z.enum([
  'contact', 'location', 'document', 'school', 'employment', 'skills', 'links',
  'authorization', 'pay', 'answer', 'consent', 'opt-in', 'signature',
]);
export const comparisonField = z.enum([...category.options, 'posting', 'field-set']);
const text = (limit) => z.string().max(limit).regex(/\S/);
const value = z.union([text(20000), z.boolean(), z.instanceof(Uint8Array)]);
const control = z.strictObject({
  key: text(128),
  label: text(2000),
  type: z.enum(['text', 'long', 'select', 'radio', 'number', 'date', 'checkbox', 'file', 'email', 'url']),
  required: z.boolean(),
  field: category,
  values: z.array(value).max(64).nullable(),
});
const page = z.strictObject({
  posting: text(1000),
  controls: z.array(control).max(30),
});

// Keep only independent fingerprints in the local comparison. Do not retain
// references to mutable control objects or a host's file buffers.
function capture(input, approved) {
  const { posting, controls } = parse(page, input, 'local form snapshot');
  const fields = new Map();
  let pending = false;
  let remainingBytes = 16000000;
  for (const { key, label, type, required, field, values } of controls) {
    assert(!fields.has(key), 'Use distinct control keys.');
    assert((field === 'document') === (type === 'file'), 'Identify attachments as files.');
    if (approved) {
      assert(values, 'Use an empty list for a deliberate blank.');
      if (required && !values.length) pending = true;
      if (field === 'pay' && values.length) assert(values.length === 4, 'Use the complete pay tuple.');
      if (type === 'checkbox' && values.length)
        assert(values.length === 1 && values[0] === true, 'Use true for a selected checkbox or [] for blank.');
    }
    const tokens = values?.map((v) => {
      if (type === 'file') {
        assert(v instanceof Uint8Array && v.byteLength > 0 && v.byteLength <= remainingBytes,
          'Use the actual bounded file bytes or mark the attachment unreadable.');
        remainingBytes -= v.byteLength;
        return hash(Buffer.from(v));
      }
      assert(!(v instanceof Uint8Array), 'File bytes belong to attachments only.');
      return hash([v]);
    }) ?? null;
    fields.set(key, { field, shape: hash([key, label, type, required, field]), tokens });
  }
  assert(!approved || fields.size, 'The approved page must contain controls.');
  const shape = [...fields.keys()].sort().map((key) => fields.get(key).shape);
  return { posting: [hash(posting)], shape, fields, pending };
}

// Reset slots for every comparison. Only counts, field kinds and equality
// patterns leave this function, not values or persistent identifiers.
function aliases(field, expected, observed) {
  const slots = new Map();
  function slot(token) {
    if (!slots.has(token)) slots.set(token, slots.size + 1);
    return slots.get(token);
  }
  return { field, expected: expected.map(slot), observed: observed?.map(slot) ?? null };
}

// Seal the reviewed page BEFORE field interaction. Compare a separate, fresh
// reading after blur or navigation. Merge both signals into the wave item.
// This checks consistency, not identity, truth, permission or delivery.
export function bindFormPage(approved) {
  const baseline = capture(approved, true);
  return (settled) => {
    const actual = settled === null ? null : capture(settled, false);
    const readback = [
      aliases('posting', baseline.posting, actual?.posting),
      aliases('field-set', baseline.shape, actual?.shape),
      ...Array.from(baseline.fields, ([key, row]) =>
        aliases(row.field, row.tokens, actual?.fields.get(key)?.tokens)
      ),
    ];
    return { readback, differences: baseline.pending ? ['required'] : [] };
  };
}
