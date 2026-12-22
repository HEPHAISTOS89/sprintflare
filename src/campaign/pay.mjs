import { z } from 'zod';
import { assert, parse } from '../common/safety.mjs';

// Offline only. Do not send figures to the review planner. Neither a posted
// pay range nor an existing hourly decision is a conversion instruction.
const scope = {
  country: z.string().regex(/^[A-Z]{2}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  employment: z.enum(['internship', 'part_time', 'full_time', 'temporary', 'contract']),
};
const review = z.strictObject({
  agreement: z.strictObject({
    ...scope,
    approved: z.literal(true),
    hoursPerYear: z.number().int().positive().max(8784),
    purpose: z.literal('required-annual-base-equivalent'),
  }),
  field: z.strictObject({
    ...scope,
    basis: z.literal('base'),
    unit: z.literal('year'),
    required: z.literal(true),
    type: z.literal('number'),
    decimals: z.number().int().min(0).max(2),
  }),
  // Canonical decimal strings only. Never filter a range down to its digits.
  hourly: z.string().regex(/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/),
  observed: z.string().max(60).nullable(),
});
function minor(s) {
  const [whole, part = ''] = s.split('.');
  return BigInt(whole) * 100n + BigInt(part.padEnd(2, '0'));
}
export function reviewAnnualBasePay(input, showAmount = false) {
  const { agreement, field, hourly, observed } = parse(review, input, 'annual pay review');
  assert(
    Object.keys(scope).every((key) => agreement[key] === field[key]),
    'The annualization agreement does not match this field.'
  );
  const amount = minor(hourly) * BigInt(agreement.hoursPerYear);
  assert(amount > 0n && amount % (10n ** BigInt(2 - field.decimals)) === 0n,
    'Check the rate or ask for an explicit rounding decision.');
  const match =
    observed !== null &&
    /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(observed) &&
    minor(observed) === amount;
  const display = (amount / 100n).toString() +
    (field.decimals ? '.' + (amount % 100n).toString().padStart(2, '0').slice(0, field.decimals) : '');
  return {
    advisoryOnly: true,
    authorized: false,
    basis: 'annual-base-equivalent',
    result: observed === null ? 'unread' : match ? 'matched' : 'mismatch',
    ...(showAmount === true ? { expected: display } : {}),
  };
}
